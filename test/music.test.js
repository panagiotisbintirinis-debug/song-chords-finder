import { test } from "node:test";
import assert from "node:assert/strict";
import { transposeChord, transposeKey, guitarShape, arrange, isChord, uniqueChords } from "../src/music.js";

test("μεταφορά συγχορδιών με σωστή γραφή", () => {
  assert.equal(transposeChord("Am7", 2), "Bm7");
  assert.equal(transposeChord("C/E", 2), "D/F#");
  assert.equal(transposeChord("G", -2, true), "F");
  assert.equal(transposeChord("F#m7b5", -1), "Fm7b5");
  assert.equal(transposeChord("Bb", 1, true), "B");
  assert.equal(transposeChord("N.C.", 3), "N.C.");
});

test("μεταφορά τόνου και επιλογή υφέσεων", () => {
  assert.deepEqual(transposeKey("G", -2), { key: "F", flats: true });
  assert.deepEqual(transposeKey("Em", 2), { key: "F#m", flats: false });
  assert.deepEqual(transposeKey("A minor", -2), { key: "Gm", flats: true });
  assert.deepEqual(transposeKey(null, 3), { key: null, flats: false });
});

test("θέσεις κιθάρας από τη musictheoryjs", () => {
  assert.equal(guitarShape("C").text, "x32010");
  assert.equal(guitarShape("F").text, "133211");
  assert.equal(guitarShape("N.C."), null);
  assert.equal(guitarShape("Χωρίς"), null);
  assert.ok(isChord("F#m7"));
});

test("ολόκληρο τραγούδι σε άλλον τόνο", () => {
  const song = { key: "Am", sections: [{ name: "Κουπλέ", chords: ["Am", "F", "C", "G"], repeat: 2 }] };
  const a = arrange(song, 2);
  assert.equal(a.key, "Bm");
  assert.deepEqual(a.sections[0].chords, ["Bm", "G", "D", "A"]);
  assert.equal(a.shapes.G.text, "320003");
  assert.equal(a.detectedKey, "B minor");
  assert.deepEqual(uniqueChords([{ chords: ["C", "G", "C", "N.C."] }]), ["C", "G"]);
});
