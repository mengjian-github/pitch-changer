import { ScriptLoadError } from "./load-error";

/** Encode interleaved stereo Float32 (−1..1) as 16-bit WAV. */
export function encodeWav(left: Float32Array, right: Float32Array, sampleRate: number): Blob {
  const n = left.length;
  const buffer = new ArrayBuffer(44 + n * 4);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + n * 4, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, n * 4, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(o, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    view.setInt16(o + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    o += 4;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

type LameEncoder = {
  encodeBuffer: (l: Int16Array, r: Int16Array) => ArrayLike<number>;
  flush: () => ArrayLike<number>;
};

function copyBytes(part: ArrayLike<number>): ArrayBuffer {
  const copy = new Uint8Array(part.length);
  for (let i = 0; i < part.length; i++) copy[i] = part[i] & 0xff;
  return copy.buffer;
}

export async function encodeMp3(left: Float32Array, right: Float32Array, sampleRate: number, kbps = 192): Promise<Blob> {
  let loaded: unknown;
  try {
    loaded = await import("@breezystack/lamejs");
  } catch {
    // The encoder script itself did not load: a connection problem, not an export failure.
    throw new ScriptLoadError("the MP3 encoder");
  }
  const Mp3Encoder = (loaded as unknown as { Mp3Encoder: new (c: number, r: number, k: number) => LameEncoder }).Mp3Encoder;
  const encoder = new Mp3Encoder(2, sampleRate, kbps);
  const block = 1152;
  const chunks: BlobPart[] = [];
  const l16 = new Int16Array(block);
  const r16 = new Int16Array(block);
  for (let i = 0; i < left.length; i += block) {
    const len = Math.min(block, left.length - i);
    for (let j = 0; j < len; j++) {
      const ls = Math.max(-1, Math.min(1, left[i + j]));
      const rs = Math.max(-1, Math.min(1, right[i + j] ?? left[i + j]));
      l16[j] = ls < 0 ? ls * 0x8000 : ls * 0x7fff;
      r16[j] = rs < 0 ? rs * 0x8000 : rs * 0x7fff;
    }
    if (len < block) {
      l16.fill(0, len);
      r16.fill(0, len);
    }
    const out = encoder.encodeBuffer(l16.subarray(0, len), r16.subarray(0, len));
    if (out && out.length) chunks.push(copyBytes(out));
  }
  const tail = encoder.flush();
  if (tail && tail.length) chunks.push(copyBytes(tail));
  return new Blob(chunks, { type: "audio/mpeg" });
}
