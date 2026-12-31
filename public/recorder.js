// Ηχογράφηση (της κιθάρας σου ή για αναγνώριση τραγουδιού) και μετατροπή σε γραμμένη μορφή (στο παρασκήνιο).
import { openSource, closeSource } from "./audio-source.js";
import { MAX_SECONDS } from "./transcribe-core.js";

export class Recorder {
  async start({ onTick, source = "mic" } = {}) {
    this.src = await openSource(source);
    this.ctx = new AudioContext();
    await this.ctx.audioWorklet.addModule(new URL("./recorder-worklet.js", import.meta.url));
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
    // Ο ήχος κρατιέται και συμπιεσμένος (Opus), για να αποθηκευτεί με την ηχογράφηση.
    this.encoded = [];
    const mime = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"].find((m) => window.MediaRecorder?.isTypeSupported?.(m));
    if (mime) {
      this.media = new MediaRecorder(new MediaStream([this.src.track]), { mimeType: mime });
      this.media.ondataavailable = (e) => e.data.size && this.encoded.push(e.data);
      this.media.start(1000);
    }
    this.started = Date.now();
  }

  /** Σταματά και επιστρέφει { samples, sampleRate, audio } (audio: Blob ή null). */
  async stop() {
    this.node?.disconnect();
    let audio = null;
    if (this.media && this.media.state !== "inactive") {
      const done = new Promise((r) => { this.media.onstop = r; });
      this.media.stop();
      await done;
      audio = new Blob(this.encoded, { type: this.media.mimeType.split(";")[0] });
    }
    closeSource(this.src);
    const sampleRate = this.ctx.sampleRate;
    await this.ctx.close();
    const samples = new Float32Array(this.length);
    let at = 0;
    for (const c of this.chunks) { samples.set(c, at); at += c.length; }
    this.chunks = [];
    return { samples, sampleRate, audio };
  }
}

/** Στέλνει τον ήχο στον Worker και επιστρέφει τη γραμμένη μορφή. */
export function transcribe(samples, sampleRate, instrument) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL("./transcribe-worker.js", import.meta.url), { type: "module" });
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
