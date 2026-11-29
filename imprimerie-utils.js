/* =========================================================
   MAHOUTO+ / MAJESTÉ PRESSE — Gestion de l'imprimerie : fonctions PURES de la page imprimerie.html
   (assemblage des tarifs pour le moteur, conversion formulaire <-> base, saisie des nombres, affichage des
   montants, traduction des erreurs). Aucun accès à l'écran, au réseau, au stockage ni à Supabase : testé sous Node.

   RIEN N'EST EN DUR : aucun tarif, aucun prix, aucune marge. Tout vient de ce que chaque imprimeur saisit.
   La structure de « config » d'un tarif est EXACTEMENT celle attendue par imprimerie-calc.js (le moteur la valide).
   ========================================================= */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ImprimerieUtils = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* ---------- Constantes (unités et plafonds de saisie, jamais des tarifs) ---------- */

  var NBSP = " ";
  var FINE = " ";                  // espace fine insécable (séparateur de milliers)
  var MAX_CHIFFRES = 15;
  var MAX_POURCENT = 1000;              // plafond de saisie d'un pourcentage
  var BP_PAR_POURCENT = 100;            // 1 % = 100 centièmes de pour cent
  var BP_CENT_POURCENT = 10000;         // 100 %
  var MAX_NOM = 80;
  var MAX_MONTANT = 1000000000;
  var MAX_DIMENSION = 5000;
  var MAX_LIGNES = 50;
  var MAX_CARNETS = 100000;
  var MAX_SURPLUS = 100000;
  var MAX_GRAMMAGE = 10000;
  var ARRONDI_DEFAUT = 25;
  var LIMITE_PAPIERS = 100;
  var CODES = ["couverture", "calque", "plaque", "impression", "numerotation", "finition", "coupe", "saisie"];
  var TYPES_PAPIER = ["simple", "cb", "cfb", "cf", "couche", "bristol", "carton", "autre"];
  // Étiquettes affichées : le papier chimique est le papier autocopiant ; le premier exemplaire est le détachable, les suivants sont des souches.
  var LIBELLES_TYPE_PAPIER = { simple: "Papier simple", cb: "Chimique — dessus (détachable)", cfb: "Chimique — milieu", cf: "Chimique — dessous (dernière souche)", couche: "Papier couché", bristol: "Bristol", carton: "Carton", autre: "Autre" };
  var MODES_PRIX_PAPIER = ["feuille", "rame"];
  var MODES_PLAQUE = ["global", "par_plaque", "par_couleur", "par_exemplaire"];
  var MODES_FEUILLETS = ["tranche", "unitaire", "forfait"];
  var ARRONDIS = [25, 50, 100];
  var MM_PAR_CM = 10;
  var MAX_CM = 500;                     // 5000 mm
  var MAX_EXEMPLAIRES = 10;             // même plafond que le moteur
  var PREMIERE_FEUILLE = { largeur: 650, hauteur: 1000 };   // format de feuille proposé à la création d'un papier (modifiable)
  // Devis enregistrés (mêmes plafonds que la table imprimerie_devis)
  var VERSION_CALCUL = "1";             // le moteur n'a pas de numéro de version : cette constante marque le format des devis enregistrés
  var STATUTS_DEVIS = ["brouillon", "envoye", "accepte", "refuse"];
  var LIBELLES_STATUT = { brouillon: "Brouillon", envoye: "Envoyé", accepte: "Accepté", refuse: "Refusé" };
  var MAX_TEXTE_DEVIS = 120;
  var LIMITE_DEVIS = 2000;
  var PAGE_DEVIS = 50;
  var MAX_JSON_OCTETS = 65536;
  var MARGE_JSON_OCTETS = 1024;         // marge de sécurité sous le plafond de la base
  var LIMITE_JSON_UTILE = MAX_JSON_OCTETS - MARGE_JSON_OCTETS;
  var MAX_COUT_DEVIS = 10000000000;
  // Informations de l'en-tête des devis (mêmes plafonds que imprimerie-entete.sql)
  var MAX_ENTREPRISE_NOM = 120;
  var MAX_ENTREPRISE_TELEPHONE = 60;
  var MAX_ENTREPRISE_ADRESSE = 200;
  var MAX_ENTREPRISE_MENTIONS = 300;
  var MAX_DEVIS_CONDITIONS = 500;
  var MIN_VALIDITE_JOURS = 1;
  var MAX_VALIDITE_JOURS = 365;
  var COLONNES_ENTETE = ["entreprise_nom", "entreprise_telephone", "entreprise_adresse", "entreprise_mentions", "devis_validite_jours", "devis_conditions"];
  var OCTETS_COURANT = 3;               // octets UTF-8 d'un caractère courant hors latin
  var OCTETS_RARE = 4;                  // octets UTF-8 d'un caractère hors plan de base
  var DIX = 10;                         // en dessous de 10, une date s'écrit avec un zéro devant
  var CENTIEME = 100;                   // arrondi des écarts de pourcentage au centième

  function isInt(v) { return typeof v === "number" && isFinite(v) && Math.floor(v) === v && Math.abs(v) <= Number.MAX_SAFE_INTEGER; }
  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function copie(o) { return JSON.parse(JSON.stringify(o)); }

  /* =========================================================
     Saisie des nombres
     ========================================================= */

  /**
   * parseNombre(raw, opts) : lit un nombre saisi (« 1 200 », « 1200 », « 2,5 »). Retourne { empty, value, error }.
   *   opts : { entier: true (par défaut) | false, decimales: nombre maximal de décimales, min, max }
   * Refuse : texte, négatif, décimales pour un entier, trop de chiffres. La virgule et le point valent la virgule décimale.
   */
  function parseNombre(raw, opts) {
    opts = opts || {};
    var entier = opts.entier !== false;
    if (raw === null || raw === undefined) return { empty: true, value: null, error: null };
    if (typeof raw === "number") {
      if (!isFinite(raw)) return { empty: false, value: null, error: "Nombre invalide." };
      raw = String(raw);
    }
    var s = String(raw).replace(/[\s  ]/g, "");
    if (s === "") return { empty: true, value: null, error: null };
    if (/^[-−]/.test(s)) return { empty: false, value: null, error: "Une valeur négative n'est pas autorisée." };
    s = s.replace(",", ".");
    if (!/^\d+(\.\d+)?$/.test(s)) return { empty: false, value: null, error: "Entrez un nombre (chiffres seulement)." };
    var parts = s.split(".");
    if (parts[0].length + (parts[1] ? parts[1].length : 0) > MAX_CHIFFRES) return { empty: false, value: null, error: "Ce nombre est trop grand." };
    if (entier && parts[1] !== undefined) return { empty: false, value: null, error: "Entrez un nombre entier (sans virgule)." };
    if (!entier && opts.decimales !== undefined && parts[1] && parts[1].length > opts.decimales) {
      return { empty: false, value: null, error: "Au plus " + opts.decimales + " chiffre(s) après la virgule." };
    }
    var v = Number(s);
    if (!isFinite(v)) return { empty: false, value: null, error: "Ce nombre est trop grand." };
    if (opts.min !== undefined && v < opts.min) return { empty: false, value: null, error: "La valeur doit être au moins " + opts.min + "." };
    if (opts.max !== undefined && v > opts.max) return { empty: false, value: null, error: "La valeur doit être au plus " + opts.max + "." };
    return { empty: false, value: v, error: null };
  }

  /* =========================================================
     Dimensions : centimètres saisis et affichés, millimètres entiers en base
     ========================================================= */

  /**
   * cmVersMm(raw) : « 14,8 » -> 148 ; « 65 » -> 650 ; « 0,1 » -> 1. Retourne { empty, value, error }. Calcul exact sur le texte (aucune
   * virgule flottante). Refuse : texte, négatif, zéro, plus d'une décimale, plus de 500 cm.
   */
  function cmVersMm(raw) {
    var p = parseNombre(raw, { entier: false });
    if (p.empty || p.error) return p;
    var s = String(raw).replace(/[\s\u00A0\u202F]/g, "").replace(",", ".");
    var parts = s.split(".");
    var dec = (parts[1] || "").replace(/0+$/, "");
    if (dec.length > 1) return { empty: false, value: null, error: "Au plus une décimale (par exemple 14,8)." };
    var mm = Number(parts[0]) * MM_PAR_CM + (dec ? Number(dec) : 0);
    if (mm === 0) return { empty: false, value: null, error: "La valeur doit être supérieure à zéro." };
    if (mm > MAX_CM * MM_PAR_CM) return { empty: false, value: null, error: "La valeur doit être au plus " + MAX_CM + " cm." };
    return { empty: false, value: mm, error: null };
  }

  /** mmVersCm(148) -> « 14,8 » ; 650 -> « 65 » ; valeur invalide -> « ». */
  function mmVersCm(mm) {
    if (!isInt(mm) || mm < 1 || mm > MAX_DIMENSION) return "";
    var entier = Math.floor(mm / MM_PAR_CM), reste = mm - entier * MM_PAR_CM;
    return reste ? entier + "," + reste : String(entier);
  }

  /* =========================================================
     Noms d'exemplaires : « Détachable » puis « Souche » (deux exemplaires) ou « Souche 1 », « Souche 2 »… (trois ou plus)
     ========================================================= */

  function nomExemplaireParDefaut(index, total) {
    if (index === 0) return "Détachable";
    return total <= 2 ? "Souche" : "Souche " + index;
  }

  /** Recalcule les noms par défaut ; un nom modifié à la main (modifie === true) n'est jamais écrasé. */
  function appliquerNomsParDefaut(couches) {
    var liste = Array.isArray(couches) ? couches : [];
    return liste.map(function (c, i) {
      var base = isObj(c) ? c : {};
      var modifie = base.modifie === true && typeof base.nom === "string" && base.nom.trim() !== "";
      return { nom: modifie ? base.nom : nomExemplaireParDefaut(i, liste.length), papier: typeof base.papier === "string" ? base.papier : "", modifie: modifie };
    });
  }

  /* =========================================================
     Affichage
     ========================================================= */

  // Montant en FCFA : « 6 375 F » (espace fine entre les milliers, espace insécable avant F).
  function formatFcfa(n) {
    if (!isInt(n)) return "—";
    var neg = n < 0;
    var s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, FINE);
    return (neg ? "-" : "") + s + NBSP + "F";
  }

  // Nombre avec espaces fines (quantités).
  function formatNombre(n) {
    if (!isInt(n)) return "—";
    return (n < 0 ? "-" : "") + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, FINE);
  }

  // Pourcentage lisible : 20 -> « 20 % », 20.29 -> « 20,29 % ».
  function formatPourcent(p) {
    if (typeof p !== "number" || !isFinite(p)) return "—";
    return String(p).replace(".", ",") + NBSP + "%";
  }

  /* =========================================================
     Centièmes de pour cent (valeur_prix_bp) <-> pourcentage lisible
     ========================================================= */

  /** 2000 -> « 20 » ; 1250 -> « 12,5 » ; 5 -> « 0,05 » ; invalide ou vide -> « ». */
  function bpVersPourcent(bp) {
    if (!isInt(bp) || bp < 0) return "";
    var entier = Math.floor(bp / BP_PAR_POURCENT);
    var reste = bp - entier * BP_PAR_POURCENT;
    if (reste === 0) return String(entier);
    var dec = String(reste);
    while (dec.length < 2) dec = "0" + dec;
    return entier + "," + dec.replace(/0$/, "");
  }

  /** « 20 » -> 2000 ; « 12,5 » -> 1250 ; « 0,05 » -> 5. Retourne { empty, value, error }. Calcul exact, sans virgule flottante. */
  function pourcentVersBp(texte) {
    var p = parseNombre(texte, { entier: false, decimales: 2, min: 0, max: MAX_POURCENT });
    if (p.empty || p.error) return p;
    var s = String(texte).replace(/[\s  ]/g, "").replace(",", ".");
    var parts = s.split(".");
    var frac = ((parts[1] || "") + "00").slice(0, 2);
    return { empty: false, value: Number(parts[0]) * BP_PAR_POURCENT + Number(frac), error: null };
  }

  /* =========================================================
     Assemblage des tarifs pour le moteur
     ========================================================= */

  /**
   * assemblerTarifs({ papiers, tarifs }) : construit l'objet « tarifs » d'imprimerie-calc.js à partir des lignes des tables
   * imprimerie_papiers ({ nom, mode_prix, prix, actif }) et imprimerie_tarifs ({ code, config, actif }).
   * Les papiers et les étapes INACTIFS sont ignorés. Un papier est repéré par son nom. Rien n'est inventé : tout part vide.
   */
  function assemblerTarifs(donnees) {
    var d = isObj(donnees) ? donnees : {};
    var out = { papiers: {} };
    (Array.isArray(d.papiers) ? d.papiers : []).forEach(function (p) {
      if (!isObj(p) || p.actif !== true || typeof p.nom !== "string" || p.nom === "") return;
      if (MODES_PRIX_PAPIER.indexOf(p.mode_prix) === -1 || !isInt(p.prix)) return;
      // propriété propre, même pour un nom comme « __proto__ »
      Object.defineProperty(out.papiers, p.nom, { value: { mode: p.mode_prix, prix: p.prix }, enumerable: true, writable: true, configurable: true });
    });
    (Array.isArray(d.tarifs) ? d.tarifs : []).forEach(function (t) {
      if (!isObj(t) || t.actif === false || CODES.indexOf(t.code) === -1 || !isObj(t.config)) return;
      if (Object.keys(t.config).length === 0) return;
      out[t.code] = copie(t.config);
    });
    return out;
  }

  /** Vrai quand aucun papier et aucune étape n'est réglé (le calculateur renvoie alors vers « Mes tarifs »). */
  function tarifsVides(tarifs) {
    if (!isObj(tarifs)) return true;
    return Object.keys(tarifs.papiers || {}).length === 0 && CODES.every(function (c) { return !isObj(tarifs[c]); });
  }

  /** Configuration du prix de vente suggéré (entrée « prix » du moteur) à partir de la ligne imprimerie_reglages, ou null. */
  function prixDepuisReglages(reglages) {
    var r = isObj(reglages) ? reglages : {};
    if ((r.mode_prix !== "marge" && r.mode_prix !== "majoration") || !isInt(r.valeur_prix_bp) || r.valeur_prix_bp < 0) return null;
    var cfg = { mode: r.mode_prix, valeur: r.valeur_prix_bp / BP_PAR_POURCENT };
    if (ARRONDIS.indexOf(r.arrondi_prix) !== -1) cfg.arrondi = r.arrondi_prix;
    if (isInt(r.prix_minimum_devis) && r.prix_minimum_devis > 0) cfg.minimum = r.prix_minimum_devis;
    return cfg;
  }

  /* =========================================================
     Formulaires <-> configuration d'un tarif
     ========================================================= */

  function lireEntier(champs, cle, nom, erreurs, o) {
    var p = parseNombre(champs[cle], { entier: true, min: o.min === undefined ? 0 : o.min, max: o.max === undefined ? MAX_MONTANT : o.max });
    if (p.error) { erreurs[cle] = nom + " : " + p.error; return undefined; }
    if (p.empty) { if (o.requis) erreurs[cle] = nom + " : champ obligatoire."; return null; }
    return p.value;
  }

  // Lignes de paliers « jusqu'à N : prix » (finition : carnets ; coupe : feuilles).
  function lirePaliers(lignes, cle, nom, erreurs) {
    var out = [], dernier = 0;
    var liste = Array.isArray(lignes) ? lignes : [];
    liste.forEach(function (l, i) {
      var j = parseNombre(isObj(l) ? l.jusqua : "", { entier: true, min: 1, max: MAX_MONTANT });
      var pr = parseNombre(isObj(l) ? l.prix : "", { entier: true, min: 0, max: MAX_MONTANT });
      if (j.empty && pr.empty) return;
      if (j.error || j.empty) { erreurs[cle] = nom + " : limite du palier " + (i + 1) + " : " + (j.error || "champ obligatoire."); return; }
      if (pr.error || pr.empty) { erreurs[cle] = nom + " : prix du palier " + (i + 1) + " : " + (pr.error || "champ obligatoire."); return; }
      if (j.value <= dernier) { erreurs[cle] = nom + " : les limites des paliers doivent être croissantes."; return; }
      dernier = j.value;
      out.push({ jusqua: j.value, prix: pr.value });
    });
    if (!out.length && !erreurs[cle]) erreurs[cle] = nom + " : indiquez au moins un palier.";
    if (out.length > MAX_LIGNES) erreurs[cle] = nom + " : trop de paliers.";
    return out;
  }

  /**
   * configDepuisFormulaire(code, champs) : convertit les champs texte d'un formulaire d'étape en config du moteur.
   * Retourne { ok, config, erreurs } (erreurs : { champ: message }). Les champs vides facultatifs sont omis.
   */
  function configDepuisFormulaire(code, champs) {
    var c = isObj(champs) ? champs : {};
    var erreurs = {}, config = {};
    if (CODES.indexOf(code) === -1) return { ok: false, config: null, erreurs: { code: "Étape inconnue." } };
    if (code === "couverture") {
      var mc = MODES_PRIX_PAPIER.indexOf(c.mode) !== -1 ? c.mode : "feuille";
      var pc = lireEntier(c, "prix", "Prix de la feuille de couverture", erreurs, { requis: true });
      config = { mode: mc, prix: pc };
    } else if (code === "calque" || code === "plaque") {
      var nom = code === "calque" ? "Prix du calque" : "Prix de la plaque-insolation";
      var mp = MODES_PLAQUE.indexOf(c.mode) !== -1 ? c.mode : "global";
      var pp = lireEntier(c, "prix", nom, erreurs, { requis: true });
      config = { mode: mp, prix: pp };
    } else if (code === "impression" || code === "numerotation") {
      var nm = code === "impression" ? "Impression" : "Numérotation";
      var mf = MODES_FEUILLETS.indexOf(c.mode) !== -1 ? c.mode : "tranche";
      var pf = lireEntier(c, "prix", nm + " : prix", erreurs, { requis: true });
      config = { mode: mf, prix: pf };
      if (mf === "tranche") config.taille = lireEntier(c, "taille", nm + " : taille de la tranche", erreurs, { requis: true, min: 1 });
    } else if (code === "finition") {
      config = { paliers: lirePaliers(c.paliers, "paliers", "Finition", erreurs) };
      var dep = lireEntier(c, "a_partir_de", "Finition : à partir de", erreurs, { min: 1, max: MAX_CARNETS });
      if (dep !== null && dep !== undefined) config.a_partir_de = dep;
    } else if (code === "coupe") {
      var mq = c.mode === "proportionnel" ? "proportionnel" : "paliers";
      config = { mode: mq };
      if (mq === "paliers") config.paliers = lirePaliers(c.paliers, "paliers", "Coupe", erreurs);
      else {
        config.prix_par_feuille = lireEntier(c, "prix_par_feuille", "Coupe : prix par feuille", erreurs, { requis: true });
        var mn = lireEntier(c, "minimum", "Coupe : minimum", erreurs, {});
        if (mn !== null && mn !== undefined) config.minimum = mn;
      }
      if (c.compter_couverture === false || c.compter_couverture === "non") config.compter_couverture = false;
    } else if (code === "saisie") {
      config = { prix: lireEntier(c, "prix", "Saisie : prix par modèle", erreurs, { requis: true }) };
    }
    var ok = Object.keys(erreurs).length === 0;
    return { ok: ok, config: ok ? config : null, erreurs: erreurs };
  }

  /** L'inverse : config d'un tarif -> champs texte du formulaire (tout vide si config absente). */
  function formulaireDepuisConfig(code, config) {
    var cf = isObj(config) ? config : {};
    var t = function (v) { return isInt(v) ? String(v) : ""; };
    var palier = function (l) { return (Array.isArray(l) ? l : []).map(function (p) { return { jusqua: t(p && p.jusqua), prix: t(p && p.prix) }; }); };
    if (code === "couverture") return { mode: MODES_PRIX_PAPIER.indexOf(cf.mode) !== -1 ? cf.mode : "feuille", prix: t(cf.prix) };
    if (code === "calque" || code === "plaque") return { mode: MODES_PLAQUE.indexOf(cf.mode) !== -1 ? cf.mode : "global", prix: t(cf.prix) };
    if (code === "impression" || code === "numerotation") return { mode: MODES_FEUILLETS.indexOf(cf.mode) !== -1 ? cf.mode : "tranche", taille: t(cf.taille), prix: t(cf.prix) };
    if (code === "finition") return { paliers: palier(cf.paliers), a_partir_de: t(cf.a_partir_de) };
    if (code === "coupe") return { mode: cf.mode === "proportionnel" ? "proportionnel" : "paliers", paliers: palier(cf.paliers), prix_par_feuille: t(cf.prix_par_feuille), minimum: t(cf.minimum), compter_couverture: cf.compter_couverture === false ? "non" : "oui" };
    if (code === "saisie") return { prix: t(cf.prix) };
    return {};
  }

  /* =========================================================
     Papiers et réglages généraux
     ========================================================= */

  /** Champs texte d'un papier -> ligne à envoyer à la base (JAMAIS user_id). Retourne { ok, ligne, erreurs }. */
  function papierDepuisFormulaire(champs) {
    var c = isObj(champs) ? champs : {};
    var erreurs = {};
    var nom = typeof c.nom === "string" ? c.nom.replace(/\s+/g, " ").trim() : "";
    if (!nom) erreurs.nom = "Le nom du papier est obligatoire.";
    else if (nom.length > MAX_NOM) erreurs.nom = "Le nom du papier est trop long (" + MAX_NOM + " caractères au plus).";
    var type = c.type === undefined || c.type === null || c.type === "" ? "simple" : c.type;
    if (TYPES_PAPIER.indexOf(type) === -1) erreurs.type = "Choisissez un type de papier de la liste.";
    var mode = MODES_PRIX_PAPIER.indexOf(c.mode_prix) !== -1 ? c.mode_prix : "feuille";
    var gr = parseNombre(c.grammage, { entier: true, min: 0, max: MAX_GRAMMAGE });
    if (gr.error) erreurs.grammage = "Grammage : " + gr.error;
    var lg = cmVersMm(c.largeur_cm);
    if (lg.error || lg.empty) erreurs.largeur_cm = "Largeur : " + (lg.error || "champ obligatoire.");
    var ht = cmVersMm(c.hauteur_cm);
    if (ht.error || ht.empty) erreurs.hauteur_cm = "Hauteur : " + (ht.error || "champ obligatoire.");
    var px = parseNombre(c.prix, { entier: true, min: 0, max: MAX_MONTANT });
    if (px.error || px.empty) erreurs.prix = "Prix : " + (px.error || "champ obligatoire.");
    var ok = Object.keys(erreurs).length === 0;
    return {
      ok: ok, erreurs: erreurs,
      ligne: ok ? { nom: nom, type: type, grammage: gr.empty ? null : gr.value, largeur_mm: lg.value, hauteur_mm: ht.value, mode_prix: mode, prix: px.value, actif: c.actif !== false } : null
    };
  }

  /** Ligne de la table -> champs texte du formulaire. Sans ligne : formulaire vide avec le format de feuille proposé. */
  function formulaireDepuisPapier(ligne) {
    if (!isObj(ligne)) return { nom: "", type: "simple", grammage: "", largeur_cm: mmVersCm(PREMIERE_FEUILLE.largeur), hauteur_cm: mmVersCm(PREMIERE_FEUILLE.hauteur), mode_prix: "feuille", prix: "", actif: true };
    var t = function (v) { return isInt(v) ? String(v) : ""; };
    return { nom: typeof ligne.nom === "string" ? ligne.nom : "", type: TYPES_PAPIER.indexOf(ligne.type) !== -1 ? ligne.type : "simple", grammage: t(ligne.grammage), largeur_cm: mmVersCm(ligne.largeur_mm), hauteur_cm: mmVersCm(ligne.hauteur_mm), mode_prix: ligne.mode_prix === "rame" ? "rame" : "feuille", prix: t(ligne.prix), actif: ligne.actif !== false };
  }

  /** Réglages généraux (champs texte) -> ligne à envoyer (JAMAIS user_id, compteur_devis, created_at, updated_at). */
  function reglagesDepuisFormulaire(champs) {
    var c = isObj(champs) ? champs : {};
    var erreurs = {}, ligne = {};
    var sp = parseNombre(c.surplus_defaut, { entier: true, min: 0, max: MAX_SURPLUS });
    if (sp.error) erreurs.surplus_defaut = "Surplus : " + sp.error; else ligne.surplus_defaut = sp.empty ? 0 : sp.value;
    var ar = parseNombre(c.arrondi_prix, { entier: true });
    if (ar.error || (!ar.empty && ARRONDIS.indexOf(ar.value) === -1)) erreurs.arrondi_prix = "L'arrondi du prix doit être 25, 50 ou 100.";
    else ligne.arrondi_prix = ar.empty ? ARRONDI_DEFAUT : ar.value;
    var mode = c.mode_prix === "marge" || c.mode_prix === "majoration" ? c.mode_prix : null;
    var bp = pourcentVersBp(c.valeur_prix);
    if (bp.error) erreurs.valeur_prix = "Pourcentage : " + bp.error;
    else if (mode && bp.empty) erreurs.valeur_prix = "Indiquez le pourcentage de la " + (mode === "marge" ? "marge" : "majoration") + ".";
    else if (mode === "marge" && bp.value >= BP_CENT_POURCENT) erreurs.valeur_prix = "La marge doit être inférieure à 100 %.";
    ligne.mode_prix = mode;
    ligne.valeur_prix_bp = mode && !bp.empty && !bp.error ? bp.value : null;
    var mn = parseNombre(c.prix_minimum_devis, { entier: true, min: 0, max: MAX_MONTANT });
    if (mn.error) erreurs.prix_minimum_devis = "Prix minimum : " + mn.error; else ligne.prix_minimum_devis = mn.empty ? null : mn.value;
    var ok = Object.keys(erreurs).length === 0;
    return { ok: ok, erreurs: erreurs, ligne: ok ? ligne : null };
  }

  /** Ligne imprimerie_reglages -> champs texte (vides si absente). */
  function formulaireDepuisReglages(ligne) {
    var r = isObj(ligne) ? ligne : {};
    var t = function (v) { return isInt(v) ? String(v) : ""; };
    return { surplus_defaut: t(r.surplus_defaut), arrondi_prix: ARRONDIS.indexOf(r.arrondi_prix) !== -1 ? String(r.arrondi_prix) : String(ARRONDI_DEFAUT), mode_prix: r.mode_prix === "marge" || r.mode_prix === "majoration" ? r.mode_prix : "", valeur_prix: bpVersPourcent(r.valeur_prix_bp), prix_minimum_devis: t(r.prix_minimum_devis) };
  }

  /* =========================================================
     Calculateur : champs texte -> entrées du moteur
     ========================================================= */

  /**
   * entreesDepuisFormulaire(form, reglages) : convertit la saisie du calculateur (textes) en entrées d'imprimerie-calc.js.
   * form : { carnets, jeux, poses, surplus, couches:[{nom,papier}], couverture:{actif,poses}, coupe, coupeManuel, saisie, modeles,
   *          numerotation, zemidjan, finitionManuel, prixVente, plaques, couleurs, autres:[{libelle,montant}] }
   * Retourne { ok, entrees, erreurs } (erreurs : { idDuChamp: message }). Un champ facultatif vide est simplement absent.
   */
  function entreesDepuisFormulaire(form, reglages) {
    var f = isObj(form) ? form : {};
    var erreurs = {}, e = {};
    function nb(cle, id, nom, o) {
      var p = parseNombre(f[cle], { entier: true, min: o.min, max: o.max });
      if (p.error) { erreurs[id] = nom + " : " + p.error; return undefined; }
      return p.empty ? null : p.value;
    }
    var v;
    v = nb("carnets", "carnets", "Nombre de carnets", { min: 1 }); if (v !== null && v !== undefined) e.carnets = v;
    v = nb("jeux", "jeux_par_carnet", "Feuillets par carnet", { min: 1 }); if (v !== null && v !== undefined) e.jeux_par_carnet = v;
    v = nb("poses", "poses_manuel", "Poses par feuille", { min: 1 }); if (v !== null && v !== undefined) e.poses_manuel = v;
    v = nb("surplus", "surplus", "Surplus", { min: 0 }); if (v !== null && v !== undefined) e.surplus = v;
    e.couches = (Array.isArray(f.couches) ? f.couches : []).map(function (c) { return { nom: isObj(c) && typeof c.nom === "string" ? c.nom.trim() : "", papier: isObj(c) && typeof c.papier === "string" ? c.papier : "" }; });
    if (isObj(f.couverture) && f.couverture.actif === true) {
      var cp = parseNombre(f.couverture.poses, { entier: true, min: 1 });
      if (cp.error) erreurs["couverture.poses"] = "Couvertures par feuille : " + cp.error;
      e.couverture = { active: true };
      if (!cp.empty && !cp.error) e.couverture.poses = cp.value;
    }
    if (f.coupe === true) e.coupe = true;
    v = nb("coupeManuel", "coupe_manuel", "Coupe (montant saisi)", { min: 0 }); if (v !== null && v !== undefined) e.coupe_manuel = v;
    if (f.saisie === true) { e.saisie = true; v = nb("modeles", "nombre_de_modeles", "Nombre de modèles", { min: 1 }); if (v !== null && v !== undefined) e.nombre_de_modeles = v; }
    if (f.numerotation === false) e.numerotation = false;
    v = nb("zemidjan", "zemidjan", "Zémidjan", { min: 0 }); if (v !== null && v !== undefined) e.zemidjan = v;
    v = nb("finitionManuel", "finition_manuel", "Finition (montant saisi)", { min: 0 }); if (v !== null && v !== undefined) e.finition_manuel = v;
    v = nb("prixVente", "prix_vente_unitaire", "Prix de vente par carnet", { min: 1 }); if (v !== null && v !== undefined) e.prix_vente_unitaire = v;
    v = nb("plaques", "plaques", "Nombre de plaques", { min: 1 }); if (v !== null && v !== undefined) e.plaques = v;
    v = nb("couleurs", "couleurs", "Nombre de couleurs", { min: 1 }); if (v !== null && v !== undefined) e.couleurs = v;
    var charges = [];
    (Array.isArray(f.autres) ? f.autres : []).forEach(function (c, i) {
      var lib = isObj(c) && typeof c.libelle === "string" ? c.libelle.trim() : "";
      var mt = parseNombre(isObj(c) ? c.montant : "", { entier: true, min: 0, max: MAX_MONTANT });
      if (!lib && mt.empty) return;
      if (mt.error || mt.empty) { erreurs["autres_charges[" + i + "].montant"] = "Charge " + (i + 1) + " : " + (mt.error || "indiquez le montant."); return; }
      charges.push({ libelle: lib, montant: mt.value });
    });
    if (charges.length) e.autres_charges = charges;
    var px = prixDepuisReglages(reglages);
    if (px) e.prix = px;
    return { ok: Object.keys(erreurs).length === 0, entrees: e, erreurs: erreurs };
  }


  /* =========================================================
     Devis enregistrés : construction de la ligne, taille des JSON, texte nettoyé, recherche, comparaison
     ========================================================= */

  // Nombre d'octets UTF-8 d'une chaîne.
  function octetsUtf8(s) {
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) { n += OCTETS_RARE; i++; }
      else n += OCTETS_COURANT;
    }
    return n;
  }

  // Écriture JSON telle que la base la rend (jsonb::text) : un espace après « : » et après « , ». La base compte CES octets-là (plafond 65 536).
  function texteJsonb(v) {
    if (v === null || v === undefined) return "null";
    if (Array.isArray(v)) return "[" + v.map(texteJsonb).join(", ") + "]";
    if (typeof v === "object") {
      return "{" + Object.keys(v).filter(function (k) { return v[k] !== undefined && typeof v[k] !== "function"; }).map(function (k) { return JSON.stringify(k) + ": " + texteJsonb(v[k]); }).join(", ") + "}";
    }
    return JSON.stringify(v);
  }
  function tailleJsonbOctets(v) { return octetsUtf8(texteJsonb(v)); }

  /** Texte libre pour la base : caractères de contrôle retirés, espaces réduits, coupé à 120 caractères (pas au milieu d'un caractère). */
  function nettoyerTexte(texte, max) {
    var s = typeof texte === "string" ? texte : (texte === null || texte === undefined ? "" : String(texte));
    s = s.replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim();
    var limite = max === undefined ? MAX_TEXTE_DEVIS : max;
    var signes = Array.from(s);
    if (signes.length > limite) s = signes.slice(0, limite).join("").replace(/\s+$/, "");
    return s;
  }

  function entierOuNull(v) { return isInt(v) ? v : null; }

  /**
   * Vérifie la forme d'un résultat du moteur (ou d'un résultat relu en base) avant de l'afficher.
   */
  function resultatLisible(res) {
    return isObj(res) && res.ok === true && isObj(res.totaux) && Array.isArray(res.lignes) && isObj(res.details) &&
      isObj(res.details.quantites) && isObj(res.details.feuilles) && isObj(res.details.poses) && isInt(res.totaux.cout);
  }

  /** Noms de papiers (sans doublon, sans vide) utilisés par les exemplaires des entrées du moteur. */
  function nomsPapiersDesEntrees(moteur) {
    var out = [];
    (isObj(moteur) && Array.isArray(moteur.couches) ? moteur.couches : []).forEach(function (c) {
      if (isObj(c) && typeof c.papier === "string" && c.papier && out.indexOf(c.papier) === -1) out.push(c.papier);
    });
    return out;
  }

  /**
   * construireLigneDevis({ entrees, tarifs, resultat, titre, client, statut, maintenant }) : construit la ligne à envoyer à imprimerie_devis.
   *   entrees  = les entrées EXACTES passées au moteur ; tarifs = le jeu de tarifs assemblé passé au moteur ; resultat = le résultat complet du moteur.
   * Retourne { ok, ligne, erreur }. La ligne ne contient JAMAIS numero, user_id, id, created_at ni updated_at (la base s'en charge).
   * Les trois JSON sont refusés au-delà de la limite de la base (mesurée comme la base la mesure, avec une marge).
   */
  function construireLigneDevis(p) {
    var d = isObj(p) ? p : {};
    if (!resultatLisible(d.resultat) || !isObj(d.entrees) || !isObj(d.tarifs)) return { ok: false, ligne: null, erreur: "Ce devis ne peut pas être enregistré : le calcul n'est pas complet." };
    var statut = d.statut === undefined || d.statut === null || d.statut === "" ? "brouillon" : d.statut;
    if (STATUTS_DEVIS.indexOf(statut) === -1) return { ok: false, ligne: null, erreur: "Choisissez un statut de la liste." };
    var t = d.resultat.totaux;
    var carnets = d.entrees.carnets;
    var cout = t.cout;
    var prix = t.prix_total === null || t.prix_total === undefined ? null : t.prix_total;
    var resultatBrut = t.resultat_brut === null || t.resultat_brut === undefined ? null : t.resultat_brut;
    if (!isInt(carnets) || carnets < 1 || carnets > MAX_CARNETS || cout < 0 || cout > MAX_COUT_DEVIS ||
        (prix !== null && (!isInt(prix) || prix < 0 || prix > MAX_COUT_DEVIS)) ||
        (resultatBrut !== null && (!isInt(resultatBrut) || Math.abs(resultatBrut) > MAX_COUT_DEVIS))) {
      return { ok: false, ligne: null, erreur: "Les montants ou le nombre de carnets de ce devis dépassent les limites autorisées." };
    }
    var maintenant = typeof d.maintenant === "string" && d.maintenant ? d.maintenant : null;
    var entreesStockees = { moteur: copie(d.entrees), papiers: nomsPapiersDesEntrees(d.entrees) };
    if (maintenant) entreesStockees.calcule_le = maintenant;
    var ligne = {
      titre: nettoyerTexte(d.titre), client_nom: nettoyerTexte(d.client), statut: statut,
      carnets: carnets, cout: cout, prix_total: entierOuNull(prix), resultat: entierOuNull(resultatBrut), version_calcul: VERSION_CALCUL,
      entrees: entreesStockees, tarifs_utilises: copie(d.tarifs), resultat_detail: copie(d.resultat)
    };
    var verifications = [["entrees", "vos saisies"], ["tarifs_utilises", "la copie de vos tarifs"], ["resultat_detail", "le détail du calcul"]];
    for (var i = 0; i < verifications.length; i++) {
      if (tailleJsonbOctets(ligne[verifications[i][0]]) > LIMITE_JSON_UTILE) {
        return { ok: false, ligne: null, erreur: "Ce devis est trop volumineux pour être enregistré (" + verifications[i][1] + "). Réduisez le nombre d'exemplaires, de charges ou de paliers." };
      }
    }
    return { ok: true, ligne: ligne, erreur: null };
  }

  /** Ligne de duplication à partir d'un devis complet relu en base : « Copie de … » (120 caractères au plus), statut Brouillon, sans numéro. */
  function ligneDuplication(devis) {
    var d = isObj(devis) ? devis : {};
    var titre = nettoyerTexte("Copie de " + (typeof d.titre === "string" && d.titre ? d.titre : "devis"));
    var ligne = {
      titre: titre, client_nom: nettoyerTexte(d.client_nom), statut: "brouillon",
      carnets: d.carnets, cout: d.cout, prix_total: entierOuNull(d.prix_total), resultat: entierOuNull(d.resultat),
      version_calcul: typeof d.version_calcul === "string" && d.version_calcul ? d.version_calcul : VERSION_CALCUL,
      entrees: isObj(d.entrees) ? copie(d.entrees) : {}, tarifs_utilises: isObj(d.tarifs_utilises) ? copie(d.tarifs_utilises) : {}, resultat_detail: isObj(d.resultat_detail) ? copie(d.resultat_detail) : {}
    };
    if (!isInt(ligne.carnets) || !isInt(ligne.cout)) return { ok: false, ligne: null, erreur: "Ce devis ne peut pas être dupliqué : il est incomplet." };
    return { ok: true, ligne: ligne, erreur: null };
  }

  /** Lit la colonne « entrees » d'un devis : { moteur, papiers, calcule_le }. Tolère une ancienne forme sans enveloppe. */
  function lireEntreesStockees(entrees) {
    if (!isObj(entrees)) return { moteur: {}, papiers: [], calcule_le: null };
    var moteur = isObj(entrees.moteur) ? entrees.moteur : entrees;
    return { moteur: moteur, papiers: Array.isArray(entrees.papiers) ? entrees.papiers.filter(function (n) { return typeof n === "string"; }) : nomsPapiersDesEntrees(moteur), calcule_le: typeof entrees.calcule_le === "string" ? entrees.calcule_le : null };
  }

  /**
   * entreesVersFormulaire(moteur, nomsPapiersDisponibles) : remet les entrées enregistrées dans les champs du calculateur.
   * Un papier supprimé ou désactivé depuis n'est PAS sélectionné : le champ reste à choisir et il est listé dans « papiersManquants ». Ne plante jamais.
   * Retourne { valeurs, couches, autres, papiersManquants: [{ nom, index }] }.
   */
  function entreesVersFormulaire(moteur, nomsDisponibles) {
    var e = isObj(moteur) ? moteur : {};
    var dispo = Array.isArray(nomsDisponibles) ? nomsDisponibles : [];
    var t = function (v) { return isInt(v) ? String(v) : ""; };
    var liste = Array.isArray(e.couches) ? e.couches.filter(isObj) : [];
    var manquants = [];
    var couches = liste.map(function (c, i) {
      var nom = typeof c.nom === "string" ? c.nom : "";
      var papier = typeof c.papier === "string" ? c.papier : "";
      if (papier && dispo.indexOf(papier) === -1) { manquants.push({ nom: papier, index: i }); papier = ""; }
      return { nom: nom, papier: papier, modifie: nom.trim() !== "" && nom.trim() !== nomExemplaireParDefaut(i, liste.length) };
    });
    if (!couches.length) couches = [{ nom: "", papier: "", modifie: false }];
    var cv = isObj(e.couverture) ? e.couverture : {};
    var autres = (Array.isArray(e.autres_charges) ? e.autres_charges : []).filter(isObj).map(function (c) { return { libelle: typeof c.libelle === "string" ? c.libelle : "", montant: t(c.montant) }; });
    return {
      valeurs: {
        carnets: t(e.carnets), jeux: t(e.jeux_par_carnet), poses: t(e.poses_manuel), surplus: t(e.surplus),
        couverturePoses: t(cv.poses), couvertureActif: cv.active === true, coupe: e.coupe === true, numerotation: e.numerotation !== false,
        saisie: e.saisie === true, modeles: t(e.nombre_de_modeles), zemidjan: t(e.zemidjan), finitionManuel: t(e.finition_manuel),
        coupeManuel: t(e.coupe_manuel), plaques: t(e.plaques), couleurs: t(e.couleurs), prixVente: t(e.prix_vente_unitaire)
      },
      couches: couches, autres: autres, papiersManquants: manquants
    };
  }

  /** Entrées pour « Recalculer avec mes tarifs actuels » : les entrées enregistrées, avec le prix suggéré des réglages d'aujourd'hui. */
  function entreesPourRecalcul(moteur, reglages) {
    var e = isObj(moteur) ? copie(moteur) : {};
    delete e.prix;
    var px = prixDepuisReglages(reglages);
    if (px) e.prix = px;
    return e;
  }

  /** Différence entre deux résultats du moteur : [{ cle, libelle, avant, apres, ecart }] (ecart null si l'un des deux manque). */
  function comparerResultats(avant, apres) {
    var a = isObj(avant) && isObj(avant.totaux) ? avant.totaux : {};
    var b = isObj(apres) && isObj(apres.totaux) ? apres.totaux : {};
    var champs = [["cout", "Coût de revient"], ["prix_total", "Prix de vente"], ["resultat_brut", "Résultat (bénéfice)"], ["marge_ca_pct", "Marge sur le prix de vente"]];
    return champs.map(function (c) {
      var x = typeof a[c[0]] === "number" ? a[c[0]] : null, y = typeof b[c[0]] === "number" ? b[c[0]] : null;
      var ecart = x === null || y === null ? null : (c[0] === "marge_ca_pct" ? Math.round((y - x) * CENTIEME) / CENTIEME : y - x);
      return { cle: c[0], libelle: c[1], avant: x, apres: y, ecart: ecart };
    });
  }

  /**
   * Présentation d'une ligne de coût du moteur : « Papier — Détachable (blanc) » devient « Détachable — papier : blanc ».
   * Seule la présentation change : la ligne du moteur et les devis enregistrés ne sont jamais modifiés.
   * couches (facultatif) : les exemplaires des entrées, pour retrouver exactement le nom et le papier.
   */
  function libelleLigneCout(ligne, couches) {
    var l = isObj(ligne) ? ligne : {};
    var libelle = typeof l.libelle === "string" ? l.libelle : "";
    var m = /^papier_(\d+)$/.exec(typeof l.code === "string" ? l.code : "");
    if (!m) return libelle;
    var c = Array.isArray(couches) ? couches[Number(m[1]) - 1] : null;
    if (isObj(c) && typeof c.nom === "string" && typeof c.papier === "string" && libelle === "Papier — " + c.nom + " (" + c.papier + ")") return c.nom + " — papier : " + c.papier;
    var r = /^Papier — (.*?) \((.*)\)$/.exec(libelle);
    return r ? r[1] + " — papier : " + r[2] : libelle;
  }

  /* ---------- Recherche dans les devis ---------- */

  /** Échappe % _ \ pour un « ilike » : ce que la personne tape est cherché tel quel. */
  function echapperRecherche(texte) {
    return String(texte === null || texte === undefined ? "" : texte).replace(/[\\%_]/g, function (c) { return "\\" + c; });
  }

  /**
   * Filtre « or » de la base pour chercher dans le titre et le nom du client, ou null si rien n'est tapé.
   * Le motif est échappé pour ilike, puis mis entre guillemets (les virgules et parenthèses tapées ne cassent pas le filtre).
   */
  function filtreRecherche(texte) {
    var s = nettoyerTexte(texte, MAX_TEXTE_DEVIS).replace(/"/g, " ").replace(/\s+/g, " ").trim();
    if (!s) return null;
    var motif = "%" + echapperRecherche(s) + "%";
    var cite = '"' + motif.replace(/\\/g, "\\\\") + '"';
    return "titre.ilike." + cite + ",client_nom.ilike." + cite;
  }

  /* ---------- Dates et écarts ---------- */

  function deuxChiffres(n) { return (n < DIX ? "0" : "") + n; }

  /** « 29/11/2026 » (ou « 29/11/2026 à 14 h 05 » avec l'heure), dans le fuseau du navigateur. Date illisible : « — ». */
  function formatDateFr(iso, avecHeure) {
    var d = new Date(iso);
    if (typeof iso !== "string" && typeof iso !== "number" || isNaN(d.getTime())) return "—";
    var jour = deuxChiffres(d.getDate()) + "/" + deuxChiffres(d.getMonth() + 1) + "/" + d.getFullYear();
    return avecHeure ? jour + " à " + d.getHours() + " h " + deuxChiffres(d.getMinutes()) : jour;
  }

  /** Écart de montant avec son signe : « +220 F », « -50 F », « 0 F ». */
  function formatEcartFcfa(n) {
    if (!isInt(n)) return "—";
    return (n > 0 ? "+" : "") + formatFcfa(n);
  }
  /** Écart de pourcentage avec son signe, en points : « +1,5 point(s) ». */
  function formatEcartPoints(p) {
    if (typeof p !== "number" || !isFinite(p)) return "—";
    return (p > 0 ? "+" : "") + String(p).replace(".", ",") + NBSP + (Math.abs(p) > 1 ? "points" : "point");
  }

  /* =========================================================
     Informations de l'en-tête des devis (carte « Mon imprimerie »)
     ========================================================= */

  /** Texte sur PLUSIEURS lignes : sauts de ligne gardés, autres caractères de contrôle retirés, coupé à « max » caractères. */
  function nettoyerTexteLong(texte, max) {
    var s = typeof texte === "string" ? texte : (texte === null || texte === undefined ? "" : String(texte));
    s = s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u2028\u2029]/g, " ");
    s = s.split("\n").map(function (l) { return l.replace(/[ \t]+/g, " ").trim(); }).join("\n").replace(/^\s+|\s+$/g, "");
    var signes = Array.from(s);
    if (signes.length > max) s = signes.slice(0, max).join("").replace(/\s+$/, "");
    return s;
  }

  /**
   * enteteDepuisFormulaire(champs) : champs texte de la carte « Mon imprimerie » -> ligne à envoyer (SIX colonnes seulement).
   * Un champ vide devient null. Les textes sont nettoyés et coupés aux limites de la base. La validité doit être un entier de 1 à 365.
   * Retourne { ok, ligne, erreurs } (erreurs : { validite }). Jamais user_id, compteur_devis, created_at ni updated_at.
   */
  function enteteDepuisFormulaire(champs) {
    var c = isObj(champs) ? champs : {};
    var erreurs = {};
    var ligne1 = function (v, max) { var s = nettoyerTexte(v, max); return s === "" ? null : s; };
    var ligneN = function (v, max) { var s = nettoyerTexteLong(v, max); return s === "" ? null : s; };
    var jours = parseNombre(c.validite, { entier: true, min: MIN_VALIDITE_JOURS, max: MAX_VALIDITE_JOURS });
    if (jours.error) erreurs.validite = "Validité : " + jours.error;
    var ligne = {
      entreprise_nom: ligne1(c.nom, MAX_ENTREPRISE_NOM), entreprise_telephone: ligne1(c.telephone, MAX_ENTREPRISE_TELEPHONE),
      entreprise_adresse: ligne1(c.adresse, MAX_ENTREPRISE_ADRESSE), entreprise_mentions: ligneN(c.mentions, MAX_ENTREPRISE_MENTIONS),
      devis_validite_jours: jours.empty || jours.error ? null : jours.value, devis_conditions: ligneN(c.conditions, MAX_DEVIS_CONDITIONS)
    };
    var ok = Object.keys(erreurs).length === 0;
    return { ok: ok, erreurs: erreurs, ligne: ok ? ligne : null };
  }

  /** L'inverse : ligne imprimerie_reglages -> champs texte de la carte (tout vide si les colonnes sont absentes ou nulles). */
  function formulaireDepuisEntete(ligne) {
    var r = isObj(ligne) ? ligne : {};
    var t = function (v) { return typeof v === "string" ? v : ""; };
    return { nom: t(r.entreprise_nom), telephone: t(r.entreprise_telephone), adresse: t(r.entreprise_adresse), mentions: t(r.entreprise_mentions),
      validite: isInt(r.devis_validite_jours) ? String(r.devis_validite_jours) : "", conditions: t(r.devis_conditions) };
  }

  /** Vrai si l'erreur de la base vient de colonnes qui n'existent pas encore (le SQL imprimerie-entete.sql n'est pas exécuté). */
  function colonneAbsente(erreur) {
    var code = String((erreur && erreur.code) || ""), texte = String((erreur && erreur.message) || "");
    return code === "PGRST204" || code === "42703" || /column .*does not exist|could not find the .* column|schema cache/i.test(texte);
  }

  /* =========================================================
     Messages : erreurs du moteur, avertissements, erreurs de la base
     ========================================================= */

  var LIBELLES = {
    carnets: "Nombre de carnets", jeux_par_carnet: "Feuillets par carnet", couches: "Exemplaires", poses: "Poses par feuille", poses_manuel: "Poses par feuille",
    surplus: "Surplus", "couverture.poses": "Couvertures par feuille", coupe_manuel: "Coupe (montant saisi)", nombre_de_modeles: "Nombre de modèles",
    zemidjan: "Zémidjan", finition_manuel: "Finition (montant saisi)", prix_vente_unitaire: "Prix de vente par carnet", plaques: "Nombre de plaques",
    couleurs: "Nombre de couleurs", prix: "Prix suggéré", "prix.valeur": "Pourcentage du prix", "prix.arrondi": "Arrondi du prix", "prix.minimum": "Prix minimum du devis"
  };
  var CHAMPS_DIRECTS = ["carnets", "jeux_par_carnet", "poses_manuel", "surplus", "couverture.poses", "coupe_manuel", "nombre_de_modeles", "zemidjan", "finition_manuel", "prix_vente_unitaire", "plaques", "couleurs"];

  /** Identifiant du champ de la page pour un champ d'erreur du moteur, ou null (message général). */
  function champVersId(champ) {
    if (typeof champ !== "string") return null;
    if (CHAMPS_DIRECTS.indexOf(champ) !== -1) return champ;
    if (champ === "poses") return "poses_manuel";
    var m = /^couches\[(\d+)\]\.(nom|papier)$/.exec(champ);
    if (m) return "couche-" + m[2] + "-" + m[1];
    m = /^autres_charges\[(\d+)\]\.(libelle|montant)$/.exec(champ);
    if (m) return "autres_charges[" + m[1] + "]." + m[2];
    return null;
  }

  function libelleChamp(champ) {
    if (typeof champ !== "string") return "";
    if (LIBELLES[champ]) return LIBELLES[champ];
    if (champ.indexOf("tarifs") === 0) return "Mes tarifs";
    return "";
  }

  /** Erreur du moteur -> { champ, id, message } (message français, vouvoyé). Un tarif manquant renvoie vers « Mes tarifs ». */
  function traduireErreurMoteur(err) {
    var champ = isObj(err) && typeof err.champ === "string" ? err.champ : "";
    var texte = isObj(err) && typeof err.message === "string" && err.message ? err.message : "Une information du devis est incorrecte.";
    var id = champVersId(champ);
    if (champ === "couches") texte = "Indiquez de 1 à " + MAX_EXEMPLAIRES + " exemplaires (détachable, souches…), chacun avec son papier.";
    if (champ.indexOf("tarifs") === 0 || champ === "tarifs") texte = texte + " Vérifiez l'onglet « Mes tarifs ».";
    return { champ: champ, id: id, message: texte };
  }

  /** Avertissement du moteur -> phrase française (le moteur écrit déjà en français : on garantit une chaîne simple). */
  function traduireAvertissement(a) {
    return typeof a === "string" && a.trim() ? a.trim() : "Une information du devis demande votre attention.";
  }

  /**
   * Erreur renvoyée par Supabase -> phrase française, jamais de message technique brut.
   * contexte : "papier" | "tarif" | "reglages" | "lecture" | "suppression" | "devis" | "entete".
   */
  function traduireErreurBase(erreur, contexte) {
    var code = String((erreur && erreur.code) || "");
    var texte = String((erreur && erreur.message) || "");
    if (contexte === "entete" && colonneAbsente(erreur)) return "Cette fonction n'est pas encore activée dans votre base.";
    var hors = typeof navigator !== "undefined" && navigator && navigator.onLine === false;
    if (hors || /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(texte)) return "Pas de connexion internet. Vérifiez votre réseau puis réessayez.";
    if (new RegExp("Limite atteinte : " + LIMITE_PAPIERS + " papiers", "i").test(texte)) return "Vous avez atteint la limite de " + LIMITE_PAPIERS + " papiers. Supprimez-en un avant d'en ajouter.";
    if (new RegExp("Limite atteinte : " + LIMITE_DEVIS + " devis", "i").test(texte)) return "Vous avez atteint la limite de 2 000 devis. Supprimez-en un avant d'en enregistrer un autre.";
    if (contexte === "devis" && /imprimerie_devis_json_check/.test(texte)) return "Ce devis est trop volumineux pour être enregistré. Réduisez le nombre d'exemplaires, de charges ou de paliers.";
    if (contexte === "devis" && /imprimerie_devis_(montants|carnets)_check/.test(texte)) return "Les montants ou le nombre de carnets de ce devis dépassent les limites autorisées.";
    if (contexte === "devis" && /imprimerie_devis_textes_check/.test(texte)) return "Le titre ou le nom du client est trop long ou contient un caractère interdit (120 caractères au plus).";
    if (contexte === "devis" && code === "PGRST116") return "Ce devis n'existe plus. Revenez à la liste de vos devis.";
    if (contexte === "devis" && (code === "23505" || /imprimerie_devis_numero_unique/.test(texte))) return "Le numéro du devis est déjà pris. Réessayez dans un instant.";
    if (/imprimerie_papiers_type_check/.test(texte)) return "Ce type de papier n'est pas encore activé dans votre base. Choisissez « Autre » pour l'instant.";
    if (code === "23505" || /duplicate key|unique constraint/i.test(texte)) return contexte === "papier" ? "Un papier porte déjà ce nom. Choisissez un autre nom." : "Cet enregistrement existe déjà.";
    if (code === "23514" || /check constraint/i.test(texte)) return "Une valeur est en dehors des limites autorisées. Vérifiez les montants et les tailles.";
    if (code === "23502" || /null value in column/i.test(texte)) return "Un champ obligatoire est vide.";
    if (code === "42501" || /row-level security|permission denied/i.test(texte)) return "Action non autorisée. Reconnectez-vous puis réessayez.";
    if (/JWT|not authenticated|session/i.test(texte)) return "Votre session a expiré. Reconnectez-vous puis réessayez.";
    if (contexte === "lecture") return "Impossible de charger vos données pour le moment. Réessayez dans un instant.";
    if (contexte === "suppression") return "La suppression n'a pas pu être effectuée. Réessayez dans un instant.";
    return "L'enregistrement n'a pas pu être effectué. Réessayez dans un instant.";
  }

  return {
    CODES: CODES, TYPES_PAPIER: TYPES_PAPIER, LIBELLES_TYPE_PAPIER: LIBELLES_TYPE_PAPIER, MAX_EXEMPLAIRES: MAX_EXEMPLAIRES, MODES_PLAQUE: MODES_PLAQUE, MODES_FEUILLETS: MODES_FEUILLETS, MODES_PRIX_PAPIER: MODES_PRIX_PAPIER, ARRONDIS: ARRONDIS,
    cmVersMm: cmVersMm, mmVersCm: mmVersCm, nomExemplaireParDefaut: nomExemplaireParDefaut, appliquerNomsParDefaut: appliquerNomsParDefaut,
    parseNombre: parseNombre, formatFcfa: formatFcfa, formatNombre: formatNombre, formatPourcent: formatPourcent,
    bpVersPourcent: bpVersPourcent, pourcentVersBp: pourcentVersBp,
    assemblerTarifs: assemblerTarifs, tarifsVides: tarifsVides, prixDepuisReglages: prixDepuisReglages,
    configDepuisFormulaire: configDepuisFormulaire, formulaireDepuisConfig: formulaireDepuisConfig,
    papierDepuisFormulaire: papierDepuisFormulaire, formulaireDepuisPapier: formulaireDepuisPapier,
    reglagesDepuisFormulaire: reglagesDepuisFormulaire, formulaireDepuisReglages: formulaireDepuisReglages,
    entreesDepuisFormulaire: entreesDepuisFormulaire,
    VERSION_CALCUL: VERSION_CALCUL, STATUTS_DEVIS: STATUTS_DEVIS, LIBELLES_STATUT: LIBELLES_STATUT, MAX_TEXTE_DEVIS: MAX_TEXTE_DEVIS, LIMITE_DEVIS: LIMITE_DEVIS, PAGE_DEVIS: PAGE_DEVIS,
    MAX_JSON_OCTETS: MAX_JSON_OCTETS, LIMITE_JSON_UTILE: LIMITE_JSON_UTILE,
    octetsUtf8: octetsUtf8, tailleJsonbOctets: tailleJsonbOctets, nettoyerTexte: nettoyerTexte, resultatLisible: resultatLisible,
    construireLigneDevis: construireLigneDevis, ligneDuplication: ligneDuplication, lireEntreesStockees: lireEntreesStockees,
    entreesVersFormulaire: entreesVersFormulaire, entreesPourRecalcul: entreesPourRecalcul, comparerResultats: comparerResultats,
    COLONNES_ENTETE: COLONNES_ENTETE, MAX_ENTREPRISE_NOM: MAX_ENTREPRISE_NOM, MAX_ENTREPRISE_TELEPHONE: MAX_ENTREPRISE_TELEPHONE, MAX_ENTREPRISE_ADRESSE: MAX_ENTREPRISE_ADRESSE,
    MAX_ENTREPRISE_MENTIONS: MAX_ENTREPRISE_MENTIONS, MAX_DEVIS_CONDITIONS: MAX_DEVIS_CONDITIONS, MIN_VALIDITE_JOURS: MIN_VALIDITE_JOURS, MAX_VALIDITE_JOURS: MAX_VALIDITE_JOURS,
    nettoyerTexteLong: nettoyerTexteLong, enteteDepuisFormulaire: enteteDepuisFormulaire, formulaireDepuisEntete: formulaireDepuisEntete, colonneAbsente: colonneAbsente,
    libelleLigneCout: libelleLigneCout, echapperRecherche: echapperRecherche, filtreRecherche: filtreRecherche, formatDateFr: formatDateFr, formatEcartFcfa: formatEcartFcfa, formatEcartPoints: formatEcartPoints,
    champVersId: champVersId, libelleChamp: libelleChamp, traduireErreurMoteur: traduireErreurMoteur, traduireAvertissement: traduireAvertissement, traduireErreurBase: traduireErreurBase
  };
});
