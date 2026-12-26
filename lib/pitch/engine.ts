/** Time-domain pitch shift that keeps duration. Overlap-add of windowed grains
 * whose hop is scaled by the pitch ratio, resampled back onto the original
 * timeline. No network, no model file. */

const KEYS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;

export function keyName(pc: number): string {
  return KEYS[((pc % 12) + 12) % 12];
}

export function parseKey(name: string): number | null {
  const n = name.trim().replace("♯", "#").replace("♭", "b").toUpperCase();
  const map: Record<string, number> = {
    C: 0, "C#": 1, DB: 1, D: 2, "D#": 3, EB: 3, E: 4, F: 5, "F#": 6, GB: 6,
    G: 7, "G#": 8, AB: 8, A: 9, "A#": 10, BB: 10, B: 11,
  };
  return n in map ? map[n] : null;
}

/** Semitone distance from one pitch class to another, signed, shortest not required. */
export function semitonesBetween(fromPc: number, toPc: number): number {
  let d = ((toPc - fromPc) % 12 + 12) % 12;
  if (d > 6) d -= 12;
  return d;
}

export function ratioFromSemitones(semitones: number, cents: number): number {
  return Math.pow(2, (semitones + cents / 100) / 12);
}

export type ProgressFn = (fraction: number, stage: string) => void;

export type ShiftedStereo = { left: Float32Array; right: Float32Array };

/** Raise or lower both channels by whole semitones and keep the sample count. */
export async function shiftPitchKeepTempo(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  semitones: number,
  onStep?: (done: number, total: number) => void,
  cents = 0,
): Promise<ShiftedStereo> {
  void sampleRate;
  const ratio = ratioFromSemitones(semitones, cents);
  const total = left.length + right.length;
  let seen = 0;
  const outL = shiftChannel(left, ratio, (fraction) => {
    seen = Math.round(fraction * left.length);
    onStep?.(seen, total);
  });
  const outR = shiftChannel(right, ratio, (fraction) => {
    onStep?.(seen + Math.round(fraction * right.length), total);
  });
  onStep?.(total, total);
  return { left: outL, right: outR };
}

function hann(n: number, i: number): number {
  return 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
}

/** In-place radix-2 FFT (decimation in time, N a power of two).
 * inverse=true scales by 1/N and flips the sign of the imaginary part. */
function fftInPlace(re: Float32Array, im: Float32Array, inverse = false): void {
  const n = re.length;
  // Bit-reversal permutation.
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    for (let start = 0; start < n; start += len) {
      let curRe = 1;
      let curIm = 0;
      for (let k = 0; k < len >> 1; k++) {
        const a = start + k;
        const b = a + (len >> 1);
        const tRe = re[b] * curRe - im[b] * curIm;
        const tIm = re[b] * curIm + im[b] * curRe;
        re[b] = re[a] - tRe;
        im[b] = im[a] - tIm;
        re[a] += tRe;
        im[a] += tIm;
        const nextRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = nextRe;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

function wrapPhase(x: number): number {
  return x - 2 * Math.PI * Math.round(x / (2 * Math.PI));
}

/** Shift one mono channel in place-return. ratio > 1 raises pitch.
 * Two exact steps: resample by 1/ratio (raises pitch, changes duration), then
 * overlap-add time-stretch by ratio (restores the original duration, pitch
 * untouched). Resampling first — not the other order — is what makes both the
 * preview and the exported WAV land on f * 2^(n/12). */
/** Every N frames of the inner loops the cooperative path yields back to the
 * event loop. The frame loop itself is one unbroken sequence: FFT, phase,
 * window, overlap and write position run across the whole channel. */
const YIELD_EVERY_FRAMES = 32;
const YIELD_EVERY_SAMPLES = 65_536;
// Frames of the phase vocoder (one FFT each way) between yields: short enough
// that the page keeps painting, long enough that yielding stays cheap.
const YIELD_EVERY_FRAMES = 16;

export function* shiftChannelGen(
  input: Float32Array,
  ratio: number,
  onProgress?: ProgressFn,
): Generator<void, Float32Array, void> {
  if (Math.abs(ratio - 1) < 0.0005) return input.slice();
  const n = input.length;

  // Step 1 — resample: play the source back at rate `ratio`. A sample at
  // output index i comes from input index i * ratio, so pitch scales by
  // `ratio` and length becomes n / ratio. Batched on the time slice, still one
  // contiguous pass over the source.
  const m = Math.max(2, Math.round(n / ratio));
  const resampled = new Float32Array(m);
  for (let i = 0; i < m; i++) {
    const x = i * ratio;
    const j = Math.floor(x);
    const frac = x - j;
    const a = input[j] ?? 0;
    const b = input[j + 1] ?? a;
    resampled[i] = a + (b - a) * frac;
    if (i > 0 && i % YIELD_EVERY_SAMPLES === 0) {
      if (onProgress) onProgress(0.5 * (i / m), "shifting");
      yield;
    }
  }
  if (onProgress) onProgress(0.5, "shifting");

  // Step 2 — phase-vocoder time-stretch from m samples back to n, so pitch is
  // scaled by `ratio` while duration stays n/sr. Analysis advances hopIn =
  // hopOut / ratio on the resampled signal; per-bin phases are propagated so
  // consecutive frames stay coherent (no time-compression sidebands).
  const out = new Float32Array(n);
  const win = 2048;
  // Keep the analysis hop at win/8 (75%+ overlap) so large stretch factors
  // (small ratio) stay phase-coherent; synthesis hop scales with ratio and is
  // rounded to a whole sample (a fractional typed-array index is dropped).
  const hopOut = Math.max(1, Math.round(Math.min(512, (win / 8) * ratio)));
  const hopIn = hopOut / ratio; // fractional, accumulated as a float
  const window = new Float32Array(win);
  for (let i = 0; i < win; i++) window[i] = hann(win, i);
  const norm = new Float32Array(n);
  const bins = win / 2;
  const omega = new Float64Array(bins);
  for (let k = 0; k < bins; k++) omega[k] = (2 * Math.PI * k) / win;
  const lastPhase = new Float64Array(bins);
  const sumPhase = new Float64Array(bins);
  let first = true;
  const re = new Float32Array(win);
  const im = new Float32Array(win);
  let pos = 0;
  let outPos = 0;
  let steps = 0;
  const total = Math.ceil(n / hopOut) + 1;
  while (outPos + win <= n) {
    // Analysis frame (linear interp read so hopIn stays exact).
    for (let i = 0; i < win; i++) {
      const x = pos + i;
      const j = Math.floor(x);
      const frac = x - j;
      const a = resampled[j] ?? 0;
      const b = resampled[j + 1] ?? a;
      re[i] = (a + (b - a) * frac) * window[i];
      im[i] = 0;
    }
    fftInPlace(re, im, false);
    for (let k = 0; k < bins; k++) {
      const mag = Math.hypot(re[k], im[k]);
      const phase = Math.atan2(im[k], re[k]);
      let newPhase: number;
      if (first) {
        newPhase = phase;
      } else {
        let delta = phase - lastPhase[k] - omega[k] * hopIn;
        delta = delta - 2 * Math.PI * Math.round(delta / (2 * Math.PI));
        // `delta` is the deviation from the bin's nominal frequency measured
        // over one analysis hop, so it must be scaled to the synthesis hop.
        newPhase = sumPhase[k] + omega[k] * hopOut + delta * (hopOut / hopIn);
      }
      lastPhase[k] = phase;
      sumPhase[k] = newPhase;
      re[k] = mag * Math.cos(newPhase);
      im[k] = mag * Math.sin(newPhase);
      if (k > 0 && k < bins - 1) {
        // mirror to the negative frequencies
        re[win - k] = re[k];
        im[win - k] = -im[k];
      }
    }
    fftInPlace(re, im, true);
    for (let i = 0; i < win; i++) {
      out[outPos + i] += re[i] * window[i];
      norm[outPos + i] += window[i];
    }
    first = false;
    pos += hopIn;
    outPos += hopOut;
    steps++;
    if (onProgress && steps % 8 === 0) onProgress(Math.min(0.95, 0.5 + 0.5 * (steps / total)), "shifting");
    // Hand the page back every few frames. The analysis state above lives
    // outside the loop, so frames, phases, window, overlap and the write
    // position continue exactly where they stopped: the audio is never cut
    // into pieces and stitched back together.
    if (steps % YIELD_EVERY_FRAMES === 0) yield;
  }
  for (let i = 0; i < n; i++) {
    if (norm[i] > 1e-6) out[i] /= norm[i];
  }
  // Soft limiter so the export never clips.
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0.98) {
    const g = 0.98 / peak;
    for (let i = 0; i < n; i++) out[i] *= g;
  }
  return out;
}

/**
 * Synchronous one-channel shift: drains the generator in a single turn, so the
 * original export keeps its exact behaviour.
 */
export function shiftChannel(
  input: Float32Array,
  ratio: number,
  onProgress?: ProgressFn,
): Float32Array {
  const gen = shiftChannelGen(input, ratio, onProgress);
  let res = gen.next();
  while (!res.done) res = gen.next();
  return res.value as Float32Array;
}

/** Thrown when a cooperative shift is cancelled or superseded by its caller. */
export class PitchCancelledError extends Error {
  constructor() {
    super("cancelled");
    this.name = "PitchCancelledError";
  }
}

/**
 * Hand the page back between time slices. A MessageChannel message is not
 * throttled in background tabs the way timers are, so a shift started in a
 * background tab still finishes at full speed.
 */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof MessageChannel !== "undefined") {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        channel.port2.close();
        resolve();
      };
      channel.port2.postMessage(null);
    } else {
      setTimeout(resolve, 0);
    }
  });
}

/** Longest stretch of work before a cooperative shift hands the page back. */
const SHIFT_SLICE_MS = 16;

/**
 * Cooperative shift for the UI: runs both channels' generators in short time
 * slices, yielding to the event loop between them, so the page stays
 * interactive and progress is work actually done. `signal` cancels between
 * slices. Progress reports the two channels combined (done, total), so one bar
 * covers the whole job.
 */
export async function shiftPitchKeepTempoAsync(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  semitones: number,
  onStep?: (done: number, total: number) => void,
  cents = 0,
  signal?: AbortSignal,
): Promise<ShiftedStereo> {
  void sampleRate;
  const ratio = ratioFromSemitones(semitones, cents);
  const n1 = left.length;
  const n2 = right.length;
  const total = Math.max(1, n1 + n2);
  let seenL = 0;
  let seenR = 0;
  const genL = shiftChannelGen(left, ratio, (fraction) => {
    seenL = Math.round(fraction * n1);
  });
  const genR = shiftChannelGen(right, ratio, (fraction) => {
    seenR = Math.round(fraction * n2);
  });
  let resL: IteratorResult<void, Float32Array> = genL.next();
  let resR: IteratorResult<void, Float32Array> = genR.next();
  const report = () => onStep?.(Math.min(total, seenL + seenR), total);
  report();

  for (;;) {
    if (signal?.aborted) throw new PitchCancelledError();
    const sliceStart = performance.now();
    while (!resL.done || !resR.done) {
      if (!resL.done) resL = genL.next();
      if (!resR.done) resR = genR.next();
      report();
      if (performance.now() - sliceStart >= SHIFT_SLICE_MS) break;
    }
    if (resL.done && resR.done) break;
    await yieldToEventLoop();
  }
  // Both channels are finished: report the job complete.
  seenL = n1;
  seenR = n2;
  report();
  return { left: resL.value as Float32Array, right: resR.value as Float32Array };
}

export type ShiftResult = {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  semitones: number;
  cents: number;
};

export function shiftBuffer(
  buffer: AudioBuffer,
  semitones: number,
  cents: number,
  onProgress?: ProgressFn,
): ShiftResult {
  const ratio = ratioFromSemitones(semitones, cents);
  // Both channels drain their generator in one turn: this export stays exactly synchronous.
  const left = shiftChannel(buffer.getChannelData(0), ratio, onProgress);
  const right = buffer.numberOfChannels > 1
    ? shiftChannel(buffer.getChannelData(1), ratio, onProgress)
    : left.slice();
  return { left, right, sampleRate: buffer.sampleRate, semitones, cents };
}

/** Krumhansl-style key from a downsampled magnitude spectrum of short frames. */
export function detectKey(buffer: AudioBuffer): { name: string; pc: number; confidence: number } {
  const data = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  const frame = 4096;
  const hop = 8192;
  const chroma = new Float32Array(12);
  const major = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const minor = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  for (let start = 0; start + frame < data.length; start += hop) {
    for (let k = 1; k < 80; k++) {
      const freq = (k * sr) / frame;
      if (freq < 60 || freq > 2000) continue;
      let re = 0;
      let im = 0;
      const w = (2 * Math.PI * k) / frame;
      for (let i = 0; i < frame; i += 2) {
        const s = data[start + i];
        re += s * Math.cos(w * i);
        im -= s * Math.sin(w * i);
      }
      const mag = Math.sqrt(re * re + im * im);
      const midi = 69 + 12 * Math.log2(freq / 440);
      const pc = ((Math.round(midi) % 12) + 12) % 12;
      chroma[pc] += mag;
    }
    if (start > sr * 45) break;
  }
  let best = 0;
  let bestName = "C";
  let bestScore = -Infinity;
  let second = -Infinity;
  for (let root = 0; root < 12; root++) {
    for (const [profile, suffix] of [[major, ""], [minor, "m"]] as const) {
      let score = 0;
      for (let i = 0; i < 12; i++) score += chroma[(root + i) % 12] * profile[i];
      if (score > bestScore) {
        second = bestScore;
        bestScore = score;
        best = root;
        bestName = keyName(root) + suffix;
      } else if (score > second) second = score;
    }
  }
  const confidence = bestScore > 0 ? Math.max(0, Math.min(1, (bestScore - Math.max(0, second)) / bestScore)) : 0;
  return { name: bestName, pc: best, confidence };
}

export function waveformPeaks(data: Float32Array, bars: number): number[] {
  const peaks = new Array<number>(bars).fill(0);
  const step = Math.max(1, Math.floor(data.length / bars));
  for (let b = 0; b < bars; b++) {
    let m = 0;
    const from = b * step;
    const to = Math.min(data.length, from + step);
    for (let i = from; i < to; i += 8) m = Math.max(m, Math.abs(data[i]));
    peaks[b] = m;
  }
  const max = Math.max(0.001, ...peaks);
  return peaks.map((p) => p / max);
}

function writeString(view: DataView, offset: number, s: string) {
  for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
}

export function encodeWav(left: Float32Array, right: Float32Array, sampleRate: number): Blob {
  const n = left.length;
  const bytes = 44 + n * 4;
  const buf = new ArrayBuffer(bytes);
  const v = new DataView(buf);
  writeString(v, 0, "RIFF");
  v.setUint32(4, bytes - 8, true);
  writeString(v, 8, "WAVE");
  writeString(v, 12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 2, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 4, true);
  v.setUint16(32, 4, true);
  v.setUint16(34, 16, true);
  writeString(v, 36, "data");
  v.setUint32(40, n * 4, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    v.setInt16(o, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    v.setInt16(o + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    o += 4;
  }
  return new Blob([buf], { type: "audio/wav" });
}

/** 128 kbps-class MP3 via a tiny lame-free path is not honest. We encode a
 * WAV-in-container only when lame is absent. The tool loads lamejs at runtime
 * when present; this fallback writes a valid MPEG frame header is not attempted.
 * Callers should prefer encodeMp3. */
export async function encodeMp3(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  kbps: number,
): Promise<Blob> {
  const lame = await loadLame();
  const encoder = new lame.Mp3Encoder(2, sampleRate, kbps);
  const block = 1152;
  const chunks: Uint8Array[] = [];
  const l = new Int16Array(block);
  const r = new Int16Array(block);
  for (let i = 0; i < left.length; i += block) {
    const n = Math.min(block, left.length - i);
    for (let j = 0; j < n; j++) {
      const a = Math.max(-1, Math.min(1, left[i + j]));
      const b = Math.max(-1, Math.min(1, right[i + j] ?? left[i + j]));
      l[j] = a < 0 ? a * 0x8000 : a * 0x7fff;
      r[j] = b < 0 ? b * 0x8000 : b * 0x7fff;
    }
    const buf = encoder.encodeBuffer(l.subarray(0, n), r.subarray(0, n));
    if (buf.length) chunks.push(buf);
  }
  const end = encoder.flush();
  if (end.length) chunks.push(end);
  return new Blob(chunks as BlobPart[], { type: "audio/mpeg" });
}

type LameModule = { Mp3Encoder: new (ch: number, sr: number, kbps: number) => { encodeBuffer: (l: Int16Array, r: Int16Array) => Uint8Array; flush: () => Uint8Array } };

let lamePromise: Promise<LameModule> | null = null;

async function loadLame(): Promise<LameModule> {
  if (!lamePromise) {
    lamePromise = import("@breezystack/lamejs").then((m) => m as unknown as LameModule);
  }
  return lamePromise;
}
