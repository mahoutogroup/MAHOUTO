/* Audit I1 : la bibliothèque @supabase/supabase-js (CDN jsDelivr) est figée sur une version exacte
   avec une empreinte SRI sha384. Aucun réseau ici : on vérifie uniquement le contenu des fichiers. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const SKIP = new Set(["node_modules", ".git", "tests"]);
function htmlFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (SKIP.has(e.name)) return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? htmlFiles(p) : e.name.endsWith(".html") ? [p] : [];
  });
}
const PAGES = htmlFiles(root).map((p) => ({ name: path.relative(root, p), src: fs.readFileSync(p, "utf8") }));
const LOADERS = PAGES.filter((p) => /supabase-js/.test(p.src));
const TAG = /<script\b[^>]*\bsrc="[^"]*supabase-js[^"]*"[^>]*>/g;
const URL_RE = /^https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2\.\d+\.\d+\/dist\/umd\/supabase\.min\.js$/;
const SRI_RE = /^sha384-[A-Za-z0-9+\/]{64}$/;
const DYNAMIC = "creer-ma-carte.html"; // seule page qui charge la bibliothèque à la demande (script créé en JS)
const attr = (tag, n) => { const m = tag.match(new RegExp("\\s" + n + '="([^"]*)"')); return m ? m[1] : null; };
const tagsOf = (p) => p.src.match(TAG) || [];

test("des pages chargent bien supabase-js (le test ne tourne pas à vide)", () => {
  assert.ok(LOADERS.length >= 40, "pages concernées : " + LOADERS.length);
});

test("(a) toutes les pages utilisent exactement la même adresse figée (version exacte 2.X.Y)", () => {
  const urls = new Set();
  LOADERS.forEach((p) => {
    const tags = tagsOf(p);
    if (p.name === DYNAMIC) { const m = p.src.match(/SUPABASE_LIB = "([^"]+)"/); assert.ok(m, DYNAMIC + " : SUPABASE_LIB absent"); assert.match(m[1], URL_RE); urls.add(m[1]); return; }
    assert.ok(tags.length >= 1, p.name + " : balise script supabase-js introuvable");
    tags.forEach((t) => { const u = attr(t, "src"); assert.match(u, URL_RE, p.name + " : adresse non figée : " + u); urls.add(u); });
  });
  assert.strictEqual(urls.size, 1, "une seule adresse pour toutes les pages : " + [...urls].join(" | "));
});

test("(b) chaque balise porte integrity=\"sha384-…\" et crossorigin=\"anonymous\"", () => {
  LOADERS.forEach((p) => tagsOf(p).forEach((t) => {
    assert.match(attr(t, "integrity") || "", SRI_RE, p.name + " : integrity sha384 absent ou invalide");
    assert.strictEqual(attr(t, "crossorigin"), "anonymous", p.name + " : crossorigin=\"anonymous\" absent");
  }));
});

test("(c) l'empreinte est la même partout (balises et chargeur dynamique)", () => {
  const hashes = new Set();
  LOADERS.forEach((p) => tagsOf(p).forEach((t) => hashes.add(attr(t, "integrity"))));
  const dyn = PAGES.find((p) => p.name === "creer-ma-carte.html").src;
  const m = dyn.match(/SUPABASE_SRI = "([^"]+)"/);
  assert.ok(m, "creer-ma-carte.html : SUPABASE_SRI absent");
  hashes.add(m[1]);
  assert.strictEqual(hashes.size, 1, "empreintes différentes : " + [...hashes].join(" | "));
  assert.match([...hashes][0], SRI_RE);
});

test("creer-ma-carte.html : le script chargé à la demande reçoit aussi integrity et crossorigin", () => {
  const s = PAGES.find((p) => p.name === "creer-ma-carte.html").src;
  assert.match(s, /s\.setAttribute\("integrity", SUPABASE_SRI\)/);
  assert.match(s, /s\.setAttribute\("crossorigin", "anonymous"\)/);
  assert.match(s, /SUPABASE_LIB = "https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2\.\d+\.\d+\/dist\/umd\/supabase\.min\.js"/);
});

test("(d) plus aucune adresse flottante : ni « supabase-js@2/ » ni « supabase-js@2\" » ni « @latest »", () => {
  PAGES.forEach((p) => {
    assert.ok(!/supabase-js@2\//.test(p.src), p.name + " : supabase-js@2/ restant");
    assert.ok(!/supabase-js@2["'\s>]/.test(p.src), p.name + " : supabase-js@2 sans version exacte");
    assert.ok(!/supabase-js@latest/.test(p.src), p.name + " : supabase-js@latest");
  });
});

test("le service worker n'a pas ce script dans son précache et son cache est en v148 ou plus", () => {
  const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  assert.match(sw, /CACHE_NAME = "mahoutoplus-shell-v(148|149|1[5-9]\d)"/);
  const shell = sw.slice(sw.indexOf("const APP_SHELL = ["), sw.indexOf("];", sw.indexOf("const APP_SHELL = [")));
  assert.ok(!/supabase/i.test(shell), "le précache (APP_SHELL) ne mentionne pas supabase");
  assert.ok(!/cdn\.jsdelivr|supabase-js/i.test(sw), "sw.js ne précache ni ne cible le script supabase-js du CDN");
});
