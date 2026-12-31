// Μνήμη του διακομιστή: ένα αρχείο JSON και ο ήχος σε φάκελο δίπλα του.
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { MemoryCore, songKey } from "../public/memory-core.js";

export { songKey };

const AUDIO_EXT = { "audio/webm": "webm", "audio/ogg": "ogg", "audio/wav": "wav", "audio/mp4": "m4a" }; // μορφές ήχου που δέχεται

export class Memory extends MemoryCore {
  constructor(file) {
    super(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {});
    this.file = file;
    this.audioDir = join(dirname(file), "audio");
  }

  save() {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    renameSync(tmp, this.file); // ατομική εγγραφή: δεν μένει μισό αρχείο
  }

  /** Αποθηκεύει τον ήχο μιας ηχογράφησης (webm/ogg/wav/m4a) σε αρχείο. */
  saveAudio(id, buffer, mime) {
    const r = this.getRecording(id);
    const ext = AUDIO_EXT[mime];
    if (!r || !ext) return null;
    mkdirSync(this.audioDir, { recursive: true });
    const name = `${id}.${ext}`;
    writeFileSync(join(this.audioDir, name), buffer);
    r.audio = { file: name, mime, bytes: buffer.length };
    this.save();
    return r;
  }

  audioPath(id) {
    const r = this.getRecording(id);
    return r?.audio ? { path: join(this.audioDir, r.audio.file), mime: r.audio.mime } : null;
  }

  /** Τα bytes του ήχου (για την εξαγωγή), ή null. */
  readAudio(rec) {
    const a = this.audioPath(rec.id);
    return a && existsSync(a.path) ? readFileSync(a.path) : null;
  }

  removeAudio(rec) {
    rmSync(join(this.audioDir, rec.audio.file), { force: true });
  }
}
