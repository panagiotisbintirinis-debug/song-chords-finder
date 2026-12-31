// Ηχογράφηση → γραμμένη μορφή: τέμπο, συγχορδίες στο χρόνο, μελωδία σε ταμπλατούρα.
// Η βιβλιοθήκη (musictheoryjs) δίνεται ως όρισμα, ώστε ο ίδιος κώδικας να τρέχει σε Worker και σε Node.

export const ANALYSIS_RATE = 22050; // Hz· η ανάλυση γίνεται σε αυτή τη συχνότητα
export const DEFAULT_BPM = 90; // όταν το τέμπο δεν βγαίνει με σιγουριά
export const MIN_TEMPO_CONFIDENCE = 0.2; // κάτω από αυτό αγνοούμε το τέμπο που βρέθηκε
export const BEATS_PER_BAR = 4; // μέτρο 4/4 για το γραμμένο φύλλο
export const MAX_SECONDS = 300; // μέγιστη διάρκεια ηχογράφησης (5 λεπτά)

/** Ενώνει ίδιες διαδοχικές συγχορδίες και απορροφά όσες κρατούν λιγότερο από έναν χτύπο. */
export function cleanChords(segments, bpm) {
  const beat = 60 / bpm;
  const out = [];
  for (const s of segments) {
    const symbol = s.chord ? s.symbol : "N.C.";
    const last = out[out.length - 1];
    if (last && (last.symbol === symbol || s.end - s.start < beat)) { last.end = s.end; continue; }
    out.push({ symbol, start: s.start, end: s.end });
  }
  // η πρώτη μπορεί να είναι πολύ σύντομη: τη δίνουμε στην επόμενη
  if (out.length > 1 && out[0].end - out[0].start < beat) { out[1].start = out[0].start; out.shift(); }
  return out
    .filter((c, i, a) => !(c.symbol === "N.C." && (i === 0 || i === a.length - 1)))
    .map((c) => ({ ...c, beat: Math.round((c.start / beat) * 2) / 2, beats: Math.max(1, Math.round((c.end - c.start) / beat)) }));
}

/** Φύλλο συγχορδιών σε μέτρα: "| C . . . | G . . . |" */
export function chordSheet(chords, beatsPerBar = BEATS_PER_BAR) {
  if (!chords.length) return "";
  const slots = [];
  const first = chords[0].beat;
  for (const c of chords) {
    const at = Math.round(c.beat - first);
    for (let i = 0; i < c.beats; i++) slots[at + i] = i === 0 ? c.symbol : ".";
  }
  const bars = [];
  for (let i = 0; i < slots.length; i += beatsPerBar) {
    bars.push(Array.from({ length: beatsPerBar }, (_, k) => slots[i + k] ?? ".").join(" "));
  }
  const lines = [];
  for (let i = 0; i < bars.length; i += 4) lines.push("| " + bars.slice(i, i + 4).join(" | ") + " |");
  return lines.join("\n");
}

/** Αναλύει μονοφωνικό ήχο. `samples` σε ANALYSIS_RATE. */
export function transcribeRecording(lib, samples, sampleRate, { instrument = "guitar" } = {}) {
  if (sampleRate !== ANALYSIS_RATE) { samples = lib.resample(samples, sampleRate, ANALYSIS_RATE); sampleRate = ANALYSIS_RATE; }
  if (samples.length > MAX_SECONDS * sampleRate) samples = samples.subarray(0, MAX_SECONDS * sampleRate);
  const duration = samples.length / sampleRate;

  const tempo = lib.detectTempo(samples, sampleRate);
  const bpm = tempo.confidence >= MIN_TEMPO_CONFIDENCE ? Math.round(tempo.bpm) : DEFAULT_BPM;
  const toBeats = (sec) => (sec * bpm) / 60;

  const chords = cleanChords(lib.detectAudioChords(samples, sampleRate), bpm);

  const raw = lib.transcribeMelody(samples, sampleRate);
  const quantized = raw.length ? lib.quantizeStream(raw, "8", bpm) : [];
  const melody = quantized.map((e) => ({
    note: String(e.pitch),
    start: Math.round(toBeats(e.start) * 4) / 4,
    duration: Math.max(0.25, Math.round(toBeats(e.duration) * 4) / 4),
  }));

  let tab = "";
  if (melody.length) {
    try {
      const tl = lib.tabFingering(melody.map((n) => ({ pitch: n.note, start: n.start, duration: n.duration })), { instrument, maxFret: 15 });
      tab = lib.renderTab(tl, { meter: `${BEATS_PER_BAR}/4` });
    } catch {
      tab = ""; // νότες εκτός εμβέλειας του οργάνου
    }
  }
  return { bpm, duration: Math.round(duration * 10) / 10, chords, sheet: chordSheet(chords), melody, tab };
}

/** Ήχος για να ακούσεις τι γράφτηκε: μελωδία + συγχορδίες (χαμηλά). */
export function renderPlayback(lib, rec, sampleRate = 44100) {
  const events = rec.melody.map((n) => ({ pitch: n.note, start: n.start, duration: n.duration, velocity: 100 }));
  for (const c of rec.chords) {
    if (c.symbol === "N.C.") continue;
    try {
      for (const t of lib.Chord.from(c.symbol).tones) {
        events.push({ pitch: lib.note(t.toString()).transpose(-12), start: c.beat, duration: c.beats, velocity: 45 });
      }
    } catch { /* άγνωστη συγχορδία: παραλείπεται */ }
  }
  return events.length ? lib.renderStream(events, { sampleRate, tempo: rec.bpm }) : new Float32Array(0);
}
