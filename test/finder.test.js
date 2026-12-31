import { test } from "node:test";
import assert from "node:assert/strict";
import Anthropic from "@anthropic-ai/sdk";
import { SongFinder, extractJson, SONG_SCHEMA } from "../src/finder.js";

const SONG = {
  found: true, title: "Wonderwall", artist: "Oasis", key: "F#m", bpm: 87, time_signature: "4/4", capo: 2,
  tuning: "Standard", strumming: { pattern: "D - D U - U D U", description: "16άρια" },
  sections: [{ name: "Κουπλέ", chords: ["Em7", "G", "Dsus4", "A7sus4"], repeat: 2 }], solos: [],
  sources: [{ title: "Α", url: "https://a.example/w" }, { title: "Ψεύτικη", url: "https://made-up.example" }], notes: "",
};

function fakeClient(responses) {
  const calls = [];
  return {
    calls,
    beta: { messages: { stream: (params) => { calls.push(structuredClone(params)); const r = responses.shift(); return { finalMessage: async () => { if (r instanceof Error) throw r; return r; } }; } } },
  };
}
const searchBlock = { type: "web_search_tool_result", tool_use_id: "s1", content: [{ type: "web_search_result", url: "https://a.example/w", title: "Α" }] };

test("συνεχίζει μετά από pause_turn και κρατά μόνο πραγματικές πηγές", async () => {
  const client = fakeClient([
    { stop_reason: "pause_turn", content: [{ type: "server_tool_use", id: "s1", name: "web_search", input: {} }, searchBlock] },
    { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(SONG) }] },
  ]);
  const song = await new SongFinder({ client }).find("wonderwall", { instrument: "guitar" });
  assert.equal(song.title, "Wonderwall");
  assert.deepEqual(song.sources.map((s) => s.url), ["https://a.example/w"]);
  assert.equal(client.calls.length, 2);
  assert.equal(client.calls[1].messages[1].role, "assistant");
  const p = client.calls[0];
  assert.equal(p.tools[0].type, "web_search_20260318");
  assert.deepEqual(p.output_config.format.schema, SONG_SCHEMA);
  assert.equal(p.fallbacks, "default");
});

test("αν η δομημένη έξοδος απορριφθεί, ξαναδοκιμάζει με JSON σε κείμενο", async () => {
  const bad = new Anthropic.BadRequestError(400, { error: { message: "x" } }, "x", new Headers());
  const client = fakeClient([bad, { stop_reason: "end_turn", content: [{ type: "text", text: "Ορίστε:\n```json\n" + JSON.stringify(SONG) + "\n```" }] }]);
  const song = await new SongFinder({ client }).find("wonderwall");
  assert.equal(song.key, "F#m");
  assert.equal(client.calls[1].output_config.format, undefined);
});

test("άρνηση και σφάλματα βγαίνουν ως μήνυμα", async () => {
  const client = fakeClient([{ stop_reason: "refusal", content: [] }]);
  await assert.rejects(new SongFinder({ client }).find("x"), /αρνήθηκε/);
  assert.throws(() => extractJson([{ type: "text", text: "τίποτα" }]), /JSON/);
});

test("αναγνώριση: στέλνει στίχους και συγχορδίες, ζητά το σχήμα αναγνώρισης", async () => {
  const client = fakeClient([{ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ found: true, title: "Wonderwall", artist: "Oasis", confidence: "medium", reason: "x" }) }] }]);
  const id = await new SongFinder({ client }).identify({ lyrics: "today is gonna be the day", chords: ["Em7", "G"], bpm: 87 });
  assert.equal(id.title, "Wonderwall");
  assert.match(client.calls[0].messages[0].content, /today is gonna be the day/);
  assert.deepEqual(client.calls[0].output_config.format.schema.required, ["found", "title", "artist", "confidence", "reason"]);
});
