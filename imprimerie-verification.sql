-- =========================================================
-- MAHOUTO+ - Gestion de l imprimerie : VERIFICATION de imprimerie.sql
-- Lecture seule : AUCUNE ecriture. A executer a la main APRES imprimerie.sql.
-- Verdict en UNE SEULE LIGNE : toutes les colonnes doivent valoir true.
-- =========================================================

select
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and c.relname in ('imprimerie_reglages', 'imprimerie_papiers', 'imprimerie_tarifs',
                        'imprimerie_devis')) = 4 as quatre_tables_existent,
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relrowsecurity
      and c.relname in ('imprimerie_reglages', 'imprimerie_papiers', 'imprimerie_tarifs',
                        'imprimerie_devis')) = 4 as rls_activee_sur_les_4,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename like 'imprimerie\_%') = 16 as seize_politiques,
  not exists (select 1 from pg_policies
               where schemaname = 'public' and tablename like 'imprimerie\_%'
                 and not (roles::text[] = array['authenticated']))
    as politiques_authenticated_seulement,
  not exists (select 1 from pg_policies
               where schemaname = 'public' and tablename like 'imprimerie\_%'
                 and (roles::text[] && array['anon', 'public', 'service_role']))
    as aucune_politique_anon_public,
  not exists (select 1 from pg_policies
               where schemaname = 'public' and tablename like 'imprimerie\_%'
                 and position('is_admin' in coalesce(qual, '') || coalesce(with_check, '')) > 0)
    as aucune_politique_is_admin,
  not exists (select 1 from pg_policies
               where schemaname = 'public' and tablename like 'imprimerie\_%'
                 and position('imprimerie_membre' in coalesce(qual, '') || coalesce(with_check, '')) = 0)
    as sessions_anonymes_exclues,
  not exists (select 1 from information_schema.role_table_grants g
               where g.table_schema = 'public' and g.table_name like 'imprimerie\_%'
                 and g.grantee in ('anon', 'PUBLIC')) as aucun_droit_de_table_anon_public,
  not exists (select 1 from information_schema.column_privileges g
               where g.table_schema = 'public' and g.table_name like 'imprimerie\_%'
                 and g.grantee in ('anon', 'PUBLIC')) as aucun_droit_de_colonne_anon_public,
  not has_column_privilege('authenticated', 'public.imprimerie_reglages', 'compteur_devis',
                           'update') as compteur_non_modifiable_par_les_membres,
  (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid
    where not t.tgisinternal and c.relname like 'imprimerie\_%'
      and t.tgname like 'imprimerie\_%\_trg') = 12 as douze_declencheurs,
  (select count(*) from pg_constraint k join pg_class c on c.oid = k.conrelid
    where k.contype = 'c' and c.relname like 'imprimerie\_%'
      and k.conname like 'imprimerie\_%\_check') = 23 as contraintes_check_presentes,
  (select count(*) from pg_constraint k join pg_class c on c.oid = k.conrelid
    where k.contype = 'u' and c.relname like 'imprimerie\_%') = 2 as deux_unicites,
  (select count(*) from pg_constraint k join pg_class c on c.oid = k.conrelid
    where k.contype = 'f' and c.relname like 'imprimerie\_%' and k.confdeltype = 'c'
      and k.confrelid = to_regclass('auth.users')) = 4 as quatre_cles_etrangeres_cascade,
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name like 'imprimerie\_%' and column_name = 'user_id'
      and column_default = 'auth.uid()') = 4 as user_id_par_defaut_auth_uid,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and p.proconfig is not null
      and p.proname in ('imprimerie_papiers_quota', 'imprimerie_devis_quota',
                        'imprimerie_devis_numero')) = 3 as fonctions_definer_search_path,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proconfig is not null
      and p.proname like 'imprimerie\_%') = 7 as sept_fonctions_search_path_fixe,
  coalesce(not has_function_privilege('anon', 'public.imprimerie_devis_numero()', 'execute')
    and not has_function_privilege('authenticated', 'public.imprimerie_devis_numero()', 'execute')
    and not has_function_privilege('anon', 'public.imprimerie_devis_quota()', 'execute')
    and not has_function_privilege('authenticated', 'public.imprimerie_garde_proprietaire()',
                                   'execute'), false) as fonctions_de_declencheur_fermees,
  coalesce(has_function_privilege('authenticated', 'public.imprimerie_membre()', 'execute')
    and not has_function_privilege('anon', 'public.imprimerie_membre()', 'execute'), false)
    as fonction_membre_authenticated_seulement;
