// Η ανάλυση της ηχογράφησης τρέχει εδώ, για να μην παγώνει η σελίδα.
import * as lib from "/vendor/musictheoryjs/index.js";
import { transcribeRecording } from "./transcribe-core.js";

self.onmessage = (e) => {
  const { samples, sampleRate, instrument } = e.data;
  try {
    self.postMessage({ ok: true, result: transcribeRecording(lib, samples, sampleRate, { instrument }) });
  } catch (err) {
    self.postMessage({ ok: false, error: err.message });
  }
};
