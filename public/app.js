// Η σελίδα: αναζήτηση, εμφάνιση, μεταφορά τόνου, ακρόαση, σημειώσεις, μνήμη.
import { Listener } from "./listen.js";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
let current = null;
let listener = null;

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
        <label>Στίχοι σε <select id="lang"><option value="el-GR">ελληνικά</option><option value="en-US">αγγλικά</option></select></label>
        <span class="muted">Βάλε να παίζει το τραγούδι (ή παίξε το εσύ) κοντά στο μικρόφωνο.</span>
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
}

function toggleListening(song) {
  const btn = $("#listen");
  if (listener) { stopListening(); btn.textContent = "🎧 Άκου το τραγούδι"; return; }
  const a = song.arrangement;
  listener = new Listener({
    sections: a.sections,
    chords: Object.keys(a.shapes),
    lang: $("#lang").value,
    onChord: (h) => { $("#now").textContent = h.chord; },
    onPosition: (p) => {
      document.querySelectorAll(".chords span.on, .section.on").forEach((e) => e.classList.remove("on"));
      if (!p) return;
      document.querySelector(`.chords span[data-sec="${p.section}"][data-idx="${p.index}"]`)?.classList.add("on");
      document.querySelector(`.section[data-sec="${p.section}"]`)?.classList.add("on");
      $("#where").textContent = `${a.sections[p.section].name}${p.pass ? ` (${p.pass + 1}ο πέρασμα)` : ""}`;
    },
    onLyrics: (lines, interim) => {
      const box = $("#lyrics");
      box.innerHTML = lines.map((l) => `<p><b>${esc(l.chord ?? "")}</b>${esc(l.text)}</p>`).join("")
        + (interim ? `<p class="interim"><b>${esc(interim.chord ?? "")}</b>${esc(interim.text)}</p>` : "");
      box.scrollTop = box.scrollHeight;
    },
    onError: (m) => { $("#where").textContent = m; },
  });
  listener.start().then(() => { btn.textContent = "⏹ Σταμάτα"; }).catch((e) => {
    $("#where").textContent = `Δεν άνοιξε το μικρόφωνο: ${e.message}`;
    listener = null;
  });
}

function bind(song) {
  $("#listen").onclick = () => toggleListening(song);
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
  const { library, history } = await api("/api/songs");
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

$("#search").onsubmit = (e) => { e.preventDefault(); search($("#q").value.trim()); };
loadPrefs(); loadSidebar();
