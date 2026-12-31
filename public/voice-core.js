// Η φωνή σου: έκταση (χαμηλότερη–ψηλότερη νότα) και ο τόνος που ταιριάζει σε ένα τραγούδι.
// Χωρίς εξαρτήσεις: τρέχει σε διακομιστή, browser και τεστ.

const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const MAX_SHIFT = 6; // μεταφορά έως ±6 ημιτόνια (πέρα από αυτό είναι ίδιο με την άλλη κατεύθυνση)
const NOTE_RE = /^([A-G])(#|b)?(-?\d)$/;

/** "A2" → 45, "C#4" → 61, "Bb3" → 58· null αν δεν είναι νότα. */
export function noteToMidi(name) {
  const m = NOTE_RE.exec(String(name ?? "").trim());
  if (!m) return null;
  return (Number(m[3]) + 1) * 12 + PC[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
}

export function midiToNote(midi) {
  return NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}

export function isNote(name) {
  return noteToMidi(name) !== null;
}

/** Έκταση από μια λίστα νοτών (π.χ. τη μελωδία μιας ηχογράφησης). */
export function rangeOf(notes) {
  const m = notes.map(noteToMidi).filter((x) => x !== null);
  if (!m.length) return null;
  return { low: midiToNote(Math.min(...m)), high: midiToNote(Math.max(...m)) };
}

/** Η νότα που τραγουδήθηκε: η διάμεση από τις μετρήσεις (σε MIDI), για να μη μετράνε τα σκαμπανεβάσματα. */
export function sungNote(midis) {
  const v = midis.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return v.length ? Math.round(v[Math.floor(v.length / 2)]) : null;
}

/**
 * Πόσα ημιτόνια να μεταφερθεί ένα τραγούδι με έκταση `song` ώστε να πέφτει μέσα στη φωνή `voice`.
 * Δοκιμάζει και μία οκτάβα πάνω/κάτω (αντρική ↔ γυναικεία φωνή): οι συγχορδίες είναι ίδιες.
 * Επιστρέφει { semitones, fits, outside } ή null.
 */
export function suggestTranspose(song, voice) {
  const sl = noteToMidi(song?.low), sh = noteToMidi(song?.high);
  const vl = noteToMidi(voice?.low), vh = noteToMidi(voice?.high);
  if ([sl, sh, vl, vh].includes(null) || sh < sl || vh < vl) return null;
  const vCenter = (vl + vh) / 2;
  let best = null;
  for (let n = -MAX_SHIFT + 1; n <= MAX_SHIFT; n++) {
    for (const oct of [-12, 0, 12]) {
      const lo = sl + n + oct, hi = sh + n + oct;
      const outside = Math.max(0, vl - lo) + Math.max(0, hi - vh);
      const off = Math.abs((lo + hi) / 2 - vCenter);
      // πρώτα να χωρά, μετά όσο λιγότερη μεταφορά, και τελευταίο το κέντρο της φωνής
      const score = outside * 100 + Math.abs(n) * 3 + off * 0.5;
      if (!best || score < best.score) best = { semitones: n, fits: outside === 0, outside, score };
    }
  }
  const { score, ...r } = best;
  return r;
}
