/* Garde-fous statiques de imprimerie-types-papier.sql (types couche et bristol), de son retour arrière et de sa vérification (PR D du module imprimerie).
   Lecture de fichiers UNIQUEMENT : aucun SQL n'est exécuté. Modèle : tests/imprimerie-sql.test.js. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const U = require("../imprimerie-utils");

const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const strip = (sql) => sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
const squash = (t) => t.replace(/\s+/g, " ").trim();
const raw = read("imprimerie-types-papier.sql"), sql = strip(raw);
const rbRaw = read("imprimerie-types-papier-rollback.sql"), rb = strip(rbRaw);
const vfRaw = read("imprimerie-types-papier-verification.sql"), vf = strip(vfRaw);
const NOSQL = (t) => t.replace(/\$\$[\s\S]*?\$\$/g, "$$ $$");
const NOUVEAUX = ["simple", "cb", "cfb", "cf", "couche", "bristol", "carton", "autre"], ANCIENS = ["simple", "cb", "cfb", "cf", "carton", "autre"];
function blocks(text) { const parts = text.split(/^-- BLOC (\d+) - /m); const out = []; for (let i = 1; i < parts.length; i += 2) out.push({ n: Number(parts[i]), body: parts[i + 1] }); return out; }
const listeDe = (t) => [...(/check \(type in \(([^)]*)\)\)/.exec(squash(t)) || [])[1].matchAll(/'([a-z]+)'/g)].map((m) => m[1]);

test("blocs : 1 (prérequis) et 2 (contrainte), courts (une trentaine de lignes au plus), listés dans l'en-tête, autonomes", () => {
  const b = blocks(raw); assert.deepStrictEqual(b.map((x) => x.n), [1, 2]);
  b.forEach((x) => { assert.ok(x.body.split("\n").length <= 32, "bloc " + x.n + " : " + x.body.split("\n").length + " lignes"); assert.ok(!/^-- BLOC \d/m.test(x.body)); });
  const head = raw.slice(0, raw.indexOf("-- BLOC 1 - ")); assert.match(head, /BLOC PAR BLOC/); assert.match(head, /AVANT la fusion/); assert.match(head, /imprimerie\.sql et imprimerie-verification\.sql ne sont\s*--\s*pas modifies/); assert.match(head, /Ce fichier fait foi/);
  assert.match(head, /BLOCS : 1 prerequis/); assert.match(head, /Retour arriere : imprimerie-types-papier-rollback\.sql/); assert.match(head, /imprimerie-types-papier-verification\.sql/);
});
test("conventions de l'éditeur mobile : lignes ≤ 105, commentaires sans apostrophe et seuls sur leur ligne, $$ appariés, aucun secret", () => {
  [["imprimerie-types-papier.sql", raw], ["imprimerie-types-papier-rollback.sql", rbRaw], ["imprimerie-types-papier-verification.sql", vfRaw]].forEach(([nom, t]) => {
    t.split("\n").forEach((l, i) => { assert.ok(l.length <= 105, nom + " ligne " + (i + 1) + " : " + l.length); if (/^\s*--/.test(l)) assert.ok(!/'/.test(l), nom + " : apostrophe dans un commentaire : " + l); else assert.ok(!/--/.test(l.replace(/'[^']*'/g, "")), nom + " : commentaire en fin de ligne (ligne " + (i + 1) + ")"); });
    assert.strictEqual((t.match(/\$\$/g) || []).length % 2, 0, nom); assert.ok(!/eyJ|sk_live|sk_test|apikey|password|@[a-z0-9-]+\.[a-z]{2,}/i.test(t), nom + " : aucun secret ni e-mail");
  });
});
test("BLOC 1 : prérequis sans rien modifier (table et contrainte attendues, message clair)", () => {
  const b1 = squash(strip(blocks(raw)[0].body));
  assert.match(b1, /to_regclass\('public\.imprimerie_papiers'\) is null/); assert.match(b1, /conname = 'imprimerie_papiers_type_check'/); assert.match(b1, /conrelid = to_regclass\('public\.imprimerie_papiers'\)/); assert.match(b1, /executez d abord imprimerie\.sql/);
  assert.ok(!/\b(create|alter|insert|update|delete|drop|grant|revoke)\b/i.test(b1.replace(/raise exception '[^']*'/g, "")), "le bloc 1 ne modifie rien");
});
test("BLOC 2 : la même liste PLUS couche et bristol, par drop constraint if exists puis add constraint ; rien d'autre n'est touché", () => {
  assert.deepStrictEqual(listeDe(sql), NOUVEAUX); assert.ok(NOUVEAUX.length === 8 && ANCIENS.every((t) => NOUVEAUX.includes(t)) && ["couche", "bristol"].every((t) => NOUVEAUX.includes(t)));
  const b2 = squash(strip(blocks(raw)[1].body.split("\n").slice(1).join("\n"))); assert.strictEqual(b2, "alter table public.imprimerie_papiers drop constraint if exists imprimerie_papiers_type_check; alter table public.imprimerie_papiers add constraint imprimerie_papiers_type_check check (type in ('simple', 'cb', 'cfb', 'cf', 'couche', 'bristol', 'carton', 'autre'));");
  assert.deepStrictEqual(listeDe(read("imprimerie.sql").match(/add constraint imprimerie_papiers_type_check[\s\S]*?;/)[0]), ANCIENS, "imprimerie.sql n'est pas modifié : les six anciens types");
  assert.deepStrictEqual(listeDe(rb.match(/add constraint imprimerie_papiers_type_check[\s\S]*?;/)[0]), ANCIENS, "le retour arrière revient aux six types d'origine");
  assert.deepStrictEqual(U.TYPES_PAPIER, NOUVEAUX, "les types de la page sont ceux du nouveau SQL (l'ancien imprimerie.sql n'en connaît que six)");
  assert.ok(!/\b(create (table|function|trigger|policy|index)|drop (table|function|trigger|policy|column)|alter (function|policy))\b/i.test(sql), "rien d'autre que la contrainte");
  assert.ok(!/alter table (?!public\.imprimerie_papiers\s)/i.test(sql), "une seule table"); assert.strictEqual((sql.match(/alter table/g) || []).length, 2);
});
test("AUCUNE donnée : aucun insert, aucune mise à jour, aucune suppression de données dans le SQL principal ; relançable (drop constraint if exists)", () => {
  assert.ok(!/\b(insert\s+into|update\s+\w|delete\s+from|truncate|copy)\b/i.test(sql), "aucune écriture de données");
  assert.ok(/drop constraint if exists imprimerie_papiers_type_check/.test(sql)); assert.ok(!/drop constraint(?! if exists)/.test(sql));
  [rb, vf].forEach((t) => assert.ok(!/\binsert\s+into\b/i.test(t), "aucun insert"));
});
test("rollback : avertissement, confirmation NON, couche et bristol deviennent autre (aucune ligne supprimée), puis ancienne contrainte ; relançable", () => {
  assert.match(rbRaw, /ATTENTION : les papiers de type couche et bristol deviennent de type autre/); assert.match(rbRaw, /Aucune ligne n est supprimee/);
  assert.match(rbRaw, /confirmation constant text := 'NON'/); assert.match(rbRaw, /if confirmation <> 'OUI' then[\s\S]*?raise exception/);
  assert.deepStrictEqual(blocks(rbRaw).map((x) => x.n), [1, 2, 3]);
  assert.match(squash(rb), /update public\.imprimerie_papiers set type = 'autre' where type in \('couche', 'bristol'\);/);
  assert.ok(!/\bdelete\s+from|\btruncate\b|drop table|drop function|drop column/i.test(rb), "aucune ligne supprimée");
  assert.ok(rb.indexOf("update public.imprimerie_papiers") < rb.indexOf("add constraint imprimerie_papiers_type_check"), "conversion AVANT l'ancienne contrainte");
  assert.match(rb, /drop constraint if exists imprimerie_papiers_type_check/); assert.strictEqual((rb.match(/update\s+public/g) || []).length, 1, "une seule mise à jour : couche et bristol");
  assert.ok(!/alter table (?!public\.imprimerie_papiers\s)/i.test(rb), "une seule table");
});
test("vérification : UNE requête de lecture seule, une ligne de booléens : contrainte, 8 valeurs et pas d'autres, RLS sur les 4 tables, 16 politiques", () => {
  assert.strictEqual((vf.match(/^select\b/gm) || []).length, 1); assert.ok(!/\b(insert|update|delete|create|drop|alter|grant|revoke|truncate)\b/i.test(vf.replace(/'[^']*'/g, "")), "lecture seule");
  const S = squash(vf);
  ["contrainte_presente", "six_anciens_types_acceptes", "couche_et_bristol_acceptes", "exactement_huit_valeurs", "rls_toujours_active_sur_les_4", "seize_politiques_toujours_la"].forEach((c) => assert.ok(S.includes(" as " + c), c));
  NOUVEAUX.forEach((t) => assert.ok(S.includes("position('''" + t + "''' in pg_get_constraintdef(k.oid)) > 0"), "valeur citée : " + t));
  assert.match(S, /replace\(pg_get_constraintdef\(k\.oid\), '::text', ''\)\)\) \/ 6 = 8/, "exactement huit valeurs"); assert.match(S, /relrowsecurity/); assert.match(S, /= 4 as rls_toujours_active_sur_les_4/); assert.match(S, /= 16 as seize_politiques_toujours_la/);
});
test("le nouveau SQL ne change rien d'autre : aucun autre fichier SQL modifié par cette PR, la page seule le connaît", () => {
  ["imprimerie.sql", "imprimerie-rollback.sql", "imprimerie-verification.sql"].forEach((f) => assert.ok(!/couche|bristol/.test(read(f)), f + " n'est pas modifié"));
  fs.readdirSync(root).filter((f) => f.endsWith(".sql") && !f.startsWith("imprimerie-types-papier")).forEach((f) => assert.ok(!/imprimerie_papiers_type_check[\s\S]*bristol/.test(read(f)), f));
  const sw = read("sw.js"); assert.ok(!/types-papier/.test(sw), "les fichiers SQL ne sont pas précachés");
});
