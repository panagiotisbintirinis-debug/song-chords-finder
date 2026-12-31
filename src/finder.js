// Αναζήτηση τραγουδιού στο διαδίκτυο με το Claude (εργαλείο web search) και επιστροφή δομημένων στοιχείων.
import Anthropic from "@anthropic-ai/sdk";

export const MODEL = process.env.SONG_MODEL || "claude-opus-5-6";
const MAX_SEARCHES = 6; // πόσες αναζητήσεις επιτρέπονται ανά τραγούδι
const MAX_RESUMES = 5; // πόσες φορές συνεχίζεται μια παύση (pause_turn)

const str = { type: "string" };
const strOrNull = { type: ["string", "null"] };

export const SONG_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["found", "title", "artist", "key", "vocal_range", "bpm", "time_signature", "capo", "tuning", "strumming", "sections", "solos", "sources", "notes"],
  properties: {
    found: { type: "boolean", description: "false αν δεν βρέθηκε αξιόπιστα το τραγούδι" },
    title: str,
    artist: str,
    key: { ...strOrNull, description: 'τόνος, π.χ. "G" ή "Em"' },
    vocal_range: {
      type: "object",
      additionalProperties: false,
      required: ["low", "high"],
      description: 'έκταση της φωνής στην αρχική εκτέλεση, π.χ. low "B2", high "E4" (null αν δεν βρεθεί)',
      properties: { low: strOrNull, high: strOrNull },
    },
    bpm: { type: ["integer", "null"] },
    time_signature: { ...strOrNull, description: 'π.χ. "4/4", "6/8", "9/8"' },
    capo: { type: ["integer", "null"] },
    tuning: { ...strOrNull, description: 'π.χ. "Standard (EADGBE)"' },
    strumming: {
      type: "object",
      additionalProperties: false,
      required: ["pattern", "description"],
      properties: {
        pattern: { ...str, description: 'μοτίβο πενιάς, π.χ. "D - D U - U D U" (D=κάτω, U=πάνω, -=παύση)' },
        description: str,
      },
    },
    sections: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "chords", "repeat"],
        properties: {
          name: { ...str, description: "Εισαγωγή, Κουπλέ, Ρεφρέν, Γέφυρα, Σόλο, Τέλος" },
          chords: { type: "array", items: str, description: "συγχορδίες με τη σειρά, μία ανά μέτρο ή αλλαγή" },
          repeat: { type: "integer" },
        },
      },
    },
    solos: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["section", "scale", "position", "techniques", "description"],
        properties: {
          section: str,
          scale: { ...str, description: 'π.χ. "A minor pentatonic"' },
          position: { ...str, description: 'π.χ. "5η θέση, τάστα 5-8"' },
          techniques: { type: "array", items: str },
          description: { ...str, description: "πώς χτίζεται το σόλο, με δικά σου λόγια" },
        },
      },
    },
    sources: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "url"],
        properties: { title: str, url: str },
      },
    },
    notes: { ...str, description: "ό,τι αβέβαιο ή διαφωνία μεταξύ πηγών" },
  },
};

export const IDENTIFY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["found", "title", "artist", "confidence", "reason"],
  properties: {
    found: { type: "boolean" },
    title: str,
    artist: str,
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    reason: { ...str, description: "γιατί πιστεύεις ότι είναι αυτό το τραγούδι" },
  },
};

export function buildIdentifyPrompt({ lyrics = "", chords = [], bpm = null }) {
  return `Η εφαρμογή άκουσε από το μικρόφωνο ένα κομμάτι τραγουδιού και θέλει να μάθει ποιο είναι.
Λέξεις που ακούστηκαν (αναγνώριση φωνής, μπορεί να έχουν λάθη): «${lyrics.slice(0, 1000)}»
Συγχορδίες που ακούστηκαν: ${chords.slice(0, 40).join(" ") || "—"}
Τέμπο περίπου: ${bpm ?? "—"} BPM

Ψάξε στο διαδίκτυο τις φράσεις των στίχων (και παραλλαγές τους, αφού η αναγνώριση κάνει λάθη) και βρες ποιο τραγούδι είναι.
Αν δεν είσαι αρκετά σίγουρος, found=false. Κείμενα στα ελληνικά.`;
}

export function buildPrompt(query, prefs = {}) {
  return `Ο χρήστης ψάχνει το τραγούδι: «${query}».
Όργανο: ${prefs.instrument || "guitar"} · επίπεδο: ${prefs.level || "intermediate"}.

1. Ψάξε στο διαδίκτυο και βρες ποιο τραγούδι εννοεί (τίτλος, καλλιτέχνης).
2. Βρες τόνο, έκταση της φωνής (χαμηλότερη και ψηλότερη νότα της μελωδίας, π.χ. B2–E4), BPM, μέτρο, κούρδισμα, κάποτο και τις συγχορδίες ανά μέρος του τραγουδιού. Σύγκρινε τουλάχιστον δύο πηγές· αν διαφωνούν, γράψ' το στο "notes".
3. Περιέγραψε τον ρυθμό με μοτίβο πενιάς.
4. Για κάθε σόλο: κλίμακα, θέση στην ταστιέρα, τεχνικές και μια σύντομη περιγραφή με δικά σου λόγια.
5. Στο "sources" βάλε τις σελίδες που χρησιμοποίησες (πραγματικά URL από την αναζήτηση).

Κανόνες: μην αντιγράφεις στίχους ούτε ολόκληρες ταμπλατούρες· δώσε συγχορδίες, ρυθμό και περιγραφή, και παράπεμψε στις πηγές για την πλήρη ταμπλατούρα.
Γράψε συγχορδίες σε διεθνή συμβολισμό (Am, F#m7, C/E). Κείμενα στα ελληνικά. Αν δεν βρεις το τραγούδι, found=false και εξήγηση στο "notes".`;
}

/** Βγάζει το JSON από το τελευταίο κείμενο της απάντησης. */
export function extractJson(content) {
  const texts = content.filter((b) => b.type === "text").map((b) => b.text);
  for (let i = texts.length - 1; i >= 0; i--) {
    const t = texts[i].trim();
    const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(t);
    const candidate = fenced ? fenced[1] : t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1);
    try {
      return JSON.parse(candidate);
    } catch {
      /* δοκίμασε το προηγούμενο κείμενο */
    }
  }
  throw new Error("Η απάντηση δεν είχε έγκυρο JSON");
}

/** URL που επέστρεψε πραγματικά η αναζήτηση (για να μη μπαίνουν πηγές που δεν υπάρχουν). */
export function searchedUrls(content) {
  const urls = new Set();
  for (const b of content) {
    if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
      for (const r of b.content) if (r.url) urls.add(r.url);
    }
  }
  return urls;
}

export class SongFinder {
  constructor({ client } = {}) {
    this.client = client || new Anthropic();
  }

  async request(messages, structured, schema = SONG_SCHEMA) {
    const params = {
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: structured ? { effort: "medium", format: { type: "json_schema", schema } } : { effort: "medium" },
      tools: [{ type: "web_search_20260318", name: "web_search", max_uses: MAX_SEARCHES }],
      messages,
    };
    return this.client.beta.messages.stream(params).finalMessage();
  }

  /** Τρέχει την αναζήτηση μέχρι το τέλος (συνεχίζει τις παύσεις του εργαλείου). */
  async run(prompt, structured, schema = SONG_SCHEMA) {
    if (!structured) prompt += `\n\nΑπάντησε ΜΟΝΟ με ένα αντικείμενο JSON με αυτό το σχήμα:\n${JSON.stringify(schema)}`;
    const messages = [{ role: "user", content: prompt }];
    const all = [];
    let response = await this.request(messages, structured, schema);
    all.push(...response.content);
    for (let i = 0; response.stop_reason === "pause_turn"; i++) {
      if (i >= MAX_RESUMES) throw new Error("Η αναζήτηση δεν τελείωσε");
      messages.push({ role: "assistant", content: response.content });
      response = await this.request(messages, structured, schema);
      all.push(...response.content);
    }
    if (response.stop_reason === "refusal") throw new Error("Το μοντέλο αρνήθηκε την αναζήτηση");
    if (response.stop_reason !== "end_turn") throw new Error(`Η αναζήτηση σταμάτησε: ${response.stop_reason}`);
    return { song: extractJson(response.content), urls: searchedUrls(all) };
  }

  /** Δομημένη έξοδος· αν το API δεν τη δέχεται μαζί με web search, ξαναδοκιμάζει με JSON σε κείμενο. */
  async runWithFallback(prompt, schema) {
    try {
      return await this.run(prompt, true, schema);
    } catch (err) {
      if (err instanceof Anthropic.BadRequestError) return this.run(prompt, false, schema);
      throw err;
    }
  }

  /** Ποιο τραγούδι είναι, από στίχους και συγχορδίες που ακούστηκαν. */
  async identify(heard) {
    const { song } = await this.runWithFallback(buildIdentifyPrompt(heard), IDENTIFY_SCHEMA);
    return song;
  }

  async find(query, prefs = {}) {
    const { song, urls } = await this.runWithFallback(buildPrompt(query, prefs), SONG_SCHEMA);
    // Κρατάμε μόνο πηγές που εμφανίστηκαν στην αναζήτηση.
    if (urls.size) song.sources = (song.sources || []).filter((s) => urls.has(s.url));
    return song;
  }
}
