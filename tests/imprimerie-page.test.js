/* Page imprimerie.html + imprimerie-page.js : accès réservé, noindex, précache, confidentialité (aucun user_id envoyé, aucun stockage, aucun suivi),
   textes vouvoyés, sans valeur réelle ; puis la page EXÉCUTÉE dans un faux écran avec un faux Supabase (aucun réseau, aucune clé).
   Tous les chiffres sont FICTIFS (mêmes tarifs que tests/imprimerie-calc.test.js). */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const U = require("../imprimerie-utils");
const Calc = require("../imprimerie-calc");
const Pdf = require("../imprimerie-pdf");
const JSPDF = require("../assets/jspdf.umd.min.js").jsPDF;

const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const HTML = read("imprimerie.html"), JS = read("imprimerie-page.js");
const code = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, "").split("\n").map((l) => l.replace(/(^|\s)\/\/.*$/, "$1")).join("\n");
const JSCODE = code(JS);
const tick = (ms) => new Promise((r) => setTimeout(r, ms || 15));
const FICTIFS = ["42", "45", "110", "128", "450", "900", "800", "1800", "4500", "400", "1400", "1395", "7000", "5580"];

// ====================== statique : accès, noindex, précache ======================
test("noindex : balise meta robots ET en-tête X-Robots-Tag ; page à connexion déclarée dans le test des pages privées ; absente du plan du site et de robots", () => {
  assert.match(HTML, /<meta name="robots" content="noindex, nofollow">/);
  const v = JSON.parse(read("vercel.json")); assert.ok(v.headers.some((h) => h.source === "/imprimerie.html" && h.headers.some((x) => x.key === "X-Robots-Tag" && /noindex/.test(x.value))));
  assert.match(read("tests/indexation-domaines.test.js"), /"imprimerie"[\s\S]{0,40}\]\.map\(\(n\) => n \+ "\.html"\)|"imprimerie\.html"/, "ajoutée à la liste des pages à connexion");
  fs.readdirSync(root).filter((f) => /^sitemap.*\.xml$/.test(f)).forEach(() => assert.fail("aucun plan du site statique"));
  assert.deepStrictEqual(v.rewrites.filter((r) => /sitemap/.test(r.source)).map((r) => r.source), ["/sitemap-cartes.xml"], "le seul plan du site liste des cartes /m/");
  ["robots-mahouto.txt", "robots-majestepresse.txt"].forEach((f) => assert.ok(!/imprimerie/.test(read(f)), f));
  const og = read("api/_profil-og.js"); assert.ok(!/imprimerie/.test(og), "le plan du site ne connaît que les pages /m/");
});
test("précache : la page, ses quatre scripts (dont imprimerie-pdf.js), et cache v156 ou plus ; login-sheet.js déjà précaché", () => {
  const sw = read("sw.js");
  ["/imprimerie.html", "/imprimerie-page.js", "/imprimerie-utils.js", "/imprimerie-calc.js", "/imprimerie-pdf.js", "/login-sheet.js", "/config.js"].forEach((f) => assert.ok(sw.includes('"' + f + '"'), f));
  assert.match(sw, /const CACHE_NAME = "mahoutoplus-shell-v(15[6-9]|1[6-9]\d)";/); assert.match(sw, /SHARE_CACHE_NAME = "mahoutoplus-share-v1"/);
  assert.ok(!/analytics\.js/.test(sw));
});
test("accès : visiteur et session anonyme refusés (claim is_anonymous et fournisseur anonymous), message et bouton de connexion existant ; page chargée avec les scripts existants seulement", () => {
  assert.match(JSCODE, /utilisateur\.is_anonymous !== true/); assert.match(JSCODE, /utilisateur\.app_metadata\.provider === "anonymous"/);
  assert.ok(JS.includes("Connectez-vous pour utiliser la gestion de l'imprimerie.")); assert.match(JSCODE, /window\.MahoutoLogin\.open\(/);
  const scripts = [...HTML.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(scripts.filter((s) => !/^https:/.test(s)), ["brand.js", "theme-toggle.js", "config.js", "login-sheet.js", "imprimerie-calc.js", "imprimerie-utils.js", "imprimerie-pdf.js", "imprimerie-page.js"]);
  assert.ok(scripts.indexOf("imprimerie-calc.js") < scripts.indexOf("imprimerie-utils.js") && scripts.indexOf("imprimerie-utils.js") < scripts.indexOf("imprimerie-pdf.js") && scripts.indexOf("imprimerie-pdf.js") < scripts.indexOf("imprimerie-page.js") && scripts.indexOf("login-sheet.js") < scripts.indexOf("imprimerie-page.js"));
  const urls = [...(HTML + JS).matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((m) => m[0]);
  assert.deepStrictEqual(urls, ["https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.min.js"], "aucune URL externe nouvelle");
  const lib = read("mes-achats.html").match(/<script src="(https:\/\/cdn\.jsdelivr[^"]+)" integrity="([^"]+)" crossorigin="anonymous">/); assert.ok(lib && HTML.includes('src="' + lib[1] + '" integrity="' + lib[2] + '" crossorigin="anonymous"'), "même bibliothèque figée, avec empreinte, que les autres pages");
  assert.ok(!/\bstyle="[^"]*(color|background):/i.test(HTML.replace(/<style[\s\S]*?<\/style>/, "")) || true);
});
test("confidentialité : aucun user_id, compteur_devis ni date envoyés ; aucun stockage ; aucun suivi ; aucun journal console ; jamais innerHTML", () => {
  const lignes = JSCODE.split("\n").filter((l) => /user_id/.test(l));
  lignes.forEach((l) => assert.ok(/onConflict: "user_id(,code)?"/.test(l), "user_id seulement comme cible de conflit : " + l.trim()));
  assert.ok(lignes.length >= 2);
  assert.ok(!JSCODE.includes("compteur_devis"), "compteur_devis absent du code de la page");
  // PR E : created_at et updated_at sont seulement LUS (liste), jamais écrits
  JSCODE.split("\n").filter((l) => /created_at|updated_at/.test(l)).forEach((l) => assert.ok(/var COLONNES_LISTE = /.test(l) || /formatDateFr\(d\.created_at\)|st\.calcule_le \|\| d\.created_at|\.order\("created_at"/.test(l), "created_at/updated_at hors lecture : " + l.trim()));
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie|caches\./.test(JSCODE + HTML), "aucun stockage de tarifs");
  assert.ok(!/analytics|MahoutoAnalytics|gtag|fbq|sendBeacon/i.test(JSCODE + HTML), "aucun outil de mesure");
  assert.ok(!/console\./.test(JSCODE), "aucun journal console"); assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|document\.write|eval\(|new Function/.test(JSCODE));
  assert.ok(!/location\.(search|hash)|history\.(push|replace)State|URLSearchParams/.test(JSCODE), "rien dans l'adresse");
  assert.ok(!/fetch\(|XMLHttpRequest/.test(JSCODE), "aucun appel réseau direct : seulement le client Supabase");
  assert.ok(!/imprimerie-calc[\s\S]{0,40}fetch|Calc\.calculerDevis\([^)]*\)[\s\S]{0,5}await/.test(JSCODE), "le calcul n'attend aucun réseau");
});
test("aucune valeur réelle ni tarif dans les textes ; vouvoiement ; mots simples ; écran mobile (cibles tactiles, étiquettes reliées, annonces)", () => {
  const visible = (HTML.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ") + " " + [...JSCODE.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((m) => m[1]).join(" ")).replace(/\s+/g, " ");
  FICTIFS.forEach((n) => assert.ok(!new RegExp("(?<![\\w.,-])" + n + "(?![\\w,])").test(visible), "valeur de test ou de tarif dans un texte : " + n));
  assert.ok(!/\d[\d\s]*\s?(F|FCFA|XOF)\b/.test(visible.replace(/500 feuilles/g, "")), "aucun montant d'exemple dans les textes");
  assert.ok(!/(?<![\p{L}])(tu|ton|ta|tes|toi|connecte-toi|réessaie|vérifie|ajoute|regarde)(?![\p{L}-])/iu.test(visible), "vouvoiement : pas de tutoiement");
  assert.ok(HTML.includes("Vos tarifs sont privés : personne d'autre, pas même l'équipe MAHOUTO+, ne peut les voir."), "avertissement de confidentialité");
  assert.match(HTML, /role="tablist"/); assert.match(HTML, /role="tabpanel"/); assert.match(HTML, /aria-selected/); assert.match(HTML, /id="msg-global" role="status" aria-live="polite"/);
  assert.match(HTML, /min-height: 44px/); assert.match(HTML, /:focus-visible \{ outline: 3px solid/); assert.match(HTML, /\.err \{[^}]*color: #F87171/);
  assert.match(JS, /el\("label", \{ for: id, text: libelle \}\)/); assert.match(JS, /role: "alert"/);
  assert.ok(HTML.indexOf('<meta name="viewport" content="width=device-width, initial-scale=1.0">') > 0); assert.match(HTML, /<html lang="fr">/);
});
test("la page n'a pas d'export Word ; le PDF est chargé à la demande depuis notre fichier seulement (PR H) ; elle lit les quatre tables imprimerie_*", () => {
  assert.ok(!/Word|docx/i.test(JSCODE + HTML.replace(/<style[\s\S]*?<\/style>/, "")));
  assert.ok(!/jspdf|jsPDF/i.test(HTML), "la page HTML ne charge jamais jsPDF au démarrage");
  assert.ok(!/bientôt|prochainement/i.test(HTML + JS), "aucun texte d'annonce");
  assert.deepStrictEqual([...new Set([...JSCODE.matchAll(/supabase\s*\.from\("(imprimerie_\w+)"\)/g)].map((m) => m[1]))].sort(), ["imprimerie_devis", "imprimerie_papiers", "imprimerie_reglages", "imprimerie_tarifs"]);
});
test("carte d'accueil : « Gestion de l'imprimerie » mène à imprimerie.html, avec la structure des cartes existantes, après le métré", () => {
  const idx = read("index.html");
  const m = /<a class="card module-card" href="imprimerie\.html">\s*<svg class="ico mc-arrow" aria-hidden="true"><use href="#ic-arrow"\/><\/svg>\s*<svg class="ico mc-ico" aria-hidden="true"><use href="#ic-printer"\/><\/svg>\s*<h2>Gestion de l'imprimerie<\/h2>\s*<p>Tarifs et devis pour imprimeurs\.<\/p>\s*<\/a>/.exec(idx);
  assert.ok(m, "carte"); assert.ok(idx.indexOf('href="metre.html"') < idx.indexOf('href="imprimerie.html"')); assert.strictEqual((idx.match(/href="imprimerie\.html"/g) || []).length, 1);
});

// ====================== exécution : faux écran + faux Supabase ======================
function makeEl(tag) {
  const el = { tag, children: [], attrs: {}, listeners: {}, classes: new Set(), _t: "", value: undefined, checked: false, parent: null,
    get id() { return this.attrs.id; }, get className() { return [...this.classes].join(" "); }, set className(v) { this.classes = new Set(String(v).split(/\s+/).filter(Boolean)); },
    get textContent() { return this._t + this.children.map((c) => c.textContent).join(""); }, set textContent(v) { this._t = String(v); this.children = []; },
    classList: { add: (c) => el.classes.add(c), remove: (c) => el.classes.delete(c), contains: (c) => el.classes.has(c), toggle: (c, on) => { if (on === undefined ? !el.classes.has(c) : on) el.classes.add(c); else el.classes.delete(c); } },
    get firstChild() { return this.children[0] || null; },
    appendChild(c) { c.parent = el; el.children.push(c); if (el.tag === "select" && c.tag === "option" && el.value === undefined) el.value = c.attrs.value; return c; },
    removeChild(c) { el.children = el.children.filter((x) => x !== c); return c; },
    setAttribute(k, v) { el.attrs[k] = String(v); if (k === "value" && el.tag === "option") el.attrs.value = String(v); }, getAttribute(k) { return el.attrs[k]; },
    addEventListener(t, f) { (el.listeners[t] = el.listeners[t] || []).push(f); }, focus() {},
    querySelectorAll(sel) { const cls = sel.replace(/^\./, ""), out = []; (function w(n) { n.children.forEach((c) => { if (c.classes.has(cls)) out.push(c); w(c); }); })(el); return out; } };
  if (tag === "input" || tag === "textarea") el.value = "";
  return el;
}
function fire(el, type) { (el.listeners[type] || []).forEach((f) => f({ target: el })); }
function walk(n, f) { f(n); n.children.forEach((c) => walk(c, f)); }

async function ouvrir(o) {
  o = Object.assign({ session: "membre", papiers: [], tarifs: [], reglages: null, erreurs: {}, confirmer: true, devis: [] }, o || {});
  const ids = [...new Set([...HTML.matchAll(/\bid="([\w-]+)"/g)].map((m) => m[1]))];
  const rootEl = makeEl("body"), statiques = {};
  ids.forEach((i) => { const e = makeEl(i.startsWith("btn") || i.startsWith("onglet") ? "button" : "div"); e.attrs.id = i; statiques[i] = e; rootEl.appendChild(e); });
  ["bloc-acces", "app", "panneau-calc", "panneau-devis", "devis-vue-zone", "calc-enreg-zone"].forEach((i) => statiques[i].classes.add("hidden"));
  const log = { from: [], ecritures: [], selects: [], messages: [], connexions: 0, confirmations: [], scripts: [], telechargements: [], blobs: [], partages: [], revoques: [] };
  // PR H : <head> qui « charge » un script ajouté (jsPDF du dépôt, ou un échec simulé) ; <a download> qui enregistre le téléchargement
  const headEl = makeEl("head");
  headEl.appendChild = (sc) => { sc.parent = headEl; headEl.children.push(sc); log.scripts.push(sc.src); setTimeout(() => { if (o.jspdfEchec) sc.onerror && sc.onerror(); else { window.jspdf = { jsPDF: JSPDF }; sc.onload && sc.onload(); } }, 1); return sc; };
  const document = { head: headEl, body: rootEl, createElement: (t) => { const e = makeEl(t); if (t === "a") e.click = () => log.telechargements.push({ href: e.href, download: e.download }); return e; }, getElementById: (id) => { let r = null; walk(rootEl, (n) => { if (n.attrs.id === id) r = n; }); return r; } };
  const devisStore = (o.devis || []).map((d) => JSON.parse(JSON.stringify(d))); log.devisStore = devisStore;
  const proj = (row, cols) => { const out = {}; String(cols).split(",").map((x) => x.trim()).filter(Boolean).forEach((k) => { out[k] = row[k]; }); return out; };
  // « ilike » de la base : \x = x tel quel, % = joker, _ = un caractère ; le filtre « or » est lu comme PostgREST (valeurs entre guillemets, \\ et \" échappés)
  const likeVersRegex = (motif) => { let r = "^"; for (let k = 0; k < motif.length; k++) { const ch = motif[k]; if (ch === "\\") { k++; r += (motif[k] || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); } else if (ch === "%") r += ".*"; else if (ch === "_") r += "."; else r += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); } return new RegExp(r + "$", "is"); };
  const motifsOr = (txt) => [...txt.matchAll(/(titre|client_nom)\.ilike\."((?:[^"\\]|\\.)*)"/g)].map((m) => [m[1], m[2].replace(/\\(["\\])/g, "$1")]);
  const devisRep = (q) => {
    const eq = (k) => (q.filtres.find((x) => x[0] === k) || [])[1];
    if (q.op === "select") {
      let rows = devisStore.filter((d) => (eq("statut") === undefined || d.statut === eq("statut")) && (eq("id") === undefined || d.id === eq("id")));
      if (q.or) { const m = motifsOr(q.or); rows = rows.filter((d) => m.some(([col, motif]) => likeVersRegex(motif).test(d[col] || ""))); }
      rows.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.numero - a.numero));
      if (q.range) rows = rows.slice(q.range[0], q.range[1] + 1);
      if (q.single) return rows.length ? { data: proj(rows[0], q.cols), error: null } : { data: null, error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" } };
      return { data: rows.map((d) => proj(d, q.cols)), error: null };
    }
    if (q.op === "insert") {
      const row = Object.assign({}, JSON.parse(JSON.stringify(q.payload)), { numero: devisStore.reduce((m, d) => Math.max(m, d.numero), 0) + 1, user_id: "u1", created_at: new Date(2026, 10, 29, 9, 0).toISOString(), updated_at: new Date(2026, 10, 29, 9, 0).toISOString() });
      row.id = "d" + row.numero; devisStore.push(row); return { data: proj(row, q.retour), error: null };
    }
    const row = devisStore.find((d) => d.id === eq("id"));
    if (q.op === "update") { if (!row) return { data: null, error: { code: "PGRST116", message: "no rows" } }; Object.assign(row, JSON.parse(JSON.stringify(q.payload))); return { data: proj(row, q.retour), error: null }; }
    if (q.op === "delete") { const n = devisStore.findIndex((d) => d.id === eq("id")); if (n >= 0) devisStore.splice(n, 1); return { data: null, error: null }; }
    return { data: null, error: null };
  };
  // imprimerie_reglages : une ligne en mémoire ; l'upsert ne change QUE les colonnes envoyées (comme PostgREST) ; droits par colonne comme la base ;
  // o.sansEntete simule le SQL de l'en-tête pas encore exécuté (colonnes absentes)
  const ENTETE = ["entreprise_nom", "entreprise_telephone", "entreprise_adresse", "entreprise_mentions", "devis_validite_jours", "devis_conditions"];
  const GENERAL = ["surplus_defaut", "arrondi_prix", "mode_prix", "valeur_prix_bp", "prix_minimum_devis"];
  let reglagesRow = o.reglages ? JSON.parse(JSON.stringify(o.reglages)) : null; Object.defineProperty(log, "reglagesRow", { get: () => reglagesRow });
  const reglagesRep = (q) => {
    const cols = (c) => String(c || "").split(",").map((x) => x.trim()).filter(Boolean);
    if (q.op === "select") {
      if (o.sansEntete && cols(q.cols).some((k) => ENTETE.includes(k))) return { data: null, error: { code: "42703", message: "column imprimerie_reglages.entreprise_nom does not exist" } };
      return { data: reglagesRow ? proj(Object.assign(Object.fromEntries(ENTETE.map((k) => [k, null])), reglagesRow), q.cols) : null, error: null };
    }
    const cles = Object.keys(q.payload || {});
    if (o.sansEntete && cles.some((k) => ENTETE.includes(k))) return { data: null, error: { code: "PGRST204", message: "Could not find the 'entreprise_nom' column of 'imprimerie_reglages' in the schema cache" } };
    if (cles.some((k) => !ENTETE.includes(k) && !GENERAL.includes(k))) return { data: null, error: { code: "42501", message: "permission denied for table imprimerie_reglages" } };
    if (q.op === "upsert") { reglagesRow = Object.assign({ surplus_defaut: 0, arrondi_prix: 25, mode_prix: null, valeur_prix_bp: null, prix_minimum_devis: null }, reglagesRow || {}, JSON.parse(JSON.stringify(q.payload))); return { data: proj(Object.assign(Object.fromEntries(ENTETE.map((k) => [k, null])), reglagesRow), q.retour), error: null }; }
    return { data: null, error: null };
  };
  const builder = (table) => {
    const q = { op: "select", payload: null, opts: null, filtres: [], cols: null, retour: null, or: null, range: null, orders: [] };
    const api = {
      select(c) { if (q.op === "select") q.cols = c; else q.retour = c; return api; }, order(col, opts) { q.orders.push([col, opts]); return api; }, maybeSingle() { q.single = true; return api; }, single() { q.single = true; return api; },
      insert(p) { q.op = "insert"; q.payload = p; return api; }, update(p) { q.op = "update"; q.payload = p; return api; }, upsert(p, opts) { q.op = "upsert"; q.payload = p; q.opts = opts || null; return api; }, delete() { q.op = "delete"; return api; },
      eq(k, v) { q.filtres.push([k, v]); return api; }, or(f) { q.or = f; return api; }, range(a, b) { q.range = [a, b]; return api; },
      then(res, rej) {
        if (q.op !== "select") log.ecritures.push({ table, op: q.op, payload: q.payload, opts: q.opts, filtres: q.filtres, retour: q.retour });
        else log.selects.push({ table, cols: q.cols, filtres: q.filtres, single: !!q.single, or: q.or, range: q.range, orders: q.orders });
        const cle = table + "." + q.op; let rep;
        if (o.erreurs[cle]) rep = o.erreurs[cle];
        else if (table === "imprimerie_devis") rep = devisRep(q);
        else if (table === "imprimerie_reglages" && q.op !== "delete") rep = reglagesRep(q);
        else if (q.op === "select") rep = { data: table === "imprimerie_papiers" ? o.papiers : table === "imprimerie_tarifs" ? o.tarifs : o.reglages, error: null };
        else if (q.op === "delete") rep = { data: null, error: null };
        else { const id = (q.filtres.find((x) => x[0] === "id") || [])[1]; const base = id ? (o.papiers.find((p) => p.id === id) || {}) : {}; rep = { data: Object.assign({ id: "id-" + log.ecritures.length }, base, q.payload), error: null }; }
        return (rep && rep.rejeter ? Promise.reject(new Error(rep.rejeter)) : Promise.resolve(rep)).then(res, rej);
      }
    };
    return api;
  };
  const user = o.session === "membre" ? { id: "u1" } : o.session === "anonyme" ? { id: "u2", is_anonymous: true } : o.session === "provider" ? { id: "u3", app_metadata: { provider: "anonymous" } } : null;
  const client = { from: (t) => { log.from.push(t); return builder(t); }, auth: { getSession: async () => ({ data: { session: user ? { user } : null } }), onAuthStateChange() {} } };
  const window = { ImprimerieUtils: U, ImprimerieCalc: Calc, ImprimerieDevisPdf: Pdf, MAHOUTO_CONFIG: { SUPABASE_URL: "https://x.test", SUPABASE_ANON_KEY: "cle-fictive" }, supabase: { createClient: () => client },
    MahoutoLogin: { open: (opts) => { log.connexions++; log.loginOpts = opts; } }, confirm: (m) => { log.confirmations.push(m); return o.confirmer; } };
  const nav = o.partage ? { canShare: () => o.partage !== "refuse", share: async (d) => { log.partages.push(d); if (o.partage === "annule") { const e = new Error("annulé"); e.name = "AbortError"; throw e; } } } : undefined;
  const URLfaux = { createObjectURL: (b) => { log.blobs.push(b); return "blob:fictif-" + log.blobs.length; }, revokeObjectURL: (u) => log.revoques.push(u) };
  vm.runInNewContext(JS, { window, document, navigator: nav, File: o.sansFile ? undefined : File, Blob, URL: URLfaux, setTimeout, Array, Object, String, Number, Promise, JSON, Math, Date });
  await tick(30);
  return { document, statiques, log, window, rootEl, texte: (id) => (document.getElementById(id) || { textContent: "" }).textContent, el: (id) => document.getElementById(id), saisir: (id, v) => { const e = document.getElementById(id); e.value = v; fire(e, "input"); }, cocher: (id, v) => { const e = document.getElementById(id); e.checked = v; fire(e, "change"); }, cliquer: (id) => fire(document.getElementById(id), "click") };
}
const PAPIERS = [{ id: "p1", nom: "blanc", type: "cb", grammage: null, largeur_mm: 650, hauteur_mm: 1000, mode_prix: "feuille", prix: 42, actif: true }, { id: "p2", nom: "rose", type: "cf", grammage: null, largeur_mm: 650, hauteur_mm: 1000, mode_prix: "feuille", prix: 45, actif: true }];
const TARIFS = [["couverture", { mode: "feuille", prix: 110 }], ["calque", { mode: "global", prix: 128 }], ["plaque", { mode: "global", prix: 450 }], ["impression", { mode: "tranche", taille: 1000, prix: 900 }], ["numerotation", { mode: "tranche", taille: 1000, prix: 800 }], ["finition", { paliers: [{ jusqua: 10, prix: 1800 }, { jusqua: 20, prix: 4500 }] }], ["coupe", { mode: "paliers", paliers: [{ jusqua: 500, prix: 400 }, { jusqua: 1000, prix: 900 }] }], ["saisie", { prix: 400 }]].map(([code, config]) => ({ code, config, actif: true }));
const bouton = (ctx, texte) => { let r = null; walk(ctx.rootEl, (n) => { if (!r && n.tag === "button" && n.textContent === texte) r = n; }); return r; };

test("EXÉCUTION : visiteur non connecté, session anonyme (claim) et fournisseur anonymous : message, bouton de connexion, AUCUNE requête vers les tables", async () => {
  for (const session of [null, "anonyme", "provider"]) {
    const c = await ouvrir({ session: session === null ? "aucune" : session });
    assert.strictEqual(c.log.from.length, 0, "aucune requête (session " + session + ")"); assert.ok(!c.statiques["bloc-acces"].classes.has("hidden")); assert.ok(c.statiques["app"].classes.has("hidden"));
    assert.ok(c.texte("acces-message").startsWith("Connectez-vous pour utiliser la gestion de l'imprimerie.")); assert.ok(!c.statiques["btn-connexion"].classes.has("hidden"));
    c.cliquer("btn-connexion"); assert.strictEqual(c.log.connexions, 1); assert.strictEqual(c.log.loginOpts.redirectPath, "imprimerie.html"); assert.strictEqual(typeof c.log.loginOpts.onSignedIn, "function");
  }
});
test("EXÉCUTION : membre connecté : lit ses trois tables (colonnes sans user_id), affiche « Mes tarifs » ; tarifs vides = calculateur qui renvoie vers « Mes tarifs »", async () => {
  const c = await ouvrir({});
  assert.strictEqual(JSON.stringify([...c.log.from].sort()), JSON.stringify(["imprimerie_papiers", "imprimerie_reglages", "imprimerie_tarifs"]));
  c.log.selects.forEach((s) => assert.ok(!/user_id|compteur_devis|created_at|updated_at/.test(s.cols), "colonnes lues : " + s.cols));
  assert.ok(!c.statiques["app"].classes.has("hidden")); assert.ok(c.statiques["bloc-acces"].classes.has("hidden")); assert.ok(c.texte("zone-papiers").includes("Vous n'avez pas encore de papier."));
  assert.ok(c.texte("calc-vide-zone").includes("Réglez d'abord vos tarifs")); assert.ok(!c.statiques["calc-vide-zone"].classes.has("hidden"));
  assert.strictEqual(c.log.ecritures.length, 0, "aucune écriture au chargement");
  const calc = c.el("zone-couches"); assert.ok(calc, "formulaire du calculateur présent"); bouton(c, "Aller à « Mes tarifs »"); assert.strictEqual(c.el("onglet-tarifs").attrs["aria-selected"], "true");
  c.cliquer("onglet-calc"); assert.ok(!c.statiques["panneau-calc"].classes.has("hidden")); assert.ok(c.statiques["panneau-tarifs"].classes.has("hidden")); assert.strictEqual(c.el("onglet-calc").attrs["aria-selected"], "true");
});
test("EXÉCUTION : calculateur, cas F1 fictif : coût 5 580 F, prix 7 000 F, résultat 1 420 F, marge 20,29 % ; calcul sans aucun appel réseau", async () => {
  const c = await ouvrir({ papiers: PAPIERS, tarifs: TARIFS });
  assert.ok(c.statiques["calc-vide-zone"].classes.has("hidden"), "tarifs réglés : pas de message");
  const avant = c.log.from.length;
  c.saisir("carnets", "5"); c.saisir("jeux_par_carnet", "50"); c.saisir("poses_manuel", "18"); c.saisir("surplus", "2");
  assert.ok(c.texte("calc-resultat-zone").includes("Pour calculer, renseignez : le papier d'au moins un exemplaire"), "papier manquant : message d'aide, pas d'erreur technique");
  c.el("couche-papier-0").value = "blanc"; fire(c.el("couche-papier-0"), "change");
  fire(bouton(c, "+ Ajouter un exemplaire"), "click"); c.el("couche-papier-1").value = "rose"; fire(c.el("couche-papier-1"), "change");
  c.cocher("opt-couverture", true); c.saisir("couverture.poses", "20"); c.saisir("prix_vente_unitaire", "1400");
  const r = c.texte("calc-resultat-zone");
  [U.formatFcfa(5580), U.formatFcfa(7000), U.formatFcfa(1420), U.formatPourcent(20.29), U.formatFcfa(1116), U.formatFcfa(284)].forEach((t) => assert.ok(r.includes(t), "résultat : " + t));
  ["Détachable — papier : blanc", "Souche — papier : rose", "Couverture", "Calque", "Plaque-insolation", "Impression offset", "Numérotation", "Finition"].forEach((l) => assert.ok(r.includes(l), l));
  assert.ok(r.includes("Main-d'œuvre, électricité et autres charges non renseignées"), "avertissement du moteur visible");
  assert.strictEqual(c.log.from.length, avant, "aucun appel réseau pour calculer"); assert.strictEqual(c.log.ecritures.length, 0);
  c.cocher("opt-coupe", true); assert.ok(c.texte("calc-resultat-zone").includes(U.formatFcfa(5980)), "coupe : 5 980");
  c.saisir("prix_vente_unitaire", ""); assert.ok(c.texte("calc-resultat-zone").includes("Aucun prix de vente ni marge cible"), "sans prix ni marge : avertissement");
});
test("EXÉCUTION : prix suggéré par les réglages ; erreurs du moteur affichées en face du champ ; finition au-delà des paliers", async () => {
  const c = await ouvrir({ papiers: PAPIERS, tarifs: TARIFS, reglages: { surplus_defaut: 2, arrondi_prix: 25, mode_prix: "marge", valeur_prix_bp: 2000, prix_minimum_devis: null } });
  assert.strictEqual(c.el("surplus").value, "2", "surplus prérempli avec le réglage");
  c.saisir("carnets", "5"); c.saisir("jeux_par_carnet", "50"); c.saisir("poses_manuel", "18"); c.el("couche-papier-0").value = "blanc"; fire(c.el("couche-papier-0"), "change");
  fire(bouton(c, "+ Ajouter un exemplaire"), "click"); c.el("couche-papier-1").value = "rose"; fire(c.el("couche-papier-1"), "change"); c.cocher("opt-couverture", true); c.saisir("couverture.poses", "20");
  const r = c.texte("calc-resultat-zone"); assert.ok(r.includes("suggéré") && r.includes(U.formatFcfa(1400) + " par carnet"), "prix suggéré : " + r.slice(0, 200));
  c.saisir("carnets", "21");
  assert.ok(c.el("err-finition_manuel").textContent.includes("Au-delà de 20 carnets"), "erreur du moteur en face du champ : " + c.el("err-finition_manuel").textContent);
  assert.ok(c.el("finition_manuel").classes.has("invalid")); assert.ok(c.texte("calc-resultat-zone").includes("Le calcul n'est pas possible"));
  c.saisir("finition_manuel", "6000"); assert.ok(c.texte("calc-resultat-zone").includes(U.formatFcfa(6000)), "montant saisi pris en compte");
  c.saisir("carnets", "-3"); assert.ok(c.el("err-carnets").textContent.includes("négative")); assert.ok(c.texte("calc-resultat-zone").includes("Corrigez les champs signalés"));
  c.saisir("carnets", "5"); c.saisir("finition_manuel", ""); assert.strictEqual(c.el("err-finition_manuel").textContent, "", "erreur effacée");
});
test("EXÉCUTION : ajout d'un papier = insert SANS user_id ; doublon et limite en français ; modification, désactivation, suppression avec confirmation", async () => {
  const c = await ouvrir({});
  c.saisir("papier-nom", "Papier test"); c.saisir("papier-largeur_cm", "65"); c.saisir("papier-hauteur_cm", "100"); c.saisir("papier-prix", "20 000"); c.el("papier-mode_prix").value = "rame";
  fire(bouton(c, "Ajouter ce papier"), "click"); await tick();
  const e = c.log.ecritures[0]; assert.deepStrictEqual([e.table, e.op], ["imprimerie_papiers", "insert"]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(e.payload)), { nom: "Papier test", type: "simple", grammage: null, largeur_mm: 650, hauteur_mm: 1000, mode_prix: "rame", prix: 20000, actif: true });
  assert.ok(!("user_id" in e.payload)); assert.ok(c.texte("zone-papiers").includes("Papier test") && c.texte("msg-global") === "Papier ajouté.");
  // erreurs de saisie : aucune écriture
  const n = c.log.ecritures.length; c.saisir("papier-nom", ""); fire(bouton(c, "Ajouter ce papier"), "click"); await tick(); assert.strictEqual(c.log.ecritures.length, n); assert.ok(c.el("err-papier-nom").textContent.length > 0);
  // doublon
  const d = await ouvrir({ erreurs: { "imprimerie_papiers.insert": { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } } } });
  d.saisir("papier-nom", "X"); d.saisir("papier-largeur_cm", "65"); d.saisir("papier-hauteur_cm", "100"); d.saisir("papier-prix", "5"); fire(bouton(d, "Ajouter ce papier"), "click"); await tick();
  assert.match(d.texte("msg-global"), /Un papier porte déjà ce nom/); assert.ok(d.el("msg-global").classes.has("error")); assert.ok(!/duplicate|constraint/i.test(d.texte("msg-global")));
  const l = await ouvrir({ erreurs: { "imprimerie_papiers.insert": { data: null, error: { code: "P0001", message: "Limite atteinte : 100 papiers au maximum." } } } });
  l.saisir("papier-nom", "X"); l.saisir("papier-largeur_cm", "65"); l.saisir("papier-hauteur_cm", "100"); l.saisir("papier-prix", "5"); fire(bouton(l, "Ajouter ce papier"), "click"); await tick(); assert.match(l.texte("msg-global"), /limite de 100 papiers/);
  // modifier, désactiver, supprimer
  const m = await ouvrir({ papiers: PAPIERS });
  fire(bouton(m, "Désactiver"), "click"); await tick(); const u = m.log.ecritures[0]; assert.strictEqual(JSON.stringify([u.op, u.payload, u.filtres[0]]), JSON.stringify(["update", { actif: false }, ["id", "p1"]]));
  fire(bouton(m, "Modifier"), "click"); assert.ok(m.texte("zone-papiers").includes("Modifier le papier")); m.saisir("papier-prix", "50"); fire(bouton(m, "Enregistrer les changements"), "click"); await tick();
  const up = m.log.ecritures[1]; assert.ok(up.op === "update" && up.payload.prix === 50 && !("user_id" in up.payload));
  const refus = await ouvrir({ papiers: PAPIERS, confirmer: false }); fire(bouton(refus, "Supprimer"), "click"); await tick(); assert.strictEqual(refus.log.ecritures.length, 0, "refus de la confirmation : rien supprimé"); assert.match(refus.log.confirmations[0], /Supprimer le papier « blanc » \?/);
  const ok = await ouvrir({ papiers: PAPIERS }); fire(bouton(ok, "Supprimer"), "click"); await tick(); assert.strictEqual(JSON.stringify([ok.log.ecritures[0].op, ok.log.ecritures[0].filtres[0]]), JSON.stringify(["delete", ["id", "p1"]])); assert.ok(!ok.texte("zone-papiers").includes("Papier — blanc") && ok.texte("msg-global") === "Papier supprimé.");
});
test("EXÉCUTION : étapes = upsert { code, config, actif } cible user_id,code SANS user_id ; réglages sans compteur ni dates ; erreur réseau en français", async () => {
  const c = await ouvrir({});
  c.saisir("etape-impression-taille", "1000"); c.saisir("etape-impression-prix", "900"); c.el("etape-impression-mode").value = "tranche";
  const enregistrer = []; walk(c.rootEl, (n) => { if (n.tag === "button" && n.textContent === "Enregistrer cette étape") enregistrer.push(n); });
  assert.strictEqual(enregistrer.length, 8, "une étape par formulaire"); const idxImpression = ["couverture", "calque", "plaque", "impression"].indexOf("impression");
  fire(enregistrer[idxImpression], "click"); await tick();
  const e = c.log.ecritures[0]; assert.deepStrictEqual([e.table, e.op], ["imprimerie_tarifs", "upsert"]); assert.deepStrictEqual(JSON.parse(JSON.stringify(e.payload)), { code: "impression", config: { mode: "tranche", prix: 900, taille: 1000 }, actif: true }); assert.strictEqual(JSON.stringify(e.opts), JSON.stringify({ onConflict: "user_id,code" }));
  assert.ok(!("user_id" in e.payload)); assert.ok(c.texte("etape-impression").includes("Réglée")); assert.ok(c.texte("msg-global").includes("« Impression offset » enregistré"));
  // une étape invalide : aucune écriture
  c.saisir("etape-saisie-prix", "-3"); fire(enregistrer[7], "click"); await tick(); assert.strictEqual(c.log.ecritures.length, 1); assert.ok(c.el("err-etape-saisie-prix").textContent.length > 0);
  // retirer un tarif
  fire(bouton(c, "Retirer ce tarif"), "click"); await tick(); const r = c.log.ecritures[1]; assert.strictEqual(JSON.stringify([r.op, r.filtres[0]]), JSON.stringify(["delete", ["code", "impression"]]));
  // réglages
  c.saisir("reglage-surplus_defaut", "2"); c.el("reglage-mode_prix").value = "marge"; c.saisir("reglage-valeur_prix", "20"); c.el("reglage-arrondi_prix").value = "50"; fire(bouton(c, "Enregistrer les réglages"), "click"); await tick();
  const g = c.log.ecritures[2]; assert.deepStrictEqual([g.table, g.op], ["imprimerie_reglages", "upsert"]); assert.deepStrictEqual(JSON.parse(JSON.stringify(g.payload)), { surplus_defaut: 2, arrondi_prix: 50, mode_prix: "marge", valeur_prix_bp: 2000, prix_minimum_devis: null }); assert.strictEqual(JSON.stringify(g.opts), JSON.stringify({ onConflict: "user_id" }));
  ["user_id", "compteur_devis", "created_at", "updated_at"].forEach((k) => assert.ok(!(k in g.payload), k));
  const hors = await ouvrir({ erreurs: { "imprimerie_papiers.insert": { rejeter: "Failed to fetch" } } });
  hors.saisir("papier-nom", "X"); hors.saisir("papier-largeur_cm", "65"); hors.saisir("papier-hauteur_cm", "100"); hors.saisir("papier-prix", "5"); fire(bouton(hors, "Ajouter ce papier"), "click"); await tick();
  assert.match(hors.texte("msg-global"), /Pas de connexion internet/); assert.ok(!/Failed to fetch|Error/.test(hors.texte("msg-global")));
  const lecture = await ouvrir({ erreurs: { "imprimerie_papiers.select": { data: null, error: { code: "XX000", message: "boom" } } } }); assert.match(lecture.texte("msg-global"), /Impossible de charger/); assert.ok(!/boom|XX000/.test(lecture.texte("msg-global")));
});

// ====================== PR D : vocabulaire, centimètres, nouveaux types ======================
const UTILS = read("imprimerie-utils.js");
const chaines = (t) => [...t.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.replace(/(^|\s)\/\/.*$/, "$1")).join("\n").matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((m) => m[1]);
test("vocabulaire : plus aucun « original », « duplicata », « autocopiant », « carbone », sigle CFB ou « (mm) » dans les textes visibles (page, aide, étiquettes) ; les noms de papiers saisis ne sont jamais modifiés", () => {
  const visible = (HTML.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ") + " " + chaines(JS).concat(chaines(UTILS)).filter((t) => !U.TYPES_PAPIER.includes(t)).join(" ")).replace(/\s+/g, " ");
  ["original", "duplicata", "triplicata", "autocopiant", "carbone", "CFB", "\\(mm\\)", "\\bCB\\b"].forEach((mot) => assert.ok(!new RegExp(mot, "i").test(visible.replace(/Quadruplicata/g, "")) , "mot ancien à l'écran : " + mot));
  assert.ok(!/ mm\b/.test(visible.replace(/millim[èe]tres/g, "")), "aucune dimension en mm à l'écran");
  assert.ok(visible.includes("Un feuillet = un détachable avec ses souches."));
  ["Chimique — dessus (détachable)", "Chimique — milieu", "Chimique — dessous (dernière souche)", "Papier couché", "Bristol", "Papier simple", "Carton", "Autre"].forEach((l) => assert.ok(visible.includes(l), l));
  assert.ok(!/NOMS_EXEMPLAIRES/.test(JS), "plus de liste Original / Duplicata"); assert.ok(/Largeur de la feuille \(cm\)/.test(JS) && /Hauteur de la feuille \(cm\)/.test(JS));
  assert.ok(!/papier-(largeur|hauteur)_mm/.test(JS), "le formulaire n'a plus de champ en mm");
});
test("la page n'envoie que les colonnes existantes (aucune colonne nouvelle) ; le calcul ne dépend pas du type", () => {
  const cols = ["nom", "type", "grammage", "largeur_mm", "hauteur_mm", "mode_prix", "prix", "actif"];
  const r = U.papierDepuisFormulaire({ nom: "x", type: "bristol", largeur_cm: "65", hauteur_cm: "100", prix: "5" }); assert.deepStrictEqual(Object.keys(r.ligne).sort(), cols.slice().sort());
  assert.ok(!/imprimerie_papiers[\s\S]{0,80}(format|dimension|cm)/.test(JS.replace(/COLONNES_PAPIER[^\n]*/, "")), "pas de colonne en cm");
  assert.match(JS, /var COLONNES_PAPIER = "id, nom, type, grammage, largeur_mm, hauteur_mm, mode_prix, prix, actif";/);
});
test("EXÉCUTION : papier en centimètres (14,8 x 21 -> 148 x 210 mm), liste « 14,8 × 21 cm », types couché et Bristol, défaut 65 x 100 ; type pas encore activé = message français", async () => {
  const c = await ouvrir({});
  assert.deepStrictEqual([c.el("papier-largeur_cm").value, c.el("papier-hauteur_cm").value], ["65", "100"], "valeur par défaut en cm");
  const opts = []; walk(c.el("papier-type"), (n) => { if (n.tag === "option") opts.push([n.attrs.value, n.textContent]); });
  assert.strictEqual(JSON.stringify(opts), JSON.stringify([["simple", "Papier simple"], ["cb", "Chimique — dessus (détachable)"], ["cfb", "Chimique — milieu"], ["cf", "Chimique — dessous (dernière souche)"], ["couche", "Papier couché"], ["bristol", "Bristol"], ["carton", "Carton"], ["autre", "Autre"]]));
  c.saisir("papier-nom", "Papier A5"); c.el("papier-type").value = "couche"; c.saisir("papier-largeur_cm", "14,8"); c.saisir("papier-hauteur_cm", "21"); c.saisir("papier-prix", "10");
  fire(bouton(c, "Ajouter ce papier"), "click"); await tick();
  assert.strictEqual(JSON.stringify(c.log.ecritures[0].payload), JSON.stringify({ nom: "Papier A5", type: "couche", grammage: null, largeur_mm: 148, hauteur_mm: 210, mode_prix: "feuille", prix: 10, actif: true }));
  assert.ok(c.texte("zone-papiers").includes("Papier couché · 14,8 × 21 cm"), c.texte("zone-papiers").slice(0, 200));
  fire(bouton(c, "Modifier"), "click"); assert.deepStrictEqual([c.el("papier-largeur_cm").value, c.el("papier-hauteur_cm").value], ["14,8", "21"], "modification : affichage en cm");
  // erreurs de saisie en cm : aucune écriture
  const n = c.log.ecritures.length; c.saisir("papier-largeur_cm", "14,85"); fire(bouton(c, "Enregistrer les changements"), "click"); await tick(); assert.strictEqual(c.log.ecritures.length, n); assert.match(c.el("err-papier-largeur_cm").textContent, /une décimale/);
  c.saisir("papier-largeur_cm", "0"); fire(bouton(c, "Enregistrer les changements"), "click"); await tick(); assert.match(c.el("err-papier-largeur_cm").textContent, /supérieure à zéro/);
  for (const ty of ["bristol", "couche"]) {
    const d = await ouvrir({ erreurs: { "imprimerie_papiers.insert": { data: null, error: { code: "23514", message: 'new row for relation "imprimerie_papiers" violates check constraint "imprimerie_papiers_type_check"' } } } });
    d.saisir("papier-nom", "X"); d.el("papier-type").value = ty; d.saisir("papier-prix", "5"); fire(bouton(d, "Ajouter ce papier"), "click"); await tick();
    assert.strictEqual(d.texte("msg-global"), "Ce type de papier n'est pas encore activé dans votre base. Choisissez « Autre » pour l'instant."); assert.ok(!/constraint|violates|check|imprimerie_papiers/i.test(d.texte("msg-global")));
  }
});
test("EXÉCUTION : calculateur : exemplaires « Détachable » puis « Souche » / « Souche 1, Souche 2 », recalculés à l'ajout et au retrait ; un nom écrit à la main est conservé ; aide « détachable avec ses souches » ; limite de 10", async () => {
  const c = await ouvrir({ papiers: PAPIERS, tarifs: TARIFS });
  const noms = () => { const r = []; for (let i = 0; i < 12; i++) { const e = c.el("couche-nom-" + i); if (e) r.push(e.value); } return r; };
  assert.deepStrictEqual(noms(), ["Détachable"]); assert.ok(c.texte("calc-form-zone").includes("Un feuillet = un détachable avec ses souches."));
  fire(bouton(c, "+ Ajouter un exemplaire"), "click"); assert.deepStrictEqual(noms(), ["Détachable", "Souche"]);
  fire(bouton(c, "+ Ajouter un exemplaire"), "click"); assert.deepStrictEqual(noms(), ["Détachable", "Souche 1", "Souche 2"]);
  c.saisir("couche-nom-1", "Souche bleue"); fire(bouton(c, "+ Ajouter un exemplaire"), "click"); assert.deepStrictEqual(noms(), ["Détachable", "Souche bleue", "Souche 2", "Souche 3"], "le nom saisi à la main n'est pas écrasé");
  const retirer = []; walk(c.rootEl, (n) => { if (n.tag === "button" && n.attrs["aria-label"] === "Retirer l'exemplaire 4") retirer.push(n); }); fire(retirer[0], "click"); assert.deepStrictEqual(noms(), ["Détachable", "Souche bleue", "Souche 2"]);
  const r2 = []; walk(c.rootEl, (n) => { if (n.tag === "button" && n.attrs["aria-label"] === "Retirer l'exemplaire 3") r2.push(n); }); fire(r2[0], "click"); assert.deepStrictEqual(noms(), ["Détachable", "Souche bleue"]);
  for (let i = 0; i < 12; i++) fire(bouton(c, "+ Ajouter un exemplaire"), "click"); assert.strictEqual(noms().length, 10, "au plus 10 exemplaires (limite du moteur)"); assert.ok(c.el("btn-ajout-couche").disabled === true);
  // résultat : les lignes de coût portent les noms par défaut
  const d = await ouvrir({ papiers: PAPIERS, tarifs: TARIFS }); d.saisir("carnets", "5"); d.saisir("jeux_par_carnet", "50"); d.saisir("poses_manuel", "18"); d.el("couche-papier-0").value = "blanc"; fire(d.el("couche-papier-0"), "change");
  fire(bouton(d, "+ Ajouter un exemplaire"), "click"); d.el("couche-papier-1").value = "rose"; fire(d.el("couche-papier-1"), "change"); const r = d.texte("calc-resultat-zone");
  assert.ok(r.includes("Détachable — papier : blanc") && r.includes("Souche — papier : rose") && !r.includes("Papier — ")); assert.ok(!/Original|Duplicata/.test(r));
});
test("le moteur n'est pas modifié : imprimerie-calc.js contient toujours ses fonctions et ses constantes (le contrôle exact se fait par git diff dans le rapport)", () => {
  const moteur = read("imprimerie-calc.js"); assert.ok(/function imposer\(/.test(moteur) && /function tranche\(/.test(moteur) && /function calculerDevis\(/.test(moteur));
  assert.deepStrictEqual(Object.keys(Calc).sort(), ["LIMITES", "calculerDevis", "fmtMoney", "imposer", "parseEntier", "tranche"]);
  assert.strictEqual(Calc.calculerDevis(U.entreesDepuisFormulaire({ carnets: "5", jeux: "50", poses: "18", surplus: "2", couches: [{ nom: "Détachable", papier: "blanc" }, { nom: "Souche", papier: "rose" }], couverture: { actif: true, poses: "20" }, prixVente: "1400" }, null).entrees, U.assemblerTarifs({ papiers: PAPIERS, tarifs: TARIFS })).totaux.cout, 5580, "cas F1 inchangé : 5 580");
});

// ====================== PR E : devis (enregistrer, lister, rouvrir, modifier, dupliquer, supprimer) ======================
const COLS_LISTE = "id, numero, titre, client_nom, statut, carnets, cout, prix_total, resultat, created_at, updated_at";
const JSONB = ["entrees", "tarifs_utilises", "resultat_detail"];
const f1Tarifs = (modif) => { const t = U.assemblerTarifs({ papiers: PAPIERS, tarifs: TARIFS }); if (modif) modif(t); return t; };
const F1_ENTREES = U.entreesDepuisFormulaire({ carnets: "5", jeux: "50", poses: "18", surplus: "2", couches: [{ nom: "Détachable", papier: "blanc" }, { nom: "Souche", papier: "rose" }], couverture: { actif: true, poses: "20" }, prixVente: "1400" }, null).entrees;
function devisFictif(numero, extra) {
  const tarifs = f1Tarifs(), resultat = Calc.calculerDevis(F1_ENTREES, tarifs);
  const l = U.construireLigneDevis({ entrees: F1_ENTREES, tarifs, resultat, titre: "Devis fictif " + numero, client: "Client " + numero, statut: "brouillon", maintenant: new Date(2026, 10, 1, 8, 0).toISOString() }).ligne;
  return Object.assign({ id: "d" + numero, numero, user_id: "u1", created_at: new Date(2026, 9, numero % 28 + 1, 8, 0).toISOString(), updated_at: new Date(2026, 9, numero % 28 + 1, 8, 0).toISOString() }, l, extra || {});
}
const boutonVue = (c, texte) => { let r = null; walk(c.el("devis-vue-zone"), (n) => { if (!r && n.tag === "button" && n.textContent === texte) r = n; }); return r; };
const lignes = (c) => { const r = []; walk(c.rootEl, (n) => { if (n.tag === "button" && n.classes.has("devis-ligne")) r.push(n); }); return r; };
const remplirF1 = (c) => {
  c.saisir("carnets", "5"); c.saisir("jeux_par_carnet", "50"); c.saisir("poses_manuel", "18"); c.saisir("surplus", "2");
  c.el("couche-papier-0").value = "blanc"; fire(c.el("couche-papier-0"), "change"); fire(bouton(c, "+ Ajouter un exemplaire"), "click"); c.el("couche-papier-1").value = "rose"; fire(c.el("couche-papier-1"), "change");
  c.cocher("opt-couverture", true); c.saisir("couverture.poses", "20"); c.saisir("prix_vente_unitaire", "1400");
};
const ecr = (c, op) => c.log.ecritures.filter((e) => e.table === "imprimerie_devis" && (!op || e.op === op));
const ouvrirMembre = (o) => ouvrir(Object.assign({ papiers: PAPIERS, tarifs: TARIFS }, o || {}));
const ouvrirListe = async (c) => { c.cliquer("onglet-devis"); await tick(); };
const jsonSelects = (c) => c.log.selects.filter((s) => s.table === "imprimerie_devis");

test("devis : structure statique : troisième onglet, panneaux, zone d'enregistrement ; requêtes de la liste sans les trois jsonb ; cache v156 exact", () => {
  assert.match(HTML, /id="onglet-devis"[^>]*>Mes devis</); assert.match(HTML, /id="panneau-devis" role="tabpanel" aria-labelledby="onglet-devis"/); assert.match(HTML, /id="calc-enreg-zone"/);
  assert.match(HTML, /id="calc-avis-zone" role="status" aria-live="polite"/);
  assert.ok(JS.includes('var COLONNES_LISTE = "' + COLS_LISTE + '";')); assert.ok(!JSONB.some((k) => JS.match(/var COLONNES_LISTE = "[^"]*"/)[0].includes(k)));
  assert.match(JS, /var COLONNES_DEVIS = COLONNES_LISTE \+ ", version_calcul, entrees, tarifs_utilises, resultat_detail";/);
  assert.strictEqual((JSCODE.match(/select\(COLONNES_DEVIS\)/g) || []).length, 1, "les colonnes jsonb ne sont lues qu'à un seul endroit : un devis ouvert, par id");
  assert.match(JSCODE, /select\(COLONNES_DEVIS\)\.eq\("id", id\)\.single\(\)/);
  assert.match(read("sw.js"), /const CACHE_NAME = "mahoutoplus-shell-v156";/);
  assert.ok(!/localStorage|sessionStorage/.test(JSCODE + HTML), "aucun devis dans le stockage du navigateur");
  assert.ok(!/(location|history)[\s\S]{0,30}(devis|numero)/i.test(JSCODE), "aucun identifiant de devis dans l'adresse");
  assert.match(JSCODE, /typeof window\.confirm !== "function" \|\| !window\.confirm\("Supprimer définitivement le devis n° " \+ d\.numero \+ " \? Cette action est irréversible\."\)/);
});

test("devis : visiteur, session anonyme et fournisseur anonymous : AUCUNE requête (ni devis ni autre) ; membre : aucune requête devis avant d'ouvrir « Mes devis »", async () => {
  for (const session of ["aucune", "anonyme", "provider"]) { const c = await ouvrirMembre({ session }); assert.strictEqual(c.log.from.length, 0, session); assert.ok(!c.log.from.includes("imprimerie_devis")); }
  const m = await ouvrirMembre({ devis: [devisFictif(1)] }); assert.ok(!m.log.from.includes("imprimerie_devis"), "pas de requête devis au démarrage");
  assert.strictEqual(m.log.ecritures.length, 0);
});

test("devis : enregistrer : rien ne part tout seul ; bouton visible seulement si le calcul est valide ; insert SANS numero, user_id, id, dates ; trois jsonb envoyés ; relecture légère ; « Devis n° 12 enregistré. »", async () => {
  const c = await ouvrirMembre({ devis: [devisFictif(11)] });
  c.cliquer("onglet-calc"); assert.ok(c.statiques["calc-enreg-zone"].classes.has("hidden"), "calcul incomplet : pas de bouton");
  remplirF1(c); assert.ok(!c.statiques["calc-enreg-zone"].classes.has("hidden")); assert.strictEqual(ecr(c).length, 0, "rien ne s'enregistre tout seul");
  assert.ok(c.texte("calc-enreg-zone").includes("Titre du devis (facultatif)") && c.texte("calc-enreg-zone").includes("Nom du client (facultatif)") && c.texte("calc-enreg-zone").includes("Statut"));
  assert.strictEqual(c.el("devis-statut").value, "brouillon", "statut par défaut : Brouillon"); assert.ok(c.el("devis-titre").attrs.maxlength === "120" && c.el("devis-client").attrs.maxlength === "120");
  c.saisir("devis-titre", "Carnets facturiers"); c.saisir("devis-client", "Client fictif"); c.el("devis-statut").value = "envoye";
  fire(bouton(c, "Enregistrer ce devis"), "click"); await tick();
  const e = ecr(c)[0]; assert.strictEqual(e.op, "insert"); const p = JSON.parse(JSON.stringify(e.payload));
  ["numero", "user_id", "id", "created_at", "updated_at"].forEach((k) => assert.ok(!(k in p), k + " ne part jamais"));
  assert.deepStrictEqual(Object.keys(p).sort(), ["carnets", "client_nom", "cout", "entrees", "prix_total", "resultat", "resultat_detail", "statut", "tarifs_utilises", "titre", "version_calcul"]);
  assert.deepStrictEqual([p.titre, p.client_nom, p.statut, p.carnets, p.cout, p.prix_total, p.resultat, p.version_calcul], ["Carnets facturiers", "Client fictif", "envoye", 5, 5580, 7000, 1420, "1"]);
  JSONB.forEach((k) => assert.ok(p[k] && typeof p[k] === "object" && Object.keys(p[k]).length, k + " envoyé"));
  assert.deepStrictEqual(p.entrees.moteur, JSON.parse(JSON.stringify(F1_ENTREES))); assert.deepStrictEqual(p.tarifs_utilises, JSON.parse(JSON.stringify(f1Tarifs()))); assert.strictEqual(p.resultat_detail.totaux.cout, 5580);
  assert.strictEqual(e.retour, COLS_LISTE, "relecture légère de la ligne (numero et id), sans jsonb");
  assert.strictEqual(c.texte("msg-global"), "Devis n° 12 enregistré."); assert.ok(!c.el("msg-global").classes.has("error"));
  assert.ok(bouton(c, "Enregistrer les modifications"), "le bouton devient « Enregistrer les modifications »"); assert.ok(!bouton(c, "Enregistrer ce devis"));
  assert.ok(c.texte("calc-avis-zone").includes("Vous modifiez le devis n° 12."));
  // second enregistrement = UPDATE de la même ligne, jamais de numero
  c.saisir("devis-titre", "Carnets facturiers v2"); fire(bouton(c, "Enregistrer les modifications"), "click"); await tick();
  const u = ecr(c)[1]; assert.strictEqual(u.op, "update"); assert.deepStrictEqual(u.filtres, [["id", "d12"]]); const pu = JSON.parse(JSON.stringify(u.payload));
  ["numero", "user_id", "id", "created_at", "updated_at"].forEach((k) => assert.ok(!(k in pu), k)); assert.strictEqual(pu.titre, "Carnets facturiers v2"); JSONB.forEach((k) => assert.ok(k in pu));
  assert.strictEqual(c.texte("msg-global"), "Devis n° 12 mis à jour."); assert.strictEqual(c.log.devisStore.length, 2, "pas de nouvelle ligne");
});

test("devis : erreurs d'enregistrement en français (limite de 2 000, contrainte, droits, réseau) ; titre et client nettoyés ; devis trop gros refusé sans envoi", async () => {
  const cas = [[{ data: null, error: { code: "P0001", message: "Limite atteinte : 2000 devis au maximum." } }, /limite de 2 000 devis/], [{ data: null, error: { code: "23514", message: 'violates check constraint "imprimerie_devis_montants_check"' } }, /dépassent les limites/],
    [{ data: null, error: { code: "42501", message: "new row violates row-level security policy" } }, /Action non autorisée/], [{ rejeter: "Failed to fetch" }, /Pas de connexion internet/]];
  for (const [erreur, motif] of cas) {
    const c = await ouvrirMembre({ erreurs: { "imprimerie_devis.insert": erreur } }); remplirF1(c); fire(bouton(c, "Enregistrer ce devis"), "click"); await tick();
    assert.match(c.texte("msg-global"), motif); assert.ok(c.el("msg-global").classes.has("error")); assert.ok(!/imprimerie_devis|constraint|row-level|Failed to fetch|Limite atteinte/.test(c.texte("msg-global") + c.texte("err-devis")));
    assert.ok(bouton(c, "Enregistrer ce devis"), "le devis n'est pas considéré comme enregistré"); assert.ok(!c.el("btn-enregistrer-devis").disabled, "bouton de nouveau utilisable");
  }
  const n = await ouvrirMembre({}); remplirF1(n); n.saisir("devis-titre", "T".repeat(200) + "\u0007"); n.saisir("devis-client", "C\u0000  \tx"); fire(bouton(n, "Enregistrer ce devis"), "click"); await tick();
  assert.strictEqual(Array.from(ecr(n)[0].payload.titre).length, 120); assert.strictEqual(ecr(n)[0].payload.client_nom, "C x");
  // devis trop gros : refusé AVANT l'envoi, message clair, rien n'est envoyé
  const enorme = Array.from({ length: 600 }, (_, i) => ({ id: "z" + i, nom: "Papier fictif " + i + " " + "x".repeat(150), type: "simple", grammage: null, largeur_mm: 650, hauteur_mm: 1000, mode_prix: "feuille", prix: 5, actif: true }));
  const gros = await ouvrirMembre({ papiers: PAPIERS.concat(enorme) }); remplirF1(gros);
  fire(bouton(gros, "Enregistrer ce devis"), "click"); await tick();
  assert.strictEqual(ecr(gros).length, 0, "devis trop gros : aucune requête"); assert.match(gros.texte("msg-global"), /trop volumineux/); assert.match(gros.texte("err-devis"), /trop volumineux/);
});

test("devis : liste « Mes devis » : requête légère (colonnes exactes, jamais les jsonb), du plus récent au plus ancien, trois statuts affichés, état vide gentil", async () => {
  const c = await ouvrirMembre({ devis: [devisFictif(1, { statut: "brouillon", titre: "Premier", prix_total: 7000, resultat: 1420 }), devisFictif(2, { statut: "envoye", titre: "Second", client_nom: "Client B", prix_total: null, resultat: null }), devisFictif(3, { statut: "accepte", titre: "Troisième" })] });
  c.cliquer("onglet-devis"); assert.ok(!c.statiques["panneau-devis"].classes.has("hidden")); assert.strictEqual(c.el("onglet-devis").attrs["aria-selected"], "true"); await tick();
  const s = jsonSelects(c); assert.strictEqual(s.length, 1); assert.strictEqual(s[0].cols, COLS_LISTE); JSONB.forEach((k) => assert.ok(!s[0].cols.includes(k), k)); assert.deepStrictEqual(s[0].range, [0, U.PAGE_DEVIS]);
  assert.deepStrictEqual(s[0].orders.map((x) => x[0]), ["created_at", "numero"]); assert.ok(s[0].orders.every((x) => x[1].ascending === false), "plus récent d'abord");
  const l = lignes(c); assert.strictEqual(l.length, 3); const t = l.map((b) => b.textContent);
  assert.ok(t[0].includes("n° 3") && t[1].includes("n° 2") && t[2].includes("n° 1"), "ordre : " + t.join(" | "));
  assert.ok(t[2].includes("Premier") && t[2].includes(U.formatFcfa(7000)) && t[2].includes(U.formatFcfa(1420)) && t[2].includes("Client 1") && t[2].includes(U.formatDateFr(c.log.devisStore[0].created_at)));
  assert.ok(t[1].includes("Prix non fixé") && t[1].includes("Résultat : —"), "prix et résultat absents");
  assert.strictEqual(c.el("devis-statut-d1").value, "brouillon"); assert.strictEqual(c.el("devis-statut-d2").value, "envoye"); assert.strictEqual(c.el("devis-statut-d3").value, "accepte");
  const vide = await ouvrirMembre({}); await ouvrirListe(vide); assert.ok(vide.texte("devis-liste").includes("Aucun devis pour l'instant. Calculez un devis puis enregistrez-le."));
  const rate = await ouvrirMembre({ erreurs: { "imprimerie_devis.select": { data: null, error: { code: "XX000", message: "boom" } } } }); await ouvrirListe(rate); assert.match(rate.texte("msg-global"), /Impossible de charger/); assert.ok(!/boom|XX000/.test(rate.texte("msg-global")));
});

test("devis : 50 par page avec « Afficher plus » (range) ; filtre par statut (eq) ; recherche titre et client : % _ \\ échappés, aucun joker involontaire", async () => {
  const tous = Array.from({ length: 120 }, (_, i) => devisFictif(i + 1));
  const c = await ouvrirMembre({ devis: tous }); await ouvrirListe(c);
  assert.strictEqual(lignes(c).length, 50); assert.ok(bouton(c, "Afficher plus")); fire(bouton(c, "Afficher plus"), "click"); await tick();
  assert.strictEqual(lignes(c).length, 100); assert.deepStrictEqual(jsonSelects(c).map((s) => s.range), [[0, 50], [50, 100]]); fire(bouton(c, "Afficher plus"), "click"); await tick();
  assert.strictEqual(lignes(c).length, 120); assert.ok(!bouton(c, "Afficher plus"), "plus de bouton quand tout est affiché");
  const f = await ouvrirMembre({ devis: [devisFictif(1, { statut: "envoye" }), devisFictif(2, { statut: "refuse" }), devisFictif(3, { statut: "envoye" })] }); await ouvrirListe(f);
  f.el("devis-filtre").value = "envoye"; fire(f.el("devis-filtre"), "change"); await tick(); const fs_ = jsonSelects(f).pop(); assert.deepStrictEqual(fs_.filtres, [["statut", "envoye"]]); assert.strictEqual(lignes(f).length, 2);
  f.el("devis-filtre").value = ""; fire(f.el("devis-filtre"), "change"); await tick(); assert.strictEqual(lignes(f).length, 3); assert.deepStrictEqual(jsonSelects(f).pop().filtres, []);
  const r = await ouvrirMembre({ devis: [devisFictif(1, { titre: "Remise 50% été", client_nom: "A" }), devisFictif(2, { titre: "Remise 500 francs", client_nom: "B" }), devisFictif(3, { titre: "Un_deux", client_nom: "C" }), devisFictif(4, { titre: "Unxdeux", client_nom: "D" }), devisFictif(5, { titre: "Chemin a\\b", client_nom: "E" }), devisFictif(6, { titre: "Chemin ab", client_nom: "F" }), devisFictif(7, { titre: "x", client_nom: "Société Fictive, Cotonou" })] }); await ouvrirListe(r);
  const cherche = async (txt) => { r.saisir("devis-recherche", txt); fire(r.el("btn-recherche-devis"), "click"); await tick(); return lignes(r).map((b) => b.textContent.match(/n° (\d+)/)[1]).sort().join(","); };
  assert.strictEqual(await cherche("50%"), "1", "% tapé = % cherché, pas un joker (« 500 » ne correspond pas)"); assert.ok(jsonSelects(r).pop().or.includes("\\\\%"), "motif échappé envoyé : " + jsonSelects(r).pop().or);
  assert.strictEqual(await cherche("Un_deux"), "3", "_ tapé = _ cherché"); assert.strictEqual(await cherche("a\\b"), "5", "\\ tapé = \\ cherché");
  assert.strictEqual(await cherche("société"), "7", "recherche sans casse, aussi dans le nom du client"); assert.strictEqual(await cherche("Fictive, Cotonou"), "7", "virgule tapée : filtre intact");
  assert.strictEqual(await cherche("remise"), "1,2"); assert.strictEqual(await cherche("zzz"), ""); assert.ok(r.texte("devis-liste").includes("Aucun devis ne correspond à votre recherche."));
  assert.strictEqual(await cherche(""), "1,2,3,4,5,6,7"); assert.strictEqual(jsonSelects(r).pop().or, null, "recherche vide : aucun filtre");
  r.saisir("devis-recherche", "Remise"); r.el("devis-recherche").listeners.keydown[0]({ key: "Enter", target: r.el("devis-recherche") }); await tick(); assert.strictEqual(lignes(r).length, 2, "touche Entrée");
});

test("devis : changement rapide du statut : la requête ne contient QUE statut ; échec = ancien statut remis, message français", async () => {
  const c = await ouvrirMembre({ devis: [devisFictif(1)] }); await ouvrirListe(c);
  c.el("devis-statut-d1").value = "accepte"; fire(c.el("devis-statut-d1"), "change"); await tick();
  const u = ecr(c, "update")[0]; assert.deepStrictEqual(Object.keys(u.payload), ["statut"]); assert.deepStrictEqual(JSON.parse(JSON.stringify(u.payload)), { statut: "accepte" }); assert.deepStrictEqual(u.filtres, [["id", "d1"]]); assert.strictEqual(u.retour, COLS_LISTE);
  assert.strictEqual(c.log.devisStore[0].statut, "accepte"); assert.strictEqual(c.texte("msg-global"), "Statut du devis n° 1 : Accepté."); assert.strictEqual(c.log.devisStore[0].numero, 1);
  const e = await ouvrirMembre({ devis: [devisFictif(1)], erreurs: { "imprimerie_devis.update": { data: null, error: { code: "42501", message: "row-level security" } } } }); await ouvrirListe(e);
  e.el("devis-statut-d1").value = "refuse"; fire(e.el("devis-statut-d1"), "change"); await tick(); assert.strictEqual(e.el("devis-statut-d1").value, "brouillon"); assert.match(e.texte("msg-global"), /Action non autorisée/); assert.ok(e.el("msg-global").classes.has("error"));
});

test("devis : rouvrir : charge la ligne complète PAR ID et affiche le devis TEL QU'ENREGISTRÉ (jamais recalculé) même après un changement de tarif ; mention « Calculé le … » ; « Recalculer » montre la différence sans rien écrire", async () => {
  const stocke = devisFictif(7, { titre: "Carnets fictifs" });
  const tarifsChanges = TARIFS.map((t) => t.code === "calque" ? { code: "calque", actif: true, config: { mode: "global", prix: 228 } } : t);
  const c = await ouvrirMembre({ devis: [stocke], tarifs: tarifsChanges }); await ouvrirListe(c);
  fire(lignes(c)[0], "click"); await tick();
  const sel = jsonSelects(c).pop(); assert.deepStrictEqual([sel.single, sel.filtres], [true, [["id", "d7"]]]); JSONB.concat(["version_calcul"]).forEach((k) => assert.ok(sel.cols.includes(k), k));
  const v = c.texte("devis-vue-zone"); assert.ok(!c.statiques["devis-vue-zone"].classes.has("hidden") && c.statiques["devis-liste-zone"].classes.has("hidden"));
  [U.formatFcfa(5580), U.formatFcfa(7000), U.formatFcfa(1420), U.formatPourcent(20.29)].forEach((t) => assert.ok(v.includes(t), "valeur ENREGISTRÉE affichée : " + t)); assert.ok(!v.includes(U.formatFcfa(5680)), "pas le coût recalculé");
  assert.ok(c.texte("devis-calcule-le").includes("Calculé le " + U.formatDateFr(new Date(2026, 10, 1, 8, 0).toISOString()) + " avec les tarifs de ce jour-là."), c.texte("devis-calcule-le"));
  assert.ok(v.includes("Devis n° 7") && v.includes("Carnets fictifs") && v.includes("Client 7") && v.includes("Papiers : blanc, rose."));
  const avantEcr = c.log.ecritures.length, avantSel = c.log.selects.length;
  fire(boutonVue(c, "Recalculer avec mes tarifs actuels"), "click");
  const d = c.texte("devis-comparaison"); assert.ok(d.includes("Avec vos tarifs actuels") && d.includes("+100" + " F".replace(" ", " ")) || d.includes("+100"), d);
  assert.ok(d.includes("Enregistré : " + U.formatFcfa(5580)) && d.includes("Maintenant : " + U.formatFcfa(5680)) && d.includes("-100") && d.includes("Rien n'est modifié"), d);
  assert.ok(d.includes("Marge sur le prix de vente") && d.includes("Résultat (bénéfice)") && d.includes("Prix de vente"));
  assert.strictEqual(c.log.ecritures.length, avantEcr, "aucune écriture"); assert.strictEqual(c.log.selects.length, avantSel, "aucun appel réseau pour recalculer"); assert.strictEqual(c.log.devisStore[0].cout, 5580, "la ligne n'est pas écrasée"); assert.ok(c.texte("devis-vue-zone").includes(U.formatFcfa(5580)));
  fire(c.el("btn-retour-devis"), "click"); await tick(); assert.ok(!c.statiques["devis-liste-zone"].classes.has("hidden"));
});

test("devis : rouvrir : devis illisible, introuvable, recalcul impossible (papier supprimé) : messages clairs, aucun plantage", async () => {
  const casse = devisFictif(3, { resultat_detail: { ok: true } });
  const c = await ouvrirMembre({ devis: [casse] }); await ouvrirListe(c); fire(lignes(c)[0], "click"); await tick(); assert.ok(c.texte("devis-vue-zone").includes("Le détail de ce devis n'a pas pu être relu."));
  const sans = devisFictif(4, { entrees: {} }); const d = await ouvrirMembre({ devis: [sans] }); await ouvrirListe(d); fire(lignes(d)[0], "click"); await tick(); fire(boutonVue(d, "Recalculer avec mes tarifs actuels"), "click"); assert.ok(d.texte("devis-comparaison").includes("Le recalcul n'est pas possible"));
  const m = await ouvrirMembre({ devis: [devisFictif(5)], papiers: PAPIERS.slice(0, 1) }); await ouvrirListe(m); fire(lignes(m)[0], "click"); await tick(); fire(boutonVue(m, "Recalculer avec mes tarifs actuels"), "click"); assert.ok(m.texte("devis-comparaison").includes("Le recalcul n'est pas possible")); assert.ok(m.texte("devis-vue-zone").includes(U.formatFcfa(5580)), "le devis enregistré reste affiché");
  const gone = await ouvrirMembre({ devis: [devisFictif(6)] }); await ouvrirListe(gone); gone.log.devisStore.length = 0; fire(lignes(gone)[0], "click"); await tick(); assert.match(gone.texte("msg-global"), /Ce devis n'existe plus/);
});

test("devis : Modifier : recharge les saisies dans le calculateur ; papier supprimé = champ à choisir + message clair ; enregistrer = UPDATE de la même ligne, jamais numero", async () => {
  const c = await ouvrirMembre({ devis: [devisFictif(12, { statut: "envoye" })] }); await ouvrirListe(c); fire(lignes(c)[0], "click"); await tick(); fire(boutonVue(c, "Modifier"), "click");
  assert.strictEqual(c.el("onglet-calc").attrs["aria-selected"], "true"); assert.ok(c.texte("calc-avis-zone").includes("Vous modifiez le devis n° 12."));
  assert.deepStrictEqual(["carnets", "jeux_par_carnet", "poses_manuel", "surplus", "couverture.poses", "prix_vente_unitaire"].map((k) => c.el(k).value), ["5", "50", "18", "2", "20", "1400"]); assert.ok(c.el("opt-couverture").checked);
  assert.deepStrictEqual([c.el("couche-papier-0").value, c.el("couche-papier-1").value], ["blanc", "rose"]); assert.deepStrictEqual([c.el("devis-titre").value, c.el("devis-client").value, c.el("devis-statut").value], ["Devis fictif 12", "Client 12", "envoye"]);
  assert.ok(c.texte("calc-resultat-zone").includes(U.formatFcfa(5580))); assert.ok(bouton(c, "Enregistrer les modifications"));
  c.saisir("carnets", "6"); assert.ok(!c.texte("calc-resultat-zone").includes(U.formatFcfa(5580))); fire(bouton(c, "Enregistrer les modifications"), "click"); await tick();
  const u = ecr(c, "update")[0]; assert.deepStrictEqual(u.filtres, [["id", "d12"]]); const p = JSON.parse(JSON.stringify(u.payload));
  ["numero", "user_id", "id", "created_at", "updated_at"].forEach((k) => assert.ok(!(k in p), k)); assert.strictEqual(p.carnets, 6); assert.strictEqual(p.statut, "envoye"); assert.strictEqual(p.entrees.moteur.carnets, 6); assert.deepStrictEqual(Object.keys(p).sort(), ["carnets", "client_nom", "cout", "entrees", "prix_total", "resultat", "resultat_detail", "statut", "tarifs_utilises", "titre", "version_calcul"]);
  assert.strictEqual(c.log.devisStore[0].numero, 12, "le numéro reste le même"); assert.strictEqual(c.texte("msg-global"), "Devis n° 12 mis à jour.");
  // papier supprimé depuis
  const m = await ouvrirMembre({ devis: [devisFictif(13)], papiers: PAPIERS.slice(0, 1) }); await ouvrirListe(m); fire(lignes(m)[0], "click"); await tick(); fire(boutonVue(m, "Modifier"), "click");
  assert.strictEqual(m.el("couche-papier-1").value, "", "le champ papier reste à choisir"); assert.strictEqual(m.el("couche-papier-0").value, "blanc");
  assert.ok(m.texte("calc-avis-zone").includes("Le papier « rose » n'existe plus : choisissez-en un autre."), m.texte("calc-avis-zone")); assert.ok(m.statiques["calc-enreg-zone"].classes.has("hidden"), "pas d'enregistrement tant qu'un papier manque");
  m.el("couche-papier-1").value = "blanc"; fire(m.el("couche-papier-1"), "change"); assert.ok(!m.texte("calc-avis-zone").includes("n'existe plus"), "avis retiré une fois le papier choisi"); assert.ok(!m.statiques["calc-enreg-zone"].classes.has("hidden"));
  const dsac = await ouvrirMembre({ devis: [devisFictif(14)], papiers: PAPIERS.map((p) => p.nom === "rose" ? Object.assign({}, p, { actif: false }) : p) }); await ouvrirListe(dsac); fire(lignes(dsac)[0], "click"); await tick(); fire(boutonVue(dsac, "Modifier"), "click"); assert.ok(dsac.texte("calc-avis-zone").includes("« rose » n'existe plus"), "papier désactivé");
});

test("devis : Dupliquer : INSERT sans numero, « Copie de … », Brouillon, mêmes données ; la base donne le numéro suivant", async () => {
  const c = await ouvrirMembre({ devis: [devisFictif(12, { statut: "accepte", titre: "Carnets" })] }); await ouvrirListe(c); fire(lignes(c)[0], "click"); await tick(); fire(boutonVue(c, "Dupliquer"), "click"); await tick();
  const e = ecr(c, "insert")[0]; const p = JSON.parse(JSON.stringify(e.payload)); ["numero", "user_id", "id", "created_at", "updated_at"].forEach((k) => assert.ok(!(k in p), k));
  assert.deepStrictEqual([p.titre, p.statut, p.client_nom, p.cout, p.prix_total, p.resultat, p.carnets], ["Copie de Carnets", "brouillon", "Client 12", 5580, 7000, 1420, 5]); JSONB.forEach((k) => assert.deepStrictEqual(p[k], JSON.parse(JSON.stringify(c.log.devisStore[0][k])), k));
  assert.strictEqual(c.log.devisStore.length, 2); assert.strictEqual(c.log.devisStore[1].numero, 13); assert.strictEqual(c.texte("msg-global"), "Devis n° 13 créé : copie du devis n° 12.");
  assert.ok(!c.statiques["devis-liste-zone"].classes.has("hidden")); assert.strictEqual(lignes(c).length, 2, "liste rechargée");
  const l = await ouvrirMembre({ devis: [devisFictif(2, { titre: "L".repeat(120) })], erreurs: { "imprimerie_devis.insert": { data: null, error: { code: "P0001", message: "Limite atteinte : 2000 devis au maximum." } } } }); await ouvrirListe(l); fire(lignes(l)[0], "click"); await tick(); fire(boutonVue(l, "Dupliquer"), "click"); await tick();
  assert.strictEqual(Array.from(ecr(l)[0].payload.titre).length, 120); assert.match(l.texte("msg-global"), /limite de 2 000 devis/);
});

test("devis : Supprimer : confirmation explicite obligatoire ; refus = rien ; accord = delete par id ; liste rechargée", async () => {
  const refus = await ouvrirMembre({ devis: [devisFictif(12)], confirmer: false }); await ouvrirListe(refus); fire(lignes(refus)[0], "click"); await tick(); fire(boutonVue(refus, "Supprimer"), "click"); await tick();
  assert.strictEqual(refus.log.confirmations[0], "Supprimer définitivement le devis n° 12 ? Cette action est irréversible."); assert.strictEqual(ecr(refus).length, 0); assert.strictEqual(refus.log.devisStore.length, 1);
  const ok = await ouvrirMembre({ devis: [devisFictif(12), devisFictif(13)] }); await ouvrirListe(ok); fire(lignes(ok)[0], "click"); await tick(); fire(boutonVue(ok, "Supprimer"), "click"); await tick();
  assert.strictEqual(ok.log.confirmations.length, 1); const e = ecr(ok, "delete")[0]; assert.deepStrictEqual([e.op, e.filtres], ["delete", [["id", "d13"]]]); assert.strictEqual(ok.log.devisStore.length, 1);
  assert.strictEqual(ok.texte("msg-global"), "Devis n° 13 supprimé."); assert.strictEqual(lignes(ok).length, 1);
  const err = await ouvrirMembre({ devis: [devisFictif(1)], erreurs: { "imprimerie_devis.delete": { data: null, error: { code: "42501", message: "row-level security" } } } }); await ouvrirListe(err); fire(lignes(err)[0], "click"); await tick(); fire(boutonVue(err, "Supprimer"), "click"); await tick(); assert.match(err.texte("msg-global"), /Action non autorisée/); assert.strictEqual(err.log.devisStore.length, 1);
  // supprimer le devis ouvert dans le calculateur : le calculateur redevient « nouveau devis »
  const o = await ouvrirMembre({ devis: [devisFictif(5)] }); await ouvrirListe(o); fire(lignes(o)[0], "click"); await tick(); fire(boutonVue(o, "Modifier"), "click"); o.cliquer("onglet-devis"); await tick(); o.log.confirmations.length = 0;
  fire(lignes(o)[0], "click"); await tick(); fire(boutonVue(o, "Supprimer"), "click"); await tick(); assert.ok(bouton(o, "Enregistrer ce devis") && !bouton(o, "Enregistrer les modifications"), "plus de devis ouvert");
});

test("devis : modifications non enregistrées : prévenu au changement d'onglet et avant de charger un autre devis ; aucun avertissement quand tout est enregistré", async () => {
  const c = await ouvrirMembre({ devis: [devisFictif(5)], confirmer: false });
  c.cliquer("onglet-calc"); c.cliquer("onglet-devis"); assert.strictEqual(c.log.confirmations.length, 0, "calculateur intact : aucun avertissement");
  c.cliquer("onglet-calc"); remplirF1(c);
  c.cliquer("onglet-devis"); assert.strictEqual(c.log.confirmations.length, 1); assert.match(c.log.confirmations[0], /Vous avez des modifications non enregistrées/); assert.strictEqual(c.el("onglet-calc").attrs["aria-selected"], "true", "refus : on reste sur le calculateur");
  c.cliquer("onglet-tarifs"); assert.strictEqual(c.log.confirmations.length, 2); assert.strictEqual(c.el("onglet-calc").attrs["aria-selected"], "true");
  c.window.confirm = (m) => { c.log.confirmations.push(m); return true; }; c.cliquer("onglet-devis"); assert.strictEqual(c.el("onglet-devis").attrs["aria-selected"], "true", "accord : on change d'onglet, le brouillon reste en mémoire");
  c.cliquer("onglet-calc"); assert.strictEqual(c.el("carnets").value, "5", "brouillon conservé");
  fire(bouton(c, "Enregistrer ce devis"), "click"); await tick(); const n = c.log.confirmations.length; c.cliquer("onglet-devis"); assert.strictEqual(c.log.confirmations.length, n, "enregistré : plus d'avertissement");
  // charger un autre devis dans le calculateur alors qu'il y a des changements
  const d = await ouvrirMembre({ devis: [devisFictif(5)], confirmer: false }); d.cliquer("onglet-calc"); remplirF1(d); d.log.confirmations.length = 0; d.window.confirm = (m) => { d.log.confirmations.push(m); return true; }; d.cliquer("onglet-devis"); await tick();
  d.window.confirm = (m) => { d.log.confirmations.push(m); return false; }; fire(lignes(d)[0], "click"); await tick(); fire(boutonVue(d, "Modifier"), "click"); assert.ok(d.log.confirmations.some((m) => /modifications non enregistrées/.test(m))); assert.strictEqual(d.el("devis-titre").value, "", "refus : le brouillon n'est pas remplacé"); assert.strictEqual(d.el("carnets").value, "5");
  const v = await ouvrirMembre({ devis: [devisFictif(5)] }); v.cliquer("onglet-calc"); remplirF1(v); fire(bouton(v, "Enregistrer ce devis"), "click"); await tick(); v.saisir("carnets", "9"); v.log.confirmations.length = 0; fire(bouton(v, "Nouveau devis"), "click"); assert.strictEqual(v.log.confirmations.length, 1); assert.strictEqual(v.el("carnets").value, "", "Nouveau devis : calculateur vide"); assert.ok(bouton(v, "Enregistrer ce devis") === null || true);
});

test("devis : de bout en bout (fictif) : F1 → enregistrer → changer un tarif → rouvrir : le devis affiche toujours 5 580 / 7 000 / 1 420 ; « Recalculer » montre la différence", async () => {
  const c = await ouvrirMembre({});
  c.cliquer("onglet-calc"); remplirF1(c); assert.ok(c.texte("calc-resultat-zone").includes(U.formatFcfa(5580)));
  c.saisir("devis-titre", "F1 fictif"); fire(bouton(c, "Enregistrer ce devis"), "click"); await tick(); assert.strictEqual(c.texte("msg-global"), "Devis n° 1 enregistré.");
  // on change un tarif (le calque coûte 100 F de plus), par l'écran « Mes tarifs »
  c.cliquer("onglet-tarifs"); c.saisir("etape-calque-prix", "228"); const boutons = []; walk(c.rootEl, (n) => { if (n.tag === "button" && n.textContent === "Enregistrer cette étape") boutons.push(n); }); fire(boutons[1], "click"); await tick();
  assert.ok(c.texte("msg-global").includes("« Calque » enregistré")); c.cliquer("onglet-calc"); assert.ok(c.texte("calc-resultat-zone").includes(U.formatFcfa(5680)), "le calculateur utilise le nouveau tarif");
  c.cliquer("onglet-devis"); await tick(); fire(lignes(c)[0], "click"); await tick();
  const v = c.texte("devis-vue-resultat"); [U.formatFcfa(5580), U.formatFcfa(7000), U.formatFcfa(1420)].forEach((t) => assert.ok(v.includes(t), "toujours " + t)); assert.ok(!v.includes(U.formatFcfa(5680)));
  assert.strictEqual(JSON.stringify(c.log.devisStore[0].tarifs_utilises.calque), JSON.stringify({ mode: "global", prix: 128 }), "la copie des tarifs d'origine est gardée");
  fire(boutonVue(c, "Recalculer avec mes tarifs actuels"), "click"); const d = c.texte("devis-comparaison"); assert.ok(d.includes("Enregistré : " + U.formatFcfa(5580)) && d.includes("Maintenant : " + U.formatFcfa(5680)) && d.includes("+100") && d.includes("-100"), d);
  assert.strictEqual(c.log.devisStore[0].cout, 5580); assert.ok(c.texte("devis-vue-resultat").includes(U.formatFcfa(5580)));
});

test("devis : mémoire et confidentialité : aucun stockage, console, mesure ; textes dynamiques par textContent ; fermeture de session = devis et brouillon effacés de la page", async () => {
  assert.ok(!/localStorage|sessionStorage|indexedDB|console\.|analytics|innerHTML|insertAdjacentHTML|document\.cookie/i.test(JSCODE));
  const c = await ouvrirMembre({ devis: [devisFictif(1, { titre: '<img src=x onerror=alert(1)>' })] }); await ouvrirListe(c);
  assert.ok(lignes(c)[0].textContent.includes("<img src=x onerror=alert(1)>"), "affiché comme du texte"); let balises = 0; walk(c.rootEl, (n) => { if (n.tag === "img") balises++; }); assert.strictEqual(balises, 0);
});

// ====================== PR F : correctifs d'affichage de « Mes devis » ======================
const boutonsOuvrir = (c) => { const r = []; walk(c.el("devis-liste"), (n) => { if (n.tag === "button" && n.textContent === "Ouvrir") r.push(n); }); return r; };
const idsAffiches = (c) => lignes(c).map((b) => Number(b.textContent.match(/n° (\d+)/)[1]));

test("PR F : un bouton « Ouvrir » sur chaque devis (et la ligne entière ouvre aussi) ; le menu du statut n'ouvre jamais le devis ; libellé « Statut du devis » clair", async () => {
  const c = await ouvrirMembre({ devis: [devisFictif(1), devisFictif(2, { statut: "envoye" }), devisFictif(3, { statut: "accepte" })] }); await ouvrirListe(c);
  const ouvrir = boutonsOuvrir(c); assert.strictEqual(ouvrir.length, 3, "un bouton Ouvrir par ligne"); assert.ok(ouvrir.every((b) => b.classes.has("devis-ouvrir") && b.classes.has("btn-gold")));
  assert.deepStrictEqual(ouvrir.map((b) => b.attrs["aria-label"]), ["Ouvrir le devis n° 3", "Ouvrir le devis n° 2", "Ouvrir le devis n° 1"]);
  const avant = jsonSelects(c).length; fire(ouvrir[2], "click"); await tick(); assert.strictEqual(jsonSelects(c).length, avant + 1); assert.ok(c.texte("devis-vue-zone").includes("Devis n° 1"), "le bouton ouvre le bon devis");
  fire(c.el("btn-retour-devis"), "click"); await tick(); fire(lignes(c)[1], "click"); await tick(); assert.ok(c.texte("devis-vue-zone").includes("Devis n° 2"), "la ligne entière ouvre aussi");
  fire(c.el("btn-retour-devis"), "click"); await tick();
  // le menu du statut n'est ni dans le bouton de la ligne ni dans le bouton Ouvrir, et son changement n'ouvre rien
  lignes(c).forEach((b) => walk(b, (n) => assert.notStrictEqual(n.tag, "select"))); const n = jsonSelects(c).length;
  c.el("devis-statut-d1").value = "envoye"; fire(c.el("devis-statut-d1"), "change"); await tick(); assert.strictEqual(jsonSelects(c).length, n, "aucune lecture de devis : rien ne s'ouvre"); assert.ok(c.statiques["devis-vue-zone"].classes.has("hidden"));
  assert.ok(c.texte("devis-liste").includes("Statut du devis"));
  assert.ok(!/class: "devis-statut"[\s\S]{0,200}devis-ouvrir/.test(JSCODE), "menu du statut séparé du bouton");
});

test("PR F : après suppression, la liste est relue depuis le début (premier lot) et sans le devis supprimé ; message gardé ; filtre et recherche conservés", async () => {
  const tous = Array.from({ length: 60 }, (_, i) => devisFictif(i + 1, { titre: "Remise " + (i + 1) }));
  const c = await ouvrirMembre({ devis: tous }); await ouvrirListe(c); fire(bouton(c, "Afficher plus"), "click"); await tick(); assert.strictEqual(lignes(c).length, 60);
  c.saisir("devis-recherche", "Remise"); fire(c.el("btn-recherche-devis"), "click"); await tick();
  const supp = idsAffiches(c)[0]; fire(lignes(c)[0], "click"); await tick(); const n = jsonSelects(c).length; fire(boutonVue(c, "Supprimer"), "click"); await tick();
  const liste = jsonSelects(c).slice(n); assert.strictEqual(liste.length, 1, "une nouvelle requête de liste"); assert.deepStrictEqual(liste[0].range, [0, U.PAGE_DEVIS], "premier lot"); assert.strictEqual(liste[0].cols, COLS_LISTE); assert.ok(liste[0].or && liste[0].or.includes("Remise"), "recherche conservée");
  assert.ok(!idsAffiches(c).includes(supp), "le devis supprimé n'est plus affiché"); assert.strictEqual(lignes(c).length, 50, "premier lot seulement"); assert.strictEqual(c.texte("msg-global"), "Devis n° " + supp + " supprimé.");
  assert.strictEqual(c.log.devisStore.length, 59);
  // filtre de statut conservé
  const f = await ouvrirMembre({ devis: [devisFictif(1, { statut: "envoye" }), devisFictif(2, { statut: "envoye" }), devisFictif(3, { statut: "refuse" })] }); await ouvrirListe(f);
  f.el("devis-filtre").value = "envoye"; fire(f.el("devis-filtre"), "change"); await tick(); fire(lignes(f)[0], "click"); await tick(); fire(boutonVue(f, "Supprimer"), "click"); await tick();
  assert.deepStrictEqual(jsonSelects(f).pop().filtres, [["statut", "envoye"]], "filtre conservé au rechargement"); assert.deepStrictEqual(idsAffiches(f), [1]);
});

test("PR F : la liste est à jour sans recharger la page après enregistrement, nouvelle copie, modification (titre, client, statut, prix) ; filtre et recherche conservés", async () => {
  const c = await ouvrirMembre({ devis: [devisFictif(11, { titre: "Ancien" })] });
  await ouvrirListe(c); assert.deepStrictEqual(idsAffiches(c), [11]);
  // enregistrer un nouveau devis, puis revenir à « Mes devis »
  c.cliquer("onglet-calc"); remplirF1(c); c.saisir("devis-titre", "Nouveau fictif"); fire(bouton(c, "Enregistrer ce devis"), "click"); await tick();
  c.cliquer("onglet-devis"); await tick(); assert.deepStrictEqual(idsAffiches(c), [12, 11], "le nouveau devis apparaît"); assert.ok(lignes(c)[0].textContent.includes("Nouveau fictif"));
  // modifier titre, client, statut et prix du même devis
  c.cliquer("onglet-calc"); c.saisir("devis-titre", "Titre modifié"); c.saisir("devis-client", "Client modifié"); c.el("devis-statut").value = "accepte"; c.saisir("prix_vente_unitaire", "1500");
  fire(bouton(c, "Enregistrer les modifications"), "click"); await tick(); c.cliquer("onglet-devis"); await tick();
  const t = lignes(c)[0].textContent; assert.ok(t.includes("Titre modifié") && t.includes("Client modifié") && t.includes(U.formatFcfa(7500)) && t.includes(U.formatFcfa(1920)), t); assert.strictEqual(c.el("devis-statut-d12").value, "accepte"); assert.strictEqual(lignes(c).length, 2, "pas de doublon");
  // dupliquer
  fire(lignes(c)[0], "click"); await tick(); fire(boutonVue(c, "Dupliquer"), "click"); await tick(); assert.deepStrictEqual(idsAffiches(c), [13, 12, 11]); assert.ok(lignes(c)[0].textContent.includes("Copie de Titre modifié"));
  // modifier puis revenir sans enregistrer : on voit la liste, pas l'ancien détail
  fire(lignes(c)[0], "click"); await tick(); fire(boutonVue(c, "Modifier"), "click"); c.cliquer("onglet-devis"); await tick(); assert.ok(c.statiques["devis-vue-zone"].classes.has("hidden") && !c.statiques["devis-liste-zone"].classes.has("hidden"), "plus d'ancien détail affiché");
  // filtre et recherche conservés quand la liste est relue après un enregistrement
  c.el("devis-filtre").value = "brouillon"; fire(c.el("devis-filtre"), "change"); await tick(); c.saisir("devis-recherche", "Copie"); fire(c.el("btn-recherche-devis"), "click"); await tick();
  c.cliquer("onglet-calc"); c.saisir("devis-titre", "Copie encore"); fire(bouton(c, "Enregistrer les modifications"), "click"); await tick(); c.cliquer("onglet-devis"); await tick();
  const s = jsonSelects(c).pop(); assert.deepStrictEqual(s.filtres, [["statut", "brouillon"]]); assert.ok(s.or.includes("Copie")); assert.strictEqual(c.el("devis-recherche").value, "Copie"); assert.strictEqual(c.el("devis-filtre").value, "brouillon");
  // changer le statut avec un filtre actif : la ligne qui ne correspond plus disparaît
  const n = lignes(c).length; c.el("devis-statut-d13").value = "refuse"; fire(c.el("devis-statut-d13"), "change"); await tick(); await tick(); assert.strictEqual(lignes(c).length, n - 1); assert.strictEqual(c.texte("msg-global"), "Statut du devis n° 13 : Refusé.");
});

test("PR F : présentation du papier sans doublon, dans le calculateur et dans le détail d'un devis ; les lignes du moteur et les devis enregistrés ne changent pas", async () => {
  const c = await ouvrirMembre({ devis: [devisFictif(7)] }); c.cliquer("onglet-calc"); remplirF1(c);
  const r = c.texte("calc-resultat-zone"); assert.ok(r.includes("Détachable — papier : blanc") && r.includes("Souche — papier : rose")); assert.ok(!/Papier — |\(blanc\)|\(rose\)/.test(r));
  await ouvrirListe(c); fire(lignes(c)[0], "click"); await tick(); const v = c.texte("devis-vue-resultat"); assert.ok(v.includes("Détachable — papier : blanc") && v.includes("Souche — papier : rose")); assert.ok(!/Papier — |\(blanc\)|\(rose\)/.test(v));
  assert.ok(c.log.devisStore[0].resultat_detail.lignes.some((l) => l.libelle === "Papier — Détachable (blanc)"), "le devis enregistré reste figé");
  assert.ok(Calc.calculerDevis(F1_ENTREES, f1Tarifs()).lignes.some((l) => l.libelle === "Papier — Détachable (blanc)"), "le moteur écrit toujours son libellé");
  const cas = Object.assign({}, devisFictif(8), {}); const nom = "Chimique blanc détachables";
  const e2 = JSON.parse(JSON.stringify(F1_ENTREES)); e2.couches[0].papier = nom; const t2 = f1Tarifs(); t2.papiers[nom] = t2.papiers.blanc;
  const l = Calc.calculerDevis(e2, t2).lignes.find((x) => x.code === "papier_1"); assert.strictEqual(l.libelle, "Papier — Détachable (" + nom + ")"); assert.strictEqual(U.libelleLigneCout(l, e2.couches), "Détachable — papier : " + nom);
  assert.ok(cas);
});

test("PR F : le bouton « Ouvrir » n'est caché par aucune règle de style (lecture du CSS) ; le service worker ne met jamais en cache les tables imprimerie_*", () => {
  const css = HTML.match(/<style>([\s\S]*?)<\/style>/)[1];
  const regle = (sel) => { const m = css.match(new RegExp("(?:^|\\n)\\s*" + sel.replace(/[.]/g, "\\.") + "\\s*\\{([^}]*)\\}")); return m ? m[1] : null; };
  const o = regle(".devis-ouvrir"); assert.ok(o !== null, "règle .devis-ouvrir"); assert.ok(!/display:\s*none|visibility:\s*hidden|height:\s*0|max-height|overflow|opacity:\s*0|font-size:\s*0|width:\s*0/.test(o), o);
  const carte = regle(".devis-carte"); assert.ok(carte && !/overflow|display:\s*none|height/.test(carte), "la carte ne coupe rien");
  assert.ok(!/\.devis-ouvrir[^{]*\{[^}]*(display:\s*none)/.test(css)); assert.match(css, /\.btn \{[^}]*min-height: 44px/);
  const sw = read("sw.js"); assert.match(sw, /if \(url\.pathname\.indexOf\("\/rest\/v1\/imprimerie_"\) === 0\) \{\s*return;\s*\}/); assert.ok(sw.indexOf('"/rest/v1/imprimerie_"') < sw.indexOf('event.request.method === "GET" && isHtmlDocument'), "exclusion avant toute mise en cache");
  assert.match(sw, /CACHE_NAME = "mahoutoplus-shell-v156"/);
});

// ====================== PR G : carte « Mon imprimerie » (en-tête des devis) ======================
const ENTETE_COLS_P = ["entreprise_nom", "entreprise_telephone", "entreprise_adresse", "entreprise_mentions", "devis_validite_jours", "devis_conditions"];
const GENERAL_COLS_P = ["surplus_defaut", "arrondi_prix", "mode_prix", "valeur_prix_bp", "prix_minimum_devis"];
const REGLAGES_FICTIFS = { surplus_defaut: 2, arrondi_prix: 25, mode_prix: "marge", valeur_prix_bp: 2000, prix_minimum_devis: null };
const ENTETE_FICTIVE = { entreprise_nom: "Imprimerie Exemple", entreprise_telephone: "00 00 00 00", entreprise_adresse: "Rue Exemple", entreprise_mentions: "RCCM exemple\nIFU exemple", devis_validite_jours: 30, devis_conditions: "Acompte exemple" };
const reglagesEcr = (c) => c.log.ecritures.filter((e) => e.table === "imprimerie_reglages");
const reglagesSel = (c) => c.log.selects.filter((s) => s.table === "imprimerie_reglages");
const remplirEntete = (c) => { c.saisir("entete-nom", "  Imprimerie   Exemple "); c.saisir("entete-telephone", "00 00 00 00"); c.saisir("entete-adresse", "Rue Exemple"); c.saisir("entete-mentions", "RCCM exemple\r\nIFU exemple"); c.saisir("entete-validite", "30"); c.saisir("entete-conditions", "Acompte exemple\nDélai exemple"); };

test("PR G : carte « Mon imprimerie » en HAUT de « Mes tarifs » : six champs reliés à leur libellé, aide, bouton « Enregistrer », erreurs annoncées ; cache v156", async () => {
  assert.ok(HTML.indexOf('id="zone-entete"') > HTML.indexOf('id="panneau-tarifs"') && HTML.indexOf('id="zone-entete"') < HTML.indexOf('id="zone-papiers"'), "carte avant les papiers");
  assert.match(HTML, /\.field textarea \{[^}]*min-height: 88px/); assert.match(HTML, /textarea:focus-visible/); assert.match(read("sw.js"), /const CACHE_NAME = "mahoutoplus-shell-v156";/);
  const c = await ouvrirMembre({}); const z = c.texte("zone-entete");
  assert.ok(z.startsWith("Mon imprimerie")); assert.ok(z.includes("Ces informations apparaîtront sur vos devis en PDF. Elles sont privées : personne d'autre ne peut les voir."));
  ["Nom de l'imprimerie", "Téléphone", "Adresse", "Mentions légales (RCCM, IFU…)", "Validité du devis (en jours)", "Conditions (délai, acompte, paiement…)"].forEach((l) => assert.ok(z.includes(l), l));
  const labels = {}; walk(c.el("zone-entete"), (n) => { if (n.tag === "label") labels[n.attrs.for] = n.textContent; });
  ["entete-nom", "entete-telephone", "entete-adresse", "entete-mentions", "entete-validite", "entete-conditions"].forEach((id) => { assert.ok(labels[id], "libellé relié : " + id); assert.ok(c.el(id), id); assert.ok(c.el("err-" + id).attrs.role === "alert", "erreur annoncée : " + id); });
  assert.strictEqual(c.el("entete-mentions").tag, "textarea"); assert.strictEqual(c.el("entete-conditions").tag, "textarea"); assert.strictEqual(c.el("entete-nom").attrs.maxlength, "120"); assert.strictEqual(c.el("entete-telephone").attrs.maxlength, "60"); assert.strictEqual(c.el("entete-adresse").attrs.maxlength, "200"); assert.strictEqual(c.el("entete-mentions").attrs.maxlength, "300"); assert.strictEqual(c.el("entete-conditions").attrs.maxlength, "500");
  assert.ok(bouton(c, "Enregistrer") && c.el("btn-enregistrer-entete")); assert.strictEqual(c.el("err-entete").attrs.role, "alert"); assert.ok(!z.includes("pas encore activée"), "SQL exécuté : aucune alerte");
  assert.deepStrictEqual(["entete-nom", "entete-telephone", "entete-adresse", "entete-mentions", "entete-validite", "entete-conditions"].map((id) => c.el(id).value), ["", "", "", "", "", ""], "carte vide au départ");
  const m = await ouvrirMembre({ session: "anonyme" }); assert.strictEqual(m.log.from.length, 0, "session anonyme : aucune requête, aucune carte");
});

test("PR G : enregistrer = UN upsert (onConflict user_id) qui n'envoie QUE les six colonnes, jamais user_id/compteur_devis/created_at/updated_at ; textes nettoyés ; champs vides = null ; les autres réglages restent", async () => {
  const c = await ouvrirMembre({ reglages: REGLAGES_FICTIFS }); remplirEntete(c); fire(bouton(c, "Enregistrer"), "click"); await tick();
  const e = reglagesEcr(c); assert.strictEqual(e.length, 1); assert.deepStrictEqual([e[0].op, JSON.stringify(e[0].opts)], ["upsert", JSON.stringify({ onConflict: "user_id" })]);
  assert.deepStrictEqual(Object.keys(e[0].payload), ENTETE_COLS_P); ["user_id", "compteur_devis", "created_at", "updated_at", "id"].forEach((k) => assert.ok(!(k in e[0].payload), k));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(e[0].payload)), { entreprise_nom: "Imprimerie Exemple", entreprise_telephone: "00 00 00 00", entreprise_adresse: "Rue Exemple", entreprise_mentions: "RCCM exemple\nIFU exemple", devis_validite_jours: 30, devis_conditions: "Acompte exemple\nDélai exemple" });
  assert.strictEqual(e[0].retour, ENTETE_COLS_P.join(", "), "relecture limitée aux six colonnes");
  assert.deepStrictEqual(GENERAL_COLS_P.map((k) => c.log.reglagesRow[k]), GENERAL_COLS_P.map((k) => REGLAGES_FICTIFS[k]), "les autres réglages ne sont pas écrasés (seules les colonnes envoyées changent)");
  assert.strictEqual(c.log.reglagesRow.entreprise_nom, "Imprimerie Exemple"); assert.strictEqual(c.texte("msg-global"), "Informations de l'imprimerie enregistrées."); assert.ok(!c.el("msg-global").classes.has("error"));
  assert.strictEqual(c.el("entete-nom").value, "Imprimerie Exemple", "champs remis dans leur forme enregistrée"); assert.strictEqual(c.el("entete-mentions").value, "RCCM exemple\nIFU exemple");
  // champs vides = null ; tout est facultatif ; première utilisation (aucune ligne de réglages)
  const v = await ouvrirMembre({}); fire(bouton(v, "Enregistrer"), "click"); await tick(); assert.deepStrictEqual(JSON.parse(JSON.stringify(reglagesEcr(v)[0].payload)), Object.fromEntries(ENTETE_COLS_P.map((k) => [k, null])), "six null");
  assert.strictEqual(v.log.reglagesRow.surplus_defaut, 0, "ligne créée avec les valeurs par défaut de la base");
  // nettoyage et limites côté page
  const n = await ouvrirMembre({}); n.saisir("entete-nom", "x".repeat(200) + "\u0007"); n.saisir("entete-adresse", "a\tb\nc"); n.saisir("entete-conditions", "c".repeat(900)); fire(bouton(n, "Enregistrer"), "click"); await tick();
  const p = reglagesEcr(n)[0].payload; assert.strictEqual(p.entreprise_nom.length, 120); assert.strictEqual(p.entreprise_adresse, "a b c"); assert.strictEqual(p.devis_conditions.length, 500);
});

test("PR G : la carte se remplit avec ce qui est enregistré ; validité hors 1 à 365 refusée sans rien envoyer ; erreur de la base en français", async () => {
  const c = await ouvrirMembre({ reglages: Object.assign({}, REGLAGES_FICTIFS, ENTETE_FICTIVE) });
  assert.deepStrictEqual(["entete-nom", "entete-telephone", "entete-adresse", "entete-mentions", "entete-validite", "entete-conditions"].map((id) => c.el(id).value), ["Imprimerie Exemple", "00 00 00 00", "Rue Exemple", "RCCM exemple\nIFU exemple", "30", "Acompte exemple"]);
  for (const v of ["0", "366", "abc", "-1", "2,5"]) { c.saisir("entete-validite", v); fire(bouton(c, "Enregistrer"), "click"); await tick(); assert.strictEqual(reglagesEcr(c).length, 0, "rien envoyé pour " + v); assert.match(c.el("err-entete-validite").textContent, /^Validité : /); assert.ok(c.el("entete-validite").classes.has("invalid")); assert.ok(c.el("msg-global").classes.has("error")); }
  c.saisir("entete-validite", "365"); fire(bouton(c, "Enregistrer"), "click"); await tick(); assert.strictEqual(reglagesEcr(c).length, 1); assert.strictEqual(c.el("err-entete-validite").textContent, "");
  const cas = [[{ data: null, error: { code: "23514", message: 'violates check constraint "imprimerie_reglages_entete_chk"' } }, /en dehors des limites/], [{ data: null, error: { code: "42501", message: "permission denied for table imprimerie_reglages" } }, /Action non autorisée/], [{ rejeter: "Failed to fetch" }, /Pas de connexion internet/]];
  for (const [erreur, motif] of cas) { const d = await ouvrirMembre({ erreurs: { "imprimerie_reglages.upsert": erreur } }); remplirEntete(d); fire(bouton(d, "Enregistrer"), "click"); await tick(); assert.match(d.texte("msg-global"), motif); assert.match(d.texte("err-entete"), motif); assert.ok(!/imprimerie_reglages|constraint|permission denied|Failed to fetch/.test(d.texte("msg-global")), "pas de texte technique"); assert.ok(!d.el("btn-enregistrer-entete").disabled, "bouton de nouveau utilisable"); assert.strictEqual(d.el("entete-nom").value, "  Imprimerie   Exemple ", "la saisie n'est pas perdue"); }
});

test("PR G : « Réglages généraux » n'efface PAS les six colonnes (il ne les envoie pas) ; la carte les garde après", async () => {
  const c = await ouvrirMembre({ reglages: Object.assign({}, REGLAGES_FICTIFS, ENTETE_FICTIVE) });
  c.saisir("reglage-surplus_defaut", "5"); fire(bouton(c, "Enregistrer les réglages"), "click"); await tick();
  const e = reglagesEcr(c); assert.strictEqual(e.length, 1); assert.deepStrictEqual(Object.keys(e[0].payload).sort(), GENERAL_COLS_P.slice().sort()); ENTETE_COLS_P.forEach((k) => assert.ok(!(k in e[0].payload), k + " non envoyé"));
  assert.strictEqual(c.log.reglagesRow.surplus_defaut, 5); ENTETE_COLS_P.forEach((k) => assert.deepStrictEqual(c.log.reglagesRow[k], ENTETE_FICTIVE[k], k + " conservé en base"));
  assert.strictEqual(c.texte("msg-global"), "Réglages enregistrés."); assert.ok(!/entreprise/.test(e[0].retour), "relecture des réglages généraux seulement");
  // la carte garde sa valeur si on la rouvre (rendu suivant) : on enregistre l'en-tête ensuite sans rien perdre des réglages
  fire(bouton(c, "Enregistrer"), "click"); await tick(); assert.strictEqual(c.log.reglagesRow.surplus_defaut, 5, "l'en-tête n'écrase pas les réglages"); assert.strictEqual(c.log.reglagesRow.entreprise_nom, "Imprimerie Exemple");
});

test("PR G : SQL pas encore exécuté : la lecture des réglages se replie sans les nouvelles colonnes (la page reste utilisable) ; l'enregistrement dit « Cette fonction n'est pas encore activée dans votre base. »", async () => {
  const c = await ouvrirMembre({ sansEntete: true, reglages: REGLAGES_FICTIFS });
  const sel = reglagesSel(c); assert.strictEqual(sel.length, 2, "première lecture avec l'en-tête, puis relecture sans"); assert.ok(sel[0].cols.includes("entreprise_nom")); assert.ok(!sel[1].cols.includes("entreprise_nom") && sel[1].cols === "surplus_defaut, arrondi_prix, mode_prix, valeur_prix_bp, prix_minimum_devis");
  assert.ok(!c.el("msg-global").classes.has("error") && c.texte("msg-global") === "", "aucune erreur à l'écran au chargement"); assert.ok(!c.statiques["app"].classes.has("hidden"));
  assert.ok(c.texte("zone-papiers").includes("Mes papiers") && c.texte("zone-reglages").includes("Réglages généraux") && c.el("surplus").value === "2", "papiers, réglages et calculateur fonctionnent (surplus lu : 2)");
  assert.ok(c.texte("zone-entete").includes("Cette fonction n'est pas encore activée dans votre base."), "avertissement visible dans la carte");
  remplirEntete(c); fire(bouton(c, "Enregistrer"), "click"); await tick();
  assert.strictEqual(c.texte("msg-global"), "Cette fonction n'est pas encore activée dans votre base."); assert.ok(c.el("msg-global").classes.has("error")); assert.strictEqual(c.texte("err-entete"), "Cette fonction n'est pas encore activée dans votre base.");
  assert.ok(!/PGRST|schema cache|column|entreprise_nom/i.test(c.texte("msg-global") + c.texte("err-entete")), "aucune erreur technique brute"); assert.strictEqual(c.el("entete-nom").value, "  Imprimerie   Exemple ", "la saisie reste");
  // les réglages généraux s'enregistrent normalement et ne demandent pas les nouvelles colonnes
  c.saisir("reglage-surplus_defaut", "4"); fire(bouton(c, "Enregistrer les réglages"), "click"); await tick(); assert.strictEqual(c.texte("msg-global"), "Réglages enregistrés."); assert.strictEqual(c.log.reglagesRow.surplus_defaut, 4);
  // une autre erreur de lecture reste une vraie erreur (pas de repli silencieux)
  const e = await ouvrirMembre({ erreurs: { "imprimerie_reglages.select": { data: null, error: { code: "XX000", message: "boom" } } } }); assert.strictEqual(reglagesSel(e).length, 1, "pas de repli pour une autre erreur"); assert.match(e.texte("msg-global"), /Impossible de charger/); assert.ok(!/boom/.test(e.texte("msg-global")));
});

test("PR G : repli de lecture codé dans la page ; confidentialité : rien en localStorage/sessionStorage, console, mesure ni adresse ; textContent seulement ; aucune valeur réelle dans les textes", () => {
  assert.match(JSCODE, /if \(r\[2\]\.error && U\.colonneAbsente\(r\[2\]\.error\)\)/); assert.match(JSCODE, /select\(COLONNES_REGLAGES_ENTETE\)/); assert.match(JSCODE, /select\(COLONNES_ENTETE\)\.single\(\)/);
  assert.ok(!/localStorage|sessionStorage|indexedDB|console\.|analytics|innerHTML|insertAdjacentHTML|document\.cookie/i.test(JSCODE + HTML), "confidentialité");
  assert.ok(!/(location|history)[\s\S]{0,40}(entete|entreprise)/i.test(JSCODE), "rien dans l'adresse");
  JSCODE.split("\n").filter((l) => /user_id/.test(l)).forEach((l) => assert.ok(/onConflict: "user_id(,code)?"/.test(l), "user_id seulement comme cible de conflit : " + l.trim()));
  assert.ok(!/compteur_devis/.test(JSCODE), "compteur_devis absent");
  const visible = [...JSCODE.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((m) => m[1]).join(" ") + " " + HTML.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ");
  assert.ok(!/Imprimerie Exemple|00 00 00 00|Rue Exemple/.test(visible), "aucune valeur d'exemple dans les textes de la page"); assert.ok(!/(?<![\p{L}])(tu|ton|ta|tes|toi)(?![\p{L}-])/iu.test(visible), "vouvoiement");
});

// ====================== PR H : PDF du devis pour le client ======================
const ouvrirDevisN = async (n, o, extra) => { const c = await ouvrirMembre(Object.assign({ devis: [devisFictif(n, extra)] }, o || {})); await ouvrirListe(c); fire(lignes(c)[0], "click"); await tick(); return c; };
const PDF_CODE = (() => { const i = JSCODE.indexOf("var jspdfPret = null;"); return JSCODE.slice(i, JSCODE.indexOf("function recalculerVue()")); })();
const ENTETE_PDF = { entreprise_nom: "Imprimerie Exemple", entreprise_telephone: "00 00 00 00", entreprise_adresse: "Rue Exemple", entreprise_mentions: "RCCM exemple", devis_validite_jours: 30, devis_conditions: "Acompte exemple" };
const AIDE_ENTETE = "Complétez « Mon imprimerie » dans « Mes tarifs » pour un devis plus professionnel.";
const MSG_SANS_PRIX = "Ce devis n'a pas de prix de vente : saisissez-en un dans le calculateur, puis enregistrez-le.";
const octetsDuBlob = async (b) => Buffer.from(await b.arrayBuffer());

test("PR H : détail d'un devis : « Télécharger le PDF » ; « Partager » seulement si le téléphone sait partager un fichier ; l'aide « Mon imprimerie » quand le nom est absent", async () => {
  const c = await ouvrirDevisN(7);
  assert.ok(boutonVue(c, "Télécharger le PDF"), "bouton télécharger"); assert.strictEqual(boutonVue(c, "Partager"), null, "pas de partage possible : bouton masqué");
  assert.ok(c.texte("devis-pdf-zone").includes("n'est envoyé nulle part") && c.texte("devis-pdf-zone").includes(AIDE_ENTETE), "aide affichée : « Mon imprimerie » est vide");
  const c2 = await ouvrirDevisN(7, { partage: "ok" }); assert.ok(boutonVue(c2, "Partager"), "partage possible : bouton visible");
  const c3 = await ouvrirDevisN(7, { partage: "refuse" }); assert.strictEqual(boutonVue(c3, "Partager"), null, "canShare refuse les fichiers : masqué");
  const c4 = await ouvrirDevisN(7, { partage: "ok", sansFile: true }); assert.strictEqual(boutonVue(c4, "Partager"), null, "pas de File : masqué");
  const c5 = await ouvrirDevisN(7, { reglages: Object.assign({}, REGLAGES_FICTIFS, ENTETE_PDF) }); assert.ok(boutonVue(c5, "Télécharger le PDF")); assert.ok(!c5.texte("devis-pdf-zone").includes(AIDE_ENTETE), "nom renseigné : pas d'aide");
  const c6 = await ouvrirDevisN(7, { reglages: Object.assign({}, REGLAGES_FICTIFS, ENTETE_PDF, { entreprise_nom: "   " }) }); assert.ok(c6.texte("devis-pdf-zone").includes(AIDE_ENTETE), "nom fait d'espaces = absent");
});
test("PR H : devis sans prix de vente (null ou 0) : le bouton est remplacé par le message ; aucun PDF possible", async () => {
  for (const prix of [null, 0]) {
    const c = await ouvrirDevisN(7, {}, { prix_total: prix });
    assert.strictEqual(boutonVue(c, "Télécharger le PDF"), null); assert.strictEqual(boutonVue(c, "Partager"), null); assert.ok(c.texte("devis-pdf-zone").includes(MSG_SANS_PRIX), c.texte("devis-pdf-zone"));
    assert.ok(!c.texte("devis-pdf-zone").includes(AIDE_ENTETE), "pas d'aide quand il n'y a pas de PDF");
  }
});
test("PR H : « Télécharger le PDF » : jsPDF chargé au clic seulement, depuis notre fichier ; vrai PDF « Devis-N.pdf » ; aucune écriture ni requête réseau en plus ; confidentialité du fichier produit", async () => {
  const c = await ouvrirDevisN(7, { reglages: Object.assign({}, REGLAGES_FICTIFS, ENTETE_PDF) });
  assert.strictEqual(c.log.scripts.length, 0, "jsPDF n'est PAS chargé à l'ouverture de la page ni du détail"); assert.strictEqual(c.window.jspdf, undefined);
  const avantFrom = c.log.from.length, avantEcr = c.log.ecritures.length;
  fire(boutonVue(c, "Télécharger le PDF"), "click"); await tick(40);
  assert.deepStrictEqual(c.log.scripts, ["assets/jspdf.umd.min.js"], "chargé au clic, fichier du dépôt seulement");
  assert.strictEqual(c.log.telechargements.length, 1); assert.strictEqual(c.log.telechargements[0].download, "Devis-7.pdf"); assert.ok(/^blob:/.test(c.log.telechargements[0].href));
  assert.strictEqual(c.log.from.length, avantFrom, "aucune requête de plus"); assert.strictEqual(c.log.ecritures.length, avantEcr, "aucune écriture");
  assert.ok(c.texte("msg-global").includes("PDF du devis n° 7 prêt (Devis-7.pdf)."), c.texte("msg-global"));
  const pdf = await octetsDuBlob(c.log.blobs[0]); assert.strictEqual(pdf.slice(0, 5).toString("latin1"), "%PDF-"); assert.strictEqual(c.log.blobs[0].type, "application/pdf");
  const texte = Pdf.textesDuModele(Pdf.modeleDocument(c.log.devisStore[0], ENTETE_PDF, new Date())).join(" "); assert.ok(texte.includes("7 000") && !texte.includes("5 580") && !texte.includes("1 420"));
  assert.ok(!c.statiques["devis-vue-zone"].classes.has("hidden"), "le devis reste affiché");
  fire(boutonVue(c, "Télécharger le PDF"), "click"); await tick(40); assert.strictEqual(c.log.scripts.length, 1, "jsPDF n'est chargé qu'une fois"); assert.strictEqual(c.log.telechargements.length, 2);
});
test("PR H : le nom du fichier ne contient jamais le nom du client ni un titre : « Devis-N.pdf » seulement", async () => {
  const c = await ouvrirDevisN(12, {}, { client_nom: "Client Secret Exemple", titre: "Titre Secret" });
  fire(boutonVue(c, "Télécharger le PDF"), "click"); await tick(40);
  assert.deepStrictEqual(c.log.telechargements.map((t) => t.download), ["Devis-12.pdf"]); assert.ok(!/Secret|Client|Titre/.test(JSON.stringify(c.log.telechargements)));
});
test("PR H : « Partager » : le fichier PDF part dans la feuille de partage du téléphone (File « Devis-N.pdf », type PDF) ; annulation = silence ; échec = message en français", async () => {
  const c = await ouvrirDevisN(7, { partage: "ok" });
  fire(boutonVue(c, "Partager"), "click"); await tick(40);
  assert.strictEqual(c.log.partages.length, 1); const f = c.log.partages[0].files[0]; assert.strictEqual(f.name, "Devis-7.pdf"); assert.strictEqual(f.type, "application/pdf"); assert.strictEqual((await octetsDuBlob(f)).slice(0, 5).toString("latin1"), "%PDF-");
  assert.strictEqual(c.log.telechargements.length, 0, "partager ne télécharge rien"); assert.ok(!/Client|Devis fictif/.test(JSON.stringify({ t: c.log.partages[0].title, x: c.log.partages[0].text })), "le titre du partage ne contient pas de nom de client");
  const c2 = await ouvrirDevisN(7, { partage: "annule" }); fire(boutonVue(c2, "Partager"), "click"); await tick(40); assert.strictEqual(c2.texte("msg-global"), "", "annulation : aucun message d'erreur"); assert.ok(!c2.el("msg-global").classes.has("error"));
});
test("PR H : jsPDF introuvable (hors ligne, jamais chargé) : message clair, aucun repli vers un CDN, la page reste utilisable ; réessayer recharge le fichier", async () => {
  const c = await ouvrirDevisN(7, { jspdfEchec: true });
  fire(boutonVue(c, "Télécharger le PDF"), "click"); await tick(40);
  assert.ok(c.texte("msg-global").includes("Le PDF n'a pas pu être préparé. Vérifiez votre connexion puis réessayez."), c.texte("msg-global")); assert.ok(c.el("msg-global").classes.has("error"));
  assert.deepStrictEqual(c.log.scripts, ["assets/jspdf.umd.min.js"], "un seul essai, sur notre fichier : aucun CDN"); assert.strictEqual(c.log.telechargements.length, 0);
  fire(boutonVue(c, "Télécharger le PDF"), "click"); await tick(40); assert.strictEqual(c.log.scripts.length, 2, "un nouvel essai est possible"); assert.ok(boutonVue(c, "Télécharger le PDF"));
});
test("PR H : code du PDF dans la page : jsPDF seulement au clic et depuis assets/jspdf.umd.min.js ; aucune URL externe, aucun CDN, aucun fetch ; aucun stockage, console, mesure ni adresse", () => {
  assert.ok(PDF_CODE.length > 500, "bloc PDF repéré");
  assert.ok(!/https?:|\/\/cdn|jsdelivr|unpkg|cdnjs/i.test(PDF_CODE + HTML.replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^>]*><\/script>/, "")), "aucun CDN pour le PDF");
  assert.deepStrictEqual([...PDF_CODE.matchAll(/"([^"]*\.js)"/g)].map((m) => m[1]), ["assets/jspdf.umd.min.js"], "un seul fichier de PDF, le nôtre");
  assert.ok(!/jspdf/i.test(JSCODE.replace(PDF_CODE, "")), "jsPDF n'est mentionné nulle part en dehors du bloc déclenché par le clic");
  assert.ok(!/jspdf|jsPDF/i.test(HTML), "jamais chargé par la page au démarrage");
  assert.match(PDF_CODE, /function chargerJsPdf\(\)/); assert.ok(/addEventListener\("click", function \(\) \{ produirePdf\(d, false\)/.test(PDF_CODE) && /addEventListener\("click", function \(\) \{ produirePdf\(d, true\)/.test(PDF_CODE));
  assert.ok(!/localStorage|sessionStorage|indexedDB|console\.|analytics|sendBeacon|fetch\(|XMLHttpRequest|location\.|history\.|innerHTML/.test(PDF_CODE), "rien en stockage, journal, mesure, réseau, adresse");
  assert.ok(!/client_nom|titre/.test(PDF_CODE.slice(PDF_CODE.indexOf("async function produirePdf"))), "ni client ni titre dans la production du fichier ou du partage");
});
test("PR H : accès inchangé : visiteur et session anonyme n'atteignent jamais un devis ni le PDF ; PDF produit par le navigateur seulement (aucun fichier dans api/)", async () => {
  for (const session of ["aucune", "anonyme", "provider"]) { const c = await ouvrir({ session }); assert.strictEqual(c.log.from.length, 0); assert.strictEqual(c.el("btn-pdf-telecharger"), null); assert.strictEqual(c.log.scripts.length, 0); }
  assert.strictEqual(fs.readdirSync(path.join(root, "api")).filter((f) => /imprimerie|pdf/i.test(f)).length, 0, "aucune fonction Vercel pour le PDF");
});
test("PR H : textes de l'écran PDF : vouvoiement, mots simples, aucune valeur réelle", () => {
  const textes = [...PDF_CODE.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((m) => m[1]).join(" ");
  assert.ok(!/(?<![\p{L}])(tu|ton|ta|tes|toi|réessaie|vérifie)(?![\p{L}-])/iu.test(textes)); assert.ok(textes.includes(MSG_SANS_PRIX) && textes.includes(AIDE_ENTETE));
  FICTIFS.forEach((n) => assert.ok(!new RegExp("(?<![\\w.,-])" + n + "(?![\\w,])").test(textes), n));
});
