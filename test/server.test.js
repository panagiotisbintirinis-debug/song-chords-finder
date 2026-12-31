import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/server.js";
import { Memory } from "../src/memory.js";

const SONG = { found: true, title: "Let It Be", artist: "The Beatles", key: "C", bpm: 72, time_signature: "4/4", capo: null, tuning: null,
  strumming: { pattern: "D D D D", description: "" }, sections: [{ name: "Κουπλέ", chords: ["C", "G", "Am", "F"], repeat: 1 }], solos: [], sources: [], notes: "" };

async function withServer(fn) {
  const memory = new Memory(join(mkdtempSync(join(tmpdir(), "srv-")), "m.json"));
  let searches = 0;
  const finder = { find: async (q) => { searches++; return q.includes("τίποτα") ? { found: false, notes: "Δεν βρέθηκε" } : SONG; } };
  const server = createApp({ memory, finder }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base, () => searches); } finally { server.close(); }
}

test("η δεύτερη αναζήτηση έρχεται από τη μνήμη, η μεταφορά αποθηκεύεται", async () => {
  await withServer(async (base, searches) => {
    const r1 = await (await fetch(`${base}/api/search?q=let%20it%20be`)).json();
    assert.equal(r1.fromMemory, false);
    assert.equal(r1.song.arrangement.shapes.C.text, "x32010");
    const r2 = await (await fetch(`${base}/api/search?q=Let%20It%20Be`)).json();
    assert.equal(r2.fromMemory, true);
    assert.equal(searches(), 1);

    const p = await (await fetch(`${base}/api/songs/${r1.song.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transpose: 2 }) })).json();
    assert.deepEqual(p.song.arrangement.sections[0].chords, ["D", "A", "Bm", "G"]);
    const lib = await (await fetch(`${base}/api/songs`)).json();
    assert.equal(lib.library.length, 1);
    assert.equal(lib.history.length, 1);
  });
});

test("λάθη εισόδου και τραγούδι που δεν βρέθηκε", async () => {
  await withServer(async (base) => {
    assert.equal((await fetch(`${base}/api/search?q=`)).status, 400);
    const r = await fetch(`${base}/api/search?q=τίποτα`);
    assert.equal(r.status, 404);
    assert.equal((await r.json()).error, "Δεν βρέθηκε");
    assert.equal((await fetch(`${base}/api/songs/none`)).status, 404);
  });
});
