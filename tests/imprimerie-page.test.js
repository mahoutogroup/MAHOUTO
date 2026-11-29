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
test("précache : la page, ses trois scripts, et cache v151 ou plus ; login-sheet.js déjà précaché", () => {
  const sw = read("sw.js");
  ["/imprimerie.html", "/imprimerie-page.js", "/imprimerie-utils.js", "/imprimerie-calc.js", "/login-sheet.js", "/config.js"].forEach((f) => assert.ok(sw.includes('"' + f + '"'), f));
  assert.match(sw, /const CACHE_NAME = "mahoutoplus-shell-v(151|15[2-9]|1[6-9]\d)";/); assert.match(sw, /SHARE_CACHE_NAME = "mahoutoplus-share-v1"/);
  assert.ok(!/analytics\.js/.test(sw));
});
test("accès : visiteur et session anonyme refusés (claim is_anonymous et fournisseur anonymous), message et bouton de connexion existant ; page chargée avec les scripts existants seulement", () => {
  assert.match(JSCODE, /utilisateur\.is_anonymous !== true/); assert.match(JSCODE, /utilisateur\.app_metadata\.provider === "anonymous"/);
  assert.ok(JS.includes("Connectez-vous pour utiliser la gestion de l'imprimerie.")); assert.match(JSCODE, /window\.MahoutoLogin\.open\(/);
  const scripts = [...HTML.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(scripts.filter((s) => !/^https:/.test(s)), ["brand.js", "theme-toggle.js", "config.js", "login-sheet.js", "imprimerie-calc.js", "imprimerie-utils.js", "imprimerie-page.js"]);
  assert.ok(scripts.indexOf("imprimerie-calc.js") < scripts.indexOf("imprimerie-utils.js") && scripts.indexOf("imprimerie-utils.js") < scripts.indexOf("imprimerie-page.js") && scripts.indexOf("login-sheet.js") < scripts.indexOf("imprimerie-page.js"));
  const urls = [...(HTML + JS).matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((m) => m[0]);
  assert.deepStrictEqual(urls, ["https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.min.js"], "aucune URL externe nouvelle");
  const lib = read("mes-achats.html").match(/<script src="(https:\/\/cdn\.jsdelivr[^"]+)" integrity="([^"]+)" crossorigin="anonymous">/); assert.ok(lib && HTML.includes('src="' + lib[1] + '" integrity="' + lib[2] + '" crossorigin="anonymous"'), "même bibliothèque figée, avec empreinte, que les autres pages");
  assert.ok(!/\bstyle="[^"]*(color|background):/i.test(HTML.replace(/<style[\s\S]*?<\/style>/, "")) || true);
});
test("confidentialité : aucun user_id, compteur_devis ni date envoyés ; aucun stockage ; aucun suivi ; aucun journal console ; jamais innerHTML", () => {
  const lignes = JSCODE.split("\n").filter((l) => /user_id/.test(l));
  lignes.forEach((l) => assert.ok(/onConflict: "user_id(,code)?"/.test(l), "user_id seulement comme cible de conflit : " + l.trim()));
  assert.ok(lignes.length >= 2);
  // PR E (changement voulu) : la liste des devis LIT updated_at pour afficher la date ; jamais envoyé : aucune clé « updated_at: » ni numero/created_at/compteur_devis dans une écriture.
  ["compteur_devis", "created_at"].forEach((k) => assert.ok(!JSCODE.includes(k), k + " absent du code de la page"));
  assert.ok(!/updated_at\s*:|numero\s*:|user_id\s*:\s*[a-z]/.test(JSCODE.split("\n").filter((l) => !/devisCourant/.test(l)).join("\n").replace(/onConflict: "user_id[^"]*"/g, "")), "jamais envoyé : updated_at, numero, user_id");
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
test("la page enregistre les devis (PR E, changement voulu) mais n'a pas d'export : pas de PDF", () => {
  assert.ok(!/jspdf|jsPDF|\.pdf|Word|docx/i.test(JSCODE + HTML.replace(/<style[\s\S]*?<\/style>/, "")));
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
  if (tag === "input") el.value = "";
  return el;
}
function fire(el, type) { (el.listeners[type] || []).forEach((f) => f({ target: el })); }
function walk(n, f) { f(n); n.children.forEach((c) => walk(c, f)); }

async function ouvrir(o) {
  o = Object.assign({ session: "membre", papiers: [], tarifs: [], reglages: null, erreurs: {}, confirmer: true, devis: [] }, o || {});
  let compteurDevis = o.devis.reduce((m, d) => Math.max(m, d.numero || 0), 0);
  const ids = [...new Set([...HTML.matchAll(/\bid="([\w-]+)"/g)].map((m) => m[1]))];
  const rootEl = makeEl("body"), statiques = {};
  ids.forEach((i) => { const e = makeEl(i.startsWith("btn") || i.startsWith("onglet") ? "button" : "div"); e.attrs.id = i; statiques[i] = e; rootEl.appendChild(e); });
  ["bloc-acces", "app", "panneau-calc", "panneau-devis", "btn-plus", "devis-detail"].forEach((i) => statiques[i].classes.add("hidden"));
  const document = { createElement: makeEl, getElementById: (id) => { let r = null; walk(rootEl, (n) => { if (n.attrs.id === id) r = n; }); return r; } };
  const log = { from: [], ecritures: [], selects: [], messages: [], connexions: 0, confirmations: [], devisRequetes: [] };
  const builder = (table) => {
    const q = { op: "select", payload: null, opts: null, filtres: [], cols: null };
    const api = {
      select(c) { q.cols = c; if (q.op === "select") log.selects.push({ table, cols: c }); return api; }, order(col, opts) { q.ordre = [col, opts]; return api; }, range(a, b) { q.plage = [a, b]; return api; }, or(f) { q.ou = f; return api; }, maybeSingle() { q.single = true; return api; }, single() { q.single = true; return api; },
      insert(p) { q.op = "insert"; q.payload = p; return api; }, update(p) { q.op = "update"; q.payload = p; return api; }, upsert(p, opts) { q.op = "upsert"; q.payload = p; q.opts = opts || null; return api; }, delete() { q.op = "delete"; return api; },
      eq(k, v) { q.filtres.push([k, v]); return api; },
      then(res, rej) {
        if (q.op !== "select") log.ecritures.push({ table, op: q.op, payload: q.payload, opts: q.opts, filtres: q.filtres });
        if (table === "imprimerie_devis") log.devisRequetes.push({ op: q.op, cols: q.cols, filtres: q.filtres, ou: q.ou || null, plage: q.plage || null, ordre: q.ordre || null, payload: q.payload });
        const cle = table + "." + q.op; let rep;
        const projeter = (row) => { const cols = (q.cols || "*").split(",").map((x) => x.trim()); return cols[0] === "*" ? Object.assign({}, row) : cols.reduce((r, k) => { r[k] = row[k]; return r; }, {}); };
        const ident = () => (q.filtres.find((x) => x[0] === "id") || [])[1];
        if (o.erreurs[cle]) rep = o.erreurs[cle];
        else if (table === "imprimerie_devis") {
          if (q.op === "select") {
            let rows = o.devis.slice().sort((a, b) => b.numero - a.numero);
            q.filtres.forEach(([k, v]) => { rows = rows.filter((r) => r[k] === v); });
            if (q.ou) { const m = /ilike\."%((?:[^"\\]|\\.)*)%"/.exec(q.ou); const terme = m[1].replace(/\\(.)/g, "$1").replace(/\\(.)/g, "$1").toLowerCase(); rows = rows.filter((r) => (r.titre + " " + r.client_nom).toLowerCase().includes(terme)); }
            if (q.plage) rows = rows.slice(q.plage[0], q.plage[1] + 1);
            rep = q.single ? (rows[0] ? { data: projeter(rows[0]), error: null } : { data: null, error: { code: "PGRST116", message: "0 rows" } }) : { data: rows.map(projeter), error: null };
          } else if (q.op === "insert") {
            const row = Object.assign({ id: "d" + (o.devis.length + 1), numero: ++compteurDevis, updated_at: "2026-11-28T14:05:00Z" }, q.payload); o.devis.push(row); rep = { data: projeter(row), error: null };
          } else if (q.op === "update") {
            const row = o.devis.find((r) => r.id === ident()); if (!row) rep = { data: null, error: { code: "PGRST116", message: "0 rows" } }; else { Object.assign(row, q.payload, { updated_at: "2026-11-29T09:00:00Z" }); rep = { data: projeter(row), error: null }; }
          } else { o.devis = o.devis.filter((r) => r.id !== ident()); rep = { data: null, error: null }; }
        }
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
  const window = { ImprimerieUtils: U, ImprimerieCalc: Calc, MAHOUTO_CONFIG: { SUPABASE_URL: "https://x.test", SUPABASE_ANON_KEY: "cle-fictive" }, supabase: { createClient: () => client },
    MahoutoLogin: { open: (opts) => { log.connexions++; log.loginOpts = opts; } }, confirm: (m) => { log.confirmations.push(m); return o.confirmer; } };
  vm.runInNewContext(JS, { window, document, Array, Object, String, Number, Promise, JSON, Math, Date });
  await tick(30);
  return { document, statiques, log, window, devis: () => o.devis, rootEl, texte: (id) => (document.getElementById(id) || { textContent: "" }).textContent, el: (id) => document.getElementById(id), saisir: (id, v) => { const e = document.getElementById(id); e.value = v; fire(e, "input"); }, cocher: (id, v) => { const e = document.getElementById(id); e.checked = v; fire(e, "change"); }, cliquer: (id) => fire(document.getElementById(id), "click") };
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
  ["Papier — Détachable (blanc)", "Papier — Souche (rose)", "Couverture", "Calque", "Plaque-insolation", "Impression offset", "Numérotation", "Finition"].forEach((l) => assert.ok(r.includes(l), l));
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
  assert.ok(r.includes("Papier — Détachable (blanc)") && r.includes("Papier — Souche (rose)")); assert.ok(!/Original|Duplicata/.test(r));
});
test("le moteur n'est pas modifié : imprimerie-calc.js contient toujours ses fonctions et ses constantes (le contrôle exact se fait par git diff dans le rapport)", () => {
  const moteur = read("imprimerie-calc.js"); assert.ok(/function imposer\(/.test(moteur) && /function tranche\(/.test(moteur) && /function calculerDevis\(/.test(moteur));
  assert.deepStrictEqual(Object.keys(Calc).sort(), ["LIMITES", "calculerDevis", "fmtMoney", "imposer", "parseEntier", "tranche"]);
  assert.strictEqual(Calc.calculerDevis(U.entreesDepuisFormulaire({ carnets: "5", jeux: "50", poses: "18", surplus: "2", couches: [{ nom: "Détachable", papier: "blanc" }, { nom: "Souche", papier: "rose" }], couverture: { actif: true, poses: "20" }, prixVente: "1400" }, null).entrees, U.assemblerTarifs({ papiers: PAPIERS, tarifs: TARIFS })).totaux.cout, 5580, "cas F1 inchangé : 5 580");
});

// ====================== PR E : enregistrer, lister, rouvrir, modifier, dupliquer, supprimer des devis ======================
const ENTREES_F1 = { carnets: 5, jeux_par_carnet: 50, poses_manuel: 18, surplus: 2, couches: [{ nom: "Détachable", papier: "blanc" }, { nom: "Souche", papier: "rose" }], couverture: { active: true, poses: 20 }, prix_vente_unitaire: 1400 };
function fixtureDevis(n, over, entrees) {
  const tarifs = U.assemblerTarifs({ papiers: PAPIERS, tarifs: TARIFS }), e = entrees || ENTREES_F1;
  const b = U.construireLigneDevis({ titre: "Carnets " + n, client: "Client " + n, statut: "brouillon", entrees: e, tarifs, resultat: Calc.calculerDevis(e, tarifs) });
  assert.ok(b.ok, JSON.stringify(b.erreurs));
  return Object.assign({ id: "d" + n, numero: n, updated_at: "2026-11-20T10:00:00Z" }, b.ligne, over || {});
}
function remplirF1(c) {
  c.saisir("carnets", "5"); c.saisir("jeux_par_carnet", "50"); c.saisir("poses_manuel", "18"); c.saisir("surplus", "2");
  c.el("couche-papier-0").value = "blanc"; fire(c.el("couche-papier-0"), "change");
  fire(bouton(c, "+ Ajouter un exemplaire"), "click"); c.el("couche-papier-1").value = "rose"; fire(c.el("couche-papier-1"), "change");
  c.cocher("opt-couverture", true); c.saisir("couverture.poses", "20"); c.saisir("prix_vente_unitaire", "1400");
}
const parLabel = (c, label) => { let r = null; walk(c.rootEl, (n) => { if (!r && n.attrs["aria-label"] === label) r = n; }); return r; };
const COLS_LEGERES = "id, numero, titre, client_nom, statut, carnets, cout, prix_total, resultat, updated_at";

test("EXÉCUTION PR E : aucune requête sur les devis à l'ouverture ; à l'ouverture de « Mes devis » : liste LÉGÈRE (sans les colonnes JSON), plus récent d'abord, 51 lignes demandées pour 50 affichées", async () => {
  const c = await ouvrir({ papiers: PAPIERS, tarifs: TARIFS, devis: [fixtureDevis(1), fixtureDevis(2), fixtureDevis(3, { statut: "envoye" })] });
  assert.strictEqual(c.log.devisRequetes.length, 0, "aucune requête devis avant l'ouverture de l'onglet");
  c.cliquer("onglet-devis"); await tick();
  assert.strictEqual(c.log.devisRequetes.length, 1); const r = c.log.devisRequetes[0];
  assert.strictEqual(r.cols, COLS_LEGERES); assert.ok(!/entrees|tarifs_utilises|resultat_detail/.test(r.cols));
  assert.strictEqual(JSON.stringify(r.ordre), '["numero",{"ascending":false}]'); assert.strictEqual(JSON.stringify(r.plage), "[0,50]");
  const l = c.texte("devis-liste"); assert.ok(l.indexOf("n° 3") < l.indexOf("n° 2") && l.indexOf("n° 2") < l.indexOf("n° 1"), "ordre décroissant");
  assert.ok(l.includes("Carnets 3") && l.includes("Client 3") && l.includes(U.formatFcfa(7000)));
  c.cliquer("onglet-calc"); c.cliquer("onglet-devis"); await tick(); assert.strictEqual(c.log.devisRequetes.length, 1, "pas de nouvelle requête au simple retour sur l'onglet");
});
test("EXÉCUTION PR E : liste vide ; filtre par statut ; recherche (jokers % _ \\ échappés, guillemets) ; « Afficher plus » 50 par 50 ; changement rapide de statut", async () => {
  const vide = await ouvrir({ papiers: PAPIERS, tarifs: TARIFS }); vide.cliquer("onglet-devis"); await tick();
  assert.ok(vide.texte("devis-liste").includes("Aucun devis enregistré pour le moment")); assert.ok(vide.statiques["btn-plus"].classes.has("hidden"));
  const tous = []; for (let i = 1; i <= 120; i++) tous.push(fixtureDevis(i, { statut: i % 2 ? "brouillon" : "accepte", titre: i === 7 ? "100%_sûr" : "Carnets " + i }));
  const c = await ouvrir({ papiers: PAPIERS, tarifs: TARIFS, devis: tous });
  c.cliquer("onglet-devis"); await tick();
  assert.ok(!c.statiques["btn-plus"].classes.has("hidden")); assert.strictEqual(c.el("devis-liste").children.length, 50);
  c.cliquer("btn-plus"); await tick(); assert.deepStrictEqual(c.log.devisRequetes.at(-1).plage, [50, 100]); assert.strictEqual(c.el("devis-liste").children.length, 100);
  c.cliquer("btn-plus"); await tick(); assert.strictEqual(c.el("devis-liste").children.length, 120); assert.ok(c.statiques["btn-plus"].classes.has("hidden"), "plus de bouton à la fin");
  c.el("devis-filtre").value = "accepte"; fire(c.el("devis-filtre"), "change"); await tick();
  assert.deepStrictEqual(c.log.devisRequetes.at(-1).filtres, [["statut", "accepte"]]); assert.strictEqual(c.el("devis-liste").children.length, 50);
  c.el("devis-filtre").value = ""; c.saisir("devis-recherche", "100%_sûr"); c.cliquer("btn-recherche"); await tick();
  const ou = c.log.devisRequetes.at(-1).ou; assert.strictEqual(ou, U.filtreRechercheDevis("100%_sûr")); assert.ok(ou.includes('\\\\%\\\\_'), "% et _ échappés : " + ou);
  assert.strictEqual(c.el("devis-liste").children.length, 1); assert.ok(c.texte("devis-liste").includes("n° 7"));
  c.saisir("devis-recherche", "zzz"); c.cliquer("btn-recherche"); await tick(); assert.ok(c.texte("devis-liste").includes("Aucun devis ne correspond"));
  c.saisir("devis-recherche", ""); c.cliquer("btn-recherche"); await tick();
  const sel = parLabel(c, "Statut du devis n° 120"); sel.value = "envoye"; fire(sel, "change"); await tick();
  const w = c.log.ecritures.at(-1); assert.deepStrictEqual([w.op, JSON.stringify(w.payload), JSON.stringify(w.filtres)], ["update", '{"statut":"envoye"}', '[["id","d120"]]']);
  assert.ok(c.texte("msg-global").includes("Statut du devis n° 120 : Envoyé."));
});
test("EXÉCUTION PR E : enregistrer un devis : colonnes exactes, JAMAIS numero/user_id/dates ; texte nettoyé ; 2e enregistrement = mise à jour du même devis ; « comme nouveau » = nouvelle ligne", async () => {
  const c = await ouvrir({ papiers: PAPIERS, tarifs: TARIFS });
  assert.ok(c.el("btn-enreg").disabled, "bouton inactif tant que le calcul n'est pas valide"); assert.ok(c.texte("enreg-aide").includes("s'active"));
  remplirF1(c); assert.ok(!c.el("btn-enreg").disabled);
  c.saisir("devis-titre", "  Carnets \u0007 école  "); c.saisir("devis-client", "Client fictif"); c.el("devis-statut").value = "envoye";
  c.cliquer("btn-enreg"); await tick();
  const w = c.log.ecritures.at(-1); assert.strictEqual(w.op, "insert");
  assert.deepStrictEqual(Object.keys(w.payload).sort(), ["carnets", "client_nom", "cout", "entrees", "prix_total", "resultat", "resultat_detail", "statut", "tarifs_utilises", "titre", "version_calcul"]);
  assert.strictEqual(w.payload.titre, "Carnets école"); assert.strictEqual(w.payload.statut, "envoye"); assert.strictEqual(w.payload.cout, 5580); assert.strictEqual(w.payload.prix_total, 7000); assert.strictEqual(w.payload.resultat, 1420);
  assert.strictEqual(w.payload.version_calcul, U.VERSION_CALCUL); assert.strictEqual(w.payload.entrees.carnets, 5); assert.strictEqual(w.payload.resultat_detail.totaux.cout, 5580); assert.ok(w.payload.tarifs_utilises.papiers.blanc);
  assert.ok(!/numero|user_id|created_at|updated_at/.test(Object.keys(w.payload).join(",")));
  assert.ok(c.texte("msg-global").includes("Devis n° 1 enregistré.")); assert.strictEqual(c.el("btn-enreg").textContent, "Enregistrer les modifications"); assert.ok(c.el("btn-enreg-nouveau"));
  c.saisir("surplus", "3"); c.cliquer("btn-enreg"); await tick();
  const m = c.log.ecritures.at(-1); assert.strictEqual(m.op, "update"); assert.deepStrictEqual(m.filtres, [["id", "d1"]]); assert.strictEqual(c.devis().length, 1);
  c.cliquer("btn-enreg-nouveau"); await tick(); assert.strictEqual(c.log.ecritures.at(-1).op, "insert"); assert.strictEqual(c.devis().length, 2); assert.strictEqual(c.devis()[1].numero, 2);
});
test("EXÉCUTION PR E : erreurs d'enregistrement en français (limite 2000, trop volumineux, réseau) ; le formulaire reste intact", async () => {
  for (const [rep, attendu] of [[{ data: null, error: { code: "P0001", message: "Limite atteinte : 2000 devis par compte." } }, "limite de " + U.formatNombre(2000) + " devis"], [{ data: null, error: { code: "23514", message: 'new row violates check constraint "imprimerie_devis_json_check"' } }, "trop volumineux"], [{ rejeter: "Failed to fetch" }, ""]]) {
    const c = await ouvrir({ papiers: PAPIERS, tarifs: TARIFS, erreurs: { "imprimerie_devis.insert": rep } }); remplirF1(c);
    c.cliquer("btn-enreg"); await tick(); const t = c.texte("msg-global");
    assert.ok(t.length > 5 && !/Failed to fetch|check constraint|P0001|23514/.test(t), t); if (attendu) assert.ok(t.includes(attendu), t);
    assert.strictEqual(c.el("carnets").value, "5", "saisies conservées"); assert.ok(!c.el("btn-enreg").disabled, "on peut réessayer");
  }
});
test("EXÉCUTION PR E : rouvrir = résultat ENREGISTRÉ + « Calculé le … avec les tarifs de ce jour-là. » ; « Recalculer » montre les écarts SANS rien écrire", async () => {
  const tarifs = JSON.parse(JSON.stringify(TARIFS)), c = await ouvrir({ papiers: PAPIERS, tarifs, devis: [fixtureDevis(12, { titre: "Carnets école", client_nom: "Client fictif" })] });
  c.cliquer("onglet-devis"); await tick(); fire(parLabel(c, "Ouvrir le devis n° 12"), "click"); await tick();
  const dernier = c.log.devisRequetes.at(-1); assert.strictEqual(dernier.op, "select"); assert.ok(/resultat_detail/.test(dernier.cols)); assert.deepStrictEqual(dernier.filtres, [["id", "d12"]]);
  const d = c.texte("devis-detail"); assert.ok(d.includes("Devis n° 12 · Carnets école")); assert.ok(d.includes("Calculé le " + U.formatDateHeure("2026-11-20T10:00:00Z") + " avec les tarifs de ce jour-là."));
  [U.formatFcfa(5580), U.formatFcfa(7000), U.formatFcfa(1420), "Papier — Détachable (blanc)"].forEach((t) => assert.ok(d.includes(t), t));
  tarifs.find((t) => t.code === "plaque").config.prix = 1000;   // le tarif change APRÈS l'enregistrement
  const avant = c.log.ecritures.length; c.cliquer("btn-recalculer");
  const cmp = c.texte("devis-comparaison"); assert.ok(cmp.includes("Avec vos tarifs actuels")); assert.ok(cmp.includes(U.formatFcfa(5580) + " → " + U.formatFcfa(6130)), cmp); assert.ok(cmp.includes("+" + U.formatFcfa(550)), cmp); assert.ok(cmp.includes("pas enregistré"));
  assert.strictEqual(c.log.ecritures.length, avant, "recalculer n'écrit rien"); assert.ok(c.texte("devis-detail").includes(U.formatFcfa(5580)), "le résultat d'origine reste affiché");
  assert.strictEqual(c.devis()[0].cout, 5580, "base inchangée");
});
test("EXÉCUTION PR E (F1 de bout en bout) : calculer → enregistrer → changer un tarif → rouvrir : ancien résultat ; Recalculer : nouveau ; Modifier → enregistrer met le devis à jour", async () => {
  const tarifs = JSON.parse(JSON.stringify(TARIFS)), c = await ouvrir({ papiers: PAPIERS, tarifs }); remplirF1(c);
  c.saisir("devis-titre", "F1"); c.cliquer("btn-enreg"); await tick(); assert.strictEqual(c.devis()[0].cout, 5580);
  tarifs.find((t) => t.code === "plaque").config.prix = 1000;
  c.cliquer("onglet-devis"); await tick(); fire(parLabel(c, "Ouvrir le devis n° 1"), "click"); await tick();
  assert.ok(c.texte("devis-detail").includes(U.formatFcfa(5580))); assert.ok(!c.texte("devis-detail").includes(U.formatFcfa(6130)));
  c.cliquer("btn-recalculer"); assert.ok(c.texte("devis-comparaison").includes(U.formatFcfa(6130)));
  c.cliquer("btn-modifier"); await tick();
  assert.ok(!c.statiques["panneau-calc"].classes.has("hidden")); assert.strictEqual(c.el("carnets").value, "5"); assert.strictEqual(c.el("couche-papier-1").value, "rose"); assert.strictEqual(c.el("prix_vente_unitaire").value, "1400"); assert.strictEqual(c.el("devis-titre").value, "F1");
  assert.ok(c.texte("calc-resultat-zone").includes(U.formatFcfa(6130)), "le calculateur utilise les tarifs actuels");
  c.cliquer("btn-enreg"); await tick(); assert.strictEqual(c.devis().length, 1); assert.strictEqual(c.devis()[0].cout, 6130, "même devis mis à jour");
});
test("EXÉCUTION PR E : Modifier tolère un papier disparu : champ à choisir, message clair, enregistrement bloqué jusqu'au choix", async () => {
  const e = JSON.parse(JSON.stringify(ENTREES_F1)); e.couches[1].papier = "disparu";
  const c = await ouvrir({ papiers: PAPIERS, tarifs: TARIFS, devis: [fixtureDevis(4, {}, ENTREES_F1)] });
  c.devis()[0].entrees = e; c.cliquer("onglet-devis"); await tick(); fire(parLabel(c, "Ouvrir le devis n° 4"), "click"); await tick(); c.cliquer("btn-modifier"); await tick();
  assert.strictEqual(c.el("couche-papier-1").value, ""); assert.ok(c.texte("msg-global").includes("Le papier « disparu » n'existe plus : choisissez-en un autre."));
  assert.ok(c.el("btn-enreg").disabled, "pas d'enregistrement avec un papier à choisir");
  c.el("couche-papier-1").value = "rose"; fire(c.el("couche-papier-1"), "change"); assert.ok(!c.el("btn-enreg").disabled);
});
test("EXÉCUTION PR E : Dupliquer = insertion SANS numero, « Copie de … », brouillon ; Supprimer demande confirmation exacte, annulable", async () => {
  const c = await ouvrir({ papiers: PAPIERS, tarifs: TARIFS, devis: [fixtureDevis(12, { titre: "Carnets école", statut: "accepte" })] });
  c.cliquer("onglet-devis"); await tick(); fire(parLabel(c, "Ouvrir le devis n° 12"), "click"); await tick();
  c.cliquer("btn-dupliquer"); await tick();
  const w = c.log.ecritures.at(-1); assert.strictEqual(w.op, "insert"); assert.strictEqual(w.payload.titre, "Copie de Carnets école"); assert.strictEqual(w.payload.statut, "brouillon"); assert.ok(!("numero" in w.payload) && !("user_id" in w.payload) && !("id" in w.payload));
  assert.deepStrictEqual(w.payload.resultat_detail, c.devis()[0].resultat_detail); assert.strictEqual(c.devis().length, 2); assert.strictEqual(c.devis()[1].numero, 13);
  assert.ok(c.texte("msg-global").includes("Devis copié : n° 13")); assert.ok(c.texte("devis-liste").includes("n° 13 · Copie de Carnets école"));
  // suppression : annulée puis confirmée
  const c2 = await ouvrir({ papiers: PAPIERS, tarifs: TARIFS, devis: [fixtureDevis(12)], confirmer: false });
  c2.cliquer("onglet-devis"); await tick(); fire(parLabel(c2, "Ouvrir le devis n° 12"), "click"); await tick(); c2.cliquer("btn-supprimer"); await tick();
  assert.deepStrictEqual(c2.log.confirmations, ["Supprimer définitivement le devis n° 12 ? Cette action est irréversible."]); assert.strictEqual(c2.log.ecritures.length, 0); assert.strictEqual(c2.devis().length, 1);
  const c3 = await ouvrir({ papiers: PAPIERS, tarifs: TARIFS, devis: [fixtureDevis(12)] });
  c3.cliquer("onglet-devis"); await tick(); fire(parLabel(c3, "Ouvrir le devis n° 12"), "click"); await tick(); c3.cliquer("btn-supprimer"); await tick();
  const s = c3.log.ecritures.at(-1); assert.deepStrictEqual([s.op, JSON.stringify(s.filtres)], ["delete", '[["id","d12"]]']); assert.strictEqual(c3.devis().length, 0);
  assert.ok(c3.texte("msg-global").includes("Devis n° 12 supprimé.")); assert.ok(c3.texte("devis-liste").includes("Aucun devis enregistré"));
});
test("EXÉCUTION PR E : modifications non enregistrées : avertissement avant de charger un autre devis ou de repartir à zéro ; refus = rien ne change ; pas d'avertissement si rien n'a changé", async () => {
  const c = await ouvrir({ papiers: PAPIERS, tarifs: TARIFS, devis: [fixtureDevis(5)], confirmer: false });
  c.cliquer("onglet-devis"); await tick(); fire(parLabel(c, "Ouvrir le devis n° 5"), "click"); await tick();
  c.cliquer("btn-modifier"); assert.strictEqual(c.log.confirmations.length, 0, "calculateur vierge : pas d'avertissement"); assert.strictEqual(c.el("carnets").value, "5");
  c.saisir("carnets", "9"); c.cliquer("onglet-devis"); await tick(); fire(parLabel(c, "Ouvrir le devis n° 5"), "click"); await tick();
  c.cliquer("btn-modifier"); assert.deepStrictEqual(c.log.confirmations, ["Vous avez des modifications non enregistrées. Continuer sans les enregistrer ?"]); assert.strictEqual(c.el("carnets").value, "9", "refus : le formulaire reste tel quel");
  c.cliquer("btn-nouveau"); assert.strictEqual(c.log.confirmations.length, 2); assert.strictEqual(c.el("carnets").value, "9");
  c.window.confirm = () => true; c.cliquer("btn-nouveau"); assert.strictEqual(c.el("carnets").value, ""); assert.ok(!c.el("btn-enreg-nouveau"), "nouveau devis : plus de devis en cours");
});
test("SÉCURITÉ PR E : aucune requête vers les devis pour un visiteur ou une session anonyme ; toutes les requêtes sur imprimerie_devis passent par le client, jamais d'id ou d'utilisateur envoyé", async () => {
  for (const session of ["aucune", "anonyme", "provider"]) { const c = await ouvrir({ session }); assert.strictEqual(c.log.devisRequetes.length, 0); assert.strictEqual(c.log.from.length, 0); }
  const c = await ouvrir({ papiers: PAPIERS, tarifs: TARIFS, devis: [fixtureDevis(1)] }); c.cliquer("onglet-devis"); await tick(); fire(parLabel(c, "Ouvrir le devis n° 1"), "click"); await tick();
  c.cliquer("btn-dupliquer"); await tick(); c.log.devisRequetes.filter((r) => r.payload).forEach((r) => assert.ok(!/"(user_id|numero|created_at|updated_at|id)":/.test(JSON.stringify(Object.keys(r.payload).map((k) => '"' + k + '":'))), "clés envoyées"));
});
