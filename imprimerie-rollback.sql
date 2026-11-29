-- =========================================================
-- MAHOUTO+ - Gestion de l imprimerie : RETOUR ARRIERE de imprimerie.sql
--
-- ATTENTION : ce retour arriere EFFACE TOUTES LES DONNEES du module (reglages, papiers, tarifs
-- et devis de tous les utilisateurs) : c est irreversible. Exportez ce qu il faut avant.
-- Il supprime les politiques, les declencheurs, les fonctions et les quatre tables. Rien d autre
-- n est touche : aucune table ni fonction existante du depot.
--
-- A EXECUTER A LA MAIN, apres relecture, BLOC PAR BLOC. Le BLOC 1 refuse de s executer tant que la
-- ligne confirmation n est pas passee de NON a OUI. Chaque bloc se relance sans erreur.
-- Deployez d abord le code precedent (sans la PR).
--
-- BLOCS : 1 confirmation - 2 politiques - 3 declencheurs - 4 fonctions - 5 tables.
-- =========================================================


-- BLOC 1 - Confirmation et avertissement (ne supprime rien)
do $$
declare
  confirmation constant text := 'NON';
  n_devis integer := 0;
begin
  if to_regclass('public.imprimerie_devis') is not null then
    execute 'select count(*) from public.imprimerie_devis' into n_devis;
  end if;
  raise warning 'ATTENTION : % devis et toutes les donnees du module seront EFFACES.', n_devis;
  if confirmation <> 'OUI' then
    raise exception 'Retour arriere NON confirme. Editez confirmation := OUI.';
  end if;
end $$;


-- BLOC 2 - Politiques
do $$
declare
  v_table text;
  v_op text;
begin
  foreach v_table in array array['imprimerie_reglages', 'imprimerie_papiers',
                                 'imprimerie_tarifs', 'imprimerie_devis'] loop
    if to_regclass('public.' || v_table) is not null then
      foreach v_op in array array['select', 'insert', 'update', 'delete'] loop
        execute format('drop policy if exists %I on public.%I', v_table || '_' || v_op, v_table);
      end loop;
    end if;
  end loop;
end $$;


-- BLOC 3 - Declencheurs
drop trigger if exists imprimerie_reglages_1_garde_trg on public.imprimerie_reglages;

drop trigger if exists imprimerie_reglages_9_maj_trg on public.imprimerie_reglages;

drop trigger if exists imprimerie_papiers_1_garde_trg on public.imprimerie_papiers;

drop trigger if exists imprimerie_papiers_2_quota_trg on public.imprimerie_papiers;

drop trigger if exists imprimerie_papiers_9_maj_trg on public.imprimerie_papiers;

drop trigger if exists imprimerie_tarifs_1_garde_trg on public.imprimerie_tarifs;

drop trigger if exists imprimerie_tarifs_9_maj_trg on public.imprimerie_tarifs;

drop trigger if exists imprimerie_devis_1_garde_trg on public.imprimerie_devis;

drop trigger if exists imprimerie_devis_2_quota_trg on public.imprimerie_devis;

drop trigger if exists imprimerie_devis_3_numero_trg on public.imprimerie_devis;

drop trigger if exists imprimerie_devis_4_fige_trg on public.imprimerie_devis;

drop trigger if exists imprimerie_devis_9_maj_trg on public.imprimerie_devis;


-- BLOC 4 - Fonctions
drop function if exists public.imprimerie_devis_numero_fige() cascade;

drop function if exists public.imprimerie_devis_numero() cascade;

drop function if exists public.imprimerie_devis_quota() cascade;

drop function if exists public.imprimerie_papiers_quota() cascade;

drop function if exists public.imprimerie_maj_le() cascade;

drop function if exists public.imprimerie_garde_proprietaire() cascade;

drop function if exists public.imprimerie_membre() cascade;


-- BLOC 5 - Tables (dans l ordre inverse des dependances, avec cascade)
drop table if exists public.imprimerie_devis cascade;

drop table if exists public.imprimerie_tarifs cascade;

drop table if exists public.imprimerie_papiers cascade;

drop table if exists public.imprimerie_reglages cascade;
