-- =========================================================
-- MAHOUTO+ - Gestion de l imprimerie : informations de l en-tete des devis (PR G)
--
-- Ajoute SIX colonnes facultatives a imprimerie_reglages (une ligne par utilisateur) : nom, telephone,
-- adresse et mentions legales de l imprimerie, duree de validite et conditions des devis. Elles
-- serviront a l en-tete et au pied du futur PDF du devis. Une fois saisies, elles sont gardees.
--
-- CONFIDENTIALITE : ces colonnes sont dans une table deja privee. Les politiques RLS de imprimerie.sql
-- (ligne du proprietaire, membre non anonyme) les couvrent deja : AUCUNE politique nouvelle, aucun
-- acces pour l administrateur, aucun acces pour anon ni public. Aucune nouvelle table, aucun
-- declencheur, aucune donnee ajoutee. Le compteur de devis reste non modifiable par les membres.
--
-- Rien d existant n est modifie. Le droit de lecture de la table (select) couvre deja les nouvelles
-- colonnes. Les droits d ecriture se donnent colonne par colonne (BLOC 4).
-- Si imprimerie.sql est un jour relance en entier, son BLOC 11 retire ces droits : relancez le BLOC 4.
--
-- Tant que ce fichier n est pas execute, la page imprimerie.html reste utilisable : la carte Mon
-- imprimerie affiche que la fonction n est pas encore activee.
--
-- A EXECUTER A LA MAIN dans Supabase (SQL Editor), BLOC PAR BLOC, DANS L ORDRE, AVANT la fusion.
-- Chaque bloc se relance sans erreur. Aucun commentaire ne contient d apostrophe et tous les
-- commentaires sont AVANT les instructions. Ce fichier n est execute par aucun script du depot.
--
-- BLOCS : 1 prerequis (ne modifie rien) - 2 colonnes - 3 contraintes - 4 droits.
--
-- Retour arriere (EFFACE ces informations) : imprimerie-entete-rollback.sql.
-- Verification : imprimerie-entete-verification.sql, une ligne de booleens, tous vrais.
-- =========================================================


-- BLOC 1 - Verification des prerequis (ne modifie rien)
-- Refuse de continuer si la table est absente (executez imprimerie.sql) ou si une colonne existe
-- deja avec un autre type. Les colonnes deja presentes avec le bon type ne posent aucun probleme.
do $$
begin
  if to_regclass('public.imprimerie_reglages') is null then
    raise exception 'Table imprimerie_reglages introuvable : executez d abord imprimerie.sql';
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'imprimerie_reglages'
                and ((column_name in ('entreprise_nom', 'entreprise_telephone', 'entreprise_adresse',
                                      'entreprise_mentions', 'devis_conditions')
                      and data_type <> 'text')
                  or (column_name = 'devis_validite_jours' and data_type <> 'integer'))) then
    raise exception 'Une colonne de l en-tete existe deja avec un autre type';
  end if;
end $$;


-- BLOC 2 - Ajout des six colonnes : toutes facultatives, sans valeur par defaut
-- entreprise_nom, entreprise_telephone, entreprise_adresse : une ligne. entreprise_mentions et
-- devis_conditions : texte libre sur plusieurs lignes. devis_validite_jours : nombre de jours.
alter table public.imprimerie_reglages add column if not exists entreprise_nom text;

alter table public.imprimerie_reglages add column if not exists entreprise_telephone text;

alter table public.imprimerie_reglages add column if not exists entreprise_adresse text;

alter table public.imprimerie_reglages add column if not exists entreprise_mentions text;

alter table public.imprimerie_reglages add column if not exists devis_validite_jours integer;

alter table public.imprimerie_reglages add column if not exists devis_conditions text;


-- BLOC 3 - Contraintes : trois groupes, relancables
-- Une ligne : aucun caractere de controle. Plusieurs lignes : le retour a la ligne est permis, aucun
-- autre caractere de controle. Longueurs : nom 120, telephone 60, adresse 200, mentions 300,
-- conditions 500. Validite : de 1 a 365 jours. Une colonne vide (null) est toujours acceptee.
-- Les noms finissent par chk (et non check) pour que imprimerie-verification.sql, qui compte 23
-- contraintes nommees check, reste entierement vrai apres ce fichier.
alter table public.imprimerie_reglages drop constraint if exists imprimerie_reglages_entete_chk;

alter table public.imprimerie_reglages
  add constraint imprimerie_reglages_entete_chk
  check ((entreprise_nom is null or (char_length(entreprise_nom) <= 120
                                     and entreprise_nom !~ '[[:cntrl:]]'))
     and (entreprise_telephone is null or (char_length(entreprise_telephone) <= 60
                                           and entreprise_telephone !~ '[[:cntrl:]]'))
     and (entreprise_adresse is null or (char_length(entreprise_adresse) <= 200
                                         and entreprise_adresse !~ '[[:cntrl:]]')));

alter table public.imprimerie_reglages drop constraint if exists imprimerie_reglages_textes_chk;

alter table public.imprimerie_reglages
  add constraint imprimerie_reglages_textes_chk
  check ((entreprise_mentions is null or (char_length(entreprise_mentions) <= 300
                                          and replace(entreprise_mentions, chr(10), '')
                                              !~ '[[:cntrl:]]'))
     and (devis_conditions is null or (char_length(devis_conditions) <= 500
                                       and replace(devis_conditions, chr(10), '')
                                           !~ '[[:cntrl:]]')));

alter table public.imprimerie_reglages drop constraint if exists imprimerie_reglages_validite_chk;

alter table public.imprimerie_reglages
  add constraint imprimerie_reglages_validite_chk
  check (devis_validite_jours is null or devis_validite_jours between 1 and 365);


-- BLOC 4 - Droits par colonne pour authenticated : inserer et modifier les six colonnes
-- Rien pour anon ni public. Le compteur de devis, les dates et le proprietaire ne sont PAS concernes :
-- les membres ne peuvent toujours pas modifier compteur_devis. La lecture est deja couverte par le
-- droit select de la table.
grant insert (entreprise_nom, entreprise_telephone, entreprise_adresse, entreprise_mentions,
              devis_validite_jours, devis_conditions)
  on public.imprimerie_reglages to authenticated;

grant update (entreprise_nom, entreprise_telephone, entreprise_adresse, entreprise_mentions,
              devis_validite_jours, devis_conditions)
  on public.imprimerie_reglages to authenticated;
