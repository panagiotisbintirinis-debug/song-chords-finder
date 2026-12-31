import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { Memory } from "../src/memory.js";
import { exportArchive, importArchive, songText } from "../src/archive.js";

const mem = () => new Memory(join(mkdtempSync(join(tmpdir(), "arc-")), "m.json"));
const SONG = { title: "Φραγκοσυριανή", artist: "Μάρκος Βαμβακάρης", key: "D", bpm: 120, time_signature: "9/8", strumming: { pattern: "D DU D", description: "" },
  sections: [{ name: "Κουπλέ", chords: ["D", "A7", "D"], repeat: 2 }], solos: [], sources: [{ title: "Α", url: "https://a.example" }] };

test("εξαγωγή όλων → εισαγωγή σε άδεια μνήμη: ίδια τραγούδια, ηχογραφήσεις και ήχος", async () => {
  const a = mem();
  const s = a.put("φραγκοσυριανη", SONG);
  a.update(s.id, { userNotes: "πιο αργά" });
  const r = a.addRecording({ title: "Ταξίμι", songId: s.id, bpm: 80, duration: 30, chords: [], sheet: "| D . . . |", melody: [], tab: "e|-2-|" });
  a.saveAudio(r.id, Buffer.from("OggS-123"), "audio/ogg");

  const { zip, songs, recordings } = exportArchive(a);
  assert.deepEqual([songs, recordings], [1, 1]);
  const files = unzipSync(zip);
  assert.ok(files["archive.json"]);
  assert.ok(files[`audio/${r.id}.ogg`]);
  const txt = Object.keys(files).find((f) => f.startsWith("τραγούδια/"));
  assert.match(strFromU8(files[txt]), /\[Κουπλέ\] ×2\nD {2}A7 {2}D/);
  assert.match(strFromU8(files[txt]), /πιο αργά/);

  const b = mem();
  assert.deepEqual(await importArchive(b, Buffer.from(zip)), { songs: 1, recordings: 1, audio: 1 });
  assert.equal(b.find("Φραγκοσυριανή Μάρκος Βαμβακάρης").userNotes, "πιο αργά");
  assert.equal(b.getRecording(r.id).songId, s.id);
  assert.equal(b.audioPath(r.id).mime, "audio/ogg");
  // δεύτερη εισαγωγή: τίποτα διπλό
  assert.deepEqual(await importArchive(b, Buffer.from(zip)), { songs: 0, recordings: 0, audio: 0 });
});

test("εξαγωγή μόνο επιλεγμένων και απόρριψη ξένου αρχείου", async () => {
  const a = mem();
  a.put("x", SONG);
  const keep = a.put("y", { ...SONG, title: "Άλλο" });
  const { songs } = exportArchive(a, { songs: [keep.id] });
  assert.equal(songs, 1);
  await assert.rejects(importArchive(a, Buffer.from("όχι zip")), /zip/);
  assert.equal(songText({ title: "T", artist: "A", sections: [] }).split("\n")[0], "T — A");
});
