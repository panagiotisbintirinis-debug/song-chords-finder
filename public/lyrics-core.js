// Στίχοι με συγχορδίες: κάθε γραμμή είναι { text, chords: [{ at, chord }] }, όπου `at` = ποια λέξη (από 0)
// παίρνει τη συγχορδία από πάνω. Οι συγχορδίες κρατιούνται στον αρχικό τόνο· η μεταφορά γίνεται στην εμφάνιση.
// Χωρίς εξαρτήσεις: διακομιστής, browser και τεστ.
import { transposeChord } from "./chords-core.js";

export const MAX_LINES = 400; // πόσες γραμμές στίχων κρατά ένα τραγούδι
export const MAX_LINE = 300; // χαρακτήρες ανά γραμμή
const MAX_CHORD = 16; // χαρακτήρες ανά συγχορδία
// Συγχορδία σε διεθνή συμβολισμό: ρίζα, αλλοίωση, ποιότητα/επεκτάσεις, προαιρετικό μπάσο. Και N.C.
const CHORD_TOKEN = /^(?:N\.?C\.?|[A-G][#b]?(?:maj|min|m|M|dim|aug|sus|add|ø|°|\+|-)?[0-9]*(?:(?:maj|min|sus|add|dim|aug|b|#|\+|-|M)?[0-9]*)*(?:\([^)]*\))?(?:\/[A-G][#b]?)?)$/;

export const isChordToken = (t) => CHORD_TOKEN.test(t);
export const words = (text) => String(text).split(/\s+/).filter(Boolean);

/** Γραμμή που έχει μόνο συγχορδίες (και | ή -), όπως στα φύλλα «συγχορδίες πάνω από στίχους». */
function isChordLine(line) {
  const toks = line.trim().split(/\s+/).filter((t) => t && !/^[|\-/.x]+$/i.test(t));
  return toks.length > 0 && toks.every(isChordToken);
}

/** Η λέξη που καλύπτει ή ακολουθεί τη στήλη `col` (για συγχορδίες γραμμένες πάνω από τη γραμμή). */
function wordAtColumn(text, col) {
  const starts = [];
  for (const m of text.matchAll(/\S+/g)) starts.push([m.index, m.index + m[0].length]);
  if (!starts.length) return 0;
  for (let i = 0; i < starts.length; i++) if (col < starts[i][1]) return i;
  return starts.length - 1;
}

/**
 * Διαβάζει ό,τι επικόλλησε ο χρήστης:
 * - σκέτους στίχους·
 * - ChordPro: «[Am]Κάποια [F]λόγια»·
 * - συγχορδίες σε δική τους γραμμή πάνω από τους στίχους (όπως στις σελίδες με συγχορδίες).
 */
export function parseSheet(input) {
  const raw = String(input ?? "").replace(/\r/g, "").split("\n").map((l) => l.replace(/\t/g, "    ").replace(/\s+$/, ""));
  const out = [];
  for (let i = 0; i < raw.length && out.length < MAX_LINES; i++) {
    const line = raw[i];
    if (!line.trim()) { if (out.length && out[out.length - 1].text !== "") out.push({ text: "", chords: [] }); continue; }
    if (/\[[^\]]+\]/.test(line)) { out.push(parseChordPro(line)); continue; }
    if (isChordLine(line)) {
      const next = raw[i + 1];
      const cols = [...line.matchAll(/\S+/g)].filter((m) => isChordToken(m[0])).map((m) => [m.index, m[0]]);
      if (next !== undefined && next.trim() && !isChordLine(next) && !/\[[^\]]+\]/.test(next)) {
        const text = next.trim().slice(0, MAX_LINE);
        const shift = next.length - next.trimStart().length;
        const chords = [];
        for (const [col, chord] of cols) {
          const at = wordAtColumn(text, Math.max(0, col - shift));
          if (!chords.some((c) => c.at === at)) chords.push({ at, chord: chord.slice(0, MAX_CHORD) });
          else words(text).length > at + 1 && chords.push({ at: at + 1, chord: chord.slice(0, MAX_CHORD) });
        }
        out.push({ text, chords: dedupe(chords) });
        i++;
      } else {
        // Συγχορδίες χωρίς στίχο (εισαγωγή, γέφυρα): γραμμή μόνο με συγχορδίες.
        out.push({ text: "", chords: cols.map(([, chord], at) => ({ at, chord: chord.slice(0, MAX_CHORD) })), only: true });
      }
      continue;
    }
    out.push({ text: line.trim().slice(0, MAX_LINE), chords: [] });
  }
  while (out.length && !out[out.length - 1].text && !out[out.length - 1].chords.length) out.pop();
  return out;
}

function parseChordPro(line) {
  let text = "";
  const marks = [];
  for (const part of line.split(/(\[[^\]]+\])/)) {
    const m = /^\[([^\]]+)\]$/.exec(part);
    if (m) marks.push([text.length, m[1].trim().slice(0, MAX_CHORD)]);
    else text += part;
  }
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return { text: "", chords: marks.map(([, chord], at) => ({ at, chord })), only: true };
  const lead = text.length - text.trimStart().length;
  return { text: clean.slice(0, MAX_LINE), chords: dedupe(marks.map(([pos, chord]) => ({ at: wordAtColumn(clean, Math.max(0, pos - lead)), chord }))) };
}

function dedupe(chords) {
  const seen = new Map();
  for (const c of chords) seen.set(c.at, c);
  return [...seen.values()].sort((a, b) => a.at - b.at);
}

export const hasChords = (lines) => lines.some((l) => l.chords.length);

/** Ελέγχει και καθαρίζει γραμμές που ήρθαν από έξω (αποθήκευση, εισαγωγή αρχείου). */
export function cleanLines(lines) {
  if (!Array.isArray(lines)) return null;
  return lines.slice(0, MAX_LINES).map((l) => {
    const text = String(l?.text ?? "").slice(0, MAX_LINE);
    const n = Math.max(words(text).length, 1);
    const only = Boolean(l?.only) || !text;
    const chords = Array.isArray(l?.chords)
      ? l.chords.filter((c) => Number.isInteger(c?.at) && c.at >= 0 && (only || c.at < n) && typeof c.chord === "string" && c.chord.trim())
        .map((c) => ({ at: c.at, chord: c.chord.trim().slice(0, MAX_CHORD) }))
      : [];
    return only && !text ? { text: "", chords: dedupe(chords), only: true } : { text, chords: dedupe(chords) };
  });
}

/** Βάζει τις θέσεις που πρότεινε το Claude ({ line, word, chord }) πάνω σε σκέτους στίχους. */
export function applyPlacements(lines, placements) {
  const out = lines.map((l) => ({ ...l, chords: [...l.chords] }));
  for (const p of Array.isArray(placements) ? placements : []) {
    const l = out[p?.line];
    if (!l || !l.text || typeof p.chord !== "string" || !Number.isInteger(p.word)) continue;
    if (p.word < 0 || p.word >= words(l.text).length) continue;
    l.chords = dedupe([...l.chords, { at: p.word, chord: p.chord.trim().slice(0, MAX_CHORD) }]);
  }
  return out;
}

export function transposeLines(lines, semitones, flats = false) {
  if (!semitones) return lines;
  return lines.map((l) => ({ ...l, chords: l.chords.map((c) => ({ ...c, chord: transposeChord(c.chord, semitones, flats) })) }));
}

/** Απλό κείμενο «συγχορδίες πάνω από στίχους», για εξαγωγή και εκτύπωση. */
export function sheetText(lines) {
  const out = [];
  for (const l of lines) {
    if (l.only) { out.push(l.chords.map((c) => c.chord).join("   ")); continue; }
    if (!l.chords.length) { out.push(l.text); continue; }
    const ws = words(l.text);
    let top = "", bottom = "";
    ws.forEach((w, i) => {
      const c = l.chords.find((x) => x.at === i);
      const start = Math.max(bottom.length, top.length ? top.length + 1 : 0);
      bottom = bottom.padEnd(start) + w + " ";
      if (c) top = top.padEnd(start) + c.chord;
    });
    out.push(top.trimEnd(), bottom.trimEnd());
  }
  return out.join("\n");
}

/** Η ίδια μορφή σε ChordPro («[Am]λέξη»), για επεξεργασία ως κείμενο. */
export function toChordPro(lines) {
  return lines.map((l) => {
    if (l.only) return l.chords.map((c) => `[${c.chord}]`).join(" ");
    return words(l.text).map((w, i) => { const c = l.chords.find((x) => x.at === i); return c ? `[${c.chord}]${w}` : w; }).join(" ");
  }).join("\n");
}

const norm = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ");

/**
 * Σε ποια γραμμή βρίσκεται ο τραγουδιστής, από τις λέξεις που άκουσε η αναγνώριση φωνής.
 * Προτιμά γραμμές κοντά στην τρέχουσα (`from`) και μπροστά της. −1 αν δεν ταιριάζει τίποτα.
 */
export function matchLine(lines, heard, from = 0) {
  const h = words(norm(heard)).slice(-8);
  if (h.length < 2) return -1;
  let best = -1, bestScore = 0;
  lines.forEach((l, i) => {
    if (!l.text) return;
    const lw = new Set(words(norm(l.text)));
    const hits = h.filter((w) => lw.has(w)).length;
    if (!hits) return;
    const dist = i - from;
    const near = dist >= 0 && dist <= 3 ? 1 : dist < 0 && dist >= -1 ? 0.6 : 0.3;
    const score = (hits / Math.min(h.length, lw.size)) * near;
    if (score > bestScore) { bestScore = score; best = i; }
  });
  return bestScore >= 0.25 ? best : -1;
}
