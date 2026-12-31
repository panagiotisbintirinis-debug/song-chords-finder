// Τι ζητάμε από το Claude: σχήματα και οδηγίες. Κοινό για διακομιστή και browser.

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

// Θέσεις συγχορδιών πάνω στους στίχους που έδωσε ο χρήστης. Η απάντηση έχει μόνο αριθμούς, όχι τους στίχους.
export const ALIGN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["placements", "notes"],
  properties: {
    placements: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["line", "word", "chord"],
        properties: { line: { type: "integer" }, word: { type: "integer" }, chord: str },
      },
    },
    notes: str,
  },
};

const MAX_ALIGN_LINES = 200; // πόσες γραμμές στέλνονται για τοποθέτηση

export function buildAlignPrompt(song, lines) {
  const numbered = lines.slice(0, MAX_ALIGN_LINES).map((l, i) => `${i}: ${l.split(/\s+/).filter(Boolean).map((w, j) => `${j}=${w}`).join(" ")}`).join("\n");
  const sections = (song.sections || []).map((s) => `${s.name}${s.repeat > 1 ? ` ×${s.repeat}` : ""}: ${s.chords.join(" ")}`).join("\n");
  return `Τραγούδι: «${song.title}» — ${song.artist}. Τόνος: ${song.key ?? "—"}.
Συγχορδίες ανά μέρος (από την αναζήτηση):
${sections || "—"}

Ο χρήστης έδωσε τους στίχους του. Κάθε γραμμή έχει αριθμό και κάθε λέξη τον αύξοντα αριθμό της (0=πρώτη λέξη):
${numbered}

Βάλε τις συγχορδίες πάνω στις λέξεις όπου αλλάζει η συγχορδία, όπως σε φύλλο «συγχορδίες πάνω από στίχους», για να μπορεί να παίζει και να τραγουδά μαζί.
Αν χρειάζεται, ψάξε στο διαδίκτυο πού αλλάζουν οι συγχορδίες σε αυτό το τραγούδι. Γράψε τις συγχορδίες στον τόνο ${song.key ?? "του τραγουδιού"}, σε διεθνή συμβολισμό.
Επέστρεψε ΜΟΝΟ θέσεις: { line, word, chord }. Μην ξαναγράψεις τους στίχους. Στο "notes" μια σύντομη παρατήρηση στα ελληνικά (π.χ. ποια γραμμή δεν ήσουν σίγουρος).`;
}
