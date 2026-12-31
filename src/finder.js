// Αναζήτηση τραγουδιού στο διαδίκτυο με το Claude (εργαλείο web search) και επιστροφή δομημένων στοιχείων.
import Anthropic from "@anthropic-ai/sdk";

export const MODEL = process.env.SONG_MODEL || "claude-opus-5-6";
const MAX_SEARCHES = 6; // πόσες αναζητήσεις επιτρέπονται ανά τραγούδι
const MAX_RESUMES = 5; // πόσες φορές συνεχίζεται μια παύση (pause_turn)

import { SONG_SCHEMA, IDENTIFY_SCHEMA, ALIGN_SCHEMA, buildPrompt, buildIdentifyPrompt, buildAlignPrompt } from "../public/song-prompts.js";
export { SONG_SCHEMA, IDENTIFY_SCHEMA, ALIGN_SCHEMA, buildPrompt, buildIdentifyPrompt, buildAlignPrompt };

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

  /** Πού μπαίνουν οι συγχορδίες στους στίχους του χρήστη: { placements, notes }. */
  async align(song, lines) {
    const { song: r } = await this.runWithFallback(buildAlignPrompt(song, lines), ALIGN_SCHEMA);
    return r;
  }

  async find(query, prefs = {}) {
    const { song, urls } = await this.runWithFallback(buildPrompt(query, prefs), SONG_SCHEMA);
    // Κρατάμε μόνο πηγές που εμφανίστηκαν στην αναζήτηση.
    if (urls.size) song.sources = (song.sources || []).filter((s) => urls.has(s.url));
    return song;
  }
}
