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
  var LIMITE_DEVIS = 2000;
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
  var VERSION_CALCUL = "1";             // version de la formule enregistrée avec un devis (le moteur n'a pas de numéro de version)
  var MAX_JSON_OCTETS = 65536;          // plafond de la base pour chaque colonne JSON d'un devis
  var MARGE_JSON_OCTETS = 256;          // marge de sécurité sous ce plafond
  var MAX_TEXTE_DEVIS = 120;            // titre et nom du client
  var MAX_RECHERCHE = 60;
  var SEUIL_UN_OCTET = 0x80;
  var SEUIL_DEUX_OCTETS = 0x800;
  var SURROGATE_HAUT_DEBUT = 0xD800;
  var SURROGATE_HAUT_FIN = 0xDBFF;
  var DEUX_CHIFFRES = 10;
  var OCTETS_NULL = 4;   // « null » en JSON
  var OCTETS_BMP = 3;
  var OCTETS_HORS_BMP = 4;
  var MAX_COUT_DEVIS = 10000000000;
  var STATUTS_DEVIS = ["brouillon", "envoye", "accepte", "refuse"];
  var LIBELLES_STATUT = { brouillon: "Brouillon", envoye: "Envoyé", accepte: "Accepté", refuse: "Refusé" };
  var PREMIERE_FEUILLE = { largeur: 650, hauteur: 1000 };   // format de feuille proposé à la création d'un papier (modifiable)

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
     Devis enregistrés : ligne de la table, taille des colonnes JSON, textes, recherche, chargement dans le calculateur
     ========================================================= */

  // Retire les caractères de contrôle, les espaces en trop, et tronque à max caractères (jamais au milieu d'un caractère).
  function nettoyerTexte(texte, max) {
    var t = typeof texte === "string" ? texte : "";
    t = t.replace(/[\u0000-\u001F\u007F-\u009F]/g, " ").replace(/\s+/g, " ").trim();
    var lettres = Array.from(t);
    return lettres.length > max ? lettres.slice(0, max).join("").trim() : t;
  }

  // Taille en octets UTF-8 du texte JSON, comme la base le compte (octet_length du texte d'un jsonb : « , » et « : » avec espace).
  function octetsTexte(s) {
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < SEUIL_UN_OCTET) n += 1;
      else if (c < SEUIL_DEUX_OCTETS) n += 2;
      else if (c >= SURROGATE_HAUT_DEBUT && c <= SURROGATE_HAUT_FIN) { n += OCTETS_HORS_BMP; i++; }
      else n += OCTETS_BMP;
    }
    return n;
  }
  function tailleJsonb(v) {
    if (v === null || v === undefined) return OCTETS_NULL;
    if (typeof v === "string") return octetsTexte(JSON.stringify(v));
    if (typeof v === "number" || typeof v === "boolean") return octetsTexte(JSON.stringify(v));
    if (Array.isArray(v)) {
      var a = 2;
      v.forEach(function (x, i) { a += tailleJsonb(x === undefined ? null : x) + (i ? 2 : 0); });
      return a;
    }
    var o = 2, premier = true;
    Object.keys(v).forEach(function (k) {
      if (v[k] === undefined) return;
      o += octetsTexte(JSON.stringify(k)) + 2 + tailleJsonb(v[k]) + (premier ? 0 : 2);
      premier = false;
    });
    return o;
  }
  // Copie JSON pure (sans fonctions, sans undefined, NaN devient null) : ce qui sera réellement envoyé.
  function copieJson(v) { return JSON.parse(JSON.stringify(v === undefined ? null : v)); }

  function entierBorne(v, min, max) { return isInt(v) && v >= min && v <= max; }

  /**
   * construireLigneDevis({ titre, client, statut, entrees, tarifs, resultat }) : la ligne à envoyer à imprimerie_devis.
   * JAMAIS de numero, user_id, created_at ni updated_at. Retourne { ok, ligne, erreurs: [phrases] }.
   *   entrees : entrées exactes passées au moteur ; tarifs : le jeu de tarifs passé au moteur ; resultat : le résultat complet du moteur.
   */
  function construireLigneDevis(p) {
    var d = isObj(p) ? p : {};
    var erreurs = [];
    var res = d.resultat;
    if (!isObj(res) || res.ok !== true || !isObj(res.totaux) || !Array.isArray(res.lignes)) erreurs.push("Le calcul n'est pas valide : corrigez le devis avant de l'enregistrer.");
    var statut = d.statut === undefined || d.statut === null || d.statut === "" ? "brouillon" : d.statut;
    if (STATUTS_DEVIS.indexOf(statut) === -1) erreurs.push("Choisissez un statut de la liste.");
    var entrees = isObj(d.entrees) ? d.entrees : null;
    if (!entrees) erreurs.push("Les informations du devis sont absentes.");
    if (erreurs.length) return { ok: false, ligne: null, erreurs: erreurs };
    var t = res.totaux;
    var carnets = entrees.carnets;
    if (!entierBorne(carnets, 1, MAX_CARNETS)) erreurs.push("Le nombre de carnets du devis est invalide.");
    if (!entierBorne(t.cout, 0, MAX_COUT_DEVIS)) erreurs.push("Le coût du devis dépasse la limite autorisée.");
    var prix = t.prix_total === undefined ? null : t.prix_total;
    if (prix !== null && !entierBorne(prix, 0, MAX_COUT_DEVIS)) erreurs.push("Le prix de vente du devis dépasse la limite autorisée.");
    var resultat = t.resultat_brut === undefined ? null : t.resultat_brut;
    if (resultat !== null && !entierBorne(resultat, -MAX_COUT_DEVIS, MAX_COUT_DEVIS)) erreurs.push("Le résultat du devis dépasse la limite autorisée.");
    if (erreurs.length) return { ok: false, ligne: null, erreurs: erreurs };
    var ligne = {
      titre: nettoyerTexte(d.titre, MAX_TEXTE_DEVIS), client_nom: nettoyerTexte(d.client, MAX_TEXTE_DEVIS), statut: statut,
      carnets: carnets, cout: t.cout, prix_total: prix, resultat: resultat, version_calcul: VERSION_CALCUL,
      entrees: copieJson(entrees), tarifs_utilises: copieJson(isObj(d.tarifs) ? d.tarifs : {}), resultat_detail: copieJson(res)
    };
    var trop = ["entrees", "tarifs_utilises", "resultat_detail"].some(function (k) { return tailleJsonb(ligne[k]) > MAX_JSON_OCTETS - MARGE_JSON_OCTETS; });
    if (trop) return { ok: false, ligne: null, erreurs: ["Ce devis est trop volumineux pour être enregistré (trop de lignes ou de textes). Réduisez-le puis réessayez."] };
    return { ok: true, ligne: ligne, erreurs: [] };
  }

  /** Ligne d'un NOUVEAU devis à partir d'un devis enregistré (duplication) : « Copie de … », brouillon, sans numero. */
  function ligneDepuisDevisStocke(row, options) {
    var r = isObj(row) ? row : {};
    var o = isObj(options) ? options : {};
    if (!isObj(r.resultat_detail) || !isObj(r.entrees)) return { ok: false, ligne: null, erreurs: ["Ce devis ne peut pas être copié : son contenu est incomplet."] };
    var titre = (o.prefixe || "") + (typeof r.titre === "string" ? r.titre : "");
    var b = construireLigneDevis({ titre: titre, client: r.client_nom, statut: o.statut || "brouillon", entrees: r.entrees, tarifs: r.tarifs_utilises, resultat: r.resultat_detail });
    return b;
  }

  /** Le résultat stocké est-il affichable ? */
  function resultatStockeValide(res) {
    return isObj(res) && res.ok === true && isObj(res.totaux) && Array.isArray(res.lignes) && isObj(res.details) && isObj(res.details.quantites) && isObj(res.details.feuilles) && isObj(res.details.poses);
  }

  /**
   * formulaireDepuisEntrees(entrees, nomsPapiersActifs) : recharge les entrées d'un devis enregistré dans le formulaire du calculateur.
   * Un papier supprimé ou désactivé depuis n'est PAS gardé : le champ reste à choisir et un message l'indique. Retourne { form, avertissements }.
   */
  function formulaireDepuisEntrees(entrees, nomsPapiers) {
    var e = isObj(entrees) ? entrees : {};
    var noms = Array.isArray(nomsPapiers) ? nomsPapiers : [];
    var txt = function (v) { return isInt(v) ? String(v) : ""; };
    var avertissements = [], vus = {};
    var liste = Array.isArray(e.couches) ? e.couches : [];
    var couches = liste.map(function (c, i) {
      var nom = isObj(c) && typeof c.nom === "string" ? c.nom : "";
      var papier = isObj(c) && typeof c.papier === "string" ? c.papier : "";
      if (papier && noms.indexOf(papier) === -1) {
        if (!vus[papier]) { vus[papier] = true; avertissements.push("Le papier « " + papier + " » n'existe plus : choisissez-en un autre."); }
        papier = "";
      }
      return { nom: nom, papier: papier, modifie: nom.trim() !== "" && nom.trim() !== nomExemplaireParDefaut(i, liste.length) };
    });
    var autres = (Array.isArray(e.autres_charges) ? e.autres_charges : []).map(function (c) { return { libelle: isObj(c) && typeof c.libelle === "string" ? c.libelle : "", montant: txt(isObj(c) ? c.montant : null) }; });
    var cv = isObj(e.couverture) ? e.couverture : {};
    return {
      form: {
        carnets: txt(e.carnets), jeux: txt(e.jeux_par_carnet), poses: txt(e.poses_manuel), surplus: txt(e.surplus), couches: couches,
        couverture: { actif: cv.active === true, poses: txt(cv.poses) }, coupe: e.coupe === true, coupeManuel: txt(e.coupe_manuel),
        saisie: e.saisie === true, modeles: txt(e.nombre_de_modeles), numerotation: e.numerotation !== false, zemidjan: txt(e.zemidjan),
        finitionManuel: txt(e.finition_manuel), prixVente: txt(e.prix_vente_unitaire), plaques: txt(e.plaques), couleurs: txt(e.couleurs), autres: autres
      },
      avertissements: avertissements
    };
  }

  /**
   * filtreRechercheDevis(texte) : filtre « or » pour PostgREST (titre ou nom du client contient le texte, sans tenir compte des majuscules).
   * Les caractères % _ \ du texte saisi sont échappés (ils ne sont jamais des jokers) ; la valeur est entre guillemets pour que « , ( ) . : »
   * ne cassent pas le filtre. Retourne null si le texte est vide.
   */
  function filtreRechercheDevis(texte) {
    var t = nettoyerTexte(texte, MAX_RECHERCHE);
    if (!t) return null;
    var like = "%" + t.replace(/[\\%_]/g, "\\$&") + "%";
    var q = '"' + like.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
    return "titre.ilike." + q + ",client_nom.ilike." + q;
  }

  /** Date et heure françaises dans le fuseau du navigateur : « 28/11/2026 14:05 » ; vide si la date est invalide. */
  function formatDateHeure(iso) {
    var d = new Date(iso);
    if (typeof iso !== "string" || isNaN(d.getTime())) return "";
    var z = function (n) { return (n < DEUX_CHIFFRES ? "0" : "") + n; };
    return z(d.getDate()) + "/" + z(d.getMonth() + 1) + "/" + d.getFullYear() + " " + z(d.getHours()) + ":" + z(d.getMinutes());
  }

  /** Compare un résultat enregistré et un résultat recalculé : lignes { libelle, avant, apres, ecart } (nombres entiers ou pourcentage). */
  function comparerResultats(avant, apres) {
    var a = isObj(avant) && isObj(avant.totaux) ? avant.totaux : {}, b = isObj(apres) && isObj(apres.totaux) ? apres.totaux : {};
    var ligne = function (libelle, cle, pourcent) {
      var x = typeof a[cle] === "number" ? a[cle] : null, y = typeof b[cle] === "number" ? b[cle] : null;
      var ecart = x !== null && y !== null ? (pourcent ? Math.round((y - x) * BP_PAR_POURCENT) / BP_PAR_POURCENT : y - x) : null;
      return { libelle: libelle, avant: x, apres: y, ecart: ecart, pourcent: !!pourcent };
    };
    return [ligne("Coût de revient", "cout"), ligne("Prix de vente", "prix_total"), ligne("Résultat (bénéfice)", "resultat_brut"), ligne("Marge sur le prix de vente", "marge_ca_pct", true)];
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
   * contexte : "papier" | "tarif" | "reglages" | "lecture" | "suppression".
   */
  function traduireErreurBase(erreur, contexte) {
    var code = String((erreur && erreur.code) || "");
    var texte = String((erreur && erreur.message) || "");
    var hors = typeof navigator !== "undefined" && navigator && navigator.onLine === false;
    if (hors || /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(texte)) return "Pas de connexion internet. Vérifiez votre réseau puis réessayez.";
    if (contexte === "devis" || contexte === "devis-lecture") {
      if (/Limite atteinte : \d+ devis/i.test(texte)) return "Vous avez atteint la limite de " + formatNombre(LIMITE_DEVIS) + " devis. Supprimez-en pour pouvoir en enregistrer d'autres.";
      if (/imprimerie_devis_json_check/.test(texte)) return "Ce devis est trop volumineux pour être enregistré.";
      if (/imprimerie_devis_montants_check/.test(texte)) return "Un montant du devis dépasse la limite autorisée.";
      if (code === "23514" || /check constraint/i.test(texte)) return "Une valeur du devis est en dehors des limites autorisées.";
      if (code === "23505" || /duplicate key|unique constraint/i.test(texte)) return "Un devis porte déjà ce numéro. Réessayez.";
      if (code === "PGRST116" || /0 rows|no rows|multiple \(or no\) rows/i.test(texte)) return "Ce devis n'existe plus. Actualisez la liste.";
    }
    if (new RegExp("Limite atteinte : " + LIMITE_PAPIERS + " papiers", "i").test(texte)) return "Vous avez atteint la limite de " + LIMITE_PAPIERS + " papiers. Supprimez-en un avant d'en ajouter.";
    if (/imprimerie_papiers_type_check/.test(texte)) return "Ce type de papier n'est pas encore activé dans votre base. Choisissez « Autre » pour l'instant.";
    if (code === "23505" || /duplicate key|unique constraint/i.test(texte)) return contexte === "papier" ? "Un papier porte déjà ce nom. Choisissez un autre nom." : "Cet enregistrement existe déjà.";
    if (code === "23514" || /check constraint/i.test(texte)) return "Une valeur est en dehors des limites autorisées. Vérifiez les montants et les tailles.";
    if (code === "23502" || /null value in column/i.test(texte)) return "Un champ obligatoire est vide.";
    if (code === "42501" || /row-level security|permission denied/i.test(texte)) return "Action non autorisée. Reconnectez-vous puis réessayez.";
    if (/JWT|not authenticated|session/i.test(texte)) return "Votre session a expiré. Reconnectez-vous puis réessayez.";
    if (contexte === "lecture") return "Impossible de charger vos données pour le moment. Réessayez dans un instant.";
    return "L'enregistrement n'a pas pu être effectué. Réessayez dans un instant.";
  }

  return {
    CODES: CODES, TYPES_PAPIER: TYPES_PAPIER, LIBELLES_TYPE_PAPIER: LIBELLES_TYPE_PAPIER, MAX_EXEMPLAIRES: MAX_EXEMPLAIRES, MODES_PLAQUE: MODES_PLAQUE, MODES_FEUILLETS: MODES_FEUILLETS, MODES_PRIX_PAPIER: MODES_PRIX_PAPIER, ARRONDIS: ARRONDIS,
    VERSION_CALCUL: VERSION_CALCUL, MAX_JSON_OCTETS: MAX_JSON_OCTETS, MARGE_JSON_OCTETS: MARGE_JSON_OCTETS, STATUTS_DEVIS: STATUTS_DEVIS, LIBELLES_STATUT: LIBELLES_STATUT,
    nettoyerTexte: nettoyerTexte, tailleJsonb: tailleJsonb, construireLigneDevis: construireLigneDevis, ligneDepuisDevisStocke: ligneDepuisDevisStocke,
    resultatStockeValide: resultatStockeValide, formulaireDepuisEntrees: formulaireDepuisEntrees, filtreRechercheDevis: filtreRechercheDevis, formatDateHeure: formatDateHeure, comparerResultats: comparerResultats,
    cmVersMm: cmVersMm, mmVersCm: mmVersCm, nomExemplaireParDefaut: nomExemplaireParDefaut, appliquerNomsParDefaut: appliquerNomsParDefaut,
    parseNombre: parseNombre, formatFcfa: formatFcfa, formatNombre: formatNombre, formatPourcent: formatPourcent,
    bpVersPourcent: bpVersPourcent, pourcentVersBp: pourcentVersBp,
    assemblerTarifs: assemblerTarifs, tarifsVides: tarifsVides, prixDepuisReglages: prixDepuisReglages,
    configDepuisFormulaire: configDepuisFormulaire, formulaireDepuisConfig: formulaireDepuisConfig,
    papierDepuisFormulaire: papierDepuisFormulaire, formulaireDepuisPapier: formulaireDepuisPapier,
    reglagesDepuisFormulaire: reglagesDepuisFormulaire, formulaireDepuisReglages: formulaireDepuisReglages,
    entreesDepuisFormulaire: entreesDepuisFormulaire,
    champVersId: champVersId, libelleChamp: libelleChamp, traduireErreurMoteur: traduireErreurMoteur, traduireAvertissement: traduireAvertissement, traduireErreurBase: traduireErreurBase
  };
});
