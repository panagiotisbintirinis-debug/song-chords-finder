import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Memory, songKey } from "../src/memory.js";

const tmpFile = () => join(mkdtempSync(join(tmpdir(), "songs-")), "memory.json");
const song = { title: "Συννεφιασμένη Κυριακή", artist: "Βασίλης Τσιτσάνης", key: "Em", sections: [] };

test("κλειδί χωρίς τόνους και στίξη", () => {
  assert.equal(songKey("  Συννεφιασμένη Κυριακή – Τσιτσάνης! "), "συννεφιασμενη κυριακη τσιτσανης");
});

test("θυμάται τραγούδια ανάμεσα σε εκκινήσεις", () => {
  const file = tmpFile();
  const m = new Memory(file);
  const saved = m.put("συννεφιασμενη κυριακη", song);
  m.update(saved.id, { favorite: true, userNotes: "ζεϊμπέκικο", transpose: -2 });
  m.addHistory("συννεφιασμενη κυριακη", saved.id);
  m.setPrefs({ instrument: "ukulele", level: "nonsense" });

  const again = new Memory(file);
  const found = again.find("Συννεφιασμένη Κυριακή");
  assert.equal(found.title, song.title);
  assert.equal(found.favorite, true);
  assert.equal(found.userNotes, "ζεϊμπέκικο");
  assert.equal(found.transpose, -2);
  assert.equal(again.history()[0].id, saved.id);
  assert.deepEqual(again.prefs(), { instrument: "ukulele", level: "intermediate", language: "el" });
});

test("νέα αναζήτηση κρατά τα δικά μου στοιχεία, η διαγραφή τα σβήνει", () => {
  const m = new Memory(tmpFile());
  const s = m.put("q", song);
  m.update(s.id, { userNotes: "x", transpose: 99 });
  const s2 = m.put("άλλη διατύπωση", { ...song, key: "Dm" });
  assert.equal(s2.userNotes, "x");
  assert.equal(s2.transpose, 0); // το 99 απορρίφθηκε
  assert.equal(m.find("άλλη διατύπωση").key, "Dm");
  assert.ok(m.remove(s.id));
  assert.equal(m.find("q"), null);
  assert.equal(m.library().length, 0);
});
