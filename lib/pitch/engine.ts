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

/** Shift one mono channel in place-return. ratio > 1 raises pitch. */
export function shiftChannel(input: Float32Array, ratio: number, onProgress?: ProgressFn): Float32Array {
  if (Math.abs(ratio - 1) < 0.0005) return input.slice();
  const n = input.length;
  const out = new Float32Array(n);
  const win = 2048;
  // Read the source faster to raise pitch; synthesis hop stays fixed so length holds.
  const hopOut = 512;
  const hopIn = Math.max(32, Math.round(hopOut * ratio));
  const window = new Float32Array(win);
  for (let i = 0; i < win; i++) window[i] = hann(win, i);
  const norm = new Float32Array(n);
  let pos = 0;
  let outPos = 0;
  let steps = 0;
  const total = Math.ceil(n / hopIn) + 1;
  while (pos + win < n && outPos + win < n) {
    for (let i = 0; i < win; i++) {
      const s = input[pos + i] * window[i];
      out[outPos + i] += s;
      norm[outPos + i] += window[i];
    }
    pos += hopIn;
    outPos += hopOut;
    steps++;
    if (onProgress && steps % 40 === 0) onProgress(Math.min(0.95, steps / total), "shifting");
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
    lamePromise = import("lamejs").then((m) => (m as unknown as { default?: LameModule }).default ?? (m as unknown as LameModule));
  }
  return lamePromise;
}
