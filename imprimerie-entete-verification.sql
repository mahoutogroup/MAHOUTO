-- =========================================================
-- MAHOUTO+ - Gestion de l imprimerie : VERIFICATION de imprimerie-entete.sql
-- Lecture seule : AUCUNE ecriture. A executer a la main APRES imprimerie-entete.sql.
-- Verdict en UNE SEULE LIGNE : toutes les colonnes doivent valoir true.
-- =========================================================

select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'imprimerie_reglages'
      and ((column_name in ('entreprise_nom', 'entreprise_telephone', 'entreprise_adresse',
                            'entreprise_mentions', 'devis_conditions') and data_type = 'text')
        or (column_name = 'devis_validite_jours' and data_type = 'integer'))) = 6
    as six_colonnes_bon_type,
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'imprimerie_reglages'
      and column_name in ('entreprise_nom', 'entreprise_telephone', 'entreprise_adresse',
                          'entreprise_mentions', 'devis_validite_jours', 'devis_conditions')
      and is_nullable = 'YES' and column_default is null) = 6 as six_colonnes_facultatives,
  (select count(*) from pg_constraint k
    where k.contype = 'c' and k.conrelid = to_regclass('public.imprimerie_reglages')
      and k.conname in ('imprimerie_reglages_entete_chk', 'imprimerie_reglages_textes_chk',
                        'imprimerie_reglages_validite_chk')) = 3 as trois_contraintes_presentes,
  coalesce((select position('<= 120' in pg_get_constraintdef(k.oid)) > 0
              and position('<= 60' in pg_get_constraintdef(k.oid)) > 0
              and position('<= 200' in pg_get_constraintdef(k.oid)) > 0
              from pg_constraint k where k.conname = 'imprimerie_reglages_entete_chk'
               and k.conrelid = to_regclass('public.imprimerie_reglages')), false)
    as longueurs_nom_telephone_adresse,
  coalesce((select position('<= 300' in pg_get_constraintdef(k.oid)) > 0
              and position('<= 500' in pg_get_constraintdef(k.oid)) > 0
              from pg_constraint k where k.conname = 'imprimerie_reglages_textes_chk'
               and k.conrelid = to_regclass('public.imprimerie_reglages')), false)
    as longueurs_mentions_conditions,
  coalesce((select position('365' in pg_get_constraintdef(k.oid)) > 0
              from pg_constraint k where k.conname = 'imprimerie_reglages_validite_chk'
               and k.conrelid = to_regclass('public.imprimerie_reglages')), false)
    as validite_jusqu_a_365,
  (select bool_and(has_column_privilege('authenticated', 'public.imprimerie_reglages', c, 'insert'))
     from unnest(array['entreprise_nom', 'entreprise_telephone', 'entreprise_adresse',
                       'entreprise_mentions', 'devis_validite_jours', 'devis_conditions']) c)
    as membres_peuvent_inserer,
  (select bool_and(has_column_privilege('authenticated', 'public.imprimerie_reglages', c, 'update'))
     from unnest(array['entreprise_nom', 'entreprise_telephone', 'entreprise_adresse',
                       'entreprise_mentions', 'devis_validite_jours', 'devis_conditions']) c)
    as membres_peuvent_modifier,
  (select bool_and(has_column_privilege('authenticated', 'public.imprimerie_reglages', c, 'select'))
     from unnest(array['entreprise_nom', 'entreprise_telephone', 'entreprise_adresse',
                       'entreprise_mentions', 'devis_validite_jours', 'devis_conditions']) c)
    as membres_peuvent_lire,
  not has_column_privilege('authenticated', 'public.imprimerie_reglages', 'compteur_devis',
                           'update') as compteur_non_modifiable_par_les_membres,
  not has_column_privilege('authenticated', 'public.imprimerie_reglages', 'compteur_devis',
                           'insert') as compteur_non_inserable_par_les_membres,
  not exists (select 1 from information_schema.column_privileges g
               where g.table_schema = 'public' and g.table_name = 'imprimerie_reglages'
                 and g.grantee in ('anon', 'PUBLIC')) as aucun_droit_de_colonne_anon_public,
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relrowsecurity
      and c.relname in ('imprimerie_reglages', 'imprimerie_papiers', 'imprimerie_tarifs',
                        'imprimerie_devis')) = 4 as rls_toujours_active_sur_les_4,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename like 'imprimerie\_%') = 16 as seize_politiques_toujours_la,
  not exists (select 1 from pg_policies
               where schemaname = 'public' and tablename like 'imprimerie\_%'
                 and position('is_admin' in coalesce(qual, '') || coalesce(with_check, '')) > 0)
    as aucune_politique_is_admin;
