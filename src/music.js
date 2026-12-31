// Μουσικά εργαλεία πάνω στη musictheoryjs: μεταφορά τόνου, θέσεις στην κιθάρα, κάποτο, έλεγχος τόνου.
import { transposeChord, transposeKey } from "../public/chords-core.js";
import { suggestTranspose } from "../public/voice-core.js";
import { chordShapes, formatChordShape, suggestCapo, detectProgressionKey, tryParseChordSymbol } from "musictheoryjs";

/** Είναι αναγνωρίσιμη συγχορδία; (το "N.C." = χωρίς συγχορδία, δεκτό) */
export function isChord(symbol) {
  if (typeof symbol !== "string") return false;
  const s = symbol.trim();
  return s === "N.C." || tryParseChordSymbol(s) !== null;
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

/** Τόνος για τη φωνή του χρήστη: { semitones, key, fits } ή null. */
export function voiceSuggestion(song, voice) {
  const s = suggestTranspose(song?.vocal_range, voice);
  if (!s) return null;
  return { ...s, key: transposeKey(song.key, s.semitones).key };
}

/** Ολόκληρο τραγούδι σε άλλον τόνο, με θέσεις για το όργανο. */
export function arrange(song, semitones = 0, instrument = "guitar", voice = null) {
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
    voice: voiceSuggestion(song, voice),
  };
}

export { transposeChord, transposeKey };
