-- =========================================================
-- MAHOUTO+ - Gestion de l imprimerie : RETOUR ARRIERE de imprimerie-entete.sql
--
-- ATTENTION : ce retour arriere EFFACE les six informations de l en-tete des devis (nom, telephone,
-- adresse, mentions, validite et conditions) chez TOUS les utilisateurs : c est irreversible.
-- Les autres reglages, les papiers, les tarifs et les devis ne sont pas touches. Rien d autre n est
-- modifie : aucune table, aucune fonction, aucun declencheur, aucune politique.
--
-- A EXECUTER A LA MAIN, apres relecture, BLOC PAR BLOC. Le BLOC 1 refuse de s executer tant que la
-- ligne confirmation n est pas passee de NON a OUI. Chaque bloc se relance sans erreur.
-- Deployez d abord le code precedent (sans la PR), sinon la page lirait encore ces colonnes.
--
-- BLOCS : 1 confirmation - 2 contraintes - 3 droits - 4 colonnes.
-- =========================================================


-- BLOC 1 - Confirmation et avertissement (ne supprime rien)
do $$
declare
  confirmation constant text := 'NON';
  n_lignes integer := 0;
begin
  if to_regclass('public.imprimerie_reglages') is not null
     and exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'imprimerie_reglages'
                    and column_name = 'entreprise_nom') then
    execute 'select count(*) from public.imprimerie_reglages where entreprise_nom is not null '
         || 'or entreprise_telephone is not null or entreprise_adresse is not null '
         || 'or entreprise_mentions is not null or devis_validite_jours is not null '
         || 'or devis_conditions is not null' into n_lignes;
  end if;
  raise warning 'ATTENTION : l en-tete de % utilisateur(s) sera EFFACE.', n_lignes;
  if confirmation <> 'OUI' then
    raise exception 'Retour arriere NON confirme. Editez confirmation := OUI.';
  end if;
end $$;


-- BLOC 2 - Contraintes
alter table public.imprimerie_reglages drop constraint if exists imprimerie_reglages_entete_chk;

alter table public.imprimerie_reglages drop constraint if exists imprimerie_reglages_textes_chk;

alter table public.imprimerie_reglages drop constraint if exists imprimerie_reglages_validite_chk;


-- BLOC 3 - Droits par colonne (seulement si les colonnes existent encore)
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'imprimerie_reglages'
                and column_name = 'entreprise_nom') then
    execute 'revoke insert (entreprise_nom, entreprise_telephone, entreprise_adresse, '
         || 'entreprise_mentions, devis_validite_jours, devis_conditions) '
         || 'on public.imprimerie_reglages from authenticated';
    execute 'revoke update (entreprise_nom, entreprise_telephone, entreprise_adresse, '
         || 'entreprise_mentions, devis_validite_jours, devis_conditions) '
         || 'on public.imprimerie_reglages from authenticated';
  end if;
end $$;


-- BLOC 4 - Suppression des six colonnes (EFFACE les informations saisies)
alter table public.imprimerie_reglages drop column if exists entreprise_nom;

alter table public.imprimerie_reglages drop column if exists entreprise_telephone;

alter table public.imprimerie_reglages drop column if exists entreprise_adresse;

alter table public.imprimerie_reglages drop column if exists entreprise_mentions;

alter table public.imprimerie_reglages drop column if exists devis_validite_jours;

alter table public.imprimerie_reglages drop column if exists devis_conditions;
