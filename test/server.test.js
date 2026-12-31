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
  const finder = {
    find: async (q) => { searches++; return q.includes("τίποτα") ? { found: false, notes: "Δεν βρέθηκε" } : SONG; },
    align: async (_song, lines) => ({ placements: lines.map((_, i) => ({ line: i, word: 0, chord: i % 2 ? "G" : "C" })), notes: "οκ" }),
  };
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

test("ηχογραφήσεις: αποθήκευση, λίστα, μετονομασία, διαγραφή", async () => {
  await withServer(async (base) => {
    const j = { "Content-Type": "application/json" };
    const created = await (await fetch(`${base}/api/recordings`, { method: "POST", headers: j, body: JSON.stringify({ title: "Το ριφ μου", bpm: 100, duration: 12, chords: [{ symbol: "C", beat: 0, beats: 4 }], sheet: "| C . . . |", melody: [{ note: "E4", start: 0, duration: 1 }], tab: "e|-0-|" }) })).json();
    const id = created.recording.id;
    const list = await (await fetch(`${base}/api/recordings`)).json();
    assert.equal(list.recordings.length, 1);
    assert.equal(list.recordings[0].tab, undefined); // η λίστα είναι ελαφριά
    await fetch(`${base}/api/recordings/${id}`, { method: "PATCH", headers: j, body: JSON.stringify({ title: "Νέο όνομα" }) });
    const full = await (await fetch(`${base}/api/recordings/${id}`)).json();
    assert.equal(full.recording.title, "Νέο όνομα");
    assert.equal(full.recording.tab, "e|-0-|");
    assert.equal((await (await fetch(`${base}/api/recordings/${id}`, { method: "DELETE" })).json()).removed, true);
    assert.equal((await fetch(`${base}/api/recordings/${id}`)).status, 404);
  });
});

test("αναγνώριση από ό,τι ακούστηκε → στοιχεία τραγουδιού", async () => {
  const memory = new Memory(join(mkdtempSync(join(tmpdir(), "id-")), "m.json"));
  const heardBy = [];
  const finder = {
    identify: async (h) => { heardBy.push(h); return h.lyrics.includes("let it be") ? { found: true, title: "Let It Be", artist: "The Beatles", confidence: "high", reason: "στίχοι" } : { found: false, reason: "Λίγα στοιχεία" }; },
    find: async () => SONG,
  };
  const server = createApp({ memory, finder }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body) => fetch(`${base}/api/identify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  try {
    const ok = await (await post({ lyrics: "whisper words of wisdom let it be", chords: ["C", "G", "Am", "F"], bpm: 72.4 })).json();
    assert.equal(ok.song.title, "Let It Be");
    assert.equal(ok.identified.confidence, "high");
    assert.equal(heardBy[0].bpm, 72);
    assert.equal((await post({ lyrics: "λα λα", chords: [] })).status, 404);
    assert.equal((await post({ lyrics: "", chords: ["C"] })).status, 400);
  } finally { server.close(); }
});

test("ο ήχος της ηχογράφησης αποθηκεύεται, σερβίρεται και σβήνεται", async () => {
  await withServer(async (base) => {
    const { recording } = await (await fetch(`${base}/api/recordings`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Μπλουζ σε Λα", bpm: 90, chords: [], melody: [] }) })).json();
    const bytes = Buffer.from("OggS-fake-audio-bytes");
    const put = await fetch(`${base}/api/recordings/${recording.id}/audio`, { method: "PUT", headers: { "Content-Type": "audio/ogg" }, body: bytes });
    assert.equal((await put.json()).recording.audio.bytes, bytes.length);
    const got = await fetch(`${base}/api/recordings/${recording.id}/audio`);
    assert.equal(got.headers.get("content-type"), "audio/ogg");
    assert.deepEqual(Buffer.from(await got.arrayBuffer()), bytes);
    assert.equal((await (await fetch(`${base}/api/recordings?q=μπλουζ`)).json()).recordings.length, 1);
    assert.equal((await fetch(`${base}/api/recordings/${recording.id}/audio`, { method: "PUT", headers: { "Content-Type": "text/plain" }, body: "x" })).status, 400);
    await fetch(`${base}/api/recordings/${recording.id}`, { method: "DELETE" });
    assert.equal((await fetch(`${base}/api/recordings/${recording.id}/audio`)).status, 404);
  });
});

test("αρχείο: πολλαπλή διαγραφή, εξαγωγή και εισαγωγή μέσω API", async () => {
  await withServer(async (base) => {
    const j = { "Content-Type": "application/json" };
    const { song } = await (await fetch(`${base}/api/search?q=let%20it%20be`)).json();
    const { recording } = await (await fetch(`${base}/api/recordings`, { method: "POST", headers: j, body: JSON.stringify({ title: "Ριφ", chords: [], melody: [] }) })).json();
    const exp = await fetch(`${base}/api/archive/export`, { method: "POST", headers: j, body: "{}" });
    assert.equal(exp.headers.get("content-type"), "application/zip");
    const zip = Buffer.from(await exp.arrayBuffer());
    const del = await (await fetch(`${base}/api/archive/delete`, { method: "POST", headers: j, body: JSON.stringify({ songs: [song.id], recordings: [recording.id] }) })).json();
    assert.deepEqual(del, { songs: 1, recordings: 1 });
    const imp = await (await fetch(`${base}/api/archive/import`, { method: "POST", headers: { "Content-Type": "application/zip" }, body: zip })).json();
    assert.deepEqual(imp, { songs: 1, recordings: 1, audio: 0 });
  });
});

test("στίχοι: αυτόματη τοποθέτηση, χειροκίνητη αλλαγή, κρατιούνται σε νέα αναζήτηση", async () => {
  await withServer(async (base) => {
    const j = { "Content-Type": "application/json" };
    const { song } = await (await fetch(`${base}/api/search?q=let%20it%20be`)).json();
    const r = await (await fetch(`${base}/api/songs/${song.id}/align`, { method: "POST", headers: j, body: JSON.stringify({ lines: [{ text: "πρώτη γραμμή" }, { text: "δεύτερη γραμμή" }] }) })).json();
    assert.deepEqual(r.song.lyrics.map((l) => l.chords), [[{ at: 0, chord: "C" }], [{ at: 0, chord: "G" }]]);
    assert.equal(r.notes, "οκ");
    const lyrics = r.song.lyrics; lyrics[0].chords.push({ at: 1, chord: "Am" });
    const p = await (await fetch(`${base}/api/songs/${song.id}`, { method: "PATCH", headers: j, body: JSON.stringify({ lyrics }) })).json();
    assert.equal(p.song.lyrics[0].chords[1].chord, "Am");
    const again = await (await fetch(`${base}/api/search?q=let%20it%20be&refresh=1`)).json();
    assert.equal(again.song.lyrics.length, 2); // νέα αναζήτηση online: οι στίχοι μένουν
    assert.equal((await fetch(`${base}/api/songs/${song.id}/align`, { method: "POST", headers: j, body: JSON.stringify({ lines: [] }) })).status, 400);
  });
});
