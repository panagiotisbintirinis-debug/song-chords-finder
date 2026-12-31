// Φτιάχνει την έκδοση artifact στον φάκελο dist-artifact/: τα ίδια αρχεία της εφαρμογής,
// χωρίς διακομιστή (artifact/local-api.js απαντά τις κλήσεις /api/*). Χρήση: npm run build:artifact
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "dist-artifact");
const MTJS = join(ROOT, "node_modules", "musictheoryjs", "dist");

rmSync(OUT, { recursive: true, force: true });
const copy = (from, to) => { mkdirSync(dirname(join(OUT, to)), { recursive: true }); cpSync(join(ROOT, from), join(OUT, to)); };

for (const f of readdirSync(join(ROOT, "public"))) if (/\.(js|css)$/.test(f)) copy(`public/${f}`, `public/${f}`);
copy("src/music.js", "src/music.js");
copy("artifact/local-api.js", "artifact/local-api.js");
copy("node_modules/fflate/esm/browser.js", "vendor/fflate/browser.js");
// Μόνο τα ESM .js της musictheoryjs (όχι .cjs, χάρτες ή τύποι).
const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
for (const f of walk(MTJS)) if (f.endsWith(".js")) copy(relative(ROOT, f), `vendor/musictheoryjs/${relative(MTJS, f)}`);

let html = readFileSync(join(ROOT, "public", "index.html"), "utf8");
const swap = (a, b) => { if (!html.includes(a)) throw new Error(`Δεν βρέθηκε στο index.html: ${a}`); html = html.replace(a, b); };
swap('<html lang="el">', '<html lang="el" data-artifact="1">');
swap("<title>Συγχορδίες τραγουδιών</title>", `<title>Συγχορδίες τραγουδιών</title>
<meta name="claude:search" content="Εφαρμογή για κιθαρίστες: γράφεις ένα τραγούδι και βρίσκει online συγχορδίες, ρυθμό, πενιά και σόλο, ακούει το τραγούδι από το μικρόφωνο και δείχνει πού βρίσκεσαι. Ηχογραφεί ό,τι παίζεις και το γράφει σε συγχορδίες και ταμπλατούρα, προτείνει τόνο για τη φωνή σου και κρατά αρχείο με εξαγωγή σε zip. Σκούρο θέμα με κεχριμπαρένιες λεπτομέρειες, σαν βιβλίο συγχορδιών (chord book, tabs).">`);
swap('href="style.css"', 'href="public/style.css"');
swap('{ "imports": { "musictheoryjs": "/vendor/musictheoryjs/index.js" } }', '{ "imports": { "musictheoryjs": "./vendor/musictheoryjs/index.js", "fflate": "./vendor/fflate/browser.js" } }');
swap('<script type="module" src="app.js"></script>', '<script type="module" src="artifact/local-api.js"></script>\n<script type="module" src="public/app.js"></script>');
swap("    <h2>Η μνήμη μου</h2>", '    <p id="store-status" class="muted">Συνδέεται η μνήμη…</p>\n    <h2>Η μνήμη μου</h2>');
writeFileSync(join(OUT, "index.html"), html);
console.log(`Έτοιμο: ${relative(ROOT, OUT)} (${walk(OUT).length} αρχεία)`);
