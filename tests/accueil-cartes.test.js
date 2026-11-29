/* Accueil (index.html) : cartes « L'Arbre à palabres » (discussions.html) et « Entre nous » (messages-prives.html) du bloc Modules.
   Texte seulement : liens et icônes inchangés ; barre du bas et pages internes gardent « Messages » / « Messages privés ». Lecture statique. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const HTML = read("index.html");
const card = (href) => { const m = new RegExp('<a class="card module-card" href="' + href.replace(".", "\\.") + '">([\\s\\S]*?)</a>').exec(HTML); assert.ok(m, "carte " + href); return m[1]; };
const h2 = (c) => /<h2>([^<]*)<\/h2>/.exec(c)[1], p = (c) => /<p>([^<]*)<\/p>/.exec(c)[1];

test("carte discussions.html : titre « L'Arbre à palabres » et sous-titre « Communautés, discussions et groupes en direct. »", () => {
  const c = card("discussions.html");
  assert.strictEqual(h2(c), "L'Arbre à palabres"); assert.strictEqual(p(c), "Communautés, discussions et groupes en direct.");
  assert.ok(!/Discussions, groupes|<h2>Messages<\/h2>/.test(HTML), "ancien texte disparu");
  assert.ok(/Guide de l'entrepreneur/.test(HTML) && !/’/.test(h2(c)), "même apostrophe droite que « Guide de l'entrepreneur »");
});
test("carte messages-prives.html : titre « Entre nous », sous-titre inchangé", () => {
  const c = card("messages-prives.html");
  assert.strictEqual(h2(c), "Entre nous"); assert.strictEqual(p(c), "Conversations 1-à-1, en toute confidentialité.");
  assert.ok(!/<h2>Messages privés<\/h2>/.test(HTML));
});
test("liens et icônes des deux cartes inchangés (flèche, ic-chat / ic-chat-lock)", () => {
  assert.strictEqual(card("discussions.html").replace(/<h2>[\s\S]*$/, "").replace(/\s+/g, " ").trim(), '<svg class="ico mc-arrow" aria-hidden="true"><use href="#ic-arrow"/></svg> <svg class="ico mc-ico" aria-hidden="true"><use href="#ic-chat"/></svg>');
  assert.strictEqual(card("messages-prives.html").replace(/<h2>[\s\S]*$/, "").replace(/\s+/g, " ").trim(), '<svg class="ico mc-arrow" aria-hidden="true"><use href="#ic-arrow"/></svg> <svg class="ico mc-ico" aria-hidden="true"><use href="#ic-chat-lock"/></svg>');
  assert.strictEqual((HTML.match(/href="discussions\.html"/g) || []).length >= 2 && (HTML.match(/<a class="card module-card" href="messages-prives\.html">/g) || []).length, 1);
});
test("ne change pas : barre du bas « Messages » vers discussions.html, compteur du profil, pages internes, brand.js sans règle sur ces mots", () => {
  assert.match(HTML, /<a class="nav-item" href="discussions\.html">[\s\S]*?Messages[\s\S]*?<\/a>/, "barre du bas");
  assert.match(HTML, /id="label-messages">Messages</, "compteur du profil");
  const mp = read("messages-prives.html"); assert.match(mp, /<title>Messages privés — /); assert.match(mp, /<h1[^>]*>[^<]*Messages privés/);
  assert.ok(!/palabres|Entre nous/.test(mp), "page interne inchangée");
  const brand = read("brand.js"); assert.ok(!/Messages|Discussions|palabres|Entre nous/.test(brand), "aucune règle de marque sur ces libellés : MAJESTÉ PRESSE reprend les mêmes textes");
  assert.match(read("sw.js"), /const CACHE_NAME = "mahoutoplus-shell-v(149|1[5-9]\d)";/);
});

test("carte « Gestion de l'imprimerie » : lien vers imprimerie.html, même structure que les autres cartes (h2 + p), après le métré", () => {
  const c = card("imprimerie.html");
  assert.strictEqual(h2(c), "Gestion de l'imprimerie"); assert.strictEqual(p(c), "Tarifs et devis pour imprimeurs.");
  assert.ok(/<svg class="ico mc-arrow" aria-hidden="true"><use href="#ic-arrow"\/><\/svg>\s*<svg class="ico mc-ico" aria-hidden="true"><use href="#ic-printer"\/><\/svg>/.test(c));
  assert.ok(HTML.indexOf('href="metre.html"') < HTML.indexOf('href="imprimerie.html"'));
});
