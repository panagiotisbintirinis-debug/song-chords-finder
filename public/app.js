// Η σελίδα: αναζήτηση, εμφάνιση, μεταφορά τόνου, ακρόαση, μικρό παράθυρο, ηχογράφηση, σημειώσεις, μνήμη.
import * as lib from "musictheoryjs";
import { Listener } from "./listen.js";
import { Widget } from "./widget.js";
import { Recorder, transcribe, captureWords } from "./recorder.js";
import { renderPlayback, MAX_SECONDS, BEATS_PER_BAR } from "./transcribe-core.js";
import { transposeChord, transposeKey } from "./chords-core.js";
import { parseSheet, hasChords, transposeLines, toChordPro, sheetText, matchLine, words } from "./lyrics-core.js";
import { noteToMidi, midiToNote, rangeOf, sungNote, suggestTranspose } from "./voice-core.js";
import { openMic, closeSource } from "./audio-source.js";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
let current = null;
let listener = null;
let recorder = null;
const widget = new Widget();

// Η έκδοση artifact (index.html με data-artifact) δεν έχει κοινή χρήση καρτέλας ούτε πλωτό παράθυρο.
const ARTIFACT = document.documentElement.dataset.artifact === "1";

/** Αποθήκευση αρχείου στον υπολογιστή: στο artifact μέσω της πλατφόρμας, αλλιώς με σύνδεσμο. */
async function saveFile(filename, blob) {
  if (window.__saveFile) return window.__saveFile(filename, blob);
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Ερώτηση ναι/όχι μέσα στη σελίδα (το confirm() δεν επιτρέπεται στο artifact). */
function ask(text, yes = "Ναι, σβήσ' το") {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "ask";
    d.innerHTML = `<p></p><div class="toolbar"><button class="danger" value="y">${esc(yes)}</button><button class="ghost" value="n">Άκυρο</button></div>`;
    d.querySelector("p").textContent = text;
    d.addEventListener("click", (e) => { const v = e.target.closest("button")?.value; if (v) { d.close(); d.remove(); resolve(v === "y"); } });
    d.addEventListener("cancel", () => { d.remove(); resolve(false); });
    document.body.append(d);
    d.showModal();
  });
}

const safeName = (s) => String(s).replace(/[^\p{L}\p{N} _-]+/gu, "_").trim() || "αρχείο";

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

// Διάγραμμα θέσης: έξι χορδές, τάστα, κουκίδες.
function diagram(name, shape) {
  if (!shape) return `<div class="shape"><div>${esc(name)}</div><div class="muted">—</div></div>`;
  const n = shape.frets.length, w = 14 * (n - 1) + 20, h = 90, top = 18;
  const played = shape.frets.filter((f) => f !== null && f > 0);
  const base = Math.min(...(played.length ? played : [1]));
  const start = Math.max(...played, 0) > 4 ? base : 1;
  let svg = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-label="${esc(shape.text)}">`;
  for (let i = 0; i < n; i++) svg += `<line x1="${10 + i * 14}" y1="${top}" x2="${10 + i * 14}" y2="${top + 64}" stroke="#777"/>`;
  for (let j = 0; j <= 4; j++) svg += `<line x1="10" y1="${top + j * 16}" x2="${10 + (n - 1) * 14}" y2="${top + j * 16}" stroke="#777" stroke-width="${j === 0 && start === 1 ? 3 : 1}"/>`;
  shape.frets.forEach((f, i) => {
    const x = 10 + i * 14;
    if (f === null) svg += `<text x="${x}" y="12" fill="#999" font-size="10" text-anchor="middle">×</text>`;
    else if (f === 0) svg += `<circle cx="${x}" cy="8" r="3.5" fill="none" stroke="#bbb"/>`;
    else svg += `<circle cx="${x}" cy="${top + (f - start) * 16 + 8}" r="5" fill="#e0a84a"/>`;
  });
  if (start > 1) svg += `<text x="${w - 2}" y="${top + 11}" fill="#999" font-size="9" text-anchor="end">${start}</text>`;
  svg += "</svg>";
  return `<div class="shape"><div>${esc(name)}</div>${svg}<small>${esc(shape.text)}</small></div>`;
}

function render(song, fromMemory) {
  stopListening();
  current = song;
  const a = song.arrangement;
  const t = a.semitones;
  $("#result").innerHTML = `
    <h2>${esc(song.title)} <span class="muted">— ${esc(song.artist)}</span></h2>
    ${fromMemory ? `<p class="muted">Από τη μνήμη (αποθηκεύτηκε ${new Date(song.savedAt).toLocaleDateString("el")}). <a href="#" id="refresh">Ξαναψάξε online</a></p>` : ""}
    <div class="meta">
      <span class="chip">Τόνος: ${esc(a.key ?? "—")}${t ? ` (αρχικός ${esc(song.key)})` : ""}</span>
      ${song.bpm ? `<span class="chip">${song.bpm} BPM</span>` : ""}
      ${song.time_signature ? `<span class="chip">Μέτρο ${esc(song.time_signature)}</span>` : ""}
      ${song.capo ? `<span class="chip">Κάποτο ${song.capo}</span>` : ""}
      ${song.tuning ? `<span class="chip">${esc(song.tuning)}</span>` : ""}
      ${a.detectedKey && a.key && !a.detectedKey.startsWith(a.key.replace("m", "")) ? `<span class="chip">Η αρμονία δείχνει: ${esc(a.detectedKey)}</span>` : ""}
    </div>
    ${a.voice ? (a.voice.semitones === t
      ? `<p class="voice ok">🎤 Είσαι στον τόνο της φωνής σου${a.voice.fits ? "" : " (όσο πιο κοντά γίνεται)"}.</p>`
      : `<p class="voice"><button class="ghost" id="voice-key">🎤 Για τη φωνή σου: τόνος ${esc(a.voice.key ?? "")} (μεταφορά ${a.voice.semitones > 0 ? "+" : ""}${a.voice.semitones})</button>${a.voice.fits ? "" : ` <span class="muted">— δεν χωρά ολόκληρο, αυτό είναι το πιο κοντινό</span>`}</p>`)
      : song.vocal_range?.low ? `<p class="muted voice">🎤 <a href="#" id="voice-setup-link">Όρισε τη φωνή σου</a> για να σου προτείνω τόνο.</p>` : ""}
    <div class="toolbar">
      <button class="ghost" id="down">− ½ τόνος</button>
      <span>Μεταφορά: ${t > 0 ? "+" : ""}${t}</span>
      <button class="ghost" id="up">+ ½ τόνος</button>
      <button class="ghost" id="fav">${song.favorite ? "★ Αγαπημένο" : "☆ Στα αγαπημένα"}</button>
      <button class="ghost" id="del">Σβήσε από τη μνήμη</button>
    </div>
    <div class="listen">
      <div class="toolbar">
        <button id="listen">🎧 Άκου το τραγούδι</button>
        ${ARTIFACT ? "" : `<button class="ghost" id="listen-mini">🪟 Άκου σε μικρό παράθυρο</button>`}
        <label>Ήχος από <select id="source"><option value="mic">μικρόφωνο</option>${ARTIFACT ? "" : `<option value="tab">καρτέλα (YouTube / Spotify)</option>`}</select></label>
        <label>Στίχοι σε <select id="lang"><option value="el-GR">ελληνικά</option><option value="en-US">αγγλικά</option></select></label>
        <span class="muted">Μικρόφωνο: ό,τι ακούγεται από τα ηχεία ή την κιθάρα σου. Καρτέλα: ο browser ρωτά ποια καρτέλα — τσέκαρε «Κοινή χρήση ήχου».</span>
      </div>
      <div><span class="now" id="now">—</span> <span class="muted" id="where"></span></div>
      <div class="lyrics" id="lyrics" ${song.lyrics?.length ? "hidden" : ""}></div>
    </div>
    <section class="sheet-box">
      <h3>Στίχοι με συγχορδίες</h3>
      <div id="sheet-area"></div>
    </section>
    <h3>Ρυθμός</h3>
    <div class="section"><div class="strum">${esc(song.strumming?.pattern)}</div><p>${esc(song.strumming?.description)}</p></div>
    <h3>Συγχορδίες</h3>
    ${a.sections.map((s, si) => `<div class="section" data-sec="${si}"><h3>${esc(s.name)}${s.repeat > 1 ? ` ×${s.repeat}` : ""}</h3>
      <div class="chords">${s.chords.map((c, ci) => `<span data-sec="${si}" data-idx="${ci}">${esc(c)}</span>`).join("")}</div></div>`).join("")}
    <h3>Θέσεις</h3>
    <div class="section shapes">${Object.entries(a.shapes).map(([c, s]) => diagram(c, s)).join("")}</div>
    ${a.capo && a.capo.capo ? `<p class="muted">Πιο εύκολα: κάποτο στο ${a.capo.capo}ο τάστο και παίζεις ${a.capo.shapes.map((x) => `${esc(x.chord)}→${esc(x.play)}`).join(", ")}.</p>` : ""}
    <h3>Σόλο</h3>
    ${song.solos?.length ? song.solos.map((s) => `<div class="section"><h3>${esc(s.section)}</h3>
      <p><b>Κλίμακα:</b> ${esc(s.scale)} · <b>Θέση:</b> ${esc(s.position)}</p>
      ${s.techniques?.length ? `<p><b>Τεχνικές:</b> ${s.techniques.map(esc).join(", ")}</p>` : ""}
      <p>${esc(s.description)}</p></div>`).join("") : `<p class="muted">Δεν βρέθηκε σόλο.</p>`}
    ${song.notes ? `<h3>Παρατηρήσεις</h3><p>${esc(song.notes)}</p>` : ""}
    <h3>Πηγές</h3>
    <ul>${(song.sources || []).map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a></li>`).join("") || "<li class='muted'>—</li>"}</ul>
    <h3>Οι σημειώσεις μου</h3>
    <textarea id="notes" placeholder="π.χ. το ρεφρέν το παίζω με arpeggio"></textarea>
  `;
  bind(song);
  drawSheet(song);
}

// ---- Στίχοι με συγχορδίες από πάνω, για να παίζεις και να τραγουδάς μαζί ----

let sheetLine = 0; // η γραμμή όπου βρίσκεται το τραγούδι (από την ακρόαση)

const displayFlats = (song) => transposeKey(song.key, song.arrangement.semitones).flats;

function sheetHtml(lines) {
  return lines.map((l, i) => {
    if (l.only) return `<div class="line only" data-line="${i}">${l.chords.map((c) => `<i>${esc(c.chord)}</i>`).join("")}</div>`;
    if (!l.text) return `<div class="line gap"></div>`;
    return `<div class="line${l.chords.length ? " has" : ""}" data-line="${i}">${words(l.text).map((w, j) => {
      const c = l.chords.find((x) => x.at === j);
      return `<span class="w${c ? " c" : ""}" data-w="${j}"${c ? ` style="--n:${c.chord.length}"` : ""}>${c ? `<i>${esc(c.chord)}</i>` : ""}${esc(w)}</span>`;
    }).join(" ")}</div>`;
  }).join("");
}

function drawSheet(song, note = "") {
  const area = $("#sheet-area");
  if (!area) return;
  const t = song.arrangement.semitones;
  if (!song.lyrics?.length) return sheetEditor(song);
  const view = transposeLines(song.lyrics, t, displayFlats(song));
  area.innerHTML = `
    <div class="sheet" id="sheet">${sheetHtml(view)}</div>
    ${note ? `<p class="muted">${esc(note)}</p>` : ""}
    <p class="muted">Πάτα σε μια λέξη για να βάλεις, να αλλάξεις ή να βγάλεις συγχορδία. Όταν ακούει το τραγούδι, φωτίζει τη γραμμή που τραγουδιέται.</p>
    <div class="toolbar">
      <button class="ghost" id="sheet-edit">✏️ Διόρθωσε ως κείμενο</button>
      <button class="ghost" id="sheet-auto">🎯 Βάλε ξανά τις συγχορδίες αυτόματα</button>
      <button class="ghost" id="sheet-copy">📋 Αντιγραφή</button>
      <button class="ghost danger" id="sheet-del">Σβήσε τους στίχους</button>
      <span class="muted" id="sheet-msg"></span>
    </div>`;
  $("#sheet").onclick = (e) => {
    const w = e.target.closest(".w");
    if (w) pickChord(song, Number(w.closest(".line").dataset.line), Number(w.dataset.w));
  };
  $("#sheet-edit").onclick = () => sheetEditor(song);
  $("#sheet-auto").onclick = () => autoPlace(song, song.lyrics.filter((l) => !l.only).map((l) => l.text));
  $("#sheet-copy").onclick = async () => {
    try { await navigator.clipboard.writeText(`${song.title} — ${song.artist}\n\n${sheetText(view)}`); $("#sheet-msg").textContent = "Αντιγράφηκε."; }
    catch { $("#sheet-msg").textContent = "Η αντιγραφή δεν επιτρέπεται εδώ."; }
  };
  $("#sheet-del").onclick = async () => {
    if (!(await ask("Να σβηστούν οι στίχοι αυτού του τραγουδιού;"))) return;
    await saveLyrics(song, null);
  };
}

function sheetEditor(song, prefill = null) {
  const t = song.arrangement.semitones;
  const text = prefill ?? (song.lyrics?.length ? toChordPro(transposeLines(song.lyrics, t, displayFlats(song))) : "");
  const heard = listener?.lines?.filter((l) => l.text) ?? [];
  $("#sheet-area").innerHTML = `
    <p class="muted">Επικόλλησε τους στίχους. Μπορεί να είναι σκέτοι, οπότε βάζω εγώ τις συγχορδίες πάνω στις λέξεις. Μπορεί να έχουν ήδη συγχορδίες, είτε πάνω από τις γραμμές είτε σε αγκύλες, όπως [Am]λέξη, και τότε τις κρατάω όπως είναι.
      Τους στίχους πρέπει να τους δώσεις εσύ: δεν τους αντιγράφω από το διαδίκτυο, γιατί έχουν πνευματικά δικαιώματα.</p>
    <textarea id="sheet-text" rows="14" placeholder="Γράψε ή επικόλλησε εδώ τους στίχους, μία γραμμή κάθε στίχος."></textarea>
    <div class="toolbar">
      <button id="sheet-save">Αποθήκευσε</button>
      ${heard.length ? `<button class="ghost" id="sheet-heard">🎧 Πάρε τους στίχους που άκουσε (${heard.length} γραμμές)</button>` : ""}
      ${song.lyrics?.length ? `<button class="ghost" id="sheet-cancel">Άκυρο</button>` : ""}
      <span class="muted" id="sheet-msg"></span>
    </div>`;
  $("#sheet-text").value = text;
  $("#sheet-save").onclick = async () => {
    const lines = parseSheet($("#sheet-text").value);
    if (!lines.some((l) => l.text)) return ($("#sheet-msg").textContent = "Γράψε πρώτα τους στίχους.");
    if (hasChords(lines)) return saveLyrics(song, transposeLines(lines, -t, transposeKey(song.key, 0).flats));
    autoPlace(song, lines.map((l) => l.text));
  };
  const h = document.querySelector("#sheet-heard");
  if (h) h.onclick = () => saveLyrics(song, heard.map((l) => ({ text: l.text, chords: l.chord && l.chord !== "N.C." ? [{ at: 0, chord: l.chord }] : [] })));
  const c = document.querySelector("#sheet-cancel");
  if (c) c.onclick = () => drawSheet(song);
}

async function saveLyrics(song, lyrics) {
  const { song: s } = await api(`/api/songs/${encodeURIComponent(song.id)}`, { method: "PATCH", body: JSON.stringify({ lyrics }) });
  Object.assign(song, s);
  document.querySelector("#lyrics")?.toggleAttribute("hidden", Boolean(s.lyrics?.length));
  drawSheet(song);
}

async function autoPlace(song, texts) {
  const msg = (m) => { const el = document.querySelector("#sheet-msg"); if (el) el.textContent = m; };
  document.querySelectorAll("#sheet-area button").forEach((b) => { b.disabled = true; });
  msg("Βάζω τις συγχορδίες πάνω στις λέξεις… (μπορεί να πάρει ένα-δύο λεπτά)");
  try {
    const r = await api(`/api/songs/${encodeURIComponent(song.id)}/align`, { method: "POST", body: JSON.stringify({ lines: texts.map((text) => ({ text })) }) });
    Object.assign(song, r.song);
    document.querySelector("#lyrics")?.toggleAttribute("hidden", true);
    drawSheet(song, r.notes);
  } catch (e) {
    document.querySelectorAll("#sheet-area button").forEach((b) => { b.disabled = false; });
    msg(e.message);
  }
}

/** Μικρό παράθυρο επιλογής συγχορδίας για μία λέξη. */
function pickChord(song, li, wi) {
  const t = song.arrangement.semitones, flats = displayFlats(song);
  const line = song.lyrics[li];
  const cur = line.chords.find((c) => c.at === wi);
  const options = [...new Set(song.arrangement.sections.flatMap((x) => x.chords))];
  const d = document.createElement("dialog");
  d.className = "ask";
  d.innerHTML = `<p>Συγχορδία πάνω στο «<b></b>»</p>
    <div class="chords">${options.map((c) => `<button class="ghost" value="${esc(c)}">${esc(c)}</button>`).join("")}</div>
    <div class="toolbar"><input id="pick-other" placeholder="άλλη, π.χ. Dm7" maxlength="16" style="width:9rem"><button value="__other">Βάλ' την</button></div>
    <div class="toolbar">${cur ? `<button class="ghost danger" value="__none">Βγάλε τη συγχορδία</button>` : ""}<button class="ghost" value="__cancel">Άκυρο</button></div>`;
  d.querySelector("b").textContent = words(line.text)[wi];
  if (cur) d.querySelector("#pick-other").value = transposeChord(cur.chord, t, flats);
  const done = async (val) => {
    d.close(); d.remove();
    if (val === "__cancel" || val == null) return;
    const lyrics = song.lyrics.map((l) => ({ ...l, chords: l.chords.filter((c) => !(l === line && c.at === wi)) }));
    if (val !== "__none" && val.trim()) {
      const original = transposeChord(val.trim(), -t, transposeKey(song.key, 0).flats); // αποθηκεύεται στον αρχικό τόνο
      lyrics[li].chords = [...lyrics[li].chords, { at: wi, chord: original }].sort((a, b) => a.at - b.at);
    }
    await saveLyrics(song, lyrics);
  };
  d.addEventListener("click", (e) => {
    const v = e.target.closest("button")?.value;
    if (v) done(v === "__other" ? d.querySelector("#pick-other").value : v);
  });
  d.addEventListener("cancel", () => { d.remove(); });
  d.querySelector("#pick-other").addEventListener("keydown", (e) => { if (e.key === "Enter") done(e.target.value); });
  document.body.append(d);
  d.showModal();
}

/** Από τις λέξεις που ακούστηκαν: ποια γραμμή τραγουδιέται τώρα. */
function followSheet(song, heard) {
  if (!song.lyrics?.length) return null;
  const i = matchLine(song.lyrics, heard, sheetLine);
  if (i < 0) return null;
  sheetLine = i;
  document.querySelectorAll("#sheet .line.now").forEach((e) => e.classList.remove("now"));
  const el = document.querySelector(`#sheet .line[data-line="${i}"]`);
  el?.classList.add("now");
  el?.scrollIntoView({ block: "center", behavior: "smooth" });
  const l = transposeLines([song.lyrics[i]], song.arrangement.semitones, displayFlats(song))[0];
  return { chord: l.chords[0]?.chord ?? null, text: l.text };
}

function stopListening() {
  listener?.stop();
  listener = null;
  widget.close();
  const btn = document.querySelector("#listen");
  if (btn) btn.textContent = "🎧 Άκου το τραγούδι";
}

async function toggleListening(song, mini = false) {
  const btn = $("#listen");
  if (listener) { stopListening(); return; }
  const a = song.arrangement;
  sheetLine = 0;
  if (mini) {
    // Το μικρό παράθυρο ανοίγει πρώτο, όσο ισχύει ακόμα το κλικ του χρήστη.
    try { await widget.open({ title: `${song.title} — ${song.artist}`, onStop: stopListening }); }
    catch (e) { $("#where").textContent = `Δεν άνοιξε το μικρό παράθυρο: ${e.message}`; }
  }
  listener = new Listener({
    sections: a.sections,
    chords: Object.keys(a.shapes),
    lang: $("#lang").value,
    source: $("#source").value,
    onChord: (h) => { $("#now").textContent = h.chord; widget.update({ chord: h.chord }); },
    onPosition: (p) => {
      document.querySelectorAll(".chords span.on, .section.on").forEach((e) => e.classList.remove("on"));
      if (!p) return;
      document.querySelector(`.chords span[data-sec="${p.section}"][data-idx="${p.index}"]`)?.classList.add("on");
      document.querySelector(`.section[data-sec="${p.section}"]`)?.classList.add("on");
      const where = `${a.sections[p.section].name}${p.pass ? ` (${p.pass + 1}ο πέρασμα)` : ""}`;
      $("#where").textContent = where;
      widget.update({ where, next: listener?.next?.chord ?? null });
    },
    onLyrics: (lines, interim) => {
      const last = lines[lines.length - 1]?.text ?? "";
      const followed = followSheet(song, `${last} ${interim?.text ?? ""}`);
      if (followed) { widget.update({ lyric: followed }); if (song.lyrics?.length) return; }
      const box = $("#lyrics");
      box.innerHTML = lines.map((l) => `<p><b>${esc(l.chord ?? "")}</b>${esc(l.text)}</p>`).join("")
        + (interim ? `<p class="interim"><b>${esc(interim.chord ?? "")}</b>${esc(interim.text)}</p>` : "");
      box.scrollTop = box.scrollHeight;
      widget.update({ lyric: interim || lines[lines.length - 1] || null });
    },
    onError: (m) => { $("#where").textContent = m; },
  });
  listener.start().then(() => { btn.textContent = "⏹ Σταμάτα"; }).catch((e) => {
    $("#where").textContent = `Δεν άνοιξε το μικρόφωνο: ${e.message}`;
    stopListening();
  });
}

function bind(song) {
  $("#listen").onclick = () => toggleListening(song);
  const mini = document.querySelector("#listen-mini");
  if (mini) mini.onclick = () => toggleListening(song, true);
  const id = song.id, t = song.arrangement.semitones;
  const shift = async (d) => {
    const n = ((t + d + 17) % 12) - 5; // κρατά τη μεταφορά από −5 έως +6
    const { song: s } = await api(`/api/songs/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ transpose: n }) });
    render(s, false);
  };
  $("#up").onclick = () => shift(1);
  const vk = document.querySelector("#voice-key");
  if (vk) vk.onclick = () => shift(song.arrangement.voice.semitones - t);
  const vl = document.querySelector("#voice-setup-link");
  if (vl) vl.onclick = (e) => { e.preventDefault(); voicePanel(); };
  $("#down").onclick = () => shift(-1);
  $("#fav").onclick = async () => {
    const { song: s } = await api(`/api/songs/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ favorite: !song.favorite }) });
    render(s, false); loadSidebar();
  };
  $("#del").onclick = async () => {
    if (!(await ask("Να σβηστεί από τη μνήμη;"))) return;
    await api(`/api/songs/${encodeURIComponent(id)}`, { method: "DELETE" });
    $("#result").innerHTML = `<p class="hint">Σβήστηκε.</p>`; loadSidebar();
  };
  const notes = $("#notes");
  notes.value = song.userNotes || "";
  notes.onchange = () => api(`/api/songs/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ userNotes: notes.value }) });
  const r = $("#refresh");
  if (r) r.onclick = (e) => { e.preventDefault(); search(`${song.title} ${song.artist}`, true); };
}

// ---- Ηχογράφηση: παίζεις, η εφαρμογή το γράφει ----

const fmtTime = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

async function startRecording() {
  stopListening();
  const song = current;
  $("#result").innerHTML = `<div class="listen">
      <h2>🎸 Ηχογράφηση${song ? ` — ${esc(song.title)}` : ""}</h2>
      <p class="muted">Παίξε κοντά στο μικρόφωνο. Πιάνει καλύτερα μία μελωδία τη φορά (ριφ, σόλο) ή καθαρές συγχορδίες. Έως ${MAX_SECONDS / 60} λεπτά.</p>
      <div><span class="now" id="rec-time">0:00</span></div>
      <div class="toolbar"><button id="rec-stop">⏹ Σταμάτα και γράψ' το</button><button class="ghost" id="rec-cancel">Άκυρο</button></div>
    </div>`;
  recorder = new Recorder();
  try {
    await recorder.start({ onTick: (sec, full) => { const el = document.querySelector("#rec-time"); if (el) el.textContent = fmtTime(sec); if (full) finishRecording(song); } });
  } catch (e) {
    recorder = null;
    $("#result").innerHTML = `<p class="error">Δεν άνοιξε το μικρόφωνο: ${esc(e.message)}</p>`;
    return;
  }
  $("#rec-stop").onclick = () => finishRecording(song);
  $("#rec-cancel").onclick = async () => { await recorder?.stop(); recorder = null; current ? render(current, true) : ($("#result").innerHTML = ""); };
}

async function finishRecording(song) {
  if (!recorder) return;
  const r = recorder;
  recorder = null;
  const { samples, sampleRate, audio } = await r.stop();
  if (samples.length < sampleRate) { $("#result").innerHTML = `<p class="error">Πολύ σύντομη ηχογράφηση.</p>`; return; }
  $("#result").innerHTML = `<p class="hint">Γράφω αυτό που έπαιξες… (περίπου 10 δευτερόλεπτα ανά λεπτό ήχου)</p>`;
  try {
    const result = await transcribe(samples, sampleRate, $("#instrument").value);
    const title = `${song ? song.title + " — " : ""}${new Date().toLocaleString("el")}`;
    let { recording } = await api("/api/recordings", { method: "POST", body: JSON.stringify({ ...result, title, songId: song?.id }) });
    if (audio?.size) {
      const res = await fetch(`/api/recordings/${recording.id}/audio`, { method: "PUT", headers: { "Content-Type": audio.type }, body: audio });
      if (res.ok) recording = (await res.json()).recording;
    }
    renderRecording(recording);
    loadSidebar();
  } catch (e) {
    $("#result").innerHTML = `<p class="error">Η ανάλυση απέτυχε: ${esc(e.message)}</p>`;
  }
}

// ---- Η φωνή μου: χαμηλότερη και ψηλότερη νότα ----

const VOICE_SECONDS = 3; // πόσο κρατάς τη νότα

async function captureSungNote(onLevel) {
  const src = await openMic();
  const ctx = new AudioContext();
  const an = ctx.createAnalyser();
  an.fftSize = 4096;
  ctx.createMediaStreamSource(src.stream).connect(an);
  const buf = new Float32Array(an.fftSize), heard = [];
  const t0 = Date.now();
  await new Promise((resolve) => {
    const iv = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      const f = lib.detectPitch(buf, ctx.sampleRate);
      if (f && f > 60 && f < 1500) { heard.push(69 + 12 * Math.log2(f / 440)); onLevel?.(midiToNote(Math.round(heard[heard.length - 1]))); }
      if (Date.now() - t0 > VOICE_SECONDS * 1000) { clearInterval(iv); resolve(); }
    }, 80);
  });
  closeSource(src);
  await ctx.close();
  const m = sungNote(heard);
  return m === null ? null : midiToNote(m);
}

async function voicePanel() {
  stopListening();
  const prefs = await api("/api/prefs");
  const v = { ...(prefs.voice || {}) };
  const draw = () => {
    $("#result").innerHTML = `<div class="listen">
      <h2>🎤 Η φωνή μου</h2>
      <p class="muted">Τραγούδα ένα «α» στη χαμηλότερη νότα που σου βγαίνει άνετα και κράτα τη ${VOICE_SECONDS} δευτερόλεπτα. Μετά το ίδιο στην ψηλότερη.
      Με αυτά σου προτείνω τόνο σε κάθε τραγούδι και ηχογράφηση.</p>
      <div class="toolbar"><button id="v-low">Χαμηλή νότα</button><span class="now" id="v-low-n">${esc(v.low ?? "—")}</span></div>
      <div class="toolbar"><button id="v-high">Ψηλή νότα</button><span class="now" id="v-high-n">${esc(v.high ?? "—")}</span></div>
      <div class="toolbar"><button id="v-save" ${v.low && v.high ? "" : "disabled"}>Αποθήκευσε</button><span class="muted" id="v-msg"></span></div>
    </div>`;
    for (const which of ["low", "high"]) {
      $(`#v-${which}`).onclick = async () => {
        $("#v-msg").textContent = "Τραγούδα…";
        try {
          const note = await captureSungNote((live) => { $(`#v-${which}-n`).textContent = live; });
          if (!note) { $("#v-msg").textContent = "Δεν ακούστηκε νότα. Πιο κοντά στο μικρόφωνο."; return; }
          v[which] = note; draw();
        } catch (e) { $("#v-msg").textContent = `Δεν άνοιξε το μικρόφωνο: ${e.message}`; }
      };
    }
    $("#v-save").onclick = async () => {
      if (noteToMidi(v.low) >= noteToMidi(v.high)) { $("#v-msg").textContent = "Η χαμηλή πρέπει να είναι κάτω από την ψηλή."; return; }
      await api("/api/prefs", { method: "PUT", body: JSON.stringify({ voice: v }) });
      $("#v-msg").textContent = `Αποθηκεύτηκε: ${v.low}–${v.high}.`;
      if (current) open(current.id);
    };
  };
  draw();
}

// ---- Αναγνώριση: ποιο τραγούδι ακούγεται; ----

const IDENTIFY_SECONDS = 20; // πόσο ακούει πριν ψάξει

function identifyPanel() {
  stopListening();
  $("#result").innerHTML = `<div class="listen">
      <h2>🔎 Ποιο τραγούδι ακούγεται;</h2>
      <p class="muted">Βάλε να παίζει το τραγούδι (κατά προτίμηση στο σημείο που τραγουδάει). Η εφαρμογή ακούει ${IDENTIFY_SECONDS} δευτερόλεπτα,
      γράφει τις λέξεις και τις συγχορδίες και ψάχνει online ποιο είναι.</p>
      <div class="toolbar">
        <label>Ήχος από <select id="id-source"><option value="mic">μικρόφωνο</option>${ARTIFACT ? "" : `<option value="tab">καρτέλα (YouTube / Spotify)</option>`}</select></label>
        <label>Γλώσσα <select id="id-lang"><option value="el-GR">ελληνικά</option><option value="en-US">αγγλικά</option></select></label>
        <button id="id-start">Άκου</button>
      </div>
      <div><span class="now" id="id-time"></span> <span class="muted" id="id-status"></span></div>
    </div>`;
  $("#id-start").onclick = runIdentify;
}

async function runIdentify() {
  const source = $("#id-source").value, lang = $("#id-lang").value;
  const status = (m) => { const el = document.querySelector("#id-status"); if (el) el.textContent = m; };
  const rec = new Recorder();
  try {
    await rec.start({ source, onTick: (sec) => { const el = document.querySelector("#id-time"); if (el) el.textContent = `${Math.max(0, IDENTIFY_SECONDS - Math.floor(sec))}″`; } });
  } catch (e) { status(`Δεν άνοιξε ο ήχος: ${e.message}`); return; }
  $("#id-start").disabled = true;
  const words = captureWords(lang, source === "tab" ? rec.src.track : null);
  status("Ακούω…");
  await new Promise((r) => setTimeout(r, IDENTIFY_SECONDS * 1000));
  const lyrics = words.stop();
  const { samples, sampleRate } = await rec.stop();
  status("Αναλύω τις συγχορδίες…");
  try {
    const t = await transcribe(samples, sampleRate, "guitar");
    status(`Ψάχνω online${lyrics ? ` («${lyrics.slice(0, 60)}…»)` : ""}…`);
    const data = await api("/api/identify", { method: "POST", body: JSON.stringify({ lyrics, chords: t.chords.map((c) => c.symbol).filter((c) => c !== "N.C."), bpm: t.bpm }) });
    render(data.song, data.fromMemory);
    loadSidebar();
  } catch (e) {
    status(e.message);
    const b = document.querySelector("#id-start"); if (b) b.disabled = false;
  }
}

async function searchRecordings(q) {
  const { recordings } = await api(`/api/recordings?q=${encodeURIComponent(q)}`);
  $("#recordings").innerHTML = recordings.slice(0, 100).map((r) => `<li data-rec="${esc(r.id)}">${r.audio ? "🔊" : "🎸"} ${esc(r.title)}</li>`).join("") || "<li class='muted'>Δεν βρέθηκε</li>";
  for (const li of document.querySelectorAll("aside li[data-rec]")) li.onclick = () => openRecording(li.dataset.rec);
}

let playing = null;
function play(rec) {
  playing?.stop();
  const ctx = new AudioContext();
  const audio = renderPlayback(lib, rec, ctx.sampleRate);
  if (!audio.length) return;
  const buf = ctx.createBuffer(1, audio.length, ctx.sampleRate);
  buf.copyToChannel(audio, 0);
  const node = ctx.createBufferSource();
  node.buffer = buf;
  node.connect(ctx.destination);
  node.onended = () => ctx.close();
  node.start();
  playing = { stop: () => { try { node.stop(); } catch { /* έχει σταματήσει */ } } };
}

// Ηχογράφηση σε άλλον τόνο: συγχορδίες, νότες και ταμπλατούρα.
function transposeRecording(rec, n) {
  const flats = transposeKey(rec.chords.find((c) => c.symbol !== "N.C.")?.symbol ?? "C", n).flats;
  const chords = rec.chords.map((c) => ({ ...c, symbol: transposeChord(c.symbol, n, flats) }));
  const sheet = rec.sheet.split(/(\s+)/).map((tok) => (/^[A-G]/.test(tok) ? transposeChord(tok, n, flats) : tok)).join("");
  const melody = rec.melody.map((m) => ({ ...m, note: midiToNote(noteToMidi(m.note) + n) }));
  let tab = rec.tab;
  if (n && melody.length) {
    try {
      tab = lib.renderTab(lib.tabFingering(melody.map((m) => ({ pitch: m.note, start: m.start, duration: m.duration })), { instrument: $("#instrument").value, maxFret: 15 }), { meter: `${BEATS_PER_BAR}/4` });
    } catch { tab = ""; }
  }
  return { ...rec, chords, sheet, melody, tab };
}

function renderRecording(rec, prefs = null) {
  if (!prefs) { api("/api/prefs").then((p) => renderRecording(rec, p)); return; }
  stopListening();
  const n = rec.transpose || 0;
  const view = transposeRecording(rec, n);
  const range = rangeOf(rec.melody.map((m) => m.note));
  const sug = range && prefs.voice ? suggestTranspose(range, prefs.voice) : null;
  $("#result").innerHTML = `
    <h2><input id="rec-title" value="${esc(rec.title)}" aria-label="Τίτλος"></h2>
    <div class="meta">
      <span class="chip">${rec.bpm ?? "?"} BPM</span><span class="chip">${fmtTime(rec.duration)}</span>
      <span class="chip">${new Date(rec.createdAt).toLocaleString("el")}</span>
      ${rec.songId ? `<a class="chip" href="#" id="rec-song">Πήγαινε στο τραγούδι</a>` : ""}
    </div>
    <div class="toolbar">
      <button class="ghost" id="rec-down">− ½ τόνος</button><span>Μεταφορά: ${n > 0 ? "+" : ""}${n}</span><button class="ghost" id="rec-up">+ ½ τόνος</button>
      ${sug ? (sug.semitones === n ? `<span class="voice ok">🎤 Στον τόνο της φωνής σου</span>` : `<button class="ghost" id="rec-voice">🎤 Για τη φωνή σου: ${sug.semitones > 0 ? "+" : ""}${sug.semitones}</button>`)
        : prefs.voice ? "" : `<a href="#" id="rec-voice-setup">🎤 Όρισε τη φωνή σου</a>`}
    </div>
    <div class="toolbar">
      <button id="rec-play">▶ Άκου τι γράφτηκε</button><button class="ghost" id="rec-pause">⏹</button>
      <button class="ghost" id="rec-download">⬇ Κατέβασε ως κείμενο</button>
      <button class="ghost" id="rec-delete">Σβήσε</button>
    </div>
    ${rec.audio ? `<h3>Ο ήχος σου</h3><audio id="rec-audio" controls preload="metadata" style="width:100%"></audio>
      ${n ? `<label class="muted"><input type="checkbox" id="rec-audio-shift"> Παίξε τον ήχο στον νέο τόνο (αλλάζει λίγο και η ταχύτητα)</label>` : ""}
      <p><button class="ghost" id="rec-audio-dl">⬇ Κατέβασε τον ήχο</button></p>` : ""}
    <h3>Συγχορδίες</h3>
    ${view.sheet ? `<pre class="section">${esc(view.sheet)}</pre>` : `<p class="muted">Δεν αναγνωρίστηκαν συγχορδίες.</p>`}
    <h3>Ταμπλατούρα</h3>
    ${view.tab ? `<pre class="section">${esc(view.tab)}</pre>` : `<p class="muted">Δεν αναγνωρίστηκε μελωδία.</p>`}
    ${view.melody.length ? `<h3>Νότες</h3><p class="muted">${view.melody.map((m) => esc(m.note)).join(" ")}${range ? ` · έκταση ${esc(range.low)}–${esc(range.high)}` : ""}</p>` : ""}`;
  const setT = async (k) => {
    const v = ((k + 17) % 12) - 5;
    const { recording } = await api(`/api/recordings/${rec.id}`, { method: "PATCH", body: JSON.stringify({ transpose: v }) });
    renderRecording(recording, prefs);
  };
  $("#rec-up").onclick = () => setT(n + 1);
  $("#rec-down").onclick = () => setT(n - 1);
  const rv = document.querySelector("#rec-voice"); if (rv) rv.onclick = () => setT(sug.semitones);
  const rs = document.querySelector("#rec-voice-setup"); if (rs) rs.onclick = (e) => { e.preventDefault(); voicePanel(); };
  const au = document.querySelector("#rec-audio");
  const audioBlob = () => fetch(`/api/recordings/${encodeURIComponent(rec.id)}/audio`).then((r) => (r.ok ? r.blob() : Promise.reject(new Error("Δεν βρέθηκε ο ήχος"))));
  if (au) {
    audioBlob().then((b) => { au.src = URL.createObjectURL(b); }).catch(() => {});
    $("#rec-audio-dl").onclick = async () => {
      const b = await audioBlob();
      await saveFile(`${safeName(rec.title)}.${rec.audio.mime === "audio/mp4" ? "m4a" : "webm"}`, b).catch(() => {});
    };
    // Το Chrome δεν γράφει διάρκεια στα webm του MediaRecorder: τη βρίσκουμε μία φορά.
    au.addEventListener("loadedmetadata", () => { if (au.duration === Infinity) { au.currentTime = 1e9; au.addEventListener("timeupdate", () => { au.currentTime = 0; }, { once: true }); } }, { once: true });
    const sh = document.querySelector("#rec-audio-shift");
    if (sh) sh.onchange = () => { au.preservesPitch = !sh.checked; au.playbackRate = sh.checked ? 2 ** (n / 12) : 1; };
  }
  $("#rec-title").onchange = async (e) => { await api(`/api/recordings/${rec.id}`, { method: "PATCH", body: JSON.stringify({ title: e.target.value }) }); loadSidebar(); };
  $("#rec-play").onclick = () => play(view);
  $("#rec-pause").onclick = () => playing?.stop();
  $("#rec-delete").onclick = async () => {
    if (!(await ask("Να σβηστεί η ηχογράφηση;"))) return;
    await api(`/api/recordings/${rec.id}`, { method: "DELETE" });
    $("#result").innerHTML = `<p class="hint">Σβήστηκε.</p>`; loadSidebar();
  };
  $("#rec-download").onclick = () => {
    const text = `${rec.title}\n${rec.bpm} BPM\n\nΣυγχορδίες\n${rec.sheet}\n\nΤαμπλατούρα\n${rec.tab}\n`;
    saveFile(`${safeName(rec.title)}.txt`, new Blob([text], { type: "text/plain;charset=utf-8" })).catch(() => {});
  };
  const link = $("#rec-song");
  if (link) link.onclick = (e) => { e.preventDefault(); open(rec.songId); };
}

async function openRecording(id) {
  const { recording } = await api(`/api/recordings/${encodeURIComponent(id)}`);
  renderRecording(recording);
}

async function search(q, refresh = false) {
  $("#result").innerHTML = `<p class="hint">Ψάχνω online το «${esc(q)}»… (μπορεί να πάρει ένα λεπτό)</p>`;
  try {
    const { song, fromMemory } = await api(`/api/search?q=${encodeURIComponent(q)}${refresh ? "&refresh=1" : ""}`);
    render(song, fromMemory);
    loadSidebar();
  } catch (e) {
    $("#result").innerHTML = `<p class="error">${esc(e.message)}</p>`;
  }
}

async function open(id) {
  const { song } = await api(`/api/songs/${encodeURIComponent(id)}`);
  render(song, true);
}

// ---- Το αρχείο μου: όλα τα τραγούδια και οι ηχογραφήσεις, επιλογή, διαγραφή, εξαγωγή ----

async function archivePanel() {
  stopListening();
  const [{ library }, { recordings }] = await Promise.all([api("/api/songs"), api("/api/recordings")]);
  const fmtBytes = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
  const row = (kind, id, title, sub) =>
    `<tr data-kind="${kind}" data-id="${esc(id)}" data-search="${esc(`${title} ${sub}`.toLowerCase())}">
      <td><input type="checkbox" class="pick" aria-label="Επιλογή: ${esc(title)}"></td>
      <td><a href="#" class="open">${esc(title)}</a></td><td class="muted">${esc(sub)}</td></tr>`;
  $("#result").innerHTML = `<div class="archive">
    <h2>📚 Το αρχείο μου</h2>
    <p class="muted">${library.length} τραγούδια · ${recordings.length} ηχογραφήσεις. Τσέκαρε όσα θέλεις για εξαγωγή ή διαγραφή.
      Η εξαγωγή φτιάχνει ένα .zip για τον υπολογιστή σου: φύλλα συγχορδιών σε κείμενο, τον ήχο των ηχογραφήσεων και ένα αρχείο που ξαναφορτώνεται εδώ.</p>
    <div class="toolbar">
      <input id="arc-q" type="search" placeholder="Αναζήτηση στο αρχείο…" aria-label="Αναζήτηση στο αρχείο">
      <label><input type="checkbox" id="arc-all"> Όλα όσα φαίνονται</label>
    </div>
    <div class="toolbar">
      <button id="arc-export">⬇ Εξαγωγή επιλεγμένων</button>
      <button class="ghost" id="arc-export-all">⬇ Εξαγωγή όλου του αρχείου</button>
      <button class="ghost danger" id="arc-delete">🗑 Διαγραφή επιλεγμένων</button>
      <label class="ghost button">⬆ Εισαγωγή .zip<input type="file" id="arc-import" accept=".zip,application/zip" hidden></label>
      <span class="muted" id="arc-msg"></span>
    </div>
    <h3>Τραγούδια</h3>
    <table><tbody>${library.map((s) => row("song", s.id, `${s.favorite ? "★ " : ""}${s.title}`, s.artist)).join("") || "<tr><td class='muted'>Κανένα ακόμα</td></tr>"}</tbody></table>
    <h3>Ηχογραφήσεις</h3>
    <table><tbody>${recordings.map((r) => row("rec", r.id, `${r.audio ? "🔊" : "🎸"} ${r.title}`, `${r.bpm ?? "?"} BPM${r.audio ? ` · ήχος ${fmtBytes(r.audio.bytes)}` : ""}`)).join("") || "<tr><td class='muted'>Καμία ακόμα</td></tr>"}</tbody></table>
  </div>`;
  const rows = () => [...document.querySelectorAll(".archive tr[data-id]")];
  const picked = () => {
    const out = { songs: [], recordings: [] };
    for (const tr of rows()) if (tr.querySelector(".pick").checked) out[tr.dataset.kind === "song" ? "songs" : "recordings"].push(tr.dataset.id);
    return out;
  };
  const msg = (m) => { $("#arc-msg").textContent = m; };
  for (const tr of rows()) tr.querySelector(".open").onclick = (e) => { e.preventDefault(); tr.dataset.kind === "song" ? open(tr.dataset.id) : openRecording(tr.dataset.id); };
  $("#arc-q").oninput = (e) => { const q = e.target.value.trim().toLowerCase(); for (const tr of rows()) tr.hidden = q && !tr.dataset.search.includes(q); };
  $("#arc-all").onchange = (e) => { for (const tr of rows()) if (!tr.hidden) tr.querySelector(".pick").checked = e.target.checked; };
  const download = async (body) => {
    msg("Ετοιμάζω το αρχείο…");
    const res = await fetch("/api/archive/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const blob = await res.blob();
    try {
      await saveFile(/filename="([^"]+)"/.exec(res.headers.get("content-disposition") || "")?.[1] || "archive.zip", blob);
    } catch (e) { return msg(e?.code === "declined" ? "Ακυρώθηκε." : `Δεν κατέβηκε: ${e?.message || e}`); }
    msg(`Κατέβηκε: ${res.headers.get("x-songs")} τραγούδια, ${res.headers.get("x-recordings")} ηχογραφήσεις.`);
  };
  $("#arc-export").onclick = () => { const p = picked(); if (!p.songs.length && !p.recordings.length) return msg("Τσέκαρε πρώτα κάτι."); download(p); };
  $("#arc-export-all").onclick = () => download({});
  $("#arc-delete").onclick = async () => {
    const p = picked(), n = p.songs.length + p.recordings.length;
    if (!n) return msg("Τσέκαρε πρώτα κάτι.");
    if (!(await ask(`Να σβηστούν ${n} στοιχεία; Δεν αναιρείται — κάνε πρώτα εξαγωγή αν θέλεις αντίγραφο.`))) return;
    const r = await api("/api/archive/delete", { method: "POST", body: JSON.stringify(p) });
    await loadSidebar(); await archivePanel();
    msg(`Σβήστηκαν ${r.songs} τραγούδια και ${r.recordings} ηχογραφήσεις.`);
  };
  $("#arc-import").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    msg("Φορτώνω…");
    const res = await fetch("/api/archive/import", { method: "POST", headers: { "Content-Type": "application/zip" }, body: f });
    const r = await res.json();
    if (!res.ok) return msg(r.error);
    await loadSidebar(); await archivePanel();
    msg(`Μπήκαν ${r.songs} τραγούδια και ${r.recordings} ηχογραφήσεις (${r.audio} με ήχο). Όσα υπήρχαν ήδη δεν διπλασιάστηκαν.`);
  };
}

async function loadSidebar() {
  const [{ library, history }, { recordings }] = await Promise.all([api("/api/songs"), api("/api/recordings")]);
  $("#recordings").innerHTML = recordings.slice(0, 30).map((r) => `<li data-rec="${esc(r.id)}">${r.audio ? "🔊" : "🎸"} ${esc(r.title)}</li>`).join("") || "<li class='muted'>Καμία ακόμα</li>";
  for (const li of document.querySelectorAll("aside li[data-rec]")) li.onclick = () => openRecording(li.dataset.rec);
  $("#library").innerHTML = library.map((s) => `<li data-id="${esc(s.id)}">${s.favorite ? "★ " : ""}${esc(s.title)} <span class="muted">${esc(s.artist)}</span></li>`).join("") || "<li class='muted'>Άδεια ακόμα</li>";
  $("#history").innerHTML = history.slice(0, 10).map((h) => `<li data-id="${esc(h.id)}">${esc(h.query)}</li>`).join("") || "<li class='muted'>—</li>";
  for (const li of document.querySelectorAll("aside li[data-id]")) li.onclick = () => open(li.dataset.id);
}

async function loadPrefs() {
  const p = await api("/api/prefs");
  $("#instrument").value = p.instrument; $("#level").value = p.level;
  const save = async () => {
    await api("/api/prefs", { method: "PUT", body: JSON.stringify({ instrument: $("#instrument").value, level: $("#level").value }) });
    if (current) open(current.id);
  };
  $("#instrument").onchange = save; $("#level").onchange = save;
}

$("#record").onclick = startRecording;
$("#rec-search").oninput = (e) => searchRecordings(e.target.value.trim());
$("#identify").onclick = identifyPanel;
$("#voice").onclick = voicePanel;
$("#archive").onclick = archivePanel;
$("#search").onsubmit = (e) => { e.preventDefault(); search($("#q").value.trim()); };
loadPrefs(); loadSidebar();
