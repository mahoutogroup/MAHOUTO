-- =========================================================
-- MAHOUTO+ - Gestion de l imprimerie : deux nouveaux types de papier (couche et bristol)
--
-- La contrainte imprimerie_papiers_type_check (creee par imprimerie.sql, BLOC 3) n accepte que
-- simple, cb, cfb, cf, carton et autre. Ce fichier la remplace par la MEME liste PLUS couche et bristol.
-- Ce fichier fait foi pour cette contrainte : imprimerie.sql et imprimerie-verification.sql ne sont
-- pas modifies (ils ont deja ete executes). Rien d autre que cette contrainte n est touche : aucune
-- table, aucune fonction, aucun declencheur, aucune politique. Aucune donnee n est ajoutee.
--
-- Tant que ce fichier n est pas execute, la page imprimerie.html reste utilisable : un papier couche
-- ou bristol est refuse avec un message en francais, et le type Autre reste disponible.
--
-- ADDITIF ET RELANCABLE : drop constraint if exists, puis add constraint. Les papiers existants ont
-- tous un des six anciens types : la nouvelle contrainte les accepte.
--
-- A EXECUTER A LA MAIN dans Supabase (SQL Editor), BLOC PAR BLOC, AVANT la fusion de la PR.
-- Aucun commentaire ne contient d apostrophe et tous les commentaires sont AVANT les instructions.
-- Ce fichier n est execute par aucun script du depot.
--
-- BLOCS : 1 prerequis (ne modifie rien) - 2 remplacement de la contrainte.
--
-- Retour arriere : imprimerie-types-papier-rollback.sql.
-- Verification : imprimerie-types-papier-verification.sql, une ligne de booleens, tous vrais.
-- =========================================================


-- BLOC 1 - Verification des prerequis (ne modifie rien)
-- Refuse de continuer si la table ou la contrainte attendue est absente : executez imprimerie.sql.
do $$
begin
  if to_regclass('public.imprimerie_papiers') is null then
    raise exception 'Table imprimerie_papiers introuvable : executez d abord imprimerie.sql';
  end if;
  if not exists (select 1 from pg_constraint
                  where conname = 'imprimerie_papiers_type_check'
                    and conrelid = to_regclass('public.imprimerie_papiers')) then
    raise exception 'Contrainte imprimerie_papiers_type_check introuvable : imprimerie.sql';
  end if;
end $$;


-- BLOC 2 - Remplacement de la contrainte : les six anciens types, plus couche et bristol
alter table public.imprimerie_papiers drop constraint if exists imprimerie_papiers_type_check;

alter table public.imprimerie_papiers
  add constraint imprimerie_papiers_type_check
  check (type in ('simple', 'cb', 'cfb', 'cf', 'couche', 'bristol', 'carton', 'autre'));
