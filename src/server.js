// Διακομιστής: η σελίδα, η αναζήτηση και η μνήμη.
import express from "express";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { Memory } from "./memory.js";
import { SongFinder } from "./finder.js";
import { createApi } from "../public/api-core.js";
import { exportArchive, importArchive } from "./archive.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

export function createApp({ memory, finder }) {
  const app = express();
  app.use(express.json({ limit: "2mb" })); // οι ηχογραφήσεις σε γραμμένη μορφή χωρούν άνετα
  app.use(express.static(join(ROOT, "public")));
  // Η musictheoryjs για τον browser (ακρόαση από το μικρόφωνο).
  app.use("/vendor/musictheoryjs", express.static(join(ROOT, "node_modules", "musictheoryjs", "dist")));

  const api = createApi({ memory, finder });
  const { ids } = api;

  // Ο ήχος της ηχογράφησης (έως 100 MB ανά αρχείο).
  app.put("/api/recordings/:id/audio", express.raw({ type: "audio/*", limit: "100mb" }), (req, res) => {
    const mime = String(req.headers["content-type"] || "").split(";")[0];
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: "Δεν ήρθε ήχος." });
    const r = memory.saveAudio(req.params.id, req.body, mime);
    return r ? res.json({ recording: r }) : res.status(400).json({ error: "Άγνωστη ηχογράφηση ή μορφή ήχου." });
  });
  app.get("/api/recordings/:id/audio", (req, res) => {
    const a = memory.audioPath(req.params.id);
    if (!a) return res.status(404).json({ error: "Δεν υπάρχει ήχος." });
    res.type(a.mime).sendFile(a.path);
  });

  app.post("/api/archive/export", (req, res) => {
    const { zip, songs, recordings } = exportArchive(memory, { songs: ids(req.body?.songs), recordings: ids(req.body?.recordings) });
    const name = `songs-archive-${new Date().toISOString().slice(0, 10)}.zip`;
    res.set({ "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${name}"`, "X-Songs": songs, "X-Recordings": recordings });
    res.send(Buffer.from(zip));
  });

  app.post("/api/archive/import", express.raw({ type: ["application/zip", "application/x-zip-compressed", "application/octet-stream"], limit: "2gb" }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: "Δεν ήρθε αρχείο." });
    try {
      res.json(await importArchive(memory, req.body));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Όλες οι υπόλοιπες διαδρομές /api/* από το κοινό api-core.
  app.use("/api", async (req, res, next) => {
    const url = new URL(req.originalUrl, "http://x");
    const r = await api.handle(req.method, url.pathname, url.searchParams, req.body);
    if (!r) return next();
    res.status(r.status).json(r.json);
  });

  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const memory = new Memory(process.env.SONG_MEMORY || join(ROOT, "data", "memory.json"));
  const port = Number(process.env.PORT) || 3000;
  createApp({ memory, finder: new SongFinder() }).listen(port, () => console.log(`Άνοιξε http://localhost:${port}`));
}
