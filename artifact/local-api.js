// Η έκδοση artifact: οι κλήσεις /api/* απαντώνται μέσα στη σελίδα, χωρίς διακομιστή.
// Μνήμη: ο λογαριασμός Claude του χρήστη (db, ιδιωτικά). Ήχος: assets. Αναζήτηση: το Claude (sample, web search).
// Φορτώνεται πριν από το app.js, ώστε το fetch να είναι ήδη έτοιμο όταν ξεκινά η εφαρμογή.
import { MemoryCore } from "../public/memory-core.js";
import { createApi } from "../public/api-core.js";
import { SONG_SCHEMA, IDENTIFY_SCHEMA, ALIGN_SCHEMA, buildPrompt, buildIdentifyPrompt, buildAlignPrompt } from "../public/song-prompts.js";
import * as archive from "../public/archive-core.js";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";

const LOAD_TIMEOUT_MS = 10000; // πόσο περιμένουμε τη μνήμη πριν συνεχίσουμε χωρίς αυτήν
// Τα assets δέχονται βίντεο, όχι σκέτο ήχο: ο ήχος της ηχογράφησης είναι κοντέινερ WebM/MP4/Ogg, το ίδιο αρχείο.
const ASSET_TYPE = { "audio/webm": "video/webm", "audio/mp4": "video/mp4", "audio/ogg": "video/ogg" };

const nativeFetch = window.fetch.bind(window);
const claude = window.claude;

/** Σύντομο, ασφαλές όνομα εγγράφου από οποιοδήποτε κλειδί (FNV-1a, 2 × 32 bit). */
function docId(prefix, key) {
  let a = 0x811c9dc5, b = 0x01000193;
  for (const ch of String(key)) {
    const c = ch.codePointAt(0);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return `${prefix}${a.toString(36)}${b.toString(36)}`;
}

/** Η μνήμη πάνω στο db του λογαριασμού: ένα έγγραφο ανά τραγούδι / ηχογράφηση, ένα για τα υπόλοιπα. */
class AccountMemory extends MemoryCore {
  constructor() {
    super({});
    this.db = null;
    this.assets = null;
    this.base = null;
    this.saved = new Map(); // έγγραφο → JSON που γράφτηκε τελευταίο
    this.queue = Promise.resolve();
    this.status = "local";
  }

  async load() {
    const [db, user, assets] = await Promise.all([claude?.use("db"), claude?.use("user"), claude?.use("assets")]);
    this.assets = assets;
    const uid = db && user ? await user.id() : null;
    if (!uid) return;
    this.db = db;
    this.base = `data/users/${uid}`;
    const [songs, recs, meta] = await Promise.all([
      db.collection(`${this.base}/lists/songs`).get(),
      db.collection(`${this.base}/lists/recordings`).get(),
      db.doc(`${this.base}/meta`).get(),
    ]);
    const data = { songs: {}, recordings: [] };
    for (const d of songs.docs) { const s = d.data(); data.songs[s.id] = s; this.saved.set(`${this.base}/lists/songs/${d.id}`, JSON.stringify(s)); }
    for (const d of recs.docs) { const r = d.data(); data.recordings.push(r); this.saved.set(`${this.base}/lists/recordings/${d.id}`, JSON.stringify(r)); }
    data.recordings.sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));
    if (meta.exists) {
      const m = meta.data();
      Object.assign(data, { aliases: m.aliases || {}, history: m.history || [], prefs: m.prefs || {} });
      this.saved.set(`${this.base}/meta`, JSON.stringify(m));
    }
    this.data = new MemoryCore(data).data;
    this.status = "account";
  }

  /** Τι πρέπει να υπάρχει στο db τώρα: path → αντικείμενο. */
  wanted() {
    const out = new Map();
    for (const s of Object.values(this.data.songs)) out.set(`${this.base}/lists/songs/${docId("s", s.id)}`, s);
    for (const r of this.data.recordings) out.set(`${this.base}/lists/recordings/${docId("r", r.id)}`, r);
    out.set(`${this.base}/meta`, { aliases: this.data.aliases, history: this.data.history, prefs: this.data.prefs });
    return out;
  }

  /** Γράφει μόνο ό,τι άλλαξε, ένα έγγραφο τη φορά. */
  save() {
    if (!this.db) return;
    this.queue = this.queue.then(async () => {
      const want = this.wanted();
      for (const [path, obj] of want) {
        const json = JSON.stringify(obj);
        if (this.saved.get(path) === json) continue;
        await this.db.doc(path).set(JSON.parse(json));
        this.saved.set(path, json);
      }
      for (const path of [...this.saved.keys()]) {
        if (want.has(path)) continue;
        await this.db.doc(path).delete();
        this.saved.delete(path);
      }
    }).catch((e) => { console.error(e); window.dispatchEvent(new CustomEvent("memory-error", { detail: e })); });
    return this.queue;
  }

  async saveAudio(id, bytes, mime) {
    const r = this.getRecording(id);
    if (!r || !ASSET_TYPE[mime] || !this.assets) return null;
    const up = await this.assets.upload(new Blob([bytes], { type: ASSET_TYPE[mime] }));
    r.audio = { asset: up.id, mime, bytes: up.sizeBytes ?? bytes.byteLength ?? bytes.size };
    this.save();
    return r;
  }

  async audioBlob(id) {
    const r = this.getRecording(id);
    if (!r?.audio?.asset) return null;
    const res = await nativeFetch(`/_blob/${r.audio.asset}`);
    return res.ok ? new Blob([await res.arrayBuffer()], { type: r.audio.mime }) : null;
  }

  removeAudio(rec) {
    this.assets?.delete(rec.audio.asset).catch(() => {});
  }
}

/** Αναζήτηση και αναγνώριση με το Claude του χρήστη (χωρίς κλειδί). */
class ClaudeFinder {
  async ask(prompt, schema) {
    const sample = await claude?.use("sample");
    if (!sample) throw new Error("Το Claude δεν είναι διαθέσιμο εδώ. Άνοιξε τη σελίδα συνδεδεμένος στο claude.ai.");
    const limits = await sample.limits().catch(() => ({}));
    const full = `${prompt}\n\nΑπάντησε ΜΟΝΟ με ένα αντικείμενο JSON με αυτό το σχήμα (όλα τα πεδία):\n${JSON.stringify(schema)}`;
    try {
      return await sample.json(full, { webSearch: Boolean(limits.webSearch), modelTier: "complex" });
    } catch (e) {
      const why = { not_granted: "Δεν δόθηκε άδεια να χρησιμοποιηθεί το Claude.", rate_limited: "Πολλές αναζητήσεις· δοκίμασε σε λίγο.", invalid_json: "Η απάντηση δεν ήταν πλήρης· ξαναδοκίμασε." }[e?.code];
      throw new Error(why || e?.message || String(e));
    }
  }

  async find(query, prefs) {
    const song = await this.ask(buildPrompt(query, prefs), SONG_SCHEMA);
    // Μόνο πραγματικές διευθύνσεις https στις πηγές.
    song.sources = (song.sources || []).filter((s) => /^https:\/\//.test(s?.url || ""));
    return song;
  }

  identify(heard) {
    return this.ask(buildIdentifyPrompt(heard), IDENTIFY_SCHEMA);
  }

  align(song, lines) {
    return this.ask(buildAlignPrompt(song, lines), ALIGN_SCHEMA);
  }
}

const memory = new AccountMemory();
const ready = Promise.race([memory.load(), new Promise((r) => setTimeout(r, LOAD_TIMEOUT_MS))]).catch((e) => console.error(e));
const api = createApi({ memory, finder: new ClaudeFinder() });

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

async function readBody(init) {
  const b = init?.body;
  if (b == null) return null;
  if (typeof b === "string") return JSON.parse(b);
  return b; // Blob / File
}

async function route(method, url, init) {
  await ready;
  const path = url.pathname;
  // Ο ήχος μιας ηχογράφησης.
  let m = /^\/api\/recordings\/([^/]+)\/audio$/.exec(path);
  if (m) {
    const id = decodeURIComponent(m[1]);
    if (method === "PUT") {
      const blob = await readBody(init);
      const mime = String(blob?.type || "").split(";")[0];
      try {
        const r = await memory.saveAudio(id, new Uint8Array(await blob.arrayBuffer()), mime);
        return r ? json(200, { recording: r }) : json(400, { error: "Άγνωστη ηχογράφηση ή μορφή ήχου." });
      } catch (e) {
        return json(400, { error: `Ο ήχος δεν αποθηκεύτηκε: ${e?.message || e}` });
      }
    }
    const b = await memory.audioBlob(id);
    return b ? new Response(b, { headers: { "Content-Type": b.type } }) : json(404, { error: "Δεν υπάρχει ήχος." });
  }
  if (path === "/api/archive/export") {
    const { songs = [], recordings = [] } = (await readBody(init)) || {};
    const pick = { songs: api.ids(songs), recordings: api.ids(recordings) };
    const all = !pick.songs.length && !pick.recordings.length;
    const recs = all ? memory.recordings() : pick.recordings.map((id) => memory.getRecording(id)).filter(Boolean);
    const audio = new Map();
    for (const r of recs) if (r.audio) { const b = await memory.audioBlob(r.id); if (b) audio.set(r.id, new Uint8Array(await b.arrayBuffer())); }
    const out = archive.exportArchive(memory, pick, { zipSync, strToU8, audio: (r) => audio.get(r.id) || null });
    const name = `songs-archive-${new Date().toLocaleDateString("sv")}.zip`;
    return new Response(new Blob([out.zip], { type: "application/zip" }), {
      headers: { "Content-Disposition": `attachment; filename="${name}"`, "X-Songs": String(out.songs), "X-Recordings": String(out.recordings) },
    });
  }
  if (path === "/api/archive/import") {
    const blob = await readBody(init);
    try {
      return json(200, await archive.importArchive(memory, new Uint8Array(await blob.arrayBuffer()), { unzipSync, strFromU8 }));
    } catch (e) {
      return json(400, { error: e.message });
    }
  }
  const r = await api.handle(method, path, url.searchParams, await readBody(init));
  return r ? json(r.status, r.json) : json(404, { error: "Άγνωστη διαδρομή." });
}

window.fetch = (input, init = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url, location.href);
  if (url.origin === location.origin && url.pathname.startsWith("/api/")) return route((init.method || "GET").toUpperCase(), url, init);
  return nativeFetch(input, init);
};

// Αρχεία προς τον υπολογιστή μέσω της πλατφόρμας (τα <a download> δεν επιτρέπονται εδώ).
window.__saveFile = async (filename, blob) => {
  const downloads = await claude?.use("downloads");
  if (!downloads) throw new Error("Η αποθήκευση αρχείων δεν είναι διαθέσιμη εδώ.");
  return downloads.save({ filename, data: blob });
};

// Μια γραμμή κατάστασης: πού μένει η μνήμη.
ready.then(() => {
  const el = document.getElementById("store-status");
  if (!el) return;
  el.textContent = memory.status === "account"
    ? "Η μνήμη σου μένει στον λογαριασμό σου στο Claude."
    : "Η μνήμη δεν συνδέθηκε με τον λογαριασμό σου: ό,τι αποθηκεύσεις τώρα χάνεται όταν κλείσει η σελίδα.";
});
window.addEventListener("memory-error", () => {
  const el = document.getElementById("store-status");
  if (el) el.textContent = "Κάτι δεν αποθηκεύτηκε στον λογαριασμό. Ξαναδοκίμασε σε λίγο.";
});
