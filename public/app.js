// Η σελίδα: αναζήτηση, εμφάνιση, μεταφορά τόνου, ακρόαση, μικρό παράθυρο, ηχογράφηση, σημειώσεις, μνήμη.
import * as lib from "musictheoryjs";
import { Listener } from "./listen.js";
import { Widget } from "./widget.js";
import { Recorder, transcribe, captureWords } from "./recorder.js";
import { renderPlayback, MAX_SECONDS } from "./transcribe-core.js";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
let current = null;
let listener = null;
let recorder = null;
const widget = new Widget();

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
        <button class="ghost" id="listen-mini">🪟 Άκου σε μικρό παράθυρο</button>
        <label>Ήχος από <select id="source"><option value="mic">μικρόφωνο</option><option value="tab">καρτέλα (YouTube / Spotify)</option></select></label>
        <label>Στίχοι σε <select id="lang"><option value="el-GR">ελληνικά</option><option value="en-US">αγγλικά</option></select></label>
        <span class="muted">Μικρόφωνο: ό,τι ακούγεται από τα ηχεία ή την κιθάρα σου. Καρτέλα: ο browser ρωτά ποια καρτέλα — τσέκαρε «Κοινή χρήση ήχου».</span>
      </div>
      <div><span class="now" id="now">—</span> <span class="muted" id="where"></span></div>
      <div class="lyrics" id="lyrics"></div>
    </div>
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
  $("#listen-mini").onclick = () => toggleListening(song, true);
  const id = song.id, t = song.arrangement.semitones;
  const shift = async (d) => {
    const n = ((t + d + 17) % 12) - 5; // κρατά τη μεταφορά από −5 έως +6
    const { song: s } = await api(`/api/songs/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ transpose: n }) });
    render(s, false);
  };
  $("#up").onclick = () => shift(1);
  $("#down").onclick = () => shift(-1);
  $("#fav").onclick = async () => {
    const { song: s } = await api(`/api/songs/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ favorite: !song.favorite }) });
    render(s, false); loadSidebar();
  };
  $("#del").onclick = async () => {
    if (!confirm("Να σβηστεί από τη μνήμη;")) return;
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
    await recorder.start({ onTick: (sec, full) => { $("#rec-time").textContent = fmtTime(sec); if (full) finishRecording(song); } });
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
  const { samples, sampleRate } = await r.stop();
  if (samples.length < sampleRate) { $("#result").innerHTML = `<p class="error">Πολύ σύντομη ηχογράφηση.</p>`; return; }
  $("#result").innerHTML = `<p class="hint">Γράφω αυτό που έπαιξες… (περίπου 10 δευτερόλεπτα ανά λεπτό ήχου)</p>`;
  try {
    const result = await transcribe(samples, sampleRate, $("#instrument").value);
    const title = `${song ? song.title + " — " : ""}${new Date().toLocaleString("el")}`;
    const { recording } = await api("/api/recordings", { method: "POST", body: JSON.stringify({ ...result, title, songId: song?.id }) });
    renderRecording(recording);
    loadSidebar();
  } catch (e) {
    $("#result").innerHTML = `<p class="error">Η ανάλυση απέτυχε: ${esc(e.message)}</p>`;
  }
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
        <label>Ήχος από <select id="id-source"><option value="mic">μικρόφωνο</option><option value="tab">καρτέλα (YouTube / Spotify)</option></select></label>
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

function renderRecording(rec) {
  stopListening();
  $("#result").innerHTML = `
    <h2><input id="rec-title" value="${esc(rec.title)}" aria-label="Τίτλος"></h2>
    <div class="meta">
      <span class="chip">${rec.bpm ?? "?"} BPM</span><span class="chip">${fmtTime(rec.duration)}</span>
      <span class="chip">${new Date(rec.createdAt).toLocaleString("el")}</span>
      ${rec.songId ? `<a class="chip" href="#" id="rec-song">Πήγαινε στο τραγούδι</a>` : ""}
    </div>
    <div class="toolbar">
      <button id="rec-play">▶ Άκου τι γράφτηκε</button><button class="ghost" id="rec-pause">⏹</button>
      <button class="ghost" id="rec-download">⬇ Κατέβασε ως κείμενο</button>
      <button class="ghost" id="rec-delete">Σβήσε</button>
    </div>
    <h3>Συγχορδίες</h3>
    ${rec.sheet ? `<pre class="section">${esc(rec.sheet)}</pre>` : `<p class="muted">Δεν αναγνωρίστηκαν συγχορδίες.</p>`}
    <h3>Ταμπλατούρα</h3>
    ${rec.tab ? `<pre class="section">${esc(rec.tab)}</pre>` : `<p class="muted">Δεν αναγνωρίστηκε μελωδία.</p>`}
    ${rec.melody.length ? `<h3>Νότες</h3><p class="muted">${rec.melody.map((n) => esc(n.note)).join(" ")}</p>` : ""}`;
  $("#rec-title").onchange = async (e) => { await api(`/api/recordings/${rec.id}`, { method: "PATCH", body: JSON.stringify({ title: e.target.value }) }); loadSidebar(); };
  $("#rec-play").onclick = () => play(rec);
  $("#rec-pause").onclick = () => playing?.stop();
  $("#rec-delete").onclick = async () => {
    if (!confirm("Να σβηστεί η ηχογράφηση;")) return;
    await api(`/api/recordings/${rec.id}`, { method: "DELETE" });
    $("#result").innerHTML = `<p class="hint">Σβήστηκε.</p>`; loadSidebar();
  };
  $("#rec-download").onclick = () => {
    const text = `${rec.title}\n${rec.bpm} BPM\n\nΣυγχορδίες\n${rec.sheet}\n\nΤαμπλατούρα\n${rec.tab}\n`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    a.download = `${rec.title.replace(/[^\p{L}\p{N} _-]+/gu, "_")}.txt`;
    a.click();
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

async function loadSidebar() {
  const [{ library, history }, { recordings }] = await Promise.all([api("/api/songs"), api("/api/recordings")]);
  $("#recordings").innerHTML = recordings.map((r) => `<li data-rec="${esc(r.id)}">🎸 ${esc(r.title)}</li>`).join("") || "<li class='muted'>Καμία ακόμα</li>";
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
$("#identify").onclick = identifyPanel;
$("#search").onsubmit = (e) => { e.preventDefault(); search($("#q").value.trim()); };
loadPrefs(); loadSidebar();
