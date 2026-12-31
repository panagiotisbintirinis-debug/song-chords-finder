// Οι διαδρομές /api/* χωρίς διακομιστή: η ίδια λογική για τον Express και για την έκδοση artifact.
// handle(method, path, query, body) → { status, json }. Ο ήχος και τα .zip μένουν σε κάθε πλατφόρμα χωριστά.
import { arrange } from "../src/music.js";
import { applyPlacements, cleanLines, words } from "./lyrics-core.js";

export const MAX_QUERY = 200; // μέγιστο μήκος αναζήτησης σε χαρακτήρες
const MAX_IDS = 100000; // πόσα στοιχεία δέχεται μια πολλαπλή διαγραφή

const ok = (json, status = 200) => ({ status, json });
const fail = (status, error, extra = {}) => ({ status, json: { error, ...extra } });
const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, MAX_IDS) : []);

export function createApi({ memory, finder, log = console.error }) {
  const view = (song, semitones) => {
    const t = Number.isInteger(semitones) ? semitones : song.transpose || 0;
    const prefs = memory.prefs();
    return { ...song, arrangement: arrange(song, t, prefs.instrument, prefs.voice) };
  };

  // Από τη μνήμη, αλλιώς αναζήτηση online.
  async function lookup(q, fresh) {
    let song = fresh ? null : memory.find(q);
    const fromMemory = Boolean(song);
    if (!song) {
      const found = await finder.find(q, memory.prefs());
      if (!found.found) return fail(404, found.notes || "Δεν βρέθηκε το τραγούδι.", { song: found });
      song = await memory.put(q, found);
    }
    await memory.addHistory(q, song.id);
    return ok({ fromMemory, song: view(song) });
  }

  const routes = [
    ["GET", /^\/api\/search$/, async (_m, q) => {
      const text = String(q.get("q") || "").trim();
      if (!text || text.length > MAX_QUERY) return fail(400, "Γράψε τίτλο τραγουδιού (έως 200 χαρακτήρες).");
      try {
        return await lookup(text, q.get("refresh") === "1");
      } catch (err) {
        log(err);
        return fail(502, `Η αναζήτηση απέτυχε: ${err.message}`);
      }
    }],
    // Αναγνώριση: στίχοι + συγχορδίες που ακούστηκαν → ποιο τραγούδι → τα στοιχεία του.
    ["POST", /^\/api\/identify$/, async (_m, _q, body) => {
      const { lyrics, chords, bpm } = body || {};
      const heard = {
        lyrics: typeof lyrics === "string" ? lyrics.trim().slice(0, 1000) : "",
        chords: Array.isArray(chords) ? chords.filter((c) => typeof c === "string").slice(0, 40) : [],
        bpm: Number.isFinite(bpm) ? Math.round(bpm) : null,
      };
      if (!heard.lyrics && heard.chords.length < 3) return fail(400, "Δεν ακούστηκε αρκετό τραγούδι. Δυνάμωσε τον ήχο και ξαναδοκίμασε.");
      try {
        const id = await finder.identify(heard);
        if (!id.found) return fail(404, `Δεν αναγνωρίστηκε. ${id.reason || ""}`.trim(), { identified: id });
        const r = await lookup(`${id.title} ${id.artist}`, false);
        return { status: r.status, json: { ...r.json, identified: id } };
      } catch (err) {
        log(err);
        return fail(502, `Η αναγνώριση απέτυχε: ${err.message}`);
      }
    }],
    ["GET", /^\/api\/songs$/, () => ok({ library: memory.library(), history: memory.history() })],
    ["GET", /^\/api\/songs\/([^/]+)$/, ([id], q) => {
      const s = memory.get(id);
      if (!s) return fail(404, "Δεν υπάρχει στη μνήμη.");
      const t = q.has("transpose") ? Number.parseInt(q.get("transpose"), 10) : undefined;
      return ok({ song: view(s, t) });
    }],
    ["PATCH", /^\/api\/songs\/([^/]+)$/, async ([id], _q, body) => {
      const s = await memory.update(id, body || {});
      return s ? ok({ song: view(s) }) : fail(404, "Δεν υπάρχει στη μνήμη.");
    }],
    // Οι συγχορδίες πάνω στους στίχους του χρήστη, από το Claude. Στέλνονται μόνο οι στίχοι, επιστρέφουν θέσεις.
    ["POST", /^\/api\/songs\/([^/]+)\/align$/, async ([id], _q, body) => {
      const s = memory.get(id);
      if (!s) return fail(404, "Δεν υπάρχει στη μνήμη.");
      const lines = cleanLines(body?.lines);
      if (!lines?.some((l) => words(l.text).length)) return fail(400, "Δεν υπάρχουν στίχοι.");
      try {
        const r = await finder.align(s, lines.map((l) => l.text));
        const placed = applyPlacements(lines, r.placements);
        const saved = await memory.update(id, { lyrics: placed });
        return ok({ song: view(saved), notes: r.notes || "" });
      } catch (err) {
        log(err);
        return fail(502, `Η τοποθέτηση απέτυχε: ${err.message}`);
      }
    }],
    ["DELETE", /^\/api\/songs\/([^/]+)$/, async ([id]) => ok({ removed: await memory.remove(id) })],
    ["GET", /^\/api\/recordings$/, (_m, q) =>
      ok({ recordings: memory.recordings(q.get("song"), q.get("q")).map(({ melody, tab, ...r }) => r) })],
    ["POST", /^\/api\/recordings$/, async (_m, _q, body) => ok({ recording: await memory.addRecording(body || {}) }, 201)],
    ["GET", /^\/api\/recordings\/([^/]+)$/, ([id]) => {
      const r = memory.getRecording(id);
      return r ? ok({ recording: r }) : fail(404, "Δεν υπάρχει αυτή η ηχογράφηση.");
    }],
    ["PATCH", /^\/api\/recordings\/([^/]+)$/, async ([id], _q, body) => {
      const r = await memory.updateRecording(id, body || {});
      return r ? ok({ recording: r }) : fail(404, "Δεν υπάρχει αυτή η ηχογράφηση.");
    }],
    ["DELETE", /^\/api\/recordings\/([^/]+)$/, async ([id]) => ok({ removed: await memory.removeRecording(id) })],
    ["POST", /^\/api\/archive\/delete$/, async (_m, _q, body) => {
      let songs = 0, recordings = 0;
      for (const id of ids(body?.songs)) if (await memory.remove(id)) songs++;
      for (const id of ids(body?.recordings)) if (await memory.removeRecording(id)) recordings++;
      return ok({ songs, recordings });
    }],
    ["GET", /^\/api\/prefs$/, () => ok(memory.prefs())],
    ["PUT", /^\/api\/prefs$/, async (_m, _q, body) => ok(await memory.setPrefs(body))],
  ];

  /** null αν η διαδρομή δεν είναι δική του (ήχος, .zip). */
  async function handle(method, path, query, body) {
    for (const [m, re, fn] of routes) {
      if (m !== method) continue;
      const hit = re.exec(path);
      if (hit) return fn(hit.slice(1).map(decodeURIComponent), query, body);
    }
    return null;
  }

  return { handle, ids };
}
