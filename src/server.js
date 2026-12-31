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
  app.use(express.json({ limit: "2mb" })); // οι ηχογραφήσεις σε γραμμένη μορφή χωρούν άνετα
  app.use(express.static(join(ROOT, "public")));
  // Η musictheoryjs για τον browser (ακρόαση από το μικρόφωνο).
  app.use("/vendor/musictheoryjs", express.static(join(ROOT, "node_modules", "musictheoryjs", "dist")));

  const view = (song, semitones) => {
    const t = Number.isInteger(semitones) ? semitones : song.transpose || 0;
    return { ...song, arrangement: arrange(song, t, memory.prefs().instrument) };
  };

  // Από τη μνήμη, αλλιώς αναζήτηση online. Επιστρέφει { status, body }.
  async function lookup(q, fresh) {
    let song = fresh ? null : memory.find(q);
    const fromMemory = Boolean(song);
    if (!song) {
      const found = await finder.find(q, memory.prefs());
      if (!found.found) return { status: 404, body: { error: found.notes || "Δεν βρέθηκε το τραγούδι.", song: found } };
      song = memory.put(q, found);
    }
    memory.addHistory(q, song.id);
    return { status: 200, body: { fromMemory, song: view(song) } };
  }

  app.get("/api/search", async (req, res) => {
    const q = String(req.query.q || "").trim();
    if (!q || q.length > MAX_QUERY) return res.status(400).json({ error: "Γράψε τίτλο τραγουδιού (έως 200 χαρακτήρες)." });
    try {
      const { status, body } = await lookup(q, req.query.refresh === "1");
      res.status(status).json(body);
    } catch (err) {
      console.error(err);
      res.status(502).json({ error: `Η αναζήτηση απέτυχε: ${err.message}` });
    }
  });

  // Αναγνώριση: στίχοι + συγχορδίες που άκουσε το μικρόφωνο → ποιο τραγούδι → τα στοιχεία του.
  app.post("/api/identify", async (req, res) => {
    const { lyrics, chords, bpm } = req.body || {};
    const heard = {
      lyrics: typeof lyrics === "string" ? lyrics.trim().slice(0, 1000) : "",
      chords: Array.isArray(chords) ? chords.filter((c) => typeof c === "string").slice(0, 40) : [],
      bpm: Number.isFinite(bpm) ? Math.round(bpm) : null,
    };
    if (!heard.lyrics && heard.chords.length < 3) return res.status(400).json({ error: "Δεν ακούστηκε αρκετό τραγούδι. Δυνάμωσε τον ήχο και ξαναδοκίμασε." });
    try {
      const id = await finder.identify(heard);
      if (!id.found) return res.status(404).json({ error: `Δεν αναγνωρίστηκε. ${id.reason || ""}`.trim(), identified: id });
      const { status, body } = await lookup(`${id.title} ${id.artist}`, false);
      res.status(status).json({ ...body, identified: id });
    } catch (err) {
      console.error(err);
      res.status(502).json({ error: `Η αναγνώριση απέτυχε: ${err.message}` });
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

  app.get("/api/recordings", (req, res) => res.json({ recordings: memory.recordings(req.query.song).map(({ melody, tab, ...r }) => r) }));
  app.post("/api/recordings", (req, res) => res.status(201).json({ recording: memory.addRecording(req.body || {}) }));
  app.get("/api/recordings/:id", (req, res) => {
    const r = memory.getRecording(req.params.id);
    return r ? res.json({ recording: r }) : res.status(404).json({ error: "Δεν υπάρχει αυτή η ηχογράφηση." });
  });
  app.patch("/api/recordings/:id", (req, res) => {
    const r = memory.renameRecording(req.params.id, req.body?.title);
    return r ? res.json({ recording: r }) : res.status(404).json({ error: "Δεν υπάρχει αυτή η ηχογράφηση." });
  });
  app.delete("/api/recordings/:id", (req, res) => res.json({ removed: memory.removeRecording(req.params.id) }));

  app.get("/api/prefs", (_req, res) => res.json(memory.prefs()));
  app.put("/api/prefs", (req, res) => res.json(memory.setPrefs(req.body)));

  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const memory = new Memory(process.env.SONG_MEMORY || join(ROOT, "data", "memory.json"));
  const port = Number(process.env.PORT) || 3000;
  createApp({ memory, finder: new SongFinder() }).listen(port, () => console.log(`Άνοιξε http://localhost:${port}`));
}
