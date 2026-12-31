// Διακομιστής: η σελίδα, η αναζήτηση και η μνήμη.
import express from "express";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { Memory } from "./memory.js";
import { SongFinder } from "./finder.js";
import { arrange } from "./music.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MAX_QUERY = 200; // μέγιστο μήκος αναζήτησης σε χαρακτήρες

export function createApp({ memory, finder }) {
  const app = express();
  app.use(express.json({ limit: "50kb" }));
  app.use(express.static(join(ROOT, "public")));
  // Η musictheoryjs για τον browser (ακρόαση από το μικρόφωνο).
  app.use("/vendor/musictheoryjs", express.static(join(ROOT, "node_modules", "musictheoryjs", "dist")));

  const view = (song, semitones) => {
    const t = Number.isInteger(semitones) ? semitones : song.transpose || 0;
    return { ...song, arrangement: arrange(song, t, memory.prefs().instrument) };
  };

  app.get("/api/search", async (req, res) => {
    const q = String(req.query.q || "").trim();
    if (!q || q.length > MAX_QUERY) return res.status(400).json({ error: "Γράψε τίτλο τραγουδιού (έως 200 χαρακτήρες)." });
    const fresh = req.query.refresh === "1";
    try {
      let song = fresh ? null : memory.find(q);
      const fromMemory = Boolean(song);
      if (!song) {
        const found = await finder.find(q, memory.prefs());
        if (!found.found) return res.status(404).json({ error: found.notes || "Δεν βρέθηκε το τραγούδι.", song: found });
        song = memory.put(q, found);
      }
      memory.addHistory(q, song.id);
      res.json({ fromMemory, song: view(song) });
    } catch (err) {
      console.error(err);
      res.status(502).json({ error: `Η αναζήτηση απέτυχε: ${err.message}` });
    }
  });

  app.get("/api/songs", (_req, res) => res.json({ library: memory.library(), history: memory.history() }));

  app.get("/api/songs/:id", (req, res) => {
    const s = memory.get(req.params.id);
    if (!s) return res.status(404).json({ error: "Δεν υπάρχει στη μνήμη." });
    const t = req.query.transpose !== undefined ? Number.parseInt(req.query.transpose, 10) : undefined;
    res.json({ song: view(s, t) });
  });

  app.patch("/api/songs/:id", (req, res) => {
    const s = memory.update(req.params.id, req.body || {});
    if (!s) return res.status(404).json({ error: "Δεν υπάρχει στη μνήμη." });
    res.json({ song: view(s) });
  });

  app.delete("/api/songs/:id", (req, res) => res.json({ removed: memory.remove(req.params.id) }));

  app.get("/api/prefs", (_req, res) => res.json(memory.prefs()));
  app.put("/api/prefs", (req, res) => res.json(memory.setPrefs(req.body)));

  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const memory = new Memory(process.env.SONG_MEMORY || join(ROOT, "data", "memory.json"));
  const port = Number(process.env.PORT) || 3000;
  createApp({ memory, finder: new SongFinder() }).listen(port, () => console.log(`Άνοιξε http://localhost:${port}`));
}
