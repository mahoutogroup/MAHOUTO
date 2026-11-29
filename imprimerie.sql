-- =========================================================
-- MAHOUTO+ - Gestion de l imprimerie : base de donnees du module (PR B)
--
-- Quatre tables privees, une par type de donnee du module de devis :
--   imprimerie_reglages (une ligne par utilisateur), imprimerie_papiers, imprimerie_tarifs,
--   imprimerie_devis. Types et plafonds alignes sur imprimerie-calc.js (constantes MAX_*).
-- Montants en entiers FCFA, dimensions en millimetres entiers.
--
-- CONFIDENTIALITE : chaque utilisateur voit et modifie UNIQUEMENT ses propres lignes
-- (user_id = auth.uid()). AUCUN acces pour l administrateur (aucune politique is_admin), AUCUN
-- acces pour anon ni public, AUCUN acces pour une session anonyme (visiteur sans compte).
-- Supprimer un compte supprime toutes ses lignes (on delete cascade).
-- Ce fichier ne contient AUCUNE donnee : ni tarif, ni exemple, ni insert.
--
-- ADDITIF : rien d existant n est modifie. Chaque bloc est court, autonome et se relance sans
-- erreur (create if not exists, create or replace, drop if exists avant chaque ajout).
--
-- A EXECUTER A LA MAIN dans Supabase (SQL Editor), BLOC PAR BLOC, d abord sur un projet de TEST,
-- AVANT la fusion de la PR. Aucun commentaire ne contient d apostrophe et tous les commentaires
-- sont AVANT les instructions. Ce fichier n est execute par aucun script du depot.
--
-- BLOCS (dans l ordre) :
--   BLOC 1  - Prerequis. Ne modifie rien.
--   BLOC 2  - Table imprimerie_reglages : une ligne par utilisateur, compteur de devis.
--   BLOC 3  - Table imprimerie_papiers : un papier par ligne.
--   BLOC 4  - Table imprimerie_tarifs : une ligne par etape et par imprimeur.
--   BLOC 5  - Table imprimerie_devis : un devis par ligne, avec copie des entrees et des tarifs.
--   BLOC 6  - Fonctions de garde : membre non anonyme, proprietaire, date de mise a jour, quotas.
--   BLOC 7  - Fonctions de numerotation des devis et de numero fige.
--   BLOC 8  - Declencheurs sur les quatre tables.
--   BLOC 9  - RLS et politiques : imprimerie_reglages et imprimerie_papiers.
--   BLOC 10 - RLS et politiques : imprimerie_tarifs et imprimerie_devis.
--   BLOC 11 - Droits : rien pour public et anon, acces limite pour authenticated.
--
-- Retour arriere (EFFACE les donnees du module) : imprimerie-rollback.sql.
-- Verification : imprimerie-verification.sql, une ligne de booleens, tous vrais.
-- =========================================================


-- BLOC 1 - Verification des prerequis (ne modifie rien)
-- Refuse de continuer si une des quatre tables existe deja avec un autre schema.
do $$
declare
  v_table text;
begin
  if to_regclass('auth.users') is null then
    raise exception 'auth.users introuvable : ce script doit tourner sur un projet Supabase';
  end if;
  if to_regprocedure('auth.uid()') is null or to_regprocedure('auth.jwt()') is null
     or to_regprocedure('auth.role()') is null then
    raise exception 'Fonctions auth.uid, auth.jwt ou auth.role introuvables';
  end if;
  if to_regprocedure('gen_random_uuid()') is null then
    raise exception 'gen_random_uuid introuvable';
  end if;
  foreach v_table in array array['imprimerie_reglages', 'imprimerie_papiers',
                                 'imprimerie_tarifs', 'imprimerie_devis'] loop
    if to_regclass('public.' || v_table) is not null
       and not exists (select 1 from information_schema.columns
                        where table_schema = 'public' and table_name = v_table
                          and column_name = 'user_id') then
      raise exception 'La table % existe avec un autre schema : arretez-vous', v_table;
    end if;
  end loop;
end $$;


-- BLOC 2 - Table imprimerie_reglages : une ligne par utilisateur, compteur de devis
-- surplus_defaut : feuilles en plus par exemplaire. arrondi_prix : 25, 50 ou 100.
-- valeur_prix_bp : marge ou majoration en centiemes de pour cent. Marges de feuille en mm.
-- compteur_devis : dernier numero attribue, modifie uniquement par le declencheur.
create table if not exists public.imprimerie_reglages (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  surplus_defaut integer not null default 0,
  arrondi_prix integer not null default 25,
  mode_prix text,
  valeur_prix_bp integer,
  prix_minimum_devis integer,
  feuille_largeur integer not null default 650,
  feuille_hauteur integer not null default 1000,
  marge_gauche integer not null default 0,
  marge_droite integer not null default 0,
  pince integer not null default 0,
  queue integer not null default 0,
  ecart integer not null default 0,
  compteur_devis integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.imprimerie_reglages drop constraint if exists imprimerie_reglages_surplus_check;

alter table public.imprimerie_reglages
  add constraint imprimerie_reglages_surplus_check check (surplus_defaut between 0 and 100000);

alter table public.imprimerie_reglages drop constraint if exists imprimerie_reglages_arrondi_check;

alter table public.imprimerie_reglages
  add constraint imprimerie_reglages_arrondi_check check (arrondi_prix in (25, 50, 100));

alter table public.imprimerie_reglages drop constraint if exists imprimerie_reglages_mode_check;

alter table public.imprimerie_reglages
  add constraint imprimerie_reglages_mode_check
  check (mode_prix is null or mode_prix in ('marge', 'majoration'));

alter table public.imprimerie_reglages drop constraint if exists imprimerie_reglages_valeur_check;

alter table public.imprimerie_reglages
  add constraint imprimerie_reglages_valeur_check
  check (valeur_prix_bp is null or valeur_prix_bp between 0 and 100000);

alter table public.imprimerie_reglages drop constraint if exists imprimerie_reglages_minimum_check;

alter table public.imprimerie_reglages
  add constraint imprimerie_reglages_minimum_check
  check (prix_minimum_devis is null or prix_minimum_devis between 0 and 1000000000);

alter table public.imprimerie_reglages drop constraint if exists imprimerie_reglages_feuille_check;

alter table public.imprimerie_reglages
  add constraint imprimerie_reglages_feuille_check
  check (feuille_largeur between 1 and 5000 and feuille_hauteur between 1 and 5000);

alter table public.imprimerie_reglages drop constraint if exists imprimerie_reglages_marges_check;

alter table public.imprimerie_reglages
  add constraint imprimerie_reglages_marges_check
  check (marge_gauche between 0 and 5000 and marge_droite between 0 and 5000
         and pince between 0 and 5000 and queue between 0 and 5000 and ecart between 0 and 5000);

alter table public.imprimerie_reglages drop constraint if exists imprimerie_reglages_compteur_check;

alter table public.imprimerie_reglages
  add constraint imprimerie_reglages_compteur_check check (compteur_devis >= 0);


-- BLOC 3 - Table imprimerie_papiers : un papier par ligne, nom unique par utilisateur
create table if not exists public.imprimerie_papiers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nom text not null,
  type text not null default 'simple',
  grammage integer,
  largeur_mm integer not null default 650,
  hauteur_mm integer not null default 1000,
  mode_prix text not null default 'feuille',
  prix integer not null default 0,
  actif boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.imprimerie_papiers drop constraint if exists imprimerie_papiers_nom_check;

alter table public.imprimerie_papiers
  add constraint imprimerie_papiers_nom_check
  check (char_length(btrim(nom)) between 1 and 80 and nom !~ '[[:cntrl:]]');

alter table public.imprimerie_papiers drop constraint if exists imprimerie_papiers_type_check;

alter table public.imprimerie_papiers
  add constraint imprimerie_papiers_type_check
  check (type in ('simple', 'cb', 'cfb', 'cf', 'carton', 'autre'));

alter table public.imprimerie_papiers drop constraint if exists imprimerie_papiers_grammage_check;

alter table public.imprimerie_papiers
  add constraint imprimerie_papiers_grammage_check
  check (grammage is null or grammage between 0 and 10000);

alter table public.imprimerie_papiers drop constraint if exists imprimerie_papiers_format_check;

alter table public.imprimerie_papiers
  add constraint imprimerie_papiers_format_check
  check (largeur_mm between 1 and 5000 and hauteur_mm between 1 and 5000);

alter table public.imprimerie_papiers drop constraint if exists imprimerie_papiers_mode_check;

alter table public.imprimerie_papiers
  add constraint imprimerie_papiers_mode_check check (mode_prix in ('feuille', 'rame'));

alter table public.imprimerie_papiers drop constraint if exists imprimerie_papiers_prix_check;

alter table public.imprimerie_papiers
  add constraint imprimerie_papiers_prix_check check (prix between 0 and 1000000000);

alter table public.imprimerie_papiers drop constraint if exists imprimerie_papiers_nom_unique;

alter table public.imprimerie_papiers
  add constraint imprimerie_papiers_nom_unique unique (user_id, nom);


-- BLOC 4 - Table imprimerie_tarifs : une ligne par etape et par imprimeur
-- config est un objet JSON de 8 Ko au plus. Son contenu est valide par le moteur imprimerie-calc.js,
-- pas par la base.
create table if not exists public.imprimerie_tarifs (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  code text not null,
  config jsonb not null default '{}'::jsonb,
  actif boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (user_id, code)
);

alter table public.imprimerie_tarifs drop constraint if exists imprimerie_tarifs_code_check;

alter table public.imprimerie_tarifs
  add constraint imprimerie_tarifs_code_check
  check (code in ('couverture', 'calque', 'plaque', 'impression', 'numerotation', 'finition',
                  'coupe', 'saisie'));

alter table public.imprimerie_tarifs drop constraint if exists imprimerie_tarifs_config_check;

alter table public.imprimerie_tarifs
  add constraint imprimerie_tarifs_config_check
  check (jsonb_typeof(config) = 'object' and octet_length(config::text) <= 8192);


-- BLOC 5 - Table imprimerie_devis : un devis par ligne
-- numero est attribue automatiquement par le declencheur du BLOC 8. Les trois colonnes JSON gardent
-- les entrees, la copie des tarifs et le resultat detaille : un devis se retrouve identique plus tard.
create table if not exists public.imprimerie_devis (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  numero integer not null,
  titre text not null default '',
  client_nom text not null default '',
  statut text not null default 'brouillon',
  carnets integer not null,
  cout bigint not null,
  prix_total bigint,
  resultat bigint,
  version_calcul text not null default '1',
  entrees jsonb not null default '{}'::jsonb,
  tarifs_utilises jsonb not null default '{}'::jsonb,
  resultat_detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.imprimerie_devis drop constraint if exists imprimerie_devis_numero_check;

alter table public.imprimerie_devis
  add constraint imprimerie_devis_numero_check check (numero >= 1);

alter table public.imprimerie_devis drop constraint if exists imprimerie_devis_numero_unique;

alter table public.imprimerie_devis
  add constraint imprimerie_devis_numero_unique unique (user_id, numero);

alter table public.imprimerie_devis drop constraint if exists imprimerie_devis_textes_check;

alter table public.imprimerie_devis
  add constraint imprimerie_devis_textes_check
  check (char_length(titre) <= 120 and titre !~ '[[:cntrl:]]'
         and char_length(client_nom) <= 120 and client_nom !~ '[[:cntrl:]]');

alter table public.imprimerie_devis drop constraint if exists imprimerie_devis_statut_check;

alter table public.imprimerie_devis
  add constraint imprimerie_devis_statut_check
  check (statut in ('brouillon', 'envoye', 'accepte', 'refuse'));

alter table public.imprimerie_devis drop constraint if exists imprimerie_devis_carnets_check;

alter table public.imprimerie_devis
  add constraint imprimerie_devis_carnets_check check (carnets between 1 and 100000);

alter table public.imprimerie_devis drop constraint if exists imprimerie_devis_montants_check;

alter table public.imprimerie_devis
  add constraint imprimerie_devis_montants_check
  check (cout between 0 and 10000000000
         and (prix_total is null or prix_total between 0 and 10000000000)
         and (resultat is null or resultat between -10000000000 and 10000000000));

alter table public.imprimerie_devis drop constraint if exists imprimerie_devis_version_check;

alter table public.imprimerie_devis
  add constraint imprimerie_devis_version_check check (char_length(version_calcul) between 1 and 20);

alter table public.imprimerie_devis drop constraint if exists imprimerie_devis_json_check;

alter table public.imprimerie_devis
  add constraint imprimerie_devis_json_check
  check (jsonb_typeof(entrees) = 'object' and octet_length(entrees::text) <= 65536
         and jsonb_typeof(tarifs_utilises) = 'object' and octet_length(tarifs_utilises::text) <= 65536
         and jsonb_typeof(resultat_detail) = 'object'
         and octet_length(resultat_detail::text) <= 65536);


-- BLOC 6 - Fonctions de garde
-- imprimerie_membre : vrai pour un utilisateur connecte qui n est pas une session anonyme (meme
-- methode que invitations.sql : claim is_anonymous et fournisseur anonymous).
-- Utilisee par les politiques.
create or replace function public.imprimerie_membre()
 returns boolean
 language sql
 stable
 set search_path = public, pg_temp
as $$
  select auth.uid() is not null
     and not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
     and coalesce(auth.jwt() -> 'app_metadata' ->> 'provider', '') <> 'anonymous';
$$;

-- Garde du proprietaire : a l insertion, user_id doit etre celui de l appelant ; ensuite user_id ne
-- change plus. Contexte de confiance (auth.uid nul ou role service_role) : libre.
create or replace function public.imprimerie_garde_proprietaire()
 returns trigger
 language plpgsql
 set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.user_id is distinct from auth.uid() then
      raise exception 'Ligne reservee a son proprietaire.';
    end if;
    return new;
  end if;
  if new.user_id is distinct from old.user_id then
    raise exception 'Le proprietaire ne peut pas etre modifie.';
  end if;
  return new;
end;
$$;

-- Date de mise a jour : mise a jour automatique a chaque modification
create or replace function public.imprimerie_maj_le()
 returns trigger
 language plpgsql
 set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Quotas par utilisateur : 100 papiers et 2000 devis. Un verrou court evite le depassement
-- par deux insertions simultanees.
create or replace function public.imprimerie_papiers_quota()
 returns trigger
 language plpgsql
 security definer
 set search_path = public, pg_temp
as $$
declare
  v_n integer;
begin
  perform pg_advisory_xact_lock(hashtext('imprimerie_papiers'), hashtext(new.user_id::text));
  select count(*) into v_n from public.imprimerie_papiers where user_id = new.user_id;
  if v_n >= 100 then
    raise exception 'Limite atteinte : 100 papiers au maximum.';
  end if;
  return new;
end;
$$;

create or replace function public.imprimerie_devis_quota()
 returns trigger
 language plpgsql
 security definer
 set search_path = public, pg_temp
as $$
declare
  v_n integer;
begin
  perform pg_advisory_xact_lock(hashtext('imprimerie_devis'), hashtext(new.user_id::text));
  select count(*) into v_n from public.imprimerie_devis where user_id = new.user_id;
  if v_n >= 2000 then
    raise exception 'Limite atteinte : 2000 devis au maximum.';
  end if;
  return new;
end;
$$;


-- BLOC 7 - Numerotation des devis et numero fige
-- Numerotation atomique : une seule instruction update verrouille la ligne de reglages du meme
-- utilisateur et renvoie le nouveau compteur. La ligne de reglages est creee au besoin. Si le
-- numero est fourni, le compteur le rejoint pour ne jamais entrer en collision. La fonction agit
-- uniquement sur new.user_id et refuse un user_id different de l appelant.
create or replace function public.imprimerie_devis_numero()
 returns trigger
 language plpgsql
 security definer
 set search_path = public, pg_temp
as $$
declare
  v_n integer;
begin
  if auth.uid() is not null and coalesce(auth.role(), '') <> 'service_role'
     and new.user_id is distinct from auth.uid() then
    raise exception 'Ligne reservee a son proprietaire.';
  end if;
  insert into public.imprimerie_reglages (user_id) values (new.user_id)
    on conflict (user_id) do nothing;
  if new.numero is null then
    update public.imprimerie_reglages
       set compteur_devis = compteur_devis + 1
     where user_id = new.user_id
    returning compteur_devis into v_n;
    new.numero := v_n;
  else
    update public.imprimerie_reglages
       set compteur_devis = greatest(compteur_devis, new.numero)
     where user_id = new.user_id;
  end if;
  return new;
end;
$$;

-- Numero fige : le numero d un devis ne change plus apres sa creation
create or replace function public.imprimerie_devis_numero_fige()
 returns trigger
 language plpgsql
 set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;
  if new.numero is distinct from old.numero then
    raise exception 'Le numero du devis ne peut pas etre modifie.';
  end if;
  return new;
end;
$$;

-- Les fonctions de declencheur n ont besoin d aucun droit d execution pour les membres
revoke all on function public.imprimerie_garde_proprietaire() from public, anon, authenticated;

revoke all on function public.imprimerie_maj_le() from public, anon, authenticated;

revoke all on function public.imprimerie_papiers_quota() from public, anon, authenticated;

revoke all on function public.imprimerie_devis_quota() from public, anon, authenticated;

revoke all on function public.imprimerie_devis_numero() from public, anon, authenticated;

revoke all on function public.imprimerie_devis_numero_fige() from public, anon, authenticated;

-- La fonction utilisee par les politiques reste executable par les membres connectes seulement
revoke all on function public.imprimerie_membre() from public, anon;

grant execute on function public.imprimerie_membre() to authenticated;


-- BLOC 8 - Declencheurs (ordre alphabetique : garde, quota, numero, fige, mise a jour)
drop trigger if exists imprimerie_reglages_1_garde_trg on public.imprimerie_reglages;

create trigger imprimerie_reglages_1_garde_trg
  before insert or update on public.imprimerie_reglages
  for each row execute function public.imprimerie_garde_proprietaire();

drop trigger if exists imprimerie_reglages_9_maj_trg on public.imprimerie_reglages;

create trigger imprimerie_reglages_9_maj_trg
  before update on public.imprimerie_reglages
  for each row execute function public.imprimerie_maj_le();

drop trigger if exists imprimerie_papiers_1_garde_trg on public.imprimerie_papiers;

create trigger imprimerie_papiers_1_garde_trg
  before insert or update on public.imprimerie_papiers
  for each row execute function public.imprimerie_garde_proprietaire();

drop trigger if exists imprimerie_papiers_2_quota_trg on public.imprimerie_papiers;

create trigger imprimerie_papiers_2_quota_trg
  before insert on public.imprimerie_papiers
  for each row execute function public.imprimerie_papiers_quota();

drop trigger if exists imprimerie_papiers_9_maj_trg on public.imprimerie_papiers;

create trigger imprimerie_papiers_9_maj_trg
  before update on public.imprimerie_papiers
  for each row execute function public.imprimerie_maj_le();

drop trigger if exists imprimerie_tarifs_1_garde_trg on public.imprimerie_tarifs;

create trigger imprimerie_tarifs_1_garde_trg
  before insert or update on public.imprimerie_tarifs
  for each row execute function public.imprimerie_garde_proprietaire();

drop trigger if exists imprimerie_tarifs_9_maj_trg on public.imprimerie_tarifs;

create trigger imprimerie_tarifs_9_maj_trg
  before update on public.imprimerie_tarifs
  for each row execute function public.imprimerie_maj_le();

drop trigger if exists imprimerie_devis_1_garde_trg on public.imprimerie_devis;

create trigger imprimerie_devis_1_garde_trg
  before insert or update on public.imprimerie_devis
  for each row execute function public.imprimerie_garde_proprietaire();

drop trigger if exists imprimerie_devis_2_quota_trg on public.imprimerie_devis;

create trigger imprimerie_devis_2_quota_trg
  before insert on public.imprimerie_devis
  for each row execute function public.imprimerie_devis_quota();

drop trigger if exists imprimerie_devis_3_numero_trg on public.imprimerie_devis;

create trigger imprimerie_devis_3_numero_trg
  before insert on public.imprimerie_devis
  for each row execute function public.imprimerie_devis_numero();

drop trigger if exists imprimerie_devis_4_fige_trg on public.imprimerie_devis;

create trigger imprimerie_devis_4_fige_trg
  before update on public.imprimerie_devis
  for each row execute function public.imprimerie_devis_numero_fige();

drop trigger if exists imprimerie_devis_9_maj_trg on public.imprimerie_devis;

create trigger imprimerie_devis_9_maj_trg
  before update on public.imprimerie_devis
  for each row execute function public.imprimerie_maj_le();


-- BLOC 9 - RLS et politiques : imprimerie_reglages et imprimerie_papiers
-- Chaque politique : role authenticated seulement, ligne du proprietaire, session non anonyme.
alter table public.imprimerie_reglages enable row level security;

drop policy if exists "imprimerie_reglages_select" on public.imprimerie_reglages;

create policy "imprimerie_reglages_select" on public.imprimerie_reglages
  for select to authenticated using (user_id = auth.uid() and public.imprimerie_membre());

drop policy if exists "imprimerie_reglages_insert" on public.imprimerie_reglages;

create policy "imprimerie_reglages_insert" on public.imprimerie_reglages
  for insert to authenticated with check (user_id = auth.uid() and public.imprimerie_membre());

drop policy if exists "imprimerie_reglages_update" on public.imprimerie_reglages;

create policy "imprimerie_reglages_update" on public.imprimerie_reglages
  for update to authenticated using (user_id = auth.uid() and public.imprimerie_membre())
  with check (user_id = auth.uid() and public.imprimerie_membre());

drop policy if exists "imprimerie_reglages_delete" on public.imprimerie_reglages;

create policy "imprimerie_reglages_delete" on public.imprimerie_reglages
  for delete to authenticated using (user_id = auth.uid() and public.imprimerie_membre());

alter table public.imprimerie_papiers enable row level security;

drop policy if exists "imprimerie_papiers_select" on public.imprimerie_papiers;

create policy "imprimerie_papiers_select" on public.imprimerie_papiers
  for select to authenticated using (user_id = auth.uid() and public.imprimerie_membre());

drop policy if exists "imprimerie_papiers_insert" on public.imprimerie_papiers;

create policy "imprimerie_papiers_insert" on public.imprimerie_papiers
  for insert to authenticated with check (user_id = auth.uid() and public.imprimerie_membre());

drop policy if exists "imprimerie_papiers_update" on public.imprimerie_papiers;

create policy "imprimerie_papiers_update" on public.imprimerie_papiers
  for update to authenticated using (user_id = auth.uid() and public.imprimerie_membre())
  with check (user_id = auth.uid() and public.imprimerie_membre());

drop policy if exists "imprimerie_papiers_delete" on public.imprimerie_papiers;

create policy "imprimerie_papiers_delete" on public.imprimerie_papiers
  for delete to authenticated using (user_id = auth.uid() and public.imprimerie_membre());


-- BLOC 10 - RLS et politiques : imprimerie_tarifs et imprimerie_devis
alter table public.imprimerie_tarifs enable row level security;

drop policy if exists "imprimerie_tarifs_select" on public.imprimerie_tarifs;

create policy "imprimerie_tarifs_select" on public.imprimerie_tarifs
  for select to authenticated using (user_id = auth.uid() and public.imprimerie_membre());

drop policy if exists "imprimerie_tarifs_insert" on public.imprimerie_tarifs;

create policy "imprimerie_tarifs_insert" on public.imprimerie_tarifs
  for insert to authenticated with check (user_id = auth.uid() and public.imprimerie_membre());

drop policy if exists "imprimerie_tarifs_update" on public.imprimerie_tarifs;

create policy "imprimerie_tarifs_update" on public.imprimerie_tarifs
  for update to authenticated using (user_id = auth.uid() and public.imprimerie_membre())
  with check (user_id = auth.uid() and public.imprimerie_membre());

drop policy if exists "imprimerie_tarifs_delete" on public.imprimerie_tarifs;

create policy "imprimerie_tarifs_delete" on public.imprimerie_tarifs
  for delete to authenticated using (user_id = auth.uid() and public.imprimerie_membre());

alter table public.imprimerie_devis enable row level security;

drop policy if exists "imprimerie_devis_select" on public.imprimerie_devis;

create policy "imprimerie_devis_select" on public.imprimerie_devis
  for select to authenticated using (user_id = auth.uid() and public.imprimerie_membre());

drop policy if exists "imprimerie_devis_insert" on public.imprimerie_devis;

create policy "imprimerie_devis_insert" on public.imprimerie_devis
  for insert to authenticated with check (user_id = auth.uid() and public.imprimerie_membre());

drop policy if exists "imprimerie_devis_update" on public.imprimerie_devis;

create policy "imprimerie_devis_update" on public.imprimerie_devis
  for update to authenticated using (user_id = auth.uid() and public.imprimerie_membre())
  with check (user_id = auth.uid() and public.imprimerie_membre());

drop policy if exists "imprimerie_devis_delete" on public.imprimerie_devis;

create policy "imprimerie_devis_delete" on public.imprimerie_devis
  for delete to authenticated using (user_id = auth.uid() and public.imprimerie_membre());


-- BLOC 11 - Droits : rien pour public et anon ; authenticated limite par les politiques
-- Sur imprimerie_reglages, le compteur de devis, les dates et le proprietaire ne sont pas
-- modifiables par les membres : le compteur ne bouge que par le declencheur de numerotation.
revoke all on public.imprimerie_reglages from public, anon, authenticated;

revoke all on public.imprimerie_papiers from public, anon, authenticated;

revoke all on public.imprimerie_tarifs from public, anon, authenticated;

revoke all on public.imprimerie_devis from public, anon, authenticated;

grant select, delete on public.imprimerie_reglages to authenticated;

grant insert (user_id, surplus_defaut, arrondi_prix, mode_prix, valeur_prix_bp, prix_minimum_devis,
              feuille_largeur, feuille_hauteur, marge_gauche, marge_droite, pince, queue, ecart)
  on public.imprimerie_reglages to authenticated;

grant update (surplus_defaut, arrondi_prix, mode_prix, valeur_prix_bp, prix_minimum_devis,
              feuille_largeur, feuille_hauteur, marge_gauche, marge_droite, pince, queue, ecart)
  on public.imprimerie_reglages to authenticated;

grant select, insert, update, delete on public.imprimerie_papiers to authenticated;

grant select, insert, update, delete on public.imprimerie_tarifs to authenticated;

grant select, insert, update, delete on public.imprimerie_devis to authenticated;
