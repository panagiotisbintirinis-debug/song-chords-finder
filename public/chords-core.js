// Μεταφορά συγχορδιών και τόνων· κοινό για διακομιστή και browser (χωρίς εξαρτήσεις).

export const SHARPS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const FLATS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// Τόνοι που γράφονται με υφέσεις (μείζονες και σχετικοί ελάσσονες).
const FLAT_KEYS = new Set(["F", "Bb", "Eb", "Ab", "Db", "Gb", "Dm", "Gm", "Cm", "Fm", "Bbm", "Ebm"]);

const CHORD_RE = /^([A-G])([#b]?)(.*?)(?:\/([A-G])([#b]?))?$/;

function pitchClass(letter, acc) {
  return (PC[letter] + (acc === "#" ? 1 : acc === "b" ? -1 : 0) + 12) % 12;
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

