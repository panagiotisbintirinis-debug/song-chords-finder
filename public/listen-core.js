// Ακρόαση: ποια συγχορδία ακούγεται (από τις συγχορδίες του τραγουδιού) και πού βρισκόμαστε στο τραγούδι.
// Τρέχει και στον browser και στο Node (για τα τεστ).
import { chromagram, Chord } from "musictheoryjs";

export const SILENCE_RMS = 0.01; // κάτω από αυτή την ένταση θεωρούμε σιωπή
export const MIN_SCORE = 0.55; // ελάχιστη ομοιότητα για να δεχτούμε συγχορδία
export const CONFIRM_FRAMES = 2; // πόσα συνεχόμενα παράθυρα χρειάζονται για αλλαγή θέσης
export const LOOKAHEAD = 4; // πόσες συγχορδίες μπροστά ψάχνει όταν αλλάζει η συγχορδία

/** Πρότυπο 12 φθόγγων για μια συγχορδία (η βάση μετρά λίγο περισσότερο). */
export function chordTemplate(symbol) {
  const t = new Array(12).fill(0);
  try {
    const tones = Chord.from(symbol).tones;
    tones.forEach((n, i) => { t[((n.midi % 12) + 12) % 12] = i === 0 ? 1.5 : 1; });
  } catch {
    return null;
  }
  return t;
}

function cosine(a, b) {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < 12; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

export function rms(samples) {
  let s = 0;
  for (const v of samples) s += v * v;
  return Math.sqrt(s / samples.length);
}

/** Η πιο πιθανή συγχορδία από τις υποψήφιες για ένα κομμάτι ήχου, ή null (σιωπή / αβέβαιο). */
export function hearChord(samples, sampleRate, candidates) {
  if (rms(samples) < SILENCE_RMS) return null;
  const chroma = chromagram(samples, sampleRate);
  let best = null;
  for (const c of candidates) {
    const t = chordTemplate(c);
    if (!t) continue;
    const score = cosine(chroma, t);
    if (!best || score > best.score) best = { chord: c, score };
  }
  return best && best.score >= MIN_SCORE ? best : null;
}

/** Το τραγούδι ως σειρά συγχορδιών, με τις επαναλήψεις ανοιγμένες. */
export function flatten(sections) {
  const seq = [];
  sections.forEach((sec, s) => {
    for (let r = 0; r < Math.max(1, sec.repeat || 1); r++) {
      sec.chords.forEach((chord, c) => seq.push({ section: s, index: c, pass: r, chord }));
    }
  });
  return seq;
}

/** Παρακολουθεί τη θέση στο τραγούδι από τις συγχορδίες που ακούγονται. */
export class Follower {
  constructor(sections) {
    this.seq = flatten(sections);
    this.pos = 0;
    this.pending = null;
    this.count = 0;
  }

  get current() {
    return this.seq[this.pos] || null;
  }

  /** Δίνεις τη συγχορδία που ακούστηκε· επιστρέφει την τρέχουσα θέση. */
  hear(chord) {
    if (!chord || !this.seq.length || chord === this.current?.chord) {
      this.pending = null;
      return this.current;
    }
    let target = -1;
    for (let k = 1; k <= LOOKAHEAD && this.pos + k < this.seq.length; k++) {
      if (this.seq[this.pos + k].chord === chord) { target = this.pos + k; break; }
    }
    if (target < 0) target = this.seq.findIndex((e) => e.chord === chord); // χαθήκαμε: από την αρχή
    if (target < 0) return this.current;
    if (this.pending === target) this.count++;
    else { this.pending = target; this.count = 1; }
    if (this.count >= CONFIRM_FRAMES) { this.pos = target; this.pending = null; }
    return this.current;
  }

  reset() {
    this.pos = 0;
    this.pending = null;
  }
}
