/* Garde-fous statiques de imprimerie.sql, de son retour arrière et de son SQL de vérification (PR B du module imprimerie).
   Exécution : node --test tests/imprimerie-sql.test.js — lecture de fichiers UNIQUEMENT : aucun SQL n'est exécuté,
   aucune base n'est touchée. Modèle : tests/institut-sql.test.js. Aucune donnée réelle : le dépôt est public. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const Calc = require("../imprimerie-calc");

const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const strip = (sql) => sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
const raw = read("imprimerie.sql"), sql = strip(raw);
const rbRaw = read("imprimerie-rollback.sql"), rb = strip(rbRaw);
const vfRaw = read("imprimerie-verification.sql"), vf = strip(vfRaw);
const TABLES = ["imprimerie_reglages", "imprimerie_papiers", "imprimerie_tarifs", "imprimerie_devis"];
const OPS = ["select", "insert", "update", "delete"];
const NOSQL = sql.replace(/\$\$[\s\S]*?\$\$/g, "$$ $$");           // sans le corps des fonctions et des blocs do
const squash = (t) => t.replace(/\s+/g, " ").trim();
const fn = (name) => { const m = new RegExp("create or replace function public\\." + name + "\\(\\)[\\s\\S]*?\\$\\$;", "").exec(sql); assert.ok(m, "fonction " + name); return squash(m[0]); };
const policy = (table, op) => { const m = new RegExp('create policy "' + table + "_" + op + '" on public\\.' + table + "[\\s\\S]*?;").exec(sql); assert.ok(m, "politique " + table + "_" + op); return squash(m[0]); };
function blocks(text) { const parts = text.split(/^-- BLOC (\d+) - /m); const out = []; for (let i = 1; i < parts.length; i += 2) out.push({ n: Number(parts[i]), body: parts[i + 1] }); return out; }
const tableDef = (t) => { const m = new RegExp("create table if not exists public\\." + t + " \\(([\\s\\S]*?)\\n\\);").exec(sql); assert.ok(m, t); return squash(m[1]); };

test("blocs numérotés 1 à 11, dans l'ordre, courts, listés dans l'en-tête, chacun autonome", () => {
  const b = blocks(raw);
  assert.deepStrictEqual(b.map((x) => x.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  b.forEach((x) => { assert.ok(x.body.split("\n").length <= 130, "bloc " + x.n + " trop long : " + x.body.split("\n").length + " lignes"); assert.ok(!/^-- BLOC \d/m.test(x.body), "bloc " + x.n + " contient le début d'un autre bloc"); });
  const head = raw.slice(0, raw.indexOf("-- BLOC 1 - "));
  for (let n = 1; n <= 11; n++) assert.ok(new RegExp("--   BLOC " + n + "\\s+-").test(head), "en-tête : bloc " + n);
  assert.match(head, /BLOC PAR BLOC/); assert.match(head, /AVANT la fusion/); assert.match(head, /AUCUNE donnee/);
});
test("conventions de l'éditeur mobile : lignes ≤ 105, commentaires sans apostrophe et seuls sur leur ligne, $$ appariés, aucun LIKE %…%", () => {
  [["imprimerie.sql", raw], ["imprimerie-rollback.sql", rbRaw], ["imprimerie-verification.sql", vfRaw]].forEach(([nom, t]) => {
    t.split("\n").forEach((l, i) => { assert.ok(l.length <= 105, nom + " ligne " + (i + 1) + " : " + l.length + " caractères"); if (/^\s*--/.test(l)) assert.ok(!/'/.test(l), nom + " : apostrophe dans un commentaire : " + l); else assert.ok(!/--/.test(l.replace(/'[^']*'/g, "")), nom + " : commentaire en fin de ligne de code (ligne " + (i + 1) + ")"); });
    assert.strictEqual((t.match(/\$\$/g) || []).length % 2, 0, nom + " : $$ apparié"); assert.ok(!/like\s+'%/i.test(t), nom + " : pas de LIKE %…%");
  });
  assert.ok(!/eyJ|sk_live|sk_test|apikey|password/i.test(raw + rbRaw + vfRaw), "aucune clé ni secret");
  assert.ok(!/[A-Za-z0-9._-]+@[A-Za-z0-9-]+\.[a-z]{2,}/.test(raw + rbRaw + vfRaw), "aucune adresse e-mail");
});
test("BLOC 1 : prérequis sans rien modifier (auth.users, auth.uid/jwt/role, gen_random_uuid, tables existantes d'un autre schéma)", () => {
  const b1 = squash(strip(blocks(raw)[0].body));
  assert.match(b1, /to_regclass\('auth\.users'\) is null/); assert.match(b1, /to_regprocedure\('auth\.uid\(\)'\) is null/); assert.match(b1, /auth\.jwt\(\)/); assert.match(b1, /gen_random_uuid\(\)/);
  assert.match(b1, /column_name = 'user_id'/); assert.match(b1, /existe avec un autre schema/);
  assert.ok(!/\b(create|alter|insert|update|delete|drop|grant|revoke)\b/i.test(b1.replace(/raise exception '[^']*'/g, "")), "le bloc 1 ne modifie rien");
});

test("les 4 tables : colonnes, types, valeurs par défaut (spécification)", () => {
  const rg = tableDef("imprimerie_reglages");
  assert.match(rg, /user_id uuid primary key default auth\.uid\(\) references auth\.users\(id\) on delete cascade/);
  ["surplus_defaut integer not null default 0", "arrondi_prix integer not null default 25", "mode_prix text,", "valeur_prix_bp integer,", "prix_minimum_devis integer,", "feuille_largeur integer not null default 650", "feuille_hauteur integer not null default 1000", "marge_gauche integer not null default 0", "marge_droite integer not null default 0", "pince integer not null default 0", "queue integer not null default 0", "ecart integer not null default 0", "compteur_devis integer not null default 0", "created_at timestamptz not null default now()", "updated_at timestamptz not null default now()"].forEach((c) => assert.ok(rg.includes(c), "reglages : " + c));
  const pp = tableDef("imprimerie_papiers");
  ["id uuid primary key default gen_random_uuid()", "user_id uuid not null default auth.uid() references auth.users(id) on delete cascade", "nom text not null", "type text not null default 'simple'", "grammage integer,", "largeur_mm integer not null", "hauteur_mm integer not null", "mode_prix text not null default 'feuille'", "prix integer not null", "actif boolean not null default true", "created_at timestamptz", "updated_at timestamptz"].forEach((c) => assert.ok(pp.includes(c), "papiers : " + c));
  const tf = tableDef("imprimerie_tarifs");
  ["user_id uuid not null default auth.uid() references auth.users(id) on delete cascade", "code text not null", "config jsonb not null default '{}'::jsonb", "actif boolean not null default true", "updated_at timestamptz not null default now()", "primary key (user_id, code)"].forEach((c) => assert.ok(tf.includes(c), "tarifs : " + c));
  const dv = tableDef("imprimerie_devis");
  ["id uuid primary key default gen_random_uuid()", "user_id uuid not null default auth.uid() references auth.users(id) on delete cascade", "numero integer not null", "titre text not null default ''", "client_nom text not null default ''", "statut text not null default 'brouillon'", "carnets integer not null", "cout bigint not null", "prix_total bigint,", "resultat bigint,", "version_calcul text not null default '1'", "entrees jsonb not null default '{}'::jsonb", "tarifs_utilises jsonb not null default '{}'::jsonb", "resultat_detail jsonb not null default '{}'::jsonb", "created_at timestamptz", "updated_at timestamptz"].forEach((c) => assert.ok(dv.includes(c), "devis : " + c));
  assert.strictEqual((sql.match(/references auth\.users\(id\) on delete cascade/g) || []).length, 4, "4 clés étrangères en cascade");
  assert.strictEqual((sql.match(/user_id uuid (?:not null )?(?:primary key )?default auth\.uid\(\)/g) || []).length, 4, "user_id par défaut auth.uid() sur les 4 tables");
  assert.ok(!/imprimerie_clients|references public\./.test(sql), "aucune table clients, aucune autre clé étrangère");
});
test("contraintes check : bornes alignées sur les constantes de imprimerie-calc.js", () => {
  const L = Calc.LIMITES, S = squash(sql);
  assert.strictEqual(L.MAX_DIMENSION, 5000); assert.strictEqual(L.MAX_MONTANT, 1000000000); assert.strictEqual(L.MAX_CARNETS, 100000);
  const cs = (name) => { const m = new RegExp("add constraint " + name + "\\s+(?:check|unique)[\\s\\S]*?;").exec(sql); assert.ok(m, "contrainte " + name); return squash(m[0]); };
  assert.match(cs("imprimerie_reglages_surplus_check"), /between 0 and 100000/); assert.match(cs("imprimerie_reglages_arrondi_check"), /in \(25, 50, 100\)/);
  assert.match(cs("imprimerie_reglages_mode_check"), /in \('marge', 'majoration'\)/); assert.match(cs("imprimerie_reglages_valeur_check"), /between 0 and 100000/);
  assert.match(cs("imprimerie_reglages_minimum_check"), new RegExp("between 0 and " + L.MAX_MONTANT));
  assert.match(cs("imprimerie_reglages_feuille_check"), new RegExp("feuille_largeur between 1 and " + L.MAX_DIMENSION + " and feuille_hauteur between 1 and " + L.MAX_DIMENSION));
  assert.match(cs("imprimerie_reglages_marges_check"), new RegExp("(between 0 and " + L.MAX_DIMENSION + "[\\s\\S]*){5}")); assert.match(cs("imprimerie_reglages_compteur_check"), /compteur_devis >= 0/);
  assert.match(cs("imprimerie_papiers_nom_check"), /char_length\(btrim\(nom\)\) between 1 and 80/); assert.match(cs("imprimerie_papiers_type_check"), /in \('simple', 'cb', 'cfb', 'cf', 'carton', 'autre'\)/);
  assert.match(cs("imprimerie_papiers_format_check"), new RegExp("largeur_mm between 1 and " + L.MAX_DIMENSION + " and hauteur_mm between 1 and " + L.MAX_DIMENSION)); assert.match(cs("imprimerie_papiers_mode_check"), /in \('feuille', 'rame'\)/);
  assert.match(cs("imprimerie_papiers_prix_check"), new RegExp("between 0 and " + L.MAX_MONTANT)); assert.match(cs("imprimerie_papiers_grammage_check"), /grammage is null or grammage between 0 and/); assert.match(cs("imprimerie_papiers_nom_unique"), /unique \(user_id, nom\)/);
  assert.match(cs("imprimerie_tarifs_code_check"), /'couverture', 'calque', 'plaque', 'impression', 'numerotation', 'finition', 'coupe', 'saisie'/);
  assert.match(cs("imprimerie_devis_numero_check"), /numero >= 1/); assert.match(cs("imprimerie_devis_numero_unique"), /unique \(user_id, numero\)/); assert.match(cs("imprimerie_devis_statut_check"), /in \('brouillon', 'envoye', 'accepte', 'refuse'\)/);
  assert.match(cs("imprimerie_devis_carnets_check"), new RegExp("between 1 and " + L.MAX_CARNETS)); assert.match(cs("imprimerie_devis_montants_check"), /cout between 0 and 10000000000/); assert.match(cs("imprimerie_devis_textes_check"), /char_length\(titre\) <= 120[\s\S]*char_length\(client_nom\) <= 120/);
  assert.match(cs("imprimerie_devis_version_check"), /between 1 and 20/);
  assert.ok(/nom !~ '\[\[:cntrl:\]\]'/.test(S) && /titre !~ '\[\[:cntrl:\]\]'/.test(S), "pas de caractère de contrôle dans les textes");
});
test("plafond de taille des jsonb : objet JSON seulement ; config 8 Ko, colonnes des devis 64 Ko", () => {
  const S = squash(sql);
  assert.match(S, /imprimerie_tarifs_config_check check \(jsonb_typeof\(config\) = 'object' and octet_length\(config::text\) <= 8192\)/);
  ["entrees", "tarifs_utilises", "resultat_detail"].forEach((c) => { assert.ok(new RegExp("jsonb_typeof\\(" + c + "\\) = 'object'").test(S), c + " : objet"); assert.ok(new RegExp("octet_length\\(" + c + "::text\\) <= 65536").test(S), c + " : 64 Ko"); });
});

test("RLS activée sur les 4 tables ; 16 politiques (select, insert, update, delete), rôle authenticated seulement, ligne du propriétaire, session non anonyme", () => {
  TABLES.forEach((t) => assert.match(sql, new RegExp("alter table public\\." + t + " enable row level security;")));
  assert.strictEqual((sql.match(/create policy/g) || []).length, 16);
  TABLES.forEach((t) => OPS.forEach((op) => {
    const p = policy(t, op);
    assert.match(p, new RegExp("for " + op + " to authenticated\\b"), t + " " + op + " : authenticated seulement");
    if (op === "insert") assert.match(p, /with check \(user_id = auth\.uid\(\) and public\.imprimerie_membre\(\)\)/);
    else if (op === "update") assert.match(p, /using \(user_id = auth\.uid\(\) and public\.imprimerie_membre\(\)\) with check \(user_id = auth\.uid\(\) and public\.imprimerie_membre\(\)\)/);
    else assert.match(p, /using \(user_id = auth\.uid\(\) and public\.imprimerie_membre\(\)\)/);
    assert.ok(new RegExp('drop policy if exists "' + t + "_" + op + '" on public\\.' + t).test(sql), "drop policy if exists avant " + t + "_" + op);
  }));
});
test("AUCUN accès administrateur : aucune politique ni fonction is_admin", () => {
  assert.ok(!/is_admin/i.test(sql), "aucun is_admin dans le SQL"); assert.ok(!/service_role/.test(sql.replace(/coalesce\(auth\.role\(\), ''\) (=|<>) 'service_role'/g, "")), "aucune politique pour service_role");
  assert.ok(!/\bto (anon|public|service_role)\b(?!\.)/.test(sql.replace(/\bfrom public, anon\b/g, "")), "aucune politique ni droit accordé à anon, public ou service_role");
});
test("sessions anonymes exclues : méthode du dépôt (claim is_anonymous et fournisseur anonymous), utilisée par TOUTES les politiques", () => {
  const f = fn("imprimerie_membre");
  assert.match(f, /auth\.uid\(\) is not null/); assert.match(f, /not coalesce\(\(auth\.jwt\(\) ->> 'is_anonymous'\)::boolean, false\)/); assert.match(f, /coalesce\(auth\.jwt\(\) -> 'app_metadata' ->> 'provider', ''\) <> 'anonymous'/);
  assert.match(f, /set search_path = public, pg_temp/);
  TABLES.forEach((t) => OPS.forEach((op) => assert.ok(policy(t, op).includes("public.imprimerie_membre()"), t + " " + op)));
  assert.match(read("invitations.sql"), /is_anonymous'\)::boolean, false\)/, "même méthode que invitations.sql");
});
test("droits : rien pour public ni anon sur les tables ; authenticated seulement ; compteur, dates et propriétaire non modifiables sur imprimerie_reglages", () => {
  TABLES.forEach((t) => assert.match(sql, new RegExp("revoke all on public\\." + t + " from public, anon, authenticated;")));
  assert.ok(!/grant [^;]*\bto [^;]*\b(anon|public)\b/i.test(sql), "aucun grant à anon ou public");
  ["imprimerie_papiers", "imprimerie_tarifs", "imprimerie_devis"].forEach((t) => assert.match(sql, new RegExp("grant select, insert, update, delete on public\\." + t + " to authenticated;")));
  assert.match(sql, /grant select, delete on public\.imprimerie_reglages to authenticated;/);
  const cols = (op) => squash((new RegExp("grant " + op + " \\(([^)]*)\\)\\s+on public\\.imprimerie_reglages to authenticated;").exec(sql) || [])[1] || "");
  ["insert", "update"].forEach((op) => { const c = cols(op); assert.ok(c.length > 0, op + " : colonnes listées"); assert.ok(!/compteur_devis|created_at|updated_at/.test(c), op + " : ni compteur ni dates"); assert.ok(/surplus_defaut/.test(c) && /ecart/.test(c)); });
  assert.ok(!/\buser_id\b/.test(cols("update")), "user_id non modifiable en mise à jour"); assert.ok(/\buser_id\b/.test(cols("insert")));
  assert.match(sql, /revoke all on function public\.imprimerie_membre\(\) from public, anon;/); assert.match(sql, /grant execute on function public\.imprimerie_membre\(\) to authenticated;/);
  ["imprimerie_garde_proprietaire", "imprimerie_maj_le", "imprimerie_papiers_quota", "imprimerie_devis_quota", "imprimerie_devis_numero", "imprimerie_devis_numero_fige"].forEach((f) => assert.match(sql, new RegExp("revoke all on function public\\." + f + "\\(\\) from public, anon, authenticated;"), f));
});

test("user_id : garde du propriétaire à l'insertion et immuabilité ensuite ; contexte de confiance seulement pour auth.uid nul ou service_role ; sur les 4 tables", () => {
  const g = fn("imprimerie_garde_proprietaire");
  assert.match(g, /if auth\.uid\(\) is null or coalesce\(auth\.role\(\), ''\) = 'service_role' then return new;/);
  assert.match(g, /new\.user_id is distinct from auth\.uid\(\) then raise exception 'Ligne reservee a son proprietaire\.'/); assert.match(g, /new\.user_id is distinct from old\.user_id then raise exception 'Le proprietaire ne peut pas etre modifie\.'/);
  assert.match(g, /set search_path = public, pg_temp/);
  TABLES.forEach((t) => assert.match(squash(sql), new RegExp("create trigger " + t + "_1_garde_trg before insert or update on public\\." + t + " for each row execute function public\\.imprimerie_garde_proprietaire\\(\\);")));
  const n = fn("imprimerie_devis_numero_fige"); assert.match(n, /new\.numero is distinct from old\.numero then raise exception 'Le numero du devis ne peut pas etre modifie\.'/);
  assert.match(squash(sql), /create trigger imprimerie_devis_4_fige_trg before update on public\.imprimerie_devis/);
  const m = fn("imprimerie_maj_le"); assert.match(m, /new\.updated_at := now\(\);/); TABLES.forEach((t) => assert.match(squash(sql), new RegExp("create trigger " + t + "_9_maj_trg before update on public\\." + t)));
});
test("quotas par utilisateur : 100 papiers, 2 000 devis, vérifiés avant insertion, avec verrou contre les insertions simultanées", () => {
  const p = fn("imprimerie_papiers_quota"), d = fn("imprimerie_devis_quota");
  assert.match(p, /security definer set search_path = public, pg_temp/); assert.match(p, /pg_advisory_xact_lock\(hashtext\('imprimerie_papiers'\), hashtext\(new\.user_id::text\)\)/); assert.match(p, /count\(\*\) into v_n from public\.imprimerie_papiers where user_id = new\.user_id/); assert.match(p, /if v_n >= 100 then raise exception 'Limite atteinte : 100 papiers au maximum\.'/);
  assert.match(d, /security definer set search_path = public, pg_temp/); assert.match(d, /pg_advisory_xact_lock\(hashtext\('imprimerie_devis'\), hashtext\(new\.user_id::text\)\)/); assert.match(d, /if v_n >= 2000 then raise exception 'Limite atteinte : 2000 devis au maximum\.'/);
  assert.match(squash(sql), /create trigger imprimerie_papiers_2_quota_trg before insert on public\.imprimerie_papiers[\s\S]*?imprimerie_papiers_quota\(\)/); assert.match(squash(sql), /create trigger imprimerie_devis_2_quota_trg before insert on public\.imprimerie_devis[\s\S]*?imprimerie_devis_quota\(\)/);
});
test("numérotation des devis : atomique (un update ... returning verrouille la ligne), security definer, n'agit que sur new.user_id, ligne de réglages créée au besoin", () => {
  const f = fn("imprimerie_devis_numero");
  assert.match(f, /security definer set search_path = public, pg_temp/);
  assert.match(f, /insert into public\.imprimerie_reglages \(user_id\) values \(new\.user_id\) on conflict \(user_id\) do nothing;/);
  assert.match(f, /if new\.numero is null then update public\.imprimerie_reglages set compteur_devis = compteur_devis \+ 1 where user_id = new\.user_id returning compteur_devis into v_n; new\.numero := v_n;/);
  assert.match(f, /set compteur_devis = greatest\(compteur_devis, new\.numero\) where user_id = new\.user_id;/);
  assert.match(f, /new\.user_id is distinct from auth\.uid\(\) then raise exception 'Ligne reservee a son proprietaire\.'/);
  assert.strictEqual((f.match(/where user_id = /g) || []).length, 2, "toutes les requêtes de mise à jour ne ciblent que new.user_id"); assert.strictEqual((f.match(/where user_id = new\.user_id/g) || []).length, 2); assert.ok(!/imprimerie_(papiers|tarifs|devis)\b/.test(f.replace(/imprimerie_devis_numero/g, "")), "n'agit que sur imprimerie_reglages");
  assert.match(squash(sql), /create trigger imprimerie_devis_3_numero_trg before insert on public\.imprimerie_devis for each row execute function public\.imprimerie_devis_numero\(\);/);
  assert.ok(!/(max|count)\(numero\)/i.test(f), "pas de numéro calculé par max() (course possible)");
});
test("triggers : 12 déclencheurs, chacun précédé de drop trigger if exists ; ordre garde, quota, numéro, figé, mise à jour", () => {
  const created = [...sql.matchAll(/create trigger (\w+)/g)].map((m) => m[1]); assert.strictEqual(created.length, 12);
  created.forEach((t) => assert.ok(new RegExp("drop trigger if exists " + t + " on public\\.").test(sql), "drop trigger if exists " + t));
  assert.deepStrictEqual(created.filter((t) => t.startsWith("imprimerie_devis_")), ["imprimerie_devis_1_garde_trg", "imprimerie_devis_2_quota_trg", "imprimerie_devis_3_numero_trg", "imprimerie_devis_4_fige_trg", "imprimerie_devis_9_maj_trg"]);
  assert.deepStrictEqual(created.filter((t) => t.startsWith("imprimerie_devis_")).slice().sort(), created.filter((t) => t.startsWith("imprimerie_devis_")));
});

test("AUCUNE donnée dans le SQL : aucun insert into hors du corps des fonctions (seule insertion : la ligne de réglages vide créée par le déclencheur de numérotation)", () => {
  assert.ok(!/\binsert\s+into\b/i.test(NOSQL), "aucun insert into à l'extérieur des fonctions");
  const bodies = [...sql.matchAll(/\$\$([\s\S]*?)\$\$/g)].map((m) => m[1]).filter((b) => /insert\s+into/i.test(b));
  assert.strictEqual(bodies.length, 1, "un seul corps de fonction insère"); assert.match(squash(bodies[0]), /insert into public\.imprimerie_reglages \(user_id\) values \(new\.user_id\) on conflict \(user_id\) do nothing;/);
  assert.ok(!/\b(copy|update\s+public\.\w+\s+set)\b/i.test(NOSQL), "aucune mise à jour de données hors des fonctions");
  assert.ok(!/values\s*\(\s*'/i.test(sql), "aucune valeur de texte insérée");
});
test("chaque bloc est relançable : create if not exists, create or replace, drop ... if exists avant chaque contrainte, politique et déclencheur", () => {
  assert.ok(!/create table (?!if not exists)/i.test(sql)); assert.ok(!/create function|create index(?! if not exists)|create unique index(?! if not exists)/i.test(sql));
  [...sql.matchAll(/add constraint (\w+)/g)].forEach((m) => assert.ok(new RegExp("drop constraint if exists " + m[1] + ";").test(sql), "drop constraint if exists " + m[1]));
  assert.strictEqual([...sql.matchAll(/add constraint (\w+)/g)].length, 25, "23 check et 2 unicités");
  assert.strictEqual((sql.match(/create or replace function/g) || []).length, 7);
  assert.ok(!/\bdrop (table|function|column)\b/i.test(sql), "le SQL ne supprime rien d'existant"); assert.ok(!/\balter table (?!public\.imprimerie_)/i.test(sql), "aucune autre table modifiée");
  assert.ok(!/public\.(profiles|purchases|messages|rooms|profils_publics|institut_|serigraphie_)/.test(sql), "aucune table existante n'est touchée");
});
test("le SQL n'est référencé par aucun autre fichier : aucune page, aucun script, rien dans api/, sw.js, vercel.json ; package.json sans nouvelle dépendance", () => {
  const sw = read("sw.js"); assert.ok(!/imprimerie/.test(sw), "pas dans le précache");
  assert.ok(!/imprimerie/.test(read("vercel.json"))); fs.readdirSync(path.join(root, "api")).forEach((f) => assert.ok(!/imprimerie/.test(f)));
  fs.readdirSync(root).filter((f) => /\.(html)$/.test(f)).forEach((f) => assert.ok(!/imprimerie_(reglages|papiers|tarifs|devis)/.test(read(f)), f + " ne référence pas les tables"));
  assert.deepStrictEqual(Object.keys(JSON.parse(read("package.json")).dependencies).sort(), ["@supabase/supabase-js", "cloudinary", "fedapay", "web-push"]);
  fs.readdirSync(root).filter((f) => f.endsWith(".sql") && !f.startsWith("imprimerie")).forEach((f) => assert.ok(!/imprimerie_/.test(read(f)), f + " ne référence pas le module"));
});

test("rollback : avertissement d'effacement, confirmation NON, politiques, 12 déclencheurs, 7 fonctions et 4 tables supprimés, relançable", () => {
  assert.match(rbRaw, /EFFACE TOUTES LES DONNEES du module/); assert.match(rbRaw, /confirmation constant text := 'NON'/); assert.match(rbRaw, /if confirmation <> 'OUI' then[\s\S]*?raise exception/);
  TABLES.forEach((t) => assert.match(rb, new RegExp("drop table if exists public\\." + t + " cascade;")));
  [...sql.matchAll(/create trigger (\w+) [\s\S]*?on public\.(\w+)/g)].forEach((m) => assert.ok(new RegExp("drop trigger if exists " + m[1] + " on public\\." + m[2] + ";").test(rb), "rollback : " + m[1]));
  [...sql.matchAll(/create or replace function public\.(\w+)\(/g)].forEach((m) => assert.ok(new RegExp("drop function if exists public\\." + m[1] + "\\(\\) cascade;").test(rb), "rollback : fonction " + m[1]));
  assert.match(squash(rb), /foreach v_table in array array\['imprimerie_reglages', 'imprimerie_papiers', 'imprimerie_tarifs', 'imprimerie_devis'\][\s\S]*?foreach v_op in array array\['select', 'insert', 'update', 'delete'\][\s\S]*?drop policy if exists %I on public\.%I/);
  assert.ok(!/\bdrop table(?! if exists)/i.test(rb) && !/drop (function|trigger)(?! if exists)/i.test(rb), "tout est drop ... if exists");
  assert.ok(!/profiles|purchases|messages|rooms|profils_publics|institut_|serigraphie_/.test(rb), "rien d'autre n'est supprimé");
  assert.strictEqual((rbRaw.match(/^-- BLOC \d/gm) || []).length, 5);
});
test("vérification : UNE requête de lecture seule, une ligne de booléens couvrant tout ce que le SQL met en place", () => {
  assert.strictEqual((vf.match(/^select\b/gm) || []).length, 1, "une seule requête"); assert.ok(!/\b(insert|update|delete|create|drop|alter|grant|revoke|truncate)\b/i.test(vf.replace(/'[^']*'/g, "")), "lecture seule");
  const S = squash(vf);
  ["quatre_tables_existent", "rls_activee_sur_les_4", "seize_politiques", "politiques_authenticated_seulement", "aucune_politique_anon_public", "aucune_politique_is_admin", "sessions_anonymes_exclues", "aucun_droit_de_table_anon_public", "aucun_droit_de_colonne_anon_public", "compteur_non_modifiable_par_les_membres", "douze_declencheurs", "contraintes_check_presentes", "deux_unicites", "quatre_cles_etrangeres_cascade", "user_id_par_defaut_auth_uid", "fonctions_definer_search_path", "sept_fonctions_search_path_fixe", "fonctions_de_declencheur_fermees", "fonction_membre_authenticated_seulement"].forEach((c) => assert.ok(S.includes(" as " + c), c));
  const checks = [...sql.matchAll(/add constraint \w+_check\b/g)].length, uniques = [...sql.matchAll(/add constraint \w+_unique\b/g)].length;
  assert.ok(new RegExp("= " + checks + " as contraintes_check_presentes").test(S), "nombre de contraintes check = " + checks); assert.ok(new RegExp("= " + uniques + " as deux_unicites").test(S));
  assert.ok(new RegExp("= " + [...sql.matchAll(/create trigger/g)].length + " as douze_declencheurs").test(S)); assert.ok(new RegExp("= " + [...sql.matchAll(/create policy/g)].length + " as seize_politiques").test(S));
  assert.ok(new RegExp("= " + [...sql.matchAll(/create or replace function/g)].length + " as sept_fonctions_search_path_fixe").test(S));
  assert.match(S, /position\('is_admin' in/); assert.match(S, /position\('imprimerie_membre' in/); assert.match(S, /not has_column_privilege\('authenticated', 'public\.imprimerie_reglages', 'compteur_devis', 'update'\)/);
  assert.match(S, /not exists \(select 1 from information_schema\.role_table_grants[\s\S]*?grantee in \('anon', 'PUBLIC'\)/);
});
