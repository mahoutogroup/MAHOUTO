/* Garde-fous statiques de imprimerie-entete.sql (six colonnes de l'en-tête des devis), de son retour arrière et de sa vérification (PR G du module imprimerie).
   Lecture de fichiers UNIQUEMENT : aucun SQL n'est exécuté ici. (L'exécution réelle sur PostgreSQL a été faite hors dépôt : voir le rapport de la PR.) */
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
const raw = read("imprimerie-entete.sql"), sql = strip(raw);
const rbRaw = read("imprimerie-entete-rollback.sql"), rb = strip(rbRaw);
const vfRaw = read("imprimerie-entete-verification.sql"), vf = strip(vfRaw);
const COLS = ["entreprise_nom", "entreprise_telephone", "entreprise_adresse", "entreprise_mentions", "devis_validite_jours", "devis_conditions"];
function blocks(text) { const parts = text.split(/^-- BLOC (\d+) - /m); const out = []; for (let i = 1; i < parts.length; i += 2) out.push({ n: Number(parts[i]), body: parts[i + 1] }); return out; }
const bloc = (n) => blocks(raw).find((b) => b.n === n).body;

test("blocs 1 à 4, dans l'ordre, courts (une trentaine de lignes au plus), expliqués dans l'en-tête avec l'ordre d'exécution", () => {
  const b = blocks(raw); assert.deepStrictEqual(b.map((x) => x.n), [1, 2, 3, 4]);
  b.forEach((x) => { assert.ok(x.body.split("\n").length <= 36, "bloc " + x.n + " : " + x.body.split("\n").length + " lignes"); assert.ok(!/^-- BLOC \d/m.test(x.body)); });
  const head = raw.slice(0, raw.indexOf("-- BLOC 1 - "));
  assert.match(head, /BLOC PAR BLOC, DANS L ORDRE/); assert.match(head, /AVANT la fusion/); assert.match(head, /BLOCS : 1 prerequis \(ne modifie rien\) - 2 colonnes - 3 contraintes - 4 droits/);
  assert.match(head, /imprimerie-entete-rollback\.sql/); assert.match(head, /imprimerie-entete-verification\.sql/); assert.match(head, /AUCUNE politique nouvelle/); assert.match(head, /aucune donnee ajoutee/); assert.match(head, /compteur de devis reste non modifiable/);
});
test("conventions de l'éditeur mobile (3 fichiers) : lignes ≤ 105, commentaires sans apostrophe et seuls sur leur ligne, $$ appariés, aucun secret ni e-mail, aucune donnée réelle", () => {
  [["imprimerie-entete.sql", raw], ["imprimerie-entete-rollback.sql", rbRaw], ["imprimerie-entete-verification.sql", vfRaw]].forEach(([nom, t]) => {
    t.split("\n").forEach((l, i) => { assert.ok(l.length <= 105, nom + " ligne " + (i + 1) + " : " + l.length); if (/^\s*--/.test(l)) assert.ok(!/'/.test(l), nom + " : apostrophe dans un commentaire : " + l); else assert.ok(!/--/.test(l.replace(/'[^']*'/g, "")), nom + " : commentaire en fin de ligne (ligne " + (i + 1) + ")"); });
    assert.strictEqual((t.match(/\$\$/g) || []).length % 2, 0, nom); assert.ok(!/eyJ|sk_live|sk_test|apikey|password/i.test(t) && !/[A-Za-z0-9._-]+@[A-Za-z0-9-]+\.[a-z]{2,}/.test(t), nom + " : aucun secret ni e-mail");
    assert.ok(!/like\s+'%/i.test(t), nom + " : pas de LIKE %…%");
  });
});
test("BLOC 1 : prérequis qui ne modifie rien (table présente, colonne existante d'un autre type refusée)", () => {
  const b1 = squash(strip(bloc(1)));
  assert.match(b1, /to_regclass\('public\.imprimerie_reglages'\) is null/); assert.match(b1, /executez d abord imprimerie\.sql/); assert.match(b1, /data_type <> 'text'/); assert.match(b1, /data_type <> 'integer'/);
  COLS.forEach((c) => assert.ok(b1.includes(c), c)); assert.ok(!/\b(create|alter|insert|update|delete|drop|grant|revoke)\b/i.test(b1.replace(/raise exception '[^']*'/g, "")), "le bloc 1 ne modifie rien");
});
test("BLOC 2 : six colonnes, if not exists, TOUTES nullables, sans valeur par défaut, bons types", () => {
  const b2 = strip(bloc(2)); const adds = [...b2.matchAll(/alter table public\.imprimerie_reglages add column if not exists (\w+) (\w+);/g)].map((m) => [m[1], m[2]]);
  assert.deepStrictEqual(adds, [["entreprise_nom", "text"], ["entreprise_telephone", "text"], ["entreprise_adresse", "text"], ["entreprise_mentions", "text"], ["devis_validite_jours", "integer"], ["devis_conditions", "text"]]);
  assert.strictEqual((b2.match(/alter table/g) || []).length, 6); assert.ok(!/\bnot null\b|\bdefault\b|\bprimary\b|\bunique\b|\breferences\b/i.test(b2), "nullable, sans défaut");
});
test("BLOC 3 : trois contraintes check relançables (drop if exists puis add), longueurs 120/60/200/300/500, validité 1 à 365, contrôle interdit, retour à la ligne permis dans mentions et conditions seulement", () => {
  const b3 = squash(strip(bloc(3)));
  ["entete", "textes", "validite"].forEach((n) => { assert.ok(b3.includes("drop constraint if exists imprimerie_reglages_" + n + "_chk;"), n); assert.ok(b3.indexOf("drop constraint if exists imprimerie_reglages_" + n + "_chk") < b3.indexOf("add constraint imprimerie_reglages_" + n + "_chk"), "drop avant add : " + n); });
  assert.strictEqual((b3.match(/add constraint/g) || []).length, 3); assert.ok(!/drop constraint(?! if exists)/.test(b3));
  const defs = Object.fromEntries(["entete", "textes", "validite"].map((n) => [n, new RegExp("add constraint imprimerie_reglages_" + n + "_chk (check .*?;)(?= alter table|$)").exec(b3)[1]]));
  assert.ok(defs.entete.includes("char_length(entreprise_nom) <= " + U.MAX_ENTREPRISE_NOM) && defs.entete.includes("char_length(entreprise_telephone) <= " + U.MAX_ENTREPRISE_TELEPHONE) && defs.entete.includes("char_length(entreprise_adresse) <= " + U.MAX_ENTREPRISE_ADRESSE));
  ["entreprise_nom", "entreprise_telephone", "entreprise_adresse"].forEach((c) => { assert.ok(defs.entete.includes(c + " !~ '[[:cntrl:]]'"), c + " : aucun caractère de contrôle, pas de saut de ligne"); assert.ok(defs.entete.includes(c + " is null or"), c + " : null accepté"); });
  assert.ok(defs.textes.includes("char_length(entreprise_mentions) <= " + U.MAX_ENTREPRISE_MENTIONS) && defs.textes.includes("char_length(devis_conditions) <= " + U.MAX_DEVIS_CONDITIONS));
  ["entreprise_mentions", "devis_conditions"].forEach((c) => { assert.ok(defs.textes.includes("replace(" + c + ", chr(10), '') !~ '[[:cntrl:]]'"), c + " : seul le saut de ligne est permis"); assert.ok(defs.textes.includes(c + " is null or"), c); });
  assert.strictEqual(defs.validite, "check (devis_validite_jours is null or devis_validite_jours between " + U.MIN_VALIDITE_JOURS + " and " + U.MAX_VALIDITE_JOURS + ");");
  assert.ok(!/alter table (?!public\.imprimerie_reglages\s)/i.test(b3), "une seule table");
});
test("BLOC 4 : droits par colonne : insert ET update sur les six colonnes pour authenticated, rien pour anon ni public, jamais compteur_devis, dates ni user_id", () => {
  const b4 = squash(strip(bloc(4)));
  const g = [...b4.matchAll(/grant (insert|update) \(([^)]*)\) on public\.imprimerie_reglages to (\w+);/g)].map((m) => [m[1], m[2].split(",").map((x) => x.trim()), m[3]]);
  assert.deepStrictEqual(g.map((x) => x[0]), ["insert", "update"]); g.forEach((x) => { assert.deepStrictEqual(x[1], COLS); assert.strictEqual(x[2], "authenticated"); }); assert.strictEqual((b4.match(/\bgrant\b/g) || []).length, 2);
  assert.ok(!/anon|public,|to public|PUBLIC|service_role/.test(b4.replace(/public\.imprimerie_reglages/g, "")), "rien pour anon ni public");
  assert.ok(!/compteur_devis|created_at|updated_at|user_id|\brevoke\b|\bselect\b|\bdelete\b/.test(b4), "le compteur et les dates ne sont jamais accordés");
  assert.ok(!/grant (select|all)/i.test(sql), "la lecture est déjà couverte par le droit select de la table (imprimerie.sql)"); assert.match(read("imprimerie.sql"), /grant select, delete on public\.imprimerie_reglages to authenticated;/);
});
test("AUCUNE donnée, table, politique, trigger, fonction ni index : le fichier ne fait qu'ajouter des colonnes, des contraintes et des droits ; il relance sans erreur", () => {
  assert.ok(!/\b(insert\s+into|update\s+public|delete\s+from|truncate|copy)\b/i.test(sql), "aucune écriture de données");
  assert.ok(!/\bcreate\s+(table|policy|trigger|function|index|or replace|role|schema)\b/i.test(sql), "rien de créé hors colonnes et contraintes");
  assert.ok(!/\b(enable row level security|disable row level security|drop (table|policy|trigger|function|column))\b/i.test(sql));
  assert.ok(!/is_admin|service_role|security definer/i.test(sql), "aucun accès administrateur");
  assert.strictEqual((sql.match(/\bdrop constraint if exists\b/g) || []).length, 3);
});
test("imprimerie.sql et les SQL existants ne sont PAS modifiés : ils ne connaissent pas les six colonnes ; les noms en _chk gardent imprimerie-verification.sql entièrement vrai (23 contraintes nommées check)", () => {
  ["imprimerie.sql", "imprimerie-rollback.sql", "imprimerie-verification.sql", "imprimerie-types-papier.sql", "imprimerie-types-papier-rollback.sql", "imprimerie-types-papier-verification.sql"].forEach((f) => COLS.forEach((c) => assert.ok(!read(f).includes(c), f + " ne cite pas " + c)));
  assert.match(squash(read("imprimerie-verification.sql")), /k\.conname like 'imprimerie\\_%\\_check'\) = 23 as contraintes_check_presentes/);
  const noms = [...sql.matchAll(/add constraint (\w+)/g)].map((m) => m[1]); assert.deepStrictEqual(noms, ["imprimerie_reglages_entete_chk", "imprimerie_reglages_textes_chk", "imprimerie_reglages_validite_chk"]); noms.forEach((n) => assert.ok(!/_check$/.test(n), n));
});
test("retour arrière : avertissement, confirmation NON, puis contraintes, droits et six colonnes ; relançable ; ne touche rien d'autre", () => {
  assert.match(rbRaw, /ATTENTION : ce retour arriere EFFACE les six informations de l en-tete/); assert.match(rbRaw, /confirmation constant text := 'NON'/); assert.match(rbRaw, /if confirmation <> 'OUI' then[\s\S]*?raise exception/);
  assert.deepStrictEqual(blocks(rbRaw).map((x) => x.n), [1, 2, 3, 4]); assert.match(rbRaw, /BLOCS : 1 confirmation - 2 contraintes - 3 droits - 4 colonnes/);
  ["entete", "textes", "validite"].forEach((n) => assert.ok(rb.includes("drop constraint if exists imprimerie_reglages_" + n + "_chk;"), n));
  COLS.forEach((c) => assert.ok(rb.includes("drop column if exists " + c + ";"), c)); assert.strictEqual((rb.match(/drop column/g) || []).length, 6);
  assert.match(squash(rb), /revoke insert \(entreprise_nom, entreprise_telephone, entreprise_adresse, ' \|\| 'entreprise_mentions, devis_validite_jours, devis_conditions\) ' \|\| 'on public\.imprimerie_reglages from authenticated'/); assert.match(squash(rb), /revoke update \(/);
  assert.ok(!/delete\s+from|truncate|drop table|drop policy|drop function|drop trigger|compteur_devis/i.test(rb.replace(/'[^']*'/g, "''")), "rien d'autre n'est touché");
  assert.ok(rb.indexOf("revoke insert") < rb.indexOf("drop column") && rb.indexOf("drop constraint") < rb.indexOf("drop column"), "droits et contraintes avant les colonnes");
});
test("vérification : UNE requête de lecture seule, une ligne de booléens couvrant colonnes, contraintes, droits des membres, compteur, anon/public, RLS, 16 politiques, aucune politique is_admin", () => {
  assert.strictEqual((vf.match(/^select\b/gm) || []).length, 1); assert.ok(!/\b(insert|update|delete|create|drop|alter|grant|revoke|truncate)\b/i.test(vf.replace(/'[^']*'/g, "")), "lecture seule");
  const S = squash(vf);
  ["six_colonnes_bon_type", "six_colonnes_facultatives", "trois_contraintes_presentes", "longueurs_nom_telephone_adresse", "longueurs_mentions_conditions", "validite_jusqu_a_365", "membres_peuvent_inserer", "membres_peuvent_modifier", "membres_peuvent_lire",
    "compteur_non_modifiable_par_les_membres", "compteur_non_inserable_par_les_membres", "aucun_droit_de_colonne_anon_public", "rls_toujours_active_sur_les_4", "seize_politiques_toujours_la", "aucune_politique_is_admin"].forEach((c) => assert.ok(S.includes(" as " + c), c));
  assert.match(S, /not has_column_privilege\('authenticated', 'public\.imprimerie_reglages', 'compteur_devis', 'update'\)/); assert.match(S, /grantee in \('anon', 'PUBLIC'\)/); assert.match(S, /= 16 as seize_politiques_toujours_la/); assert.match(S, /= 4 as rls_toujours_active_sur_les_4/); assert.match(S, /position\('is_admin'/);
  ["insert", "update", "select"].forEach((op) => assert.ok(S.includes("has_column_privilege('authenticated', 'public.imprimerie_reglages', c, '" + op + "')"), op));
  COLS.forEach((c) => assert.ok(vf.includes("'" + c + "'"), c));
});
test("les limites du SQL sont celles de la page (une seule source de vérité côté page : imprimerie-utils.js)", () => {
  assert.deepStrictEqual(U.COLONNES_ENTETE, COLS); assert.deepStrictEqual([U.MAX_ENTREPRISE_NOM, U.MAX_ENTREPRISE_TELEPHONE, U.MAX_ENTREPRISE_ADRESSE, U.MAX_ENTREPRISE_MENTIONS, U.MAX_DEVIS_CONDITIONS, U.MIN_VALIDITE_JOURS, U.MAX_VALIDITE_JOURS], [120, 60, 200, 300, 500, 1, 365]);
  assert.ok(!/imprimerie-entete/.test(read("sw.js")), "les fichiers SQL ne sont pas précachés");
});
