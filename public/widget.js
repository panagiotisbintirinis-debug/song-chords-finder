// Μικρό παράθυρο πάνω από όλα (Document Picture-in-Picture στο Chrome / Edge), αλλιώς μικρό αναδυόμενο.

const WIDTH = 320, HEIGHT = 230; // pixel

const CSS = `
body { margin:0; font:15px system-ui, sans-serif; background:#14161a; color:#e9e6df; padding:.7rem; }
.now { font:700 3.2rem ui-monospace, monospace; color:#e0a84a; line-height:1; }
.next { color:#9a968c; font:1.1rem ui-monospace, monospace; margin-left:.6rem; }
.where { color:#9a968c; font-size:.85rem; margin:.3rem 0; }
.lyric { min-height:2.6em; margin:.3rem 0; }
.lyric b { color:#e0a84a; font-family:ui-monospace, monospace; margin-right:.4rem; }
button { font:inherit; background:#1d2026; color:#e9e6df; border:1px solid #2e323a; border-radius:6px; padding:.3rem .7rem; cursor:pointer; }
`;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export class Widget {
  async open({ title, onStop }) {
    if (window.documentPictureInPicture) {
      this.win = await window.documentPictureInPicture.requestWindow({ width: WIDTH, height: HEIGHT });
    } else {
      this.win = window.open("", "chords-widget", `width=${WIDTH},height=${HEIGHT}`);
      if (!this.win) throw new Error("Ο browser μπλόκαρε το μικρό παράθυρο.");
    }
    const d = this.win.document;
    d.title = title;
    d.head.innerHTML = `<meta charset="utf-8"><style>${CSS}</style>`;
    d.body.innerHTML = `<div><span class="now" id="now">—</span><span class="next" id="next"></span></div>
      <div class="where" id="where">${esc(title)}</div><div class="lyric" id="lyric"></div><button id="stop">⏹ Σταμάτα</button>`;
    d.getElementById("stop").onclick = () => onStop?.();
    this.win.addEventListener("pagehide", () => { this.win = null; });
  }

  update({ chord, next, where, lyric }) {
    if (!this.win) return;
    const d = this.win.document;
    if (chord !== undefined) d.getElementById("now").textContent = chord || "—";
    if (next !== undefined) d.getElementById("next").textContent = next ? `→ ${next}` : "";
    if (where !== undefined) d.getElementById("where").textContent = where;
    if (lyric !== undefined) d.getElementById("lyric").innerHTML = lyric ? `<b>${esc(lyric.chord ?? "")}</b>${esc(lyric.text)}` : "";
  }

  get isOpen() {
    return Boolean(this.win);
  }

  close() {
    this.win?.close();
    this.win = null;
  }
}
