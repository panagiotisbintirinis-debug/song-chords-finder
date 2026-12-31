// Μνήμη της εφαρμογής: ό,τι βρέθηκε, ιστορικό, αγαπημένα, σημειώσεις, ηχογραφήσεις και ρυθμίσεις, σε ένα αρχείο JSON.
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from "node:fs";
import { dirname } from "node:path";

const HISTORY_LIMIT = 50; // πόσες αναζητήσεις κρατά το ιστορικό
const MAX_RECORDINGS = 200; // πόσες γραμμένες ηχογραφήσεις κρατά
const DEFAULT_PREFS = { instrument: "guitar", level: "intermediate", language: "el" };

/** Κλειδί τραγουδιού: πεζά, χωρίς τόνους και σημεία στίξης. */
export function songKey(query) {
  return String(query)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export class Memory {
  constructor(file) {
    this.file = file;
    this.data = { songs: {}, aliases: {}, history: [], recordings: [], prefs: { ...DEFAULT_PREFS } };
    if (existsSync(file)) {
      const loaded = JSON.parse(readFileSync(file, "utf8"));
      this.data = { ...this.data, ...loaded, prefs: { ...DEFAULT_PREFS, ...(loaded.prefs || {}) } };
    }
  }

  save() {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    renameSync(tmp, this.file); // ατομική εγγραφή: δεν μένει μισό αρχείο
  }

  /** Βρίσκει τραγούδι από την αναζήτηση ή από το «Τίτλος — Καλλιτέχνης». */
  find(query) {
    const k = songKey(query);
    const id = this.data.aliases[k] || (this.data.songs[k] ? k : null);
    return id ? this.data.songs[id] : null;
  }

  /** Αποθηκεύει αποτέλεσμα· κρατά σημειώσεις, μεταφορά και αγαπημένο αν υπήρχαν. */
  put(query, song) {
    const id = songKey(`${song.title} ${song.artist}`);
    const prev = this.data.songs[id] || {};
    this.data.songs[id] = {
      ...song,
      id,
      savedAt: new Date().toISOString(),
      favorite: prev.favorite || false,
      userNotes: prev.userNotes || "",
      transpose: prev.transpose || 0,
    };
    this.data.aliases[songKey(query)] = id;
    this.data.aliases[id] = id;
    this.save();
    return this.data.songs[id];
  }

  get(id) {
    return this.data.songs[id] || null;
  }

  /** Αλλάζει μόνο ό,τι ορίζει ο χρήστης: αγαπημένο, σημειώσεις, μεταφορά. */
  update(id, { favorite, userNotes, transpose }) {
    const s = this.data.songs[id];
    if (!s) return null;
    if (typeof favorite === "boolean") s.favorite = favorite;
    if (typeof userNotes === "string") s.userNotes = userNotes.slice(0, 5000);
    if (Number.isInteger(transpose) && Math.abs(transpose) <= 11) s.transpose = transpose;
    this.save();
    return s;
  }

  remove(id) {
    if (!this.data.songs[id]) return false;
    delete this.data.songs[id];
    for (const [k, v] of Object.entries(this.data.aliases)) if (v === id) delete this.data.aliases[k];
    this.data.history = this.data.history.filter((h) => h.id !== id);
    for (const r of this.data.recordings) if (r.songId === id) r.songId = null; // οι ηχογραφήσεις μένουν
    this.save();
    return true;
  }

  addHistory(query, id) {
    this.data.history = [{ query, id, at: new Date().toISOString() }, ...this.data.history.filter((h) => h.id !== id)].slice(
      0,
      HISTORY_LIMIT,
    );
    this.save();
  }

  history() {
    return this.data.history;
  }

  library() {
    return Object.values(this.data.songs)
      .map(({ id, title, artist, key, favorite, savedAt }) => ({ id, title, artist, key, favorite, savedAt }))
      .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title));
  }

  /** Αποθηκεύει μια ηχογράφηση σε γραμμένη μορφή (όχι τον ήχο). */
  addRecording({ title, songId, bpm, duration, chords, sheet, melody, tab }) {
    const rec = {
      id: `rec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      title: String(title || "Ηχογράφηση").slice(0, 120),
      songId: songId && this.data.songs[songId] ? songId : null,
      createdAt: new Date().toISOString(),
      bpm: Number(bpm) || null,
      duration: Number(duration) || 0,
      chords: Array.isArray(chords) ? chords.slice(0, 2000) : [],
      sheet: String(sheet || "").slice(0, 20000),
      melody: Array.isArray(melody) ? melody.slice(0, 5000) : [],
      tab: String(tab || "").slice(0, 100000),
    };
    this.data.recordings = [rec, ...this.data.recordings].slice(0, MAX_RECORDINGS);
    this.save();
    return rec;
  }

  recordings(songId) {
    const all = this.data.recordings;
    return songId ? all.filter((r) => r.songId === songId) : all;
  }

  getRecording(id) {
    return this.data.recordings.find((r) => r.id === id) || null;
  }

  renameRecording(id, title) {
    const r = this.getRecording(id);
    if (!r || typeof title !== "string") return null;
    r.title = title.slice(0, 120);
    this.save();
    return r;
  }

  removeRecording(id) {
    const n = this.data.recordings.length;
    this.data.recordings = this.data.recordings.filter((r) => r.id !== id);
    this.save();
    return this.data.recordings.length < n;
  }

  prefs() {
    return this.data.prefs;
  }

  setPrefs(p) {
    const allowed = { instrument: ["guitar", "ukulele", "bass", "mandolin"], level: ["beginner", "intermediate", "advanced"] };
    for (const [k, vals] of Object.entries(allowed)) if (vals.includes(p?.[k])) this.data.prefs[k] = p[k];
    this.save();
    return this.data.prefs;
  }
}
