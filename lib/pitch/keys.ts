export const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;

export function noteName(midi: number): string {
  const n = ((Math.round(midi) % 12) + 12) % 12;
  return NOTE_NAMES[n];
}

/** Krumhansl-Schmuckler key profile against a chromagram. Returns a label like "A minor". */
export function detectKey(chroma: number[]): { label: string; confidence: number } {
  const major = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const minor = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  const v = chroma.slice(0, 12);
  const mean = v.reduce((a, b) => a + b, 0) / 12;
  const vc = v.map((x) => x - mean);
  let best = { score: -Infinity, tonic: 0, mode: "major" as "major" | "minor" };
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const [profile, mode] of [[major, "major"], [minor, "minor"]] as const) {
      const rotated = profile.map((_, i) => profile[(i - tonic + 12) % 12]);
      const pm = rotated.reduce((a, b) => a + b, 0) / 12;
      let num = 0;
      let da = 0;
      let db = 0;
      for (let i = 0; i < 12; i++) {
        const d = rotated[i] - pm;
        num += vc[i] * d;
        da += vc[i] * vc[i];
        db += d * d;
      }
      const score = num / Math.sqrt(da * db + 1e-9);
      if (score > best.score) best = { score, tonic, mode };
    }
  }
  const label = `${NOTE_NAMES[best.tonic]} ${best.mode}`;
  return { label, confidence: Math.max(0, best.score) };
}

export function transposeLabel(label: string, semitones: number): string {
  const parts = label.split(" ");
  const idx = NOTE_NAMES.indexOf(parts[0] as (typeof NOTE_NAMES)[number]);
  if (idx < 0) return label;
  const next = NOTE_NAMES[(idx + semitones + 1200) % 12];
  return `${next} ${parts.slice(1).join(" ")}`.trim();
}

const PITCH_CLASS: Record<string, number> = {
  C: 0, "C#": 1, DB: 1, D: 2, "D#": 3, EB: 3, E: 4, F: 5, "F#": 6, GB: 6, G: 7, "G#": 8, AB: 8, A: 9, "A#": 10, BB: 10, B: 11,
};

/** Semitone delta from one key label to a target key label, or null when either is unknown. */
export function semitonesBetween(from: string, to: string): number | null {
  const a = PITCH_CLASS[(from.split(" ")[0] ?? "").toUpperCase()];
  const b = PITCH_CLASS[(to.split(" ")[0] ?? "").toUpperCase()];
  if (a === undefined || b === undefined) return null;
  let delta = b - a;
  if (delta > 6) delta -= 12;
  if (delta < -6) delta += 12;
  return delta;
}

/** Rough chromagram from a mono buffer (energy per pitch class). */
export function chromagram(mono: Float32Array, sampleRate: number): number[] {
  const chroma = new Array(12).fill(0);
  const n = Math.min(mono.length, sampleRate * 30);
  const frame = 4096;
  const hop = 2048;
  for (let start = 0; start + frame < n; start += hop) {
    let peak = 0;
    let peakBin = 1;
    for (let bin = 2; bin < 80; bin++) {
      let re = 0;
      let im = 0;
      const w = (2 * Math.PI * bin) / frame;
      for (let i = 0; i < frame; i += 4) {
        const s = mono[start + i];
        re += s * Math.cos(w * i);
        im -= s * Math.sin(w * i);
      }
      const mag = re * re + im * im;
      if (mag > peak) {
        peak = mag;
        peakBin = bin;
      }
    }
    const freq = (peakBin * sampleRate) / frame;
    if (freq < 60 || freq > 2000 || peak < 1) continue;
    const midi = 69 + 12 * Math.log2(freq / 440);
    const pc = ((Math.round(midi) % 12) + 12) % 12;
    chroma[pc] += Math.sqrt(peak);
  }
  return chroma;
}
