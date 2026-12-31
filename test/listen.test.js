import { test } from "node:test";
import assert from "node:assert/strict";
import { hearChord, Follower, flatten, chordTemplate } from "../public/listen-core.js";
import { Chord } from "musictheoryjs";

const SR = 22050;
function play(symbol, n = 8192) {
  const freqs = Chord.from(symbol).tones.map((t) => 440 * 2 ** ((t.midi - 69) / 12));
  return Float32Array.from({ length: n }, (_, i) => freqs.reduce((a, f) => a + Math.sin((2 * Math.PI * f * i) / SR), 0) / (freqs.length * 2));
}

test("αναγνωρίζει τη συγχορδία που παίζει, ανάμεσα σε αυτές του τραγουδιού", () => {
  const cands = ["C", "G", "Am", "F"];
  for (const c of cands) assert.equal(hearChord(play(c), SR, cands).chord, c);
  assert.equal(hearChord(new Float32Array(8192), SR, cands), null); // σιωπή
  assert.equal(chordTemplate("δεν-είναι"), null);
});

test("ακολουθεί το τραγούδι και αγνοεί μεμονωμένα λάθη", () => {
  const sections = [{ name: "Κουπλέ", chords: ["C", "G", "Am", "F"], repeat: 2 }, { name: "Ρεφρέν", chords: ["F", "C"], repeat: 1 }];
  assert.equal(flatten(sections).length, 10);
  const f = new Follower(sections);
  assert.equal(f.hear("C").chord, "C");
  assert.equal(f.hear("G").index, 0); // ένα παράθυρο δεν αρκεί
  assert.equal(f.hear("G").index, 1); // δεύτερο: προχωρά
  f.hear("Am"); f.hear("Am"); f.hear("F"); f.hear("F");
  f.hear("C"); const p = f.hear("C");
  assert.deepEqual([p.section, p.index, p.pass], [0, 0, 1]); // δεύτερο πέρασμα του κουπλέ
});
