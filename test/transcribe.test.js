import { test } from "node:test";
import assert from "node:assert/strict";
import * as lib from "musictheoryjs";
import { transcribeRecording, chordSheet, cleanChords, renderPlayback, ANALYSIS_RATE } from "../public/transcribe-core.js";

const SR = ANALYSIS_RATE, BPM = 100, BEAT = 60 / BPM;

function guitarLine(notes) {
  const x = new Float32Array(Math.round((notes.length + 1) * BEAT * SR));
  notes.forEach((n, k) => {
    const f = lib.note(n).frequency, s = Math.round(k * BEAT * SR), e = Math.round((k + 0.9) * BEAT * SR);
    for (let i = s; i < e; i++) { const t = (i - s) / SR; x[i] += 0.5 * (Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(4 * Math.PI * f * t)) * Math.exp(-2 * t); }
  });
  return x;
}

test("μελωδία κιθάρας γίνεται νότες και ταμπλατούρα", () => {
  const notes = ["E4", "G4", "A4", "B4", "D5", "B4", "A4", "G4"];
  const r = transcribeRecording(lib, guitarLine(notes), SR);
  assert.deepEqual(r.melody.map((n) => n.note), notes);
  assert.deepEqual(r.melody.map((n) => n.start), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.match(r.tab, /^e\|/);
  assert.ok(r.bpm > 0);
});

test("συγχορδίες: ενώνονται, οι σύντομες απορροφώνται, φύλλο σε μέτρα", () => {
  const seg = (symbol, start, end) => ({ symbol, chord: symbol === "N" ? null : {}, start, end });
  const c = cleanChords([seg("N", 0, 0.3), seg("C", 0.3, 1.2), seg("C", 1.2, 2.4), seg("Am7/G", 2.4, 2.6), seg("G", 2.6, 4.8)], BPM);
  assert.deepEqual(c.map((x) => x.symbol), ["C", "G"]);
  assert.equal(chordSheet([{ symbol: "C", beat: 0, beats: 4 }, { symbol: "G", beat: 4, beats: 2 }, { symbol: "D", beat: 6, beats: 2 }]), "| C . . . | G . D . |");
});

test("αναπαραγωγή αυτού που γράφτηκε", () => {
  const audio = renderPlayback(lib, { bpm: 120, melody: [{ note: "A4", start: 0, duration: 1 }], chords: [{ symbol: "Am", beat: 0, beats: 2 }] }, 8000);
  assert.ok(audio.length >= 8000 * 0.9); // ~1 δευτερόλεπτο στα 120 BPM
});
