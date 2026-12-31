// Μικρόφωνο → συγχορδία που ακούγεται → θέση στο τραγούδι· και στίχοι από την αναγνώριση φωνής του browser.
import { hearChord, Follower } from "./listen-core.js";

const FRAME_MS = 350; // κάθε πόσο ακούμε
const FFT = 8192; // μέγεθος παραθύρου ήχου

export class Listener {
  constructor({ sections, chords, onChord, onPosition, onLyrics, onError, lang = "el-GR" }) {
    Object.assign(this, { chords, onChord, onPosition, onLyrics, onError, lang });
    this.follower = new Follower(sections);
    this.current = null;
    this.lines = []; // [{ chord, text }]
  }

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = FFT;
    src.connect(this.analyser);
    const buf = new Float32Array(FFT);
    this.timer = setInterval(() => {
      this.analyser.getFloatTimeDomainData(buf);
      const heard = hearChord(buf, this.ctx.sampleRate, this.chords);
      if (heard) {
        this.current = heard.chord;
        this.onChord?.(heard);
        this.onPosition?.(this.follower.hear(heard.chord));
      }
    }, FRAME_MS);
    this.startSpeech();
  }

  // Στίχοι: η αναγνώριση φωνής του browser (Chrome / Edge / Safari). Κάθε φράση παίρνει τη συγχορδία που ακουγόταν.
  startSpeech() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { this.onError?.("Ο browser δεν έχει αναγνώριση φωνής — οι στίχοι δεν θα γραφτούν (δοκίμασε Chrome ή Edge)."); return; }
    const rec = new SR();
    rec.lang = this.lang;
    rec.continuous = true;
    rec.interimResults = true;
    let chordAtStart = null;
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (chordAtStart === null) chordAtStart = this.current;
        if (r.isFinal) {
          this.lines.push({ chord: chordAtStart, text: r[0].transcript.trim() });
          chordAtStart = null;
        } else interim += r[0].transcript;
      }
      this.onLyrics?.(this.lines, interim ? { chord: chordAtStart ?? this.current, text: interim } : null);
    };
    rec.onerror = (e) => { if (e.error !== "no-speech" && e.error !== "aborted") this.onError?.(`Αναγνώριση φωνής: ${e.error}`); };
    rec.onend = () => { if (this.running) try { rec.start(); } catch { /* ξαναξεκινά μόνη της */ } };
    this.rec = rec;
    this.running = true;
    rec.start();
  }

  stop() {
    this.running = false;
    clearInterval(this.timer);
    this.rec?.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close();
  }
}
