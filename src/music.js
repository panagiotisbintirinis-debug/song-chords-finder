// Μουσικά εργαλεία πάνω στη musictheoryjs: μεταφορά τόνου, θέσεις στην κιθάρα, κάποτο, έλεγχος τόνου.
import { chordShapes, formatChordShape, suggestCapo, detectProgressionKey, tryParseChordSymbol } from "musictheoryjs";

const SHARPS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLATS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// Τόνοι που γράφονται με υφέσεις (μείζονες και σχετικοί ελάσσονες).
const FLAT_KEYS = new Set(["F", "Bb", "Eb", "Ab", "Db", "Gb", "Dm", "Gm", "Cm", "Fm", "Bbm", "Ebm"]);

const CHORD_RE = /^([A-G])([#b]?)(.*?)(?:\/([A-G])([#b]?))?$/;

function pitchClass(letter, acc) {
  return (PC[letter] + (acc === "#" ? 1 : acc === "b" ? -1 : 0) + 12) % 12;
}

/** Είναι αναγνωρίσιμη συγχορδία; (το "N.C." = χωρίς συγχορδία, δεκτό) */
export function isChord(symbol) {
  if (typeof symbol !== "string") return false;
  const s = symbol.trim();
  return s === "N.C." || tryParseChordSymbol(s) !== null;
}

/** Μεταφέρει μία συγχορδία κατά `semitones`. `flats` διαλέγει γραφή με υφέσεις. */
export function transposeChord(symbol, semitones, flats = false) {
  const s = String(symbol).trim();
  const m = CHORD_RE.exec(s);
  if (!m || s === "N.C.") return s;
  const names = flats ? FLATS : SHARPS;
  const shift = (l, a) => names[(pitchClass(l, a) + semitones + 120) % 12];
  const root = shift(m[1], m[2]);
  const bass = m[4] ? "/" + shift(m[4], m[5]) : "";
  return root + m[3] + bass;
}

/** Μεταφέρει τόνο τύπου "G", "Em", "F# minor" κ.λπ. και λέει αν γράφεται με υφέσεις. */
export function transposeKey(key, semitones) {
  if (!key) return { key: null, flats: false };
  const m = /^([A-G])([#b]?)\s*(m|min|minor|major|maj)?/i.exec(key.trim());
  if (!m) return { key, flats: false };
  const minor = /^m(in(or)?)?$/i.test(m[3] || "") && m[3] !== "M";
  const pc = (pitchClass(m[1].toUpperCase(), m[2]) + semitones + 120) % 12;
  const flatName = FLATS[pc] + (minor ? "m" : "");
  const flats = FLAT_KEYS.has(flatName);
  const name = (flats ? FLATS : SHARPS)[pc] + (minor ? "m" : "");
  return { key: name, flats };
}

/** Θέση στην κιθάρα (π.χ. "x32010") ή null. */
export function guitarShape(symbol, instrument = "guitar") {
  if (!isChord(symbol) || symbol === "N.C.") return null;
  try {
    const shapes = chordShapes(symbol, { instrument });
    if (!shapes.length) return null;
    const s = shapes[0];
    return { text: formatChordShape(s), frets: s.frets, baseFret: s.baseFret, barres: s.barres };
  } catch {
    return null;
  }
}

/** Μοναδικές συγχορδίες με τη σειρά που εμφανίζονται. */
export function uniqueChords(sections) {
  const seen = new Set();
  for (const sec of sections || []) for (const c of sec.chords || []) if (c !== "N.C.") seen.add(c);
  return [...seen];
}

/** Προτεινόμενο κάποτο για εύκολες θέσεις, ή null. */
export function capoSuggestion(chords) {
  const valid = chords.filter((c) => isChord(c));
  if (!valid.length) return null;
  try {
    const best = suggestCapo(valid)[0];
    if (!best) return null;
    return { capo: best.capo, shapes: best.chords.map((c) => ({ chord: c.chord, play: c.shape })) };
  } catch {
    return null;
  }
}

/** Ο τόνος όπως τον βγάζει η ίδια η αρμονία (για διασταύρωση με αυτόν που βρέθηκε online). */
export function detectKeyFromChords(chords) {
  const valid = chords.filter((c) => isChord(c));
  if (!valid.length) return null;
  try {
    const r = detectProgressionKey(valid)[0];
    return r ? r.key.toString() : null;
  } catch {
    return null;
  }
}

/** Ολόκληρο τραγούδι σε άλλον τόνο, με θέσεις για το όργανο. */
export function arrange(song, semitones = 0, instrument = "guitar") {
  const { key, flats } = transposeKey(song.key, semitones);
  const sections = (song.sections || []).map((sec) => ({
    ...sec,
    chords: (sec.chords || []).map((c) => transposeChord(c, semitones, flats)),
  }));
  const chords = uniqueChords(sections);
  return {
    key,
    semitones,
    sections,
    shapes: Object.fromEntries(chords.map((c) => [c, guitarShape(c, instrument)])),
    capo: instrument === "guitar" ? capoSuggestion(chords) : null,
    detectedKey: detectKeyFromChords(chords),
  };
}
