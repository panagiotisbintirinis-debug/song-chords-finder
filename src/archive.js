// Εξαγωγή / εισαγωγή του αρχείου σε .zip: δεδομένα (archive.json), ήχος και φύλλα συγχορδιών σε .txt.
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { readFileSync, existsSync } from "node:fs";

export const ARCHIVE_FORMAT = "song-chords-finder"; // σήμα του αρχείου, για να μην εισάγεται οτιδήποτε
export const ARCHIVE_VERSION = 1;
const SAFE = /[^\p{L}\p{N} _-]+/gu; // χαρακτήρες που δεν μπαίνουν σε όνομα αρχείου

const fileName = (s) => String(s).replace(SAFE, "_").trim().slice(0, 80) || "χωρίς-τίτλο";

/** Φύλλο τραγουδιού σε απλό κείμενο, για να ανοίγει σε οποιοδήποτε πρόγραμμα. */
export function songText(song) {
  const lines = [`${song.title} — ${song.artist}`, ""];
  const meta = [song.key && `Τόνος: ${song.key}`, song.bpm && `${song.bpm} BPM`, song.time_signature && `Μέτρο ${song.time_signature}`, song.capo && `Κάποτο ${song.capo}`, song.tuning]
    .filter(Boolean);
  if (meta.length) lines.push(meta.join(" · "), "");
  if (song.strumming?.pattern) lines.push(`Πενιά: ${song.strumming.pattern}`, "");
  for (const s of song.sections || []) lines.push(`[${s.name}]${s.repeat > 1 ? ` ×${s.repeat}` : ""}`, (s.chords || []).join("  "), "");
  for (const s of song.solos || []) lines.push(`Σόλο (${s.section}): ${s.scale} · ${s.position}`, s.description, "");
  if (song.userNotes) lines.push("Οι σημειώσεις μου:", song.userNotes, "");
  for (const s of song.sources || []) lines.push(`Πηγή: ${s.title} — ${s.url}`);
  return lines.join("\n");
}

export function recordingText(rec) {
  return [`${rec.title}`, `${rec.bpm ?? "?"} BPM · ${rec.duration}″ · ${rec.createdAt}`, "", "Συγχορδίες", rec.sheet || "—", "", "Ταμπλατούρα", rec.tab || "—", ""].join("\n");
}

/** Φτιάχνει το .zip. Κενές λίστες = όλα. */
export function exportArchive(memory, { songs = [], recordings = [] } = {}) {
  const all = !songs.length && !recordings.length;
  const songList = (all ? Object.values(memory.data.songs) : songs.map((id) => memory.get(id))).filter(Boolean);
  const recList = (all ? memory.recordings() : recordings.map((id) => memory.getRecording(id))).filter(Boolean);
  const files = {};
  const used = new Set();
  const unique = (base, ext) => { let n = `${base}.${ext}`, i = 2; while (used.has(n)) n = `${base} (${i++}).${ext}`; used.add(n); return n; };
  for (const s of songList) files[unique(`τραγούδια/${fileName(`${s.title} - ${s.artist}`)}`, "txt")] = strToU8(songText(s));
  for (const r of recList) {
    files[unique(`ηχογραφήσεις/${fileName(r.title)}`, "txt")] = strToU8(recordingText(r));
    const a = memory.audioPath(r.id);
    if (a && existsSync(a.path)) files[`audio/${r.audio.file}`] = [readFileSync(a.path), { level: 0 }]; // ο ήχος είναι ήδη συμπιεσμένος
  }
  files["archive.json"] = strToU8(JSON.stringify({ format: ARCHIVE_FORMAT, version: ARCHIVE_VERSION, exportedAt: new Date().toISOString(), songs: songList, recordings: recList }, null, 2));
  return { zip: zipSync(files), songs: songList.length, recordings: recList.length };
}

/** Διαβάζει .zip και προσθέτει ό,τι λείπει. Ό,τι υπάρχει ήδη (ίδιο id) δεν αλλάζει. */
export function importArchive(memory, buffer) {
  let files;
  try {
    files = unzipSync(new Uint8Array(buffer));
  } catch {
    throw new Error("Δεν είναι έγκυρο αρχείο .zip.");
  }
  if (!files["archive.json"]) throw new Error("Το .zip δεν είναι αρχείο αυτής της εφαρμογής (λείπει το archive.json).");
  const data = JSON.parse(strFromU8(files["archive.json"]));
  if (data.format !== ARCHIVE_FORMAT || data.version > ARCHIVE_VERSION) throw new Error("Άγνωστη μορφή ή νεότερη έκδοση αρχείου.");
  let songs = 0, recordings = 0, audio = 0;
  for (const s of data.songs || []) if (memory.importSong(s)) songs++;
  for (const r of data.recordings || []) {
    if (!memory.importRecording(r)) continue;
    recordings++;
    const bytes = r.audio && files[`audio/${r.audio.file}`];
    if (bytes && memory.saveAudio(r.id, Buffer.from(bytes), r.audio.mime)) audio++;
  }
  return { songs, recordings, audio };
}
