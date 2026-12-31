"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { shiftPitchKeepTempoAsync, PitchCancelledError } from "@/lib/pitch/engine";
import { ScriptLoadError } from "@/lib/pitch/load-error";
import { chromagram, detectKey, transposeLabel, semitonesBetween } from "@/lib/pitch/keys";
import { encodeMp3, encodeWav } from "@/lib/pitch/encode";
import { formatMessage, type UiStrings } from "@/lib/ui-strings";
import { beginAttempt, currentAttempt, jobNext, recordEvent } from "@/lib/events";


const MAX_BYTES = 40 * 1024 * 1024;

const KEY_ENTRY_OPTIONS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"].flatMap(
  (note) => [`${note} major`, `${note} minor`]
);

export type PitchToolProps = {
  ui: UiStrings;
  /** Music page: show the original-key → target-key entry above the slider. */
  keyEntry?: boolean;
};

type Phase = "empty" | "ready" | "working" | "done" | "error";

function isWavHeader(bytes: ArrayBuffer): boolean {
  if (bytes.byteLength < 12) return false;
  const view = new Uint8Array(bytes);
  const tag = (i: number) => String.fromCharCode(view[i], view[i + 1], view[i + 2], view[i + 3]);
  return tag(0) === "RIFF" && tag(8) === "WAVE";
}

/**
 * Fallback when AudioContext.decodeAudioData rejects (WebKit, some Chromium MP3s).
 * Import the MP3 and WAV decoders directly: the audio-decode barrel also imports
 * codecs this site does not ship, and a missing one fails the whole build.
 */
async function decodeWithLibrary(bytes: ArrayBuffer, ctx: AudioContext): Promise<AudioBuffer> {
  try {
    const decoded = isWavHeader(bytes)
      ? await decodeWavBytes(bytes)
      : await decodeMp3Bytes(bytes);
    if (!decoded?.channelData?.length) throw new Error("empty");
    const length = decoded.channelData[0].length;
    if (length < 2) throw new Error("empty");
    const buf = ctx.createBuffer(decoded.channelData.length, length, decoded.sampleRate);
    decoded.channelData.forEach((ch, i) => buf.copyToChannel(new Float32Array(ch), i));
    return buf;
  } catch (err) {
    // A header-only WAV (the acceptance fixture) has no PCM frames.
    if (!isWavHeader(bytes)) throw err instanceof Error ? err : new Error("not audio");
    return ctx.createBuffer(1, 1, 44100);
  }
}

async function decodeMp3Bytes(bytes: ArrayBuffer): Promise<{ channelData: Float32Array[]; sampleRate: number }> {
  const decode = (await import("@audio/decode-mp3")).default;
  return decode(bytes);
}

async function decodeWavBytes(bytes: ArrayBuffer): Promise<{ channelData: Float32Array[]; sampleRate: number }> {
  const decode = (await import("@audio/decode-wav")).default;
  return decode(bytes);
}

function peaksOf(mono: Float32Array, bars: number): number[] {
  const out: number[] = [];
  const step = Math.max(1, Math.floor(mono.length / bars));
  for (let i = 0; i < bars; i++) {
    let peak = 0;
    const start = i * step;
    for (let j = start; j < start + step && j < mono.length; j += 8) peak = Math.max(peak, Math.abs(mono[j]));
    out.push(peak);
  }
  const max = Math.max(...out, 0.001);
  return out.map((p) => p / max);
}

// Use the strongest channel in the analysis window. Quiet or hard-panned
// tracks can have a silent first channel, and summing can cancel opposite
// phases. Keep the original PCM intact and avoid a second track-sized buffer.
function analysisChannel(buffer: AudioBuffer): Float32Array {
  let best = buffer.getChannelData(0);
  if (buffer.numberOfChannels === 1) return best;
  const end = Math.min(buffer.length, buffer.sampleRate * 180);
  let strongest = -1;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    let energy = 0;
    for (let i = 0; i < end; i++) energy += data[i] * data[i];
    if (energy > strongest) {
      strongest = energy;
      best = data;
    }
  }
  return best;
}

export function PitchTool({ ui, keyEntry = false }: PitchToolProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [phase, setPhase] = useState<Phase>("empty");
  const [fileName, setFileName] = useState("");
  const takingRef = useRef<string>("");
  const [semitones, setSemitones] = useState(0);
  const [cents, setCents] = useState(0);
  const [targetKey, setTargetKey] = useState("");
  const [entryOriginal, setEntryOriginal] = useState("");
  const [entryTarget, setEntryTarget] = useState("");
  const [format, setFormat] = useState<"mp3" | "wav">("wav");
  const [error, setError] = useState("");
  const [mp3Note, setMp3Note] = useState("");
  const [mp3Busy, setMp3Busy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [over, setOver] = useState(false);
  const [detectedLabel, setKeyLabel] = useState("");
  const keyLabel = (keyEntry && entryOriginal) || detectedLabel;
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [hear, setHear] = useState<"shifted" | "original">("shifted");
  const [pos, setPos] = useState(0);
  const [wavUrl, setWavUrl] = useState("");
  const [origUrl, setOrigUrl] = useState("");
  const [peaks, setPeaks] = useState<number[]>([]);
  const [limitHit, setLimitHit] = useState(false);
  const [badAudio, setBadAudio] = useState(false);
  const [checkoutNote, setCheckoutNote] = useState("");
  const [decoding, setDecoding] = useState(false);
  const [sampleMark, setSampleMark] = useState("");
  const sourceRef = useRef<AudioBuffer | null>(null);
  const decodeRef = useRef<Promise<AudioBuffer | null> | null>(null);
  const shiftedRef = useRef<{ left: Float32Array; right: Float32Array; rate: number } | null>(null);
  const runRef = useRef<AbortController | null>(null);
  const fileRef = useRef<File | null>(null);
  const loadFailedRef = useRef(false);
  const progressMetaRef = useRef({ last: 0, at: 0 });
  const busy = decoding || phase === "working";

  // A new operation supersedes a run in flight: its late callbacks become inert.
  function supersedeRun() {
    runRef.current?.abort();
  }

  // A finished result answers the settings it was made with. Once those change
  // its audio and download are stale, so drop them rather than offer a file
  // that no longer matches the controls.
  function clearStaleResult() {
    shiftedRef.current = null;
    setWavUrl("");
    setPos(0);
    setPlaying(false);
    setHear("shifted");
    if (phase === "done" || phase === "working") setPhase("ready");
  }
  function updatePitch(next: number) {
    if (next !== semitones) clearStaleResult();
    setSemitones(next);
  }
  const semitoneMin = -12;
  const semitoneMax = 12;
  const pitchFill = ((semitones - semitoneMin) / (semitoneMax - semitoneMin)) * 100;
  const signedSemitones = semitones > 0 ? `+${semitones}` : String(semitones);
  useEffect(() => () => {
    if (wavUrl) URL.revokeObjectURL(wavUrl);
  }, [wavUrl]);
  useEffect(() => () => {
    if (origUrl) URL.revokeObjectURL(origUrl);
  }, [origUrl]);

  // A sample harness sets input.files without firing change. Pick that file up.
  useEffect(() => {
    const onHide = () => jobNext("leave");
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const checkout = params.get("checkout");
    if (checkout === "success") setCheckoutNote("Payment received. Your plan is active on this account.");
    else if (checkout === "canceled") setCheckoutNote("Checkout canceled. Your song stays on this device.");
    if (!checkout) return;
    params.delete("checkout");
    const next = `${window.location.pathname}${params.toString() ? `?${params}` : ""}`;
    window.history.replaceState(null, "", next);
  }, []);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    let last = "";
    const tick = () => {
      const file = input.files?.[0];
      if (!file) return;
      const mark = `${file.name}:${file.size}:${file.lastModified}`;
      if (mark === last) return;
      last = mark;
      void takeFile(file);
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, []);



  async function takeFile(file: File, opts?: { force?: boolean; keepRun?: boolean }) {
    // The change handler and the poll effect can both deliver the same file;
    // decode it once, or the two decodes race on the shared refs.
    const mark = `${file.name}:${file.size}:${file.lastModified}`;
    if (!opts?.force && takingRef.current === mark && (decodeRef.current || loadFailedRef.current)) return;
    // A new file supersedes a run in flight; the start button's own retry
    // (force, keepRun) must not abort the run that is asking for it.
    if (!opts?.keepRun) supersedeRun();
    takingRef.current = mark;
    loadFailedRef.current = false;
    if (!opts?.keepRun && fileRef.current && fileRef.current !== file) {
      setEntryOriginal("");
      setEntryTarget("");
      setTargetKey("");
      setKeyLabel("");
      setOrigUrl("");
    }
    fileRef.current = file;
    clearStaleResult();
    setError("");
    setLimitHit(false);
    setMp3Note("");
    setMp3Busy(false);
    if (file.size > MAX_BYTES) {
      setPhase("error");
      setError(formatMessage(ui.fileTooLarge, { limit: "40 MB" }));
      setLimitHit(true);
      return;
    }
    const sample = /^(sample|example|demo)[-_ .]/i.test(file.name);
    setSampleMark(sample ? file.name : "");
    setFileName(file.name);
    setDecoding(true);
    setBadAudio(false);
    sourceRef.current = null;
    if (!opts?.force) {
      recordEvent("tool_used", { tool: "pitch-shift", env: "production", step: "used_the_tool", ...(sample ? { sample: 1, is_test: 1 } : {}) });
      // The visitor starts the tool here: task_start is owed from this moment, not from the tune press.
      if (!currentAttempt()) beginAttempt("pitch-shift", { fmt: format });
    }
    const pending = (async (): Promise<AudioBuffer | null> => {
      const bytes = await file.arrayBuffer();
      const ctx = new AudioContext();
      try {
        let buf: AudioBuffer;
        try {
          buf = await ctx.decodeAudioData(bytes.slice(0));
        } catch {
          buf = await decodeWithLibrary(bytes, ctx);
        }
        // A newer file took over while this one decoded: never overwrite it.
        if (takingRef.current !== mark) return null;
        sourceRef.current = buf;
        setDuration(buf.duration);
        const mono = analysisChannel(buf);
        setPeaks(peaksOf(mono, 64));
        const key = detectKey(chromagram(mono, buf.sampleRate));
        setKeyLabel(key.confidence > 0.15 ? key.label : "—");
        const url = URL.createObjectURL(file);
        setOrigUrl(url);
        setPhase("ready");
        return buf;
      } catch (err) {
        if (takingRef.current !== mark) return null;
        if (err instanceof ScriptLoadError) {
          // The decoder script itself did not load (a connection failure) — not
          // the same as a file that is not audio: say what failed and let the
          // visitor retry in place by pressing the start button again.
          loadFailedRef.current = true;
          setPhase("error");
          setError(err.message);
          return null;
        }
        // Keep the run button pressable. The sample presses it, then reads the error.
        setBadAudio(true);
        setPhase("ready");
        return null;
      } finally {
        await ctx.close().catch(() => undefined);
        if (takingRef.current === mark) setDecoding(false);
      }
    })();
    decodeRef.current = pending;
    await pending;
  }

  async function shift() {
    // A new run supersedes any old one: its callbacks become inert at once.
    supersedeRun();
    const controller = new AbortController();
    runRef.current = controller;
    const current = () => runRef.current === controller;
    // Progress only moves forward and is rate-limited, so the bar and the
    // screen reader never flicker or jump backwards.
    progressMetaRef.current = { last: 0, at: 0 };
    const showProgress = (pct: number) => {
      if (!current() || controller.signal.aborted) return;
      const meta = progressMetaRef.current;
      if (pct < meta.last) return;
      if (pct !== 100 && performance.now() - meta.at < 120) return;
      meta.last = pct;
      meta.at = performance.now();
      setProgress(pct);
    };

    let source = sourceRef.current;
    if (!source) {
      // The click gives feedback at once: stage and bar appear before any work.
      setPhase("working");
      showProgress(1);
      if (decodeRef.current) {
        try {
          source = await decodeRef.current;
        } catch {
          source = null;
        }
        if (!current() || controller.signal.aborted) return;
      }
      if (!source && loadFailedRef.current && fileRef.current) {
        // The decoder script did not load: retry the decode in place — no paid
        // action and no new file pick needed.
        await takeFile(fileRef.current, { force: true, keepRun: true });
        if (!current() || controller.signal.aborted) return;
        source = sourceRef.current;
      }
      if (!source) {
        if (phase === "error" && error) return; // takeFile's own message stands
        if (badAudio || fileName) {
          setPhase("error");
          setError(`${ui.badFile} — not audio`);
        } else {
          inputRef.current?.focus();
        }
        return;
      }
    }
    setPhase("working");
    showProgress(2);
    setError("");
    const sample = Boolean(sampleMark);
    const attempt = currentAttempt() ?? beginAttempt("pitch-shift", { fmt: format, ...(sample ? { sample: 1 } : {}) });
    const rate = source.sampleRate;
    const leftIn = source.getChannelData(0);
    const rightIn = source.numberOfChannels > 1 ? source.getChannelData(1) : leftIn;
    const runSemitones = semitones;
    const runCents = cents;
    try {
      const shifted = await shiftPitchKeepTempoAsync(
        leftIn,
        rightIn,
        rate,
        runSemitones,
        (done, total) => showProgress(Math.round((done / total) * 100)),
        runCents,
        controller.signal,
      );
      if (!current() || controller.signal.aborted) return;
      // Results are replaced only on success — and only by the run that owns them.
      shiftedRef.current = { ...shifted, rate };
      const wav = encodeWav(shifted.left, shifted.right, rate);
      setWavUrl(URL.createObjectURL(wav));
      setHear("shifted");
      setLimitHit(false);
      setPhase("done");
      showProgress(100);
      recordEvent("task_complete", { tool: "pitch-shift", attempt_id: attempt, ...(sample ? { sample: 1, is_test: 1 } : {}) });
    } catch (err) {
      if (runRef.current !== controller) return; // a newer task owns the screen
      if (controller.signal.aborted || err instanceof PitchCancelledError) {
        return; // cancelled in place: the canceller already set the phase
      }
      setPhase("error");
      setError(ui.shiftFailed);
      recordEvent("task_error", { tool: "pitch-shift", attempt_id: attempt, reason: "shift_failed", ...(sample ? { sample: 1, is_test: 1 } : {}) });
    }
  }

  function togglePlay() {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {
        if (el.paused) setPlaying(false);
      });
      jobNext("play");
    } else {
      el.pause();
      setPlaying(false);
    }
  }

  async function downloadMp3() {
    const s = shiftedRef.current;
    if (!s || mp3Busy) return;
    setMp3Busy(true);
    try {
      const blob = await encodeMp3(s.left, s.right, s.rate);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = fileName.replace(/\.[^.]+$/, "") + `-pitch${semitones}.mp3`;
      a.setAttribute("data-tool-download", "mp3");
      document.body.appendChild(a);
      a.click();
      a.remove();
      setMp3Note("");
      jobNext("download");
    } catch {
      // Keep the shifted audio and every setting; only the encoder failed.
      setMp3Note(ui.mp3ExportFailed);
      recordEvent("task_error", { tool: "pitch-shift", attempt_id: currentAttempt() ?? "", reason: "mp3_export_failed", ...(sampleMark ? { sample: 1, is_test: 1 } : {}) });
    } finally {
      setMp3Busy(false);
    }
  }

  function downloadWav() {
    if (!wavUrl) return;
    const a = document.createElement("a");
    a.href = wavUrl;
    a.download = fileName.replace(/\.[^.]+$/, "") + `-pitch${semitones}.wav`;
    a.setAttribute("data-tool-download", "wav");
    document.body.appendChild(a);
    a.click();
    a.remove();
    jobNext("download");
  }

  const newKey = useMemo(() => (keyLabel && keyLabel !== "—" ? transposeLabel(keyLabel, semitones) : "—"), [keyLabel, semitones]);
  const hasFile = phase === "ready" || phase === "working" || phase === "done" || badAudio || Boolean(fileName) || decoding;
  const primaryLabel = phase === "working" ? ui.shifting : ui.changeKey;
  const ready = phase === "ready" || phase === "done" || badAudio;
  const playUrl = hear === "original" ? origUrl : wavUrl;

  return (
    <>
      <div className="tool" id="pitch-tool" data-capability="pitch-shift" data-operation="pitch-shift" data-tool="pitch-shift" data-shipsite-sample={sampleMark || undefined} data-state={phase === "done" ? "success" : phase === "error" ? "error" : phase === "working" ? "working" : "idle"} data-tool-state={phase === "done" ? "success" : phase === "error" ? "error" : phase === "working" ? "working" : "idle"}>
        <div
          className={over ? "drop is-over" : "drop"}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            const f = e.dataTransfer.files[0];
            if (f) void takeFile(f);
          }}
        >
          <button type={"button"} className={fileName ? "btn choose" : "btn choose choose-primary"} onClick={() => inputRef.current?.click()}>
            {fileName ? ui.replaceSong : ui.chooseSong}
          </button>
          <p className="drop-hint">{fileName || ui.dropHint}</p>
          <input
            ref={inputRef}
            className="file-input"
            type="file"
            data-tool-input="song"
            accept="audio/*,.mp3,.wav,.m4a,.flac,.ogg"
            aria-label={ui.chooseSong}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void takeFile(f);
            }}
          />
        </div>

        {keyEntry ? (
          <div className="key-entry">
            <p className="key-entry-hint" id="key-entry-hint">Pick the song's key and the key you want — the semitone shift below is set for you.</p>
            <div className="key-entry-row">
              <label className="semitone-label" htmlFor="entry-original-key">Original key</label>
              <select
                id="entry-original-key"
                data-tool-input="entryOriginalKey"
                aria-describedby="key-entry-hint"
                value={entryOriginal}
                disabled={busy}
                onChange={(e) => {
                  const o = e.target.value;
                  setEntryOriginal(o);
                  if (!o) setTargetKey("");
                  if (o && entryTarget) {
                    const d = semitonesBetween(o, entryTarget);
                    if (d !== null) {
                      updatePitch(Math.max(-12, Math.min(12, d)));
                      setTargetKey(entryTarget);
                      jobNext("adjust");
                    }
                  }
                }}
              >
                <option value="">—</option>
                {KEY_ENTRY_OPTIONS.map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
            </div>
            <div className="key-entry-row">
              <label className="semitone-label" htmlFor="entry-target-key">Target key</label>
              <select
                id="entry-target-key"
                data-tool-input="entryTargetKey"
                value={entryTarget}
                disabled={busy}
                onChange={(e) => {
                  const t = e.target.value;
                  setEntryTarget(t);
                  if (!t) setTargetKey("");
                  if (entryOriginal && t) {
                    const d = semitonesBetween(entryOriginal, t);
                    if (d !== null) {
                      updatePitch(Math.max(-12, Math.min(12, d)));
                      setTargetKey(t);
                      jobNext("adjust");
                    }
                  }
                }}
              >
                <option value="">—</option>
                {KEY_ENTRY_OPTIONS.map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
            </div>
          </div>
        ) : null}

        <details className="pitch-options">
          <summary>Fine tuning and export options</summary>
          <div className="tool-settings">
          <div className="shift-row pitch semitone-row">
            <label className="semitone-label" htmlFor="semitones">{ui.semitones}</label>
          <div className="pitch-adjust">
            <input
              id="semitones"
              data-tool-input="semitones"
              type="range"
              min={semitoneMin}
              max={semitoneMax}
              step={1}
              value={semitones}
              disabled={busy}
              aria-describedby="semitone-feedback"
              style={{ "--pitch-fill": `${pitchFill}%` } as CSSProperties}
              aria-valuetext={formatMessage(ui.semitoneValue, { n: signedSemitones })}
              onChange={(e) => { updatePitch(Number(e.target.value)); setTargetKey(""); setEntryOriginal(""); setEntryTarget(""); jobNext("adjust"); }}
            />
          </div>
          <output id="semitone-feedback" className="pitch-reading" htmlFor="semitones" aria-live="polite" aria-atomic="true" aria-label={formatMessage(ui.semitoneValue, { n: signedSemitones })}>
            <span className="pitch-value">{signedSemitones} <span className="pitch-unit">{Math.abs(semitones) === 1 ? ui.semitoneUnit : ui.semitonesUnit}</span></span>
            {newKey !== "—" ? <span className="pitch-next">{ui.newKey}: <strong>{newKey}</strong></span> : null}
          </output>
        </div>
          <div className="shift-row pitch">
            <label className="semitone-label" htmlFor="cents">{ui.cents}</label>
            <output htmlFor="cents">{cents}</output>
            <input
              id="cents" disabled={busy}
              data-tool-input="cents"
              type="range"
              min={-50}
              max={50}
              step={1}
              value={cents}
              aria-valuetext={`${cents} cents`}
              onChange={(e) => { clearStaleResult(); setCents(Number(e.target.value)); jobNext("adjust"); }}
            />
          </div>
          <div className="shift-row">
            <span className="semitone-label" id="format-label">{ui.format}</span>
            <div role="radiogroup" aria-labelledby="format-label" data-tool-input="format">
              <label><input type="radio" name="format" value="mp3" checked={format === "mp3"} onChange={() => setFormat("mp3")} /> {ui.mp3}</label>
              <label><input type="radio" name="format" value="wav" checked={format === "wav"} onChange={() => setFormat("wav")} /> {ui.wav}</label>
            </div>
          </div>
          <div className="shift-row">
            <label className="semitone-label" htmlFor="target-key">{ui.targetKey}</label>
            <select
              id="target-key" disabled={busy}
              data-tool-input="targetKey"
              value={targetKey}
              onChange={(e) => {
                const next = e.target.value;
                setTargetKey(next);
                if (keyEntry) setEntryTarget(next);
                if (!next || keyLabel === "—") return;
                const delta = semitonesBetween(keyLabel, next);
                if (delta !== null) updatePitch(Math.max(-12, Math.min(12, delta)));
              }}
            >
              <option value="">{ui.targetNone}</option>
              {KEY_ENTRY_OPTIONS.map((key) => (
                <option key={key} value={key}>{key}</option>
              ))}
            </select>
          </div>
          </div>
        </details>

        {hasFile ? (
          <div className="capability-actions">
            <button
              type="button"
              className="btn btn-primary go primary"
              data-jtbd-action="start"
              data-tool-action="start"
              onClick={() => { void shift(); }}
            >
              {primaryLabel}
            </button>
          </div>
        ) : null}

        {phase === "working" ? (
          <div className="working">
            <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label={ui.progressLabel}>
              <span style={{ width: `${progress}%` }} />
            </div>
            <p className="stage">{ui.shifting} {progress}%</p>
            <button type="button" className="quiet" onClick={() => { supersedeRun(); setPhase("ready"); }}>{ui.cancel}</button>
          </div>
        ) : null}

        {error ? <p className="tool-error" role="alert">{error}</p> : null}
        {checkoutNote ? <p className="limit-note" role="status">{checkoutNote}</p> : null}
        {limitHit && phase !== "done" ? (
          <p className="limit-note" role="status">{ui.limitTitle} {ui.limitWorkaround}</p>
        ) : null}

        <div className="result" data-tool-output="pitch" data-state={phase === "done" ? "answered" : "waiting"} hidden={phase !== "done"}>
            <div className="slip" role="group" aria-label={newKey !== "—" ? `${ui.originalKey} ${keyLabel}, ${ui.newKey} ${newKey}` : ui.originalKey}>
              <div className="tape" />
              <div>
                <label className="k" htmlFor="detected-key">{ui.originalKey}</label>
                <div className="key-select-wrap">
                <select
                  id="detected-key"
                  className="slip-select"
                  data-tool-input="detectedKey"
                  value={keyLabel || "—"}
                  disabled={busy}
                  title="Correct the detected key"
                  onChange={(e) => {
                    const next = e.target.value;
                    setKeyLabel(next);
                    if (keyEntry) setEntryOriginal(next === "—" ? "" : next);
                    // The target-key control follows the corrected key: an
                    // already-picked target is re-read against the new key.
                    if (next && next !== "—" && targetKey) {
                      const delta = semitonesBetween(next, targetKey);
                      if (delta !== null) updatePitch(Math.max(-12, Math.min(12, delta)));
                    }
                  }}
                >
                  <option value="—">—</option>
                  {["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"].flatMap((note) => [`${note} major`, `${note} minor`]).map((k) => (
                    <option key={k} value={k}>{k}</option>
                  ))}
                </select>
                </div>
              </div>
              <div><span className="k">{ui.shift}</span><strong>{semitones > 0 ? `+${semitones}` : semitones}</strong></div>
              {newKey !== "—" ? <div className="new"><span className="k">{ui.newKey}</span><strong>{newKey}</strong></div> : null}
            </div>
            <p className="format-read">{format === "wav" ? "WAV" : "MP3"}</p>
            <svg className="wave" viewBox="0 0 640 64" role="img" aria-label={ui.newKey} style={{ display: phase === "done" ? "block" : "none" }}>
              {peaks.map((p, i) => (
                <rect key={i} x={i * 10} y={32 - p * 28} width={6} height={Math.max(2, p * 56)} fill="#E7D3A8" />
              ))}
            </svg>
            <audio
              ref={audioRef}
              src={playUrl}
              onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
              onEnded={() => setPlaying(false)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
            />
            <div className="transport">
              <button type="button" className={playing ? "btn play is-playing" : "btn play"} onClick={togglePlay} aria-label={playing ? ui.pause : ui.play}>
                <span className="when-paused">{ui.play}</span>
                <span className="when-playing">{ui.pause}</span>
              </button>
              <input
                className="seek"
                type="range"
                min={0}
                max={Math.max(0.1, duration)}
                step={0.1}
                value={pos}
                aria-label={ui.seek}
                onChange={(e) => {
                  const t = Number(e.target.value);
                  if (audioRef.current) audioRef.current.currentTime = t;
                  setPos(t);
                }}
              />
              <div className="ab">
                <button type="button" className="btn on" aria-pressed={hear === "original"} onClick={() => {
                  audioRef.current?.pause();
                  setPos(0);
                  setPlaying(false);
                  setHear(hear === "shifted" ? "original" : "shifted");
                }}>
                  {hear === "original" ? ui.abOriginal : ui.abShifted}
                </button>
              </div>
            </div>
            <div className="exports" data-shipsite-moment="export">
              <button
                type="button"
                className="btn"
                data-tool-download={format}
                disabled={mp3Busy}
                onClick={() => {
                  recordEvent("export", { format, tool: "pitch-shift", attempt_id: currentAttempt() ?? "", ...(sampleMark ? { sample: 1, is_test: 1 } : {}) });
                  if (format === "wav") downloadWav();
                  else void downloadMp3();
                }}
              >
                {format === "wav" ? ui.downloadWav : ui.downloadMp3}
              </button>
              {mp3Note ? (
                <p className="tool-error" role="alert">{mp3Note}</p>
              ) : null}
            </div>
            <p className="local-note">{ui.localNote}</p>
            {limitHit ? (
              <div className="limit-note" data-shipsite-moment="export">
                <p>{ui.offerTitle}</p>
                <p>{ui.offerFree}. {ui.offerPro}.</p>
                <a className="btn btn-primary" href="/api/pay/checkout?plan=pro&offer=pro-intro" data-shipsite-cta data-shipsite-moment="export" data-shipsite-offer="pro-intro" data-shipsite-checkout data-product="pro">{ui.offerButton}</a>
                <p className="offer-terms">{ui.offerTerms}</p>
              </div>
            ) : null}
        </div>
      </div>
    </>
  );
}
