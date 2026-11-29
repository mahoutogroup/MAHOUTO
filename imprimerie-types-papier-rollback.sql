-- =========================================================
-- MAHOUTO+ - Gestion de l imprimerie : RETOUR ARRIERE de imprimerie-types-papier.sql
--
-- ATTENTION : les papiers de type couche et bristol deviennent de type autre AVANT le retour a
-- l ancienne contrainte (qui ne connait pas ces deux types). Aucune ligne n est supprimee : seule la
-- valeur de la colonne type change, pour ces papiers, chez tous les utilisateurs.
-- Rien d autre n est touche : aucune table, aucune fonction, aucun declencheur, aucune politique.
--
-- A EXECUTER A LA MAIN, apres relecture, BLOC PAR BLOC. Le BLOC 1 refuse de s executer tant que la
-- ligne confirmation n est pas passee de NON a OUI. Chaque bloc se relance sans erreur.
-- Deployez d abord le code precedent (sans la PR), sinon la page proposerait encore ces deux types.
--
-- BLOCS : 1 confirmation - 2 conversion en autre - 3 ancienne contrainte.
-- =========================================================


-- BLOC 1 - Confirmation et avertissement (ne supprime rien)
do $$
declare
  confirmation constant text := 'NON';
  n_papiers integer := 0;
begin
  if to_regclass('public.imprimerie_papiers') is not null then
    execute 'select count(*) from public.imprimerie_papiers where type in (''couche'', ''bristol'')'
      into n_papiers;
  end if;
  raise warning 'ATTENTION : % papier(s) couche ou bristol deviendront de type autre.', n_papiers;
  if confirmation <> 'OUI' then
    raise exception 'Retour arriere NON confirme. Editez confirmation := OUI.';
  end if;
end $$;


-- BLOC 2 - Conversion : couche et bristol deviennent autre (aucune ligne supprimee)
do $$
begin
  if to_regclass('public.imprimerie_papiers') is not null then
    update public.imprimerie_papiers set type = 'autre' where type in ('couche', 'bristol');
  end if;
end $$;


-- BLOC 3 - Retour a l ancienne contrainte : les six types d origine
alter table public.imprimerie_papiers drop constraint if exists imprimerie_papiers_type_check;

alter table public.imprimerie_papiers
  add constraint imprimerie_papiers_type_check
  check (type in ('simple', 'cb', 'cfb', 'cf', 'carton', 'autre'));
