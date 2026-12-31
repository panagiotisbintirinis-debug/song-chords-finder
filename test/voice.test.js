import { test } from "node:test";
import assert from "node:assert/strict";
import { noteToMidi, midiToNote, rangeOf, sungNote, suggestTranspose } from "../public/voice-core.js";
import { arrange } from "../src/music.js";

test("νότες ↔ MIDI", () => {
  assert.equal(noteToMidi("A4"), 69);
  assert.equal(noteToMidi("Bb3"), 58);
  assert.equal(noteToMidi("C#2"), 37);
  assert.equal(noteToMidi("H4"), null);
  assert.equal(midiToNote(61), "C#4");
  assert.deepEqual(rangeOf(["E4", "G3", "B4", "x"]), { low: "G3", high: "B4" });
  assert.equal(sungNote([57, 57.4, 56.8, 80, 57.1]), 57); // ένα σκαλοπάτι στο 80 δεν μετράει
});

test("πρόταση τόνου για τη φωνή", () => {
  // Τραγούδι E3–A4 (ψηλό), φωνή B2–E4 (βαρύτονος): κατεβαίνει ώστε να χωρά.
  const s = suggestTranspose({ low: "E3", high: "A4" }, { low: "A2", high: "E4" });
  assert.equal(s.fits, true);
  assert.ok(s.semitones <= -3 || s.semitones >= 6, `μεταφορά ${s.semitones}`);
  // Ήδη ταιριάζει: καμία μεταφορά.
  assert.deepEqual(suggestTranspose({ low: "C3", high: "C4" }, { low: "A2", high: "F4" }), { semitones: 0, fits: true, outside: 0 });
  // Γυναικεία φωνή σε αντρικό τραγούδι: η οκτάβα δεν αλλάζει τις συγχορδίες.
  assert.equal(suggestTranspose({ low: "A2", high: "D4" }, { low: "A3", high: "D5" }).semitones, 0);
  assert.equal(suggestTranspose({ low: null, high: "C4" }, { low: "A2", high: "E4" }), null);
});

test("το τραγούδι δείχνει τόνο για τη φωνή μου", () => {
  const song = { key: "A", vocal_range: { low: "E3", high: "A4" }, sections: [{ name: "Κ", chords: ["A", "D", "E"], repeat: 1 }] };
  const a = arrange(song, 0, "guitar", { low: "A2", high: "E4" });
  assert.equal(a.voice.fits, true);
  assert.equal(typeof a.voice.key, "string");
  assert.equal(arrange(song, 0, "guitar", null).voice, null);
});
