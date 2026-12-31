import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSheet, applyPlacements, transposeLines, sheetText, toChordPro, matchLine, cleanLines, hasChords } from "../public/lyrics-core.js";

test("σκέτοι στίχοι: γραμμές χωρίς συγχορδίες", () => {
  const l = parseSheet("Πρώτη γραμμή εδώ\n\nΔεύτερη γραμμή");
  assert.deepEqual(l.map((x) => x.text), ["Πρώτη γραμμή εδώ", "", "Δεύτερη γραμμή"]);
  assert.equal(hasChords(l), false);
});

test("συγχορδίες πάνω από τους στίχους, όπως στις σελίδες συγχορδιών", () => {
  const l = parseSheet("Am           F\nΚάποια λόγια για σένα\nC  G\nκι άλλα λόγια");
  assert.deepEqual(l[0], { text: "Κάποια λόγια για σένα", chords: [{ at: 0, chord: "Am" }, { at: 2, chord: "F" }] });
  assert.deepEqual(l[1].chords, [{ at: 0, chord: "C" }, { at: 1, chord: "G" }]);
});

test("ChordPro και γραμμή μόνο με συγχορδίες", () => {
  const l = parseSheet("[Em]Λέξεις [C]πολλές [G/B]εδώ\nEm  C  D");
  assert.deepEqual(l[0].chords, [{ at: 0, chord: "Em" }, { at: 1, chord: "C" }, { at: 2, chord: "G/B" }]);
  assert.equal(l[1].only, true);
  assert.deepEqual(l[1].chords.map((c) => c.chord), ["Em", "C", "D"]);
  assert.equal(toChordPro(l), "[Em]Λέξεις [C]πολλές [G/B]εδώ\n[Em] [C] [D]");
});

test("θέσεις από το Claude, μεταφορά και κείμενο για εξαγωγή", () => {
  const lines = parseSheet("ένα δύο τρία\nτέσσερα πέντε");
  const placed = applyPlacements(lines, [{ line: 0, word: 0, chord: "C" }, { line: 0, word: 2, chord: "Am7" }, { line: 1, word: 9, chord: "F" }, { line: 5, word: 0, chord: "G" }]);
  assert.deepEqual(placed[0].chords, [{ at: 0, chord: "C" }, { at: 2, chord: "Am7" }]);
  assert.deepEqual(placed[1].chords, []); // λέξη που δεν υπάρχει: αγνοείται
  assert.deepEqual(transposeLines(placed, 2)[0].chords.map((c) => c.chord), ["D", "Bm7"]);
  assert.equal(sheetText(placed), "C       Am7\nένα δύο τρία\nτέσσερα πέντε");
});

test("ακολουθεί τη γραμμή από τις λέξεις που ακούστηκαν", () => {
  const lines = parseSheet("Σαν τον ήλιο που ανατέλλει\nκαι τη θάλασσα που λάμπει\nστο βουνό ψηλά");
  assert.equal(matchLine(lines, "τη θάλασσα που λάμπει", 0), 1);
  assert.equal(matchLine(lines, "στο βουνό", 1), 2);
  assert.equal(matchLine(lines, "τίποτα σχετικό", 0), -1);
});

test("καθάρισμα δεδομένων από έξω", () => {
  assert.equal(cleanLines("x"), null);
  assert.deepEqual(cleanLines([{ text: "α β", chords: [{ at: 5, chord: "C" }, { at: 1, chord: " G " }, { at: 0, chord: 3 }] }]), [{ text: "α β", chords: [{ at: 1, chord: "G" }] }]);
});
