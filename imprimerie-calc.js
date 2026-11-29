/* =========================================================
   MAHOUTO+ / MAJESTÉ PRESSE — Gestion de l'imprimerie : moteur de calcul des devis
   (carnets facturiers à carbone et imprimés similaires)

   Moteur de calcul : fonctions pures, sans écran, sans réseau, sans horloge,
   sans Supabase. Utilisé plus tard par la page de l'imprimerie et testé sous Node.

   RIEN N'EST EN DUR : aucun tarif, aucun coût, aucune marge. Tous les tarifs viennent du paramètre
   « tarifs » (saisis par chaque imprimeur). Les seules constantes ci-dessous sont des PLAFONDS de
   validation et des unités de calcul (rame de 500 feuilles, points de base).

   Conventions :
   - montants : ENTIERS en FCFA, arrondis au franc le plus proche, ligne par ligne ;
   - dimensions : millimètres entiers (A5 = 148 x 210) ;
   - « imposition » = placement des poses sur la grande feuille (ce n'est PAS un impôt) ;
   - le moteur ne lève JAMAIS d'exception : il renvoie { ok, erreurs, avertissements, lignes, totaux, details } ;
   - messages destinés aux utilisateurs : en français, au vouvoiement.

   Vocabulaire (à ne jamais confondre) :
   - jeu       = un original et ses duplicatas (portent le même numéro) ;
   - couche    = un exemplaire : original, duplicata, triplicata… (chacune a son papier) ;
   - feuillet physique = une feuille physique : carnets x jeux par carnet x nombre de couches.
   ========================================================= */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ImprimerieCalc = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* ---------- Constantes (unités et plafonds, jamais des tarifs) ---------- */

  var RAME = 500;                   // une rame = 500 feuilles
  var PCT = 100;                    // pourcentage
  var BP = 10000;                   // 100 % en centièmes de pour cent (calculs entiers)
  var ARRONDI_DEFAUT = 25;          // arrondi du prix par carnet (multiple supérieur), modifiable
  var ARRONDIS_PERMIS = [25, 50, 100];
  var MAX_CARNETS = 100000;
  var MAX_JEUX = 10000;
  var MAX_COUCHES = 10;
  var MAX_DIMENSION = 5000;         // mm
  var MAX_POSES = 100000;
  var MAX_SURPLUS = 100000;
  var MAX_FEUILLETS = 100000000;    // feuillets physiques d'un devis
  var MAX_MONTANT = 1000000000;     // un montant saisi ou une ligne de coût
  var MAX_COUT = 10000000000;       // coût de revient total
  var MAX_TEXTE = 80;
  var MAX_LIGNES = 50;              // paliers, charges libres
  var MAX_MAJORATION_BP = 100000;   // 1 000 % en centièmes de pour cent
  var MAX_CHIFFRES = 15;            // longueur maximale d'un entier saisi
  var DEFAUT_FEUILLE = { largeur: 650, hauteur: 1000, marge_gauche: 0, marge_droite: 0, pince: 0, queue: 0, ecart: 0 };

  /* ---------- Aides ---------- */

  function isInt(v) {
    return typeof v === "number" && isFinite(v) && Math.floor(v) === v && Math.abs(v) <= Number.MAX_SAFE_INTEGER;
  }
  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  // Division entière arrondie au plus proche (0,5 vers l'extérieur), symétrique pour les négatifs.
  function roundDiv(n, d) {
    if (n < 0) return -roundDiv(-n, d);
    return Math.floor((2 * n + d) / (2 * d));
  }
  // Division entière arrondie par excès (n >= 0, d >= 1).
  function ceilDiv(n, d) { return Math.floor((n + d - 1) / d); }

  // Lit un entier saisi (« 1 200 », « 1200 »). Retourne { empty, value, error }. Aucun décimal, aucun négatif.
  function parseEntier(raw) {
    if (raw === null || raw === undefined) return { empty: true, value: null, error: null };
    if (typeof raw === "number") {
      if (!isFinite(raw)) return { empty: false, value: null, error: "Nombre invalide." };
      raw = String(raw);
    }
    var s = String(raw).replace(/[\s  ]/g, "");
    if (s === "") return { empty: true, value: null, error: null };
    if (!/^\d+$/.test(s) || s.length > MAX_CHIFFRES) return { empty: false, value: null, error: "Entrez un nombre entier positif." };
    return { empty: false, value: Number(s), error: null };
  }

  // Affichage des montants : espaces ordinaires (sûrs dans un PDF), « 1 392 FCFA ».
  function fmtMoney(n) {
    if (!isInt(n)) return "—";
    var neg = n < 0;
    var s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    return (neg ? "-" : "") + s + " FCFA";
  }

  function pushErr(list, champ, message) { list.push({ champ: champ, message: message }); }

  // Lit un entier d'un objet avec bornes. Ajoute une erreur et renvoie undefined s'il est invalide.
  function lireEntier(src, cle, champ, o, erreurs) {
    var v = isObj(src) ? src[cle] : undefined;
    if (v === undefined || v === null) {
      if (o.def !== undefined) return o.def;
      if (o.optionnel) return null;
      pushErr(erreurs, champ, "Le champ « " + o.nom + " » est obligatoire.");
      return undefined;
    }
    if (!isInt(v)) { pushErr(erreurs, champ, "« " + o.nom + " » doit être un nombre entier."); return undefined; }
    if (v < o.min) { pushErr(erreurs, champ, "« " + o.nom + " » doit être au moins " + o.min + "."); return undefined; }
    if (v > o.max) { pushErr(erreurs, champ, "« " + o.nom + " » est trop grand (maximum " + o.max + ")."); return undefined; }
    return v;
  }

  /* =========================================================
     1) IMPOSITION : nombre de poses d'un format sur la grande feuille
     ========================================================= */

  /**
   * imposer(feuille, pose, options)
   *   feuille : { largeur, hauteur, marge_gauche, marge_droite, pince, queue, ecart } (mm ; absent = valeur par défaut neutre)
   *   pose    : { largeur, hauteur } (mm)
   *   options : { interdire_rotation: boolean }
   * Zone utile : L = largeur - marges gauche et droite ; H = hauteur - pince - queue ; e = écart entre poses.
   *   A (sans rotation)  = ⌊(L+e)/(l+e)⌋ x ⌊(H+e)/(h+e)⌋
   *   B (pose tournée 90°) = ⌊(L+e)/(h+e)⌋ x ⌊(H+e)/(l+e)⌋
   * Résultat : max(A, B) et l'orientation retenue (« normale » ou « tournee »).
   * Renvoie { ok, erreurs, poses, orientation, sans_rotation, avec_rotation, zone, grille }.
   */
  function imposer(feuille, pose, options) {
    var erreurs = [];
    var fe = isObj(feuille) ? feuille : {};
    var op = isObj(options) ? options : {};
    var W = lireEntier(fe, "largeur", "feuille.largeur", { nom: "Largeur de la feuille", min: 1, max: MAX_DIMENSION, def: DEFAUT_FEUILLE.largeur }, erreurs);
    var Hh = lireEntier(fe, "hauteur", "feuille.hauteur", { nom: "Hauteur de la feuille", min: 1, max: MAX_DIMENSION, def: DEFAUT_FEUILLE.hauteur }, erreurs);
    var mg = lireEntier(fe, "marge_gauche", "feuille.marge_gauche", { nom: "Marge gauche", min: 0, max: MAX_DIMENSION, def: DEFAUT_FEUILLE.marge_gauche }, erreurs);
    var md = lireEntier(fe, "marge_droite", "feuille.marge_droite", { nom: "Marge droite", min: 0, max: MAX_DIMENSION, def: DEFAUT_FEUILLE.marge_droite }, erreurs);
    var pi = lireEntier(fe, "pince", "feuille.pince", { nom: "Pince", min: 0, max: MAX_DIMENSION, def: DEFAUT_FEUILLE.pince }, erreurs);
    var qu = lireEntier(fe, "queue", "feuille.queue", { nom: "Queue", min: 0, max: MAX_DIMENSION, def: DEFAUT_FEUILLE.queue }, erreurs);
    var e = lireEntier(fe, "ecart", "feuille.ecart", { nom: "Écart entre poses", min: 0, max: MAX_DIMENSION, def: DEFAUT_FEUILLE.ecart }, erreurs);
    var l = lireEntier(pose, "largeur", "pose.largeur", { nom: "Largeur de la pose", min: 1, max: MAX_DIMENSION }, erreurs);
    var h = lireEntier(pose, "hauteur", "pose.hauteur", { nom: "Hauteur de la pose", min: 1, max: MAX_DIMENSION }, erreurs);
    var echec = function () { return { ok: false, erreurs: erreurs, poses: 0, orientation: null, sans_rotation: 0, avec_rotation: 0, zone: null, grille: null }; };
    if (erreurs.length) return echec();

    var L = W - mg - md;
    var H = Hh - pi - qu;
    if (L < 1 || H < 1) {
      pushErr(erreurs, "feuille", "Les marges sont trop grandes : il ne reste aucune zone utile sur la feuille.");
      return echec();
    }
    var colA = Math.floor((L + e) / (l + e)), ligA = Math.floor((H + e) / (h + e));
    var colB = Math.floor((L + e) / (h + e)), ligB = Math.floor((H + e) / (l + e));
    var A = colA * ligA;
    var B = colB * ligB;
    var interdit = op.interdire_rotation === true;
    var poses = interdit ? A : Math.max(A, B);
    var tournee = !interdit && B > A;
    if (poses < 1) {
      pushErr(erreurs, "pose", interdit
        ? "La pose (" + l + " x " + h + " mm) est plus grande que la zone utile de la feuille (" + L + " x " + H + " mm) sans rotation : autorisez la rotation ou changez de feuille."
        : "La pose (" + l + " x " + h + " mm) est plus grande que la zone utile de la feuille (" + L + " x " + H + " mm), même tournée.");
      return echec();
    }
    return {
      ok: true, erreurs: erreurs, poses: poses, orientation: tournee ? "tournee" : "normale",
      sans_rotation: A, avec_rotation: B, zone: { largeur: L, hauteur: H },
      grille: tournee ? { colonnes: colB, lignes: ligB } : { colonnes: colA, lignes: ligA }
    };
  }

  /* =========================================================
     2) TRANCHE COMMENCÉE
     ========================================================= */

  /**
   * tranche(quantite, config) : coût = ⌈quantité / taille⌉ x prix. config = { taille, prix }.
   * Quantité 0 : erreur de validation (jamais un coût de 0 silencieux).
   */
  function tranche(quantite, config) {
    var erreurs = [];
    if (!isInt(quantite)) pushErr(erreurs, "quantite", "La quantité doit être un nombre entier.");
    else if (quantite < 1) pushErr(erreurs, "quantite", "La quantité doit être d'au moins 1.");
    else if (quantite > MAX_FEUILLETS) pushErr(erreurs, "quantite", "La quantité est trop grande.");
    var taille = lireEntier(config, "taille", "config.taille", { nom: "Taille de la tranche", min: 1, max: MAX_FEUILLETS }, erreurs);
    var prix = lireEntier(config, "prix", "config.prix", { nom: "Prix de la tranche", min: 0, max: MAX_MONTANT }, erreurs);
    if (erreurs.length) return { ok: false, erreurs: erreurs, tranches: 0, montant: 0 };
    var n = ceilDiv(quantite, taille);
    var montant = n * prix;
    if (montant > MAX_MONTANT) {
      pushErr(erreurs, "montant", "Le montant calculé est trop élevé.");
      return { ok: false, erreurs: erreurs, tranches: n, montant: 0 };
    }
    return { ok: true, erreurs: erreurs, tranches: n, montant: montant };
  }

  /* =========================================================
     3) DEVIS COMPLET
     ========================================================= */

  function lirePaliers(liste, champ, nom, erreurs) {
    if (!Array.isArray(liste) || liste.length < 1 || liste.length > MAX_LIGNES) {
      pushErr(erreurs, champ, "Les paliers de « " + nom + " » ne sont pas renseignés.");
      return null;
    }
    var out = [], dernier = 0, ok = true;
    liste.forEach(function (p, i) {
      var ch = champ + "[" + i + "]";
      var j = lireEntier(p, "jusqua", ch + ".jusqua", { nom: nom + " : limite du palier " + (i + 1), min: 1, max: MAX_FEUILLETS }, erreurs);
      var pr = lireEntier(p, "prix", ch + ".prix", { nom: nom + " : prix du palier " + (i + 1), min: 0, max: MAX_MONTANT }, erreurs);
      if (j === undefined || pr === undefined) { ok = false; return; }
      if (j <= dernier) { pushErr(erreurs, ch + ".jusqua", "Les limites des paliers de « " + nom + " » doivent être croissantes."); ok = false; return; }
      dernier = j;
      out.push({ jusqua: j, prix: pr });
    });
    return ok ? out : null;
  }

  // Coût d'une feuille de papier ou de couverture : mode « feuille » ou « rame » (prix / 500, arrondi sur la ligne).
  function coutFeuilles(feuilles, tarif, champ, nom, erreurs) {
    if (!isObj(tarif)) { pushErr(erreurs, champ, "Le tarif de « " + nom + " » n'est pas renseigné."); return null; }
    var mode = tarif.mode === undefined ? "feuille" : tarif.mode;
    if (mode !== "feuille" && mode !== "rame") { pushErr(erreurs, champ + ".mode", "Le mode de prix de « " + nom + " » doit être « feuille » ou « rame »."); return null; }
    var prix = lireEntier(tarif, "prix", champ + ".prix", { nom: "Prix de « " + nom + " »", min: 0, max: MAX_MONTANT }, erreurs);
    if (prix === undefined) return null;
    return { montant: mode === "rame" ? roundDiv(feuilles * prix, RAME) : feuilles * prix, mode: mode, prix: prix };
  }

  // Impression et numérotation : « tranche » (par tranche commencée de feuillets physiques), « unitaire », « forfait ».
  function coutParFeuillets(feuillets, tarif, champ, nom, erreurs) {
    if (!isObj(tarif)) { pushErr(erreurs, champ, "Le tarif de « " + nom + " » n'est pas renseigné."); return null; }
    var mode = tarif.mode === undefined ? "tranche" : tarif.mode;
    if (mode === "tranche") {
      var t = tranche(feuillets, { taille: tarif.taille, prix: tarif.prix });
      if (!t.ok) { t.erreurs.forEach(function (x) { pushErr(erreurs, champ + "." + x.champ.replace("config.", ""), "« " + nom + " » : " + x.message); }); return null; }
      return { montant: t.montant, detail: t.tranches + " tranche(s) commencée(s) de " + tarif.taille + " feuillets", quantite: t.tranches, unite: "tranche" };
    }
    var prix = lireEntier(tarif, "prix", champ + ".prix", { nom: "Prix de « " + nom + " »", min: 0, max: MAX_MONTANT }, erreurs);
    if (prix === undefined) return null;
    if (mode === "unitaire") return { montant: feuillets * prix, detail: feuillets + " feuillets physiques", quantite: feuillets, unite: "feuillet" };
    if (mode === "forfait") return { montant: prix, detail: "forfait", quantite: 1, unite: "forfait" };
    pushErr(erreurs, champ + ".mode", "Le mode de « " + nom + " » doit être « tranche », « unitaire » ou « forfait ».");
    return null;
  }

  // Calque et plaque-insolation : « global » (un seul pour tout le travail), « par_plaque », « par_couleur », « par_exemplaire ».
  function coutPlaque(tarif, entrees, nbCouches, champ, nom, erreurs) {
    if (!isObj(tarif)) { pushErr(erreurs, champ, "Le tarif de « " + nom + " » n'est pas renseigné."); return null; }
    var mode = tarif.mode === undefined ? "global" : tarif.mode;
    var prix = lireEntier(tarif, "prix", champ + ".prix", { nom: "Prix de « " + nom + " »", min: 0, max: MAX_MONTANT }, erreurs);
    if (prix === undefined) return null;
    if (mode === "global") return { montant: prix, quantite: 1, detail: "un seul pour tout le travail" };
    var n;
    if (mode === "par_plaque") n = lireEntier(entrees, "plaques", "plaques", { nom: "Nombre de plaques", min: 1, max: MAX_COUCHES * MAX_COUCHES, def: 1 }, erreurs);
    else if (mode === "par_couleur") n = lireEntier(entrees, "couleurs", "couleurs", { nom: "Nombre de couleurs", min: 1, max: MAX_COUCHES, def: 1 }, erreurs);
    else if (mode === "par_exemplaire") n = nbCouches;
    else { pushErr(erreurs, champ + ".mode", "Le mode de « " + nom + " » doit être « global », « par_plaque », « par_couleur » ou « par_exemplaire »."); return null; }
    if (n === undefined) return null;
    return { montant: n * prix, quantite: n, detail: n + " (" + mode.replace("par_", "par ") + ")" };
  }

  function lireTexte(v, champ, nom, erreurs) {
    if (typeof v !== "string" || v.replace(/\s/g, "") === "" || v.length > MAX_TEXTE) {
      pushErr(erreurs, champ, "« " + nom + " » doit être un texte de 1 à " + MAX_TEXTE + " caractères.");
      return null;
    }
    return v;
  }

  /**
   * calculerDevis(entrees, tarifs) : le devis complet. Voir les tests pour la forme des paramètres.
   * Renvoie { ok, erreurs, avertissements, lignes, totaux, details } ; jamais d'exception.
   */
  function calculerDevis(entrees, tarifs) {
    var erreurs = [], avertissements = [], lignes = [];
    var vide = function () { return { ok: false, erreurs: erreurs, avertissements: avertissements, lignes: [], totaux: null, details: {} }; };
    if (!isObj(entrees)) { pushErr(erreurs, "entrees", "Les informations du devis sont absentes."); return vide(); }
    if (!isObj(tarifs)) { pushErr(erreurs, "tarifs", "Vos tarifs ne sont pas renseignés."); return vide(); }

    /* ---- A. Quantités ---- */
    var carnets = lireEntier(entrees, "carnets", "carnets", { nom: "Nombre de carnets", min: 1, max: MAX_CARNETS }, erreurs);
    var jeux = lireEntier(entrees, "jeux_par_carnet", "jeux_par_carnet", { nom: "Jeux par carnet", min: 1, max: MAX_JEUX }, erreurs);
    var couches = Array.isArray(entrees.couches) ? entrees.couches : null;
    if (!couches || couches.length < 1 || couches.length > MAX_COUCHES) {
      pushErr(erreurs, "couches", "Indiquez de 1 à " + MAX_COUCHES + " exemplaires (original, duplicata…), chacun avec son papier.");
      couches = null;
    }
    var nbCouches = couches ? couches.length : 0;
    var surplus = lireEntier(entrees, "surplus", "surplus", { nom: "Surplus par exemplaire", min: 0, max: MAX_SURPLUS, def: 0 }, erreurs);
    if (carnets !== undefined && jeux !== undefined && nbCouches && carnets * jeux * nbCouches > MAX_FEUILLETS) {
      pushErr(erreurs, "carnets", "La quantité de feuillets de ce devis est trop élevée.");
    }
    var papiersTarif = isObj(tarifs.papiers) ? tarifs.papiers : null;
    if (couches && !papiersTarif) pushErr(erreurs, "tarifs.papiers", "Vos tarifs de papier ne sont pas renseignés.");
    var couchesLues = [];
    if (couches) {
      couches.forEach(function (c, i) {
        var ch = "couches[" + i + "]";
        if (!isObj(c)) { pushErr(erreurs, ch, "Un exemplaire est mal renseigné."); return; }
        var nom = lireTexte(c.nom, ch + ".nom", "Nom de l'exemplaire " + (i + 1), erreurs);
        var cle = typeof c.papier === "string" ? c.papier : null;
        if (cle === null || !papiersTarif || !hasOwn(papiersTarif, cle)) {
          if (papiersTarif) pushErr(erreurs, ch + ".papier", "Le papier de l'exemplaire " + (i + 1) + " n'existe pas dans vos tarifs.");
          return;
        }
        if (nom !== null) couchesLues.push({ nom: nom, papier: cle });
      });
    }

    /* ---- B. Poses ---- */
    var posesManuel = lireEntier(entrees, "poses_manuel", "poses_manuel", { nom: "Poses (saisie manuelle)", min: 1, max: MAX_POSES, optionnel: true }, erreurs);
    var theorique = null, imposition = null;
    if (entrees.format !== undefined && entrees.format !== null) {
      imposition = imposer(entrees.feuille, entrees.format, { interdire_rotation: entrees.interdire_rotation === true });
      if (imposition.ok) theorique = imposition.poses;
      else if (posesManuel === null) imposition.erreurs.forEach(function (x) { erreurs.push(x); });
      // Avec des poses saisies, une imposition théorique impossible n'empêche pas le calcul : on le signale seulement.
      else imposition.erreurs.forEach(function (x) { avertissements.push("Imposition théorique impossible : " + x.message); });
    }
    if (posesManuel === null && theorique === null && !(imposition && !imposition.ok)) {
      pushErr(erreurs, "poses", "Indiquez le format de la pose, ou saisissez le nombre de poses par feuille.");
    }
    var poses = posesManuel !== null && posesManuel !== undefined ? posesManuel : theorique;
    var sourcePoses = posesManuel !== null && posesManuel !== undefined ? "manuel" : "imposition";

    /* ---- Options ---- */
    var couv = isObj(entrees.couverture) && entrees.couverture.active === true ? entrees.couverture : null;
    var posesCouv = couv ? lireEntier(couv, "poses", "couverture.poses", { nom: "Couvertures par grande feuille", min: 1, max: MAX_POSES }, erreurs) : null;
    var coupe = entrees.coupe === true;
    var coupeManuel = lireEntier(entrees, "coupe_manuel", "coupe_manuel", { nom: "Coupe (montant saisi)", min: 0, max: MAX_MONTANT, optionnel: true }, erreurs);
    var saisie = entrees.saisie === true;
    var nbModeles = saisie ? lireEntier(entrees, "nombre_de_modeles", "nombre_de_modeles", { nom: "Nombre de modèles à saisir", min: 1, max: MAX_COUCHES * MAX_COUCHES }, erreurs) : 0;
    var numerote = entrees.numerotation !== false;
    var zemidjan = lireEntier(entrees, "zemidjan", "zemidjan", { nom: "Zémidjan", min: 0, max: MAX_MONTANT, def: 0 }, erreurs);
    var finitionManuel = lireEntier(entrees, "finition_manuel", "finition_manuel", { nom: "Finition (montant saisi)", min: 0, max: MAX_MONTANT, optionnel: true }, erreurs);
    var reelles = lireEntier(entrees, "feuilles_reelles", "feuilles_reelles", { nom: "Feuilles réellement consommées", min: 0, max: MAX_FEUILLETS, optionnel: true }, erreurs);
    var autres = [];
    if (entrees.autres_charges !== undefined && entrees.autres_charges !== null) {
      if (!Array.isArray(entrees.autres_charges) || entrees.autres_charges.length > MAX_LIGNES) {
        pushErr(erreurs, "autres_charges", "Les autres charges sont mal renseignées.");
      } else {
        entrees.autres_charges.forEach(function (c, i) {
          var ch = "autres_charges[" + i + "]";
          var lib = lireTexte(isObj(c) ? c.libelle : null, ch + ".libelle", "Libellé de la charge " + (i + 1), erreurs);
          var mt = lireEntier(c, "montant", ch + ".montant", { nom: "Montant de la charge " + (i + 1), min: 0, max: MAX_MONTANT }, erreurs);
          if (lib !== null && mt !== undefined) autres.push({ libelle: lib, montant: mt });
        });
      }
    }

    /* ---- Prix de vente ---- */
    var prixSaisi = lireEntier(entrees, "prix_vente_unitaire", "prix_vente_unitaire", { nom: "Prix de vente par carnet", min: 1, max: MAX_MONTANT, optionnel: true }, erreurs);
    var cfg = null;
    if (entrees.prix !== undefined && entrees.prix !== null) {
      var pr = entrees.prix;
      if (!isObj(pr) || (pr.mode !== "marge" && pr.mode !== "majoration") || typeof pr.valeur !== "number" || !isFinite(pr.valeur) || pr.valeur < 0) {
        pushErr(erreurs, "prix", "Le prix suggéré demande un mode (« marge » ou « majoration ») et un pourcentage positif.");
      } else {
        var bp = Math.round(pr.valeur * PCT);
        if ((pr.mode === "marge" && bp >= BP) || bp > MAX_MAJORATION_BP) pushErr(erreurs, "prix.valeur", pr.mode === "marge" ? "La marge doit être inférieure à 100 %." : "La majoration est trop élevée.");
        var arr = pr.arrondi === undefined ? ARRONDI_DEFAUT : pr.arrondi;
        if (ARRONDIS_PERMIS.indexOf(arr) === -1) pushErr(erreurs, "prix.arrondi", "L'arrondi du prix doit être 25, 50 ou 100.");
        var min = lireEntier(pr, "minimum", "prix.minimum", { nom: "Prix minimum du devis", min: 0, max: MAX_MONTANT, optionnel: true }, erreurs);
        cfg = { mode: pr.mode, bp: bp, arrondi: arr, minimum: min };
      }
    }

    if (erreurs.length) return vide();

    /* ---- Quantités déduites ---- */
    var piecesParCouche = carnets * jeux;
    var feuilletsPhysiques = piecesParCouche * nbCouches;
    var nettes = ceilDiv(piecesParCouche, poses);
    var achetees = nettes + surplus;
    var feuillesCouche = [];
    var totalAchetees = 0, totalNettes = 0;

    function ajouter(code, libelle, quantite, unite, montant, detail) {
      if (!isInt(montant) || montant < 0 || montant > MAX_MONTANT) {
        pushErr(erreurs, code, "Le montant de « " + libelle + " » est trop élevé.");
        return;
      }
      lignes.push({ code: code, libelle: libelle, quantite: quantite, unite: unite, montant: montant, detail: detail });
    }

    /* ---- Papier : une ligne par exemplaire ---- */
    couchesLues.forEach(function (c, i) {
      var r = coutFeuilles(achetees, papiersTarif[c.papier], "tarifs.papiers." + c.papier, "papier " + c.papier, erreurs);
      feuillesCouche.push({ nom: c.nom, papier: c.papier, nettes: nettes, surplus: surplus, achetees: achetees });
      totalAchetees += achetees; totalNettes += nettes;
      if (r) ajouter("papier_" + (i + 1), "Papier — " + c.nom + " (" + c.papier + ")", achetees, "feuille", r.montant, achetees + " feuilles (" + nettes + " nettes + " + surplus + " de surplus)");
    });

    /* ---- Couverture ---- */
    var feuillesCouv = 0;
    if (couv) {
      feuillesCouv = ceilDiv(carnets, posesCouv);
      var rc = coutFeuilles(feuillesCouv, tarifs.couverture, "tarifs.couverture", "couverture", erreurs);
      if (rc) ajouter("couverture", "Couverture", feuillesCouv, "feuille", rc.montant, feuillesCouv + " grande(s) feuille(s) pour " + carnets + " carnets (" + posesCouv + " couvertures par feuille)");
    }

    /* ---- Calque et plaque-insolation (deux lignes séparées) ---- */
    var rk = coutPlaque(tarifs.calque, entrees, nbCouches, "tarifs.calque", "calque", erreurs);
    if (rk) ajouter("calque", "Calque", rk.quantite, "calque", rk.montant, rk.detail);
    var rp = coutPlaque(tarifs.plaque, entrees, nbCouches, "tarifs.plaque", "plaque-insolation", erreurs);
    if (rp) ajouter("plaque", "Plaque-insolation", rp.quantite, "plaque", rp.montant, rp.detail);

    /* ---- Impression et numérotation : sur les feuillets physiques (couverture exclue) ---- */
    var ri = coutParFeuillets(feuilletsPhysiques, tarifs.impression, "tarifs.impression", "impression", erreurs);
    if (ri) ajouter("impression", "Impression offset", ri.quantite, ri.unite, ri.montant, ri.detail + " — " + feuilletsPhysiques + " feuillets physiques");
    if (numerote) {
      var rn = coutParFeuillets(feuilletsPhysiques, tarifs.numerotation, "tarifs.numerotation", "numérotation", erreurs);
      if (rn) ajouter("numerotation", "Numérotation", rn.quantite, rn.unite, rn.montant, rn.detail + " — " + feuilletsPhysiques + " feuillets physiques");
    }

    /* ---- Finition : paliers selon le nombre de carnets ; au-delà, montant saisi obligatoire ---- */
    var finitionSource = null;
    var fin = isObj(tarifs.finition) ? tarifs.finition : null;
    var finPaliers = fin ? lirePaliers(fin.paliers, "tarifs.finition.paliers", "finition", erreurs) : null;
    if (!fin) pushErr(erreurs, "tarifs.finition", "Vos tarifs de finition ne sont pas renseignés.");
    if (fin && finPaliers) {
      var depart = lireEntier(fin, "a_partir_de", "tarifs.finition.a_partir_de", { nom: "Finition : nombre minimal de carnets tarifé", min: 1, max: MAX_CARNETS, optionnel: true }, erreurs);
      var palier = null;
      for (var i = 0; i < finPaliers.length; i++) { if (carnets <= finPaliers[i].jusqua) { palier = finPaliers[i]; break; } }
      var tropPetit = depart !== null && depart !== undefined && carnets < depart;
      if (finitionManuel !== null && finitionManuel !== undefined) {
        ajouter("finition", "Finition", 1, "forfait", finitionManuel, "montant saisi");
        finitionSource = "saisi";
      } else if (tropPetit) {
        pushErr(erreurs, "finition_manuel", "La finition n'est pas tarifée en dessous de " + depart + " carnets : saisissez un montant de finition.");
      } else if (palier) {
        ajouter("finition", "Finition", 1, "forfait", palier.prix, "palier jusqu'à " + palier.jusqua + " carnets");
        finitionSource = "palier";
      } else {
        pushErr(erreurs, "finition_manuel", "Au-delà de " + finPaliers[finPaliers.length - 1].jusqua + " carnets, aucun tarif de finition n'est défini : saisissez un montant de finition.");
      }
    }

    /* ---- Coupe (option) : grandes feuilles = exemplaires + couverture (selon la configuration) ---- */
    var grandesFeuilles = null, coupeSource = null;
    if (coupe) {
      var cp = isObj(tarifs.coupe) ? tarifs.coupe : null;
      if (!cp) pushErr(erreurs, "tarifs.coupe", "Vos tarifs de coupe ne sont pas renseignés.");
      else {
        var compterCouv = cp.compter_couverture !== false;
        grandesFeuilles = totalAchetees + (compterCouv ? feuillesCouv : 0);
        var modeCoupe = cp.mode;
        if (modeCoupe === "paliers") {
          var pal = lirePaliers(cp.paliers, "tarifs.coupe.paliers", "coupe", erreurs);
          if (pal) {
            var found = null;
            for (var k = 0; k < pal.length; k++) { if (grandesFeuilles <= pal[k].jusqua) { found = pal[k]; break; } }
            if (coupeManuel !== null && coupeManuel !== undefined) { ajouter("coupe", "Coupe", grandesFeuilles, "feuille", coupeManuel, "montant saisi"); coupeSource = "saisi"; }
            else if (found) { ajouter("coupe", "Coupe", grandesFeuilles, "feuille", found.prix, grandesFeuilles + " grandes feuilles : palier jusqu'à " + found.jusqua); coupeSource = "palier"; }
            else pushErr(erreurs, "coupe_manuel", "Au-delà de " + pal[pal.length - 1].jusqua + " grandes feuilles, aucun tarif de coupe n'est défini : saisissez un montant de coupe.");
          }
        } else if (modeCoupe === "proportionnel") {
          var pf = lireEntier(cp, "prix_par_feuille", "tarifs.coupe.prix_par_feuille", { nom: "Coupe : prix par feuille", min: 0, max: MAX_MONTANT }, erreurs);
          var mini = lireEntier(cp, "minimum", "tarifs.coupe.minimum", { nom: "Coupe : minimum", min: 0, max: MAX_MONTANT, def: 0 }, erreurs);
          if (pf !== undefined && mini !== undefined) {
            var brut = grandesFeuilles * pf;
            var m = brut < mini ? mini : brut;
            ajouter("coupe", "Coupe", grandesFeuilles, "feuille", m, grandesFeuilles + " grandes feuilles" + (brut < mini ? " : minimum appliqué" : ""));
            coupeSource = brut < mini ? "minimum" : "proportionnel";
          }
        } else pushErr(erreurs, "tarifs.coupe.mode", "Le mode de coupe doit être « paliers » ou « proportionnel ».");
      }
    }

    /* ---- Saisie et mise en page (option) ---- */
    if (saisie) {
      var sp = isObj(tarifs.saisie) ? lireEntier(tarifs.saisie, "prix", "tarifs.saisie.prix", { nom: "Saisie : prix par modèle", min: 0, max: MAX_MONTANT }, erreurs) : undefined;
      if (!isObj(tarifs.saisie)) pushErr(erreurs, "tarifs.saisie", "Vos tarifs de saisie ne sont pas renseignés.");
      else if (sp !== undefined) ajouter("saisie", "Saisie et mise en page", nbModeles, "modèle", nbModeles * sp, nbModeles + " modèle(s)");
    }

    /* ---- Zémidjan et autres charges ---- */
    if (zemidjan > 0) ajouter("zemidjan", "Zémidjan", 1, "forfait", zemidjan, "déplacement en moto-taxi");
    autres.forEach(function (c, j) { ajouter("autre_" + (j + 1), c.libelle, 1, "forfait", c.montant, "autre charge"); });
    if (!autres.length) avertissements.push("Main-d'œuvre, électricité et autres charges non renseignées : le coût de revient est incomplet.");

    if (erreurs.length) return vide();

    /* ---- D. Coût, prix, rentabilité ---- */
    var cout = 0;
    lignes.forEach(function (l) { cout += l.montant; });
    if (cout > MAX_COUT) { pushErr(erreurs, "cout", "Le coût de revient est trop élevé pour être calculé."); return vide(); }
    var totaux = {
      cout: cout, cout_par_carnet: roundDiv(cout, carnets),
      prix_unitaire: null, prix_total: null, source_prix: null, minimum_applique: false,
      chiffre_affaires: null, resultat_brut: null, resultat_par_carnet: null, marge_ca_pct: null, prix_suggere: null
    };

    var unitaire = null, source = null;
    if (prixSaisi !== null && prixSaisi !== undefined) { unitaire = prixSaisi; source = "saisi"; }
    if (cfg) {
      var suggere;
      if (cfg.mode === "marge") suggere = ceilDiv(cout * BP, (BP - cfg.bp) * carnets * cfg.arrondi) * cfg.arrondi;
      else suggere = ceilDiv(cout * (BP + cfg.bp), BP * carnets * cfg.arrondi) * cfg.arrondi;
      totaux.prix_suggere = { mode: cfg.mode, pourcentage_bp: cfg.bp, arrondi: cfg.arrondi, prix_unitaire: suggere, prix_total: suggere * carnets };
      if (unitaire === null) { unitaire = suggere; source = "suggere"; }
    }
    if (unitaire !== null) {
      var total = unitaire * carnets;
      if (cfg && cfg.minimum !== null && cfg.minimum !== undefined && total < cfg.minimum) { total = cfg.minimum; totaux.minimum_applique = true; }
      var resultat = total - cout;
      totaux.prix_total = total;
      totaux.prix_unitaire = totaux.minimum_applique ? roundDiv(total, carnets) : unitaire;
      totaux.source_prix = source;
      totaux.chiffre_affaires = total;
      totaux.resultat_brut = resultat;
      totaux.resultat_par_carnet = roundDiv(resultat, carnets);
      totaux.marge_ca_pct = roundDiv(resultat * BP, total) / PCT;
    } else {
      avertissements.push("Aucun prix de vente ni marge cible : le prix et le résultat ne sont pas calculés.");
    }

    var details = {
      quantites: { carnets: carnets, jeux_par_carnet: jeux, exemplaires: nbCouches, pieces_par_couche: piecesParCouche, feuillets_physiques: feuilletsPhysiques },
      poses: { theorique: theorique, retenu: poses, source: sourcePoses, imposition: imposition && imposition.ok ? { orientation: imposition.orientation, sans_rotation: imposition.sans_rotation, avec_rotation: imposition.avec_rotation, zone: imposition.zone, grille: imposition.grille } : null },
      feuilles: { par_couche: feuillesCouche, nettes_total: totalNettes, achetees_total: totalAchetees, couverture: feuillesCouv, grandes_feuilles_coupe: grandesFeuilles },
      consommation: reelles === null || reelles === undefined ? null : { theorique: totalAchetees, reelle: reelles, ecart: reelles - totalAchetees, ecart_sur_nettes: reelles - totalNettes },
      finition: { source: finitionSource },
      coupe: { active: coupe, source: coupeSource }
    };
    return { ok: true, erreurs: erreurs, avertissements: avertissements, lignes: lignes, totaux: totaux, details: details };
  }

  return {
    imposer: imposer,
    tranche: tranche,
    calculerDevis: calculerDevis,
    parseEntier: parseEntier,
    fmtMoney: fmtMoney,
    LIMITES: { MAX_CARNETS: MAX_CARNETS, MAX_JEUX: MAX_JEUX, MAX_COUCHES: MAX_COUCHES, MAX_DIMENSION: MAX_DIMENSION, MAX_POSES: MAX_POSES, MAX_MONTANT: MAX_MONTANT }
  };
});
