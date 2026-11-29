-- =========================================================
-- MAHOUTO+ - Gestion de l imprimerie : VERIFICATION de imprimerie-types-papier.sql
-- Lecture seule : AUCUNE ecriture. A executer a la main APRES imprimerie-types-papier.sql.
-- Verdict en UNE SEULE LIGNE : toutes les colonnes doivent valoir true.
-- La contrainte est lue dans le catalogue : elle doit citer exactement les huit types, ni plus ni moins.
-- =========================================================

select
  exists (select 1 from pg_constraint
           where conname = 'imprimerie_papiers_type_check' and contype = 'c'
             and conrelid = to_regclass('public.imprimerie_papiers')) as contrainte_presente,
  coalesce((select position('''simple''' in pg_get_constraintdef(k.oid)) > 0
              and position('''cb''' in pg_get_constraintdef(k.oid)) > 0
              and position('''cfb''' in pg_get_constraintdef(k.oid)) > 0
              and position('''cf''' in pg_get_constraintdef(k.oid)) > 0
              and position('''carton''' in pg_get_constraintdef(k.oid)) > 0
              and position('''autre''' in pg_get_constraintdef(k.oid)) > 0
              from pg_constraint k
             where k.conname = 'imprimerie_papiers_type_check'
               and k.conrelid = to_regclass('public.imprimerie_papiers')), false)
    as six_anciens_types_acceptes,
  coalesce((select position('''couche''' in pg_get_constraintdef(k.oid)) > 0
              and position('''bristol''' in pg_get_constraintdef(k.oid)) > 0
              from pg_constraint k
             where k.conname = 'imprimerie_papiers_type_check'
               and k.conrelid = to_regclass('public.imprimerie_papiers')), false)
    as couche_et_bristol_acceptes,
  coalesce((select (length(pg_get_constraintdef(k.oid))
                    - length(replace(pg_get_constraintdef(k.oid), '::text', ''))) / 6 = 8
              from pg_constraint k
             where k.conname = 'imprimerie_papiers_type_check'
               and k.conrelid = to_regclass('public.imprimerie_papiers')), false)
    as exactement_huit_valeurs,
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relrowsecurity
      and c.relname in ('imprimerie_reglages', 'imprimerie_papiers', 'imprimerie_tarifs',
                        'imprimerie_devis')) = 4 as rls_toujours_active_sur_les_4,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename like 'imprimerie\_%') = 16 as seize_politiques_toujours_la;
