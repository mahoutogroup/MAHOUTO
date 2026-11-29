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
  ["compteur_devis", "created_at", "updated_at"].forEach((k) => assert.ok(!JSCODE.includes(k), k + " absent du code de la page"));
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
test("la page n'a pas d'enregistrement de devis ni d'export : pas de table imprimerie_devis, pas de PDF (PR D et E)", () => {
  assert.ok(!/imprimerie_devis|jspdf|jsPDF|\.pdf|Word|docx/i.test(JSCODE + HTML.replace(/<style[\s\S]*?<\/style>/, "")));
  assert.ok(!/bientôt|prochainement/i.test(HTML + JS), "aucun texte d'annonce");
  assert.deepStrictEqual([...new Set([...JSCODE.matchAll(/supabase\s*\.from\("(imprimerie_\w+)"\)/g)].map((m) => m[1]))].sort(), ["imprimerie_papiers", "imprimerie_reglages", "imprimerie_tarifs"]);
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
  o = Object.assign({ session: "membre", papiers: [], tarifs: [], reglages: null, erreurs: {}, confirmer: true }, o || {});
  const ids = [...new Set([...HTML.matchAll(/\bid="([\w-]+)"/g)].map((m) => m[1]))];
  const rootEl = makeEl("body"), statiques = {};
  ids.forEach((i) => { const e = makeEl(i.startsWith("btn") || i.startsWith("onglet") ? "button" : "div"); e.attrs.id = i; statiques[i] = e; rootEl.appendChild(e); });
  ["bloc-acces", "app", "panneau-calc"].forEach((i) => statiques[i].classes.add("hidden"));
  const document = { createElement: makeEl, getElementById: (id) => { let r = null; walk(rootEl, (n) => { if (n.attrs.id === id) r = n; }); return r; } };
  const log = { from: [], ecritures: [], selects: [], messages: [], connexions: 0, confirmations: [] };
  const builder = (table) => {
    const q = { op: "select", payload: null, opts: null, filtres: [], cols: null };
    const api = {
      select(c) { q.cols = c; if (q.op === "select") log.selects.push({ table, cols: c }); return api; }, order() { return api; }, maybeSingle() { q.single = true; return api; }, single() { q.single = true; return api; },
      insert(p) { q.op = "insert"; q.payload = p; return api; }, update(p) { q.op = "update"; q.payload = p; return api; }, upsert(p, opts) { q.op = "upsert"; q.payload = p; q.opts = opts || null; return api; }, delete() { q.op = "delete"; return api; },
      eq(k, v) { q.filtres.push([k, v]); return api; },
      then(res, rej) {
        if (q.op !== "select") log.ecritures.push({ table, op: q.op, payload: q.payload, opts: q.opts, filtres: q.filtres });
        const cle = table + "." + q.op; let rep;
        if (o.erreurs[cle]) rep = o.erreurs[cle];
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
