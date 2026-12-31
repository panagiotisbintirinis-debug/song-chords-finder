// Ηχογράφηση (της κιθάρας σου ή για αναγνώριση τραγουδιού) και μετατροπή σε γραμμένη μορφή (στο παρασκήνιο).
import { openSource, closeSource } from "./audio-source.js";
import { MAX_SECONDS } from "./transcribe-core.js";

export class Recorder {
  async start({ onTick, source = "mic" } = {}) {
    this.src = await openSource(source);
    this.ctx = new AudioContext();
    await this.ctx.audioWorklet.addModule("/recorder-worklet.js");
    const input = this.ctx.createMediaStreamSource(new MediaStream([this.src.track]));
    this.node = new AudioWorkletNode(this.ctx, "collector");
    this.chunks = [];
    this.length = 0;
    const max = MAX_SECONDS * this.ctx.sampleRate;
    this.node.port.onmessage = (e) => {
      if (this.length >= max) return;
      this.chunks.push(e.data);
      this.length += e.data.length;
      onTick?.(this.length / this.ctx.sampleRate, this.length >= max);
    };
    input.connect(this.node);
    this.started = Date.now();
  }

  /** Σταματά και επιστρέφει { samples, sampleRate }. */
  async stop() {
    this.node?.disconnect();
    closeSource(this.src);
    const sampleRate = this.ctx.sampleRate;
    await this.ctx.close();
    const samples = new Float32Array(this.length);
    let at = 0;
    for (const c of this.chunks) { samples.set(c, at); at += c.length; }
    this.chunks = [];
    return { samples, sampleRate };
  }
}

/** Στέλνει τον ήχο στον Worker και επιστρέφει τη γραμμένη μορφή. */
export function transcribe(samples, sampleRate, instrument) {
  return new Promise((resolve, reject) => {
    const w = new Worker("/transcribe-worker.js", { type: "module" });
    w.onmessage = (e) => { w.terminate(); e.data.ok ? resolve(e.data.result) : reject(new Error(e.data.error)); };
    w.onerror = (e) => { w.terminate(); reject(new Error(e.message || "Η ανάλυση απέτυχε")); };
    w.postMessage({ samples, sampleRate, instrument }, [samples.buffer]);
  });
}

/** Γράφει ό,τι λέγεται/τραγουδιέται όσο τρέχει. Επιστρέφει { stop(): string }. */
export function captureWords(lang, track) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return { stop: () => "" };
  const rec = new SR();
  rec.lang = lang;
  rec.continuous = true;
  rec.interimResults = true;
  let finals = "", interim = "", running = true;
  rec.onresult = (e) => {
    interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finals += " " + e.results[i][0].transcript;
      else interim += " " + e.results[i][0].transcript;
    }
  };
  const begin = () => { try { track ? rec.start(track) : rec.start(); } catch { try { rec.start(); } catch { /* τρέχει */ } } };
  rec.onend = () => { if (running) begin(); };
  begin();
  return { stop: () => { running = false; rec.stop(); return (finals + interim).trim(); } };
}
