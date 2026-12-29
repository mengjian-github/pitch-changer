"use client";

import { useState } from "react";
import { semitonesBetween } from "@/lib/pitch/keys";

const KEYS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"].flatMap(
  (n) => [`${n} major`, `${n} minor`],
);

export function KeyShiftExample() {
  const [from, setFrom] = useState("G major");
  const [to, setTo] = useState("F major");
  const shift = semitonesBetween(from, to);
  const equiv = shift !== null ? ((shift % 12) + 12) % 12 : null;

  return (
    <div className="key-example" role="group" aria-label="Worked example: pick two keys and read the semitone shift">
      <div className="key-example-row">
        <label htmlFor="example-from-key">Original key</label>
        <select
          id="example-from-key"
          className="slip-select"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        >
          {KEYS.map((k) => (
            <option key={k} value={k}>{k}</option>
          ))}
        </select>
      </div>
      <div className="key-example-row">
        <label htmlFor="example-to-key">Target key</label>
        <select
          id="example-to-key"
          className="slip-select"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        >
          {KEYS.map((k) => (
            <option key={k} value={k}>{k}</option>
          ))}
        </select>
      </div>
      <p className="key-example-result" aria-live="polite">
        {shift === null
          ? "Pick both keys to read the shift."
          : shift === 0
            ? "Same key: 0 semitones — no shift needed."
            : `${shift > 0 ? "+" : "−"}${Math.abs(shift)} semitones${equiv !== null && equiv !== 0 ? ` (equivalently +${equiv})` : ""}`}
      </p>
    </div>
  );
}
