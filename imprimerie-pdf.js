/* =========================================================
   MAHOUTO+ — Gestion de l'imprimerie : PDF du devis pour le CLIENT

   Fonctions pures (style UMD, testables sous Node) + une fonction de dessin.
   - AUCUN réseau, AUCUN stockage, AUCUN journal : le PDF est produit sur l'appareil.
   - modeleDocument() décrit TOUT le contenu du PDF (textes, montants, blocs), sans rien dessiner. C'est le modèle que les tests inspectent.
   - dessinerPdf(jsPDF, modele) ne fait QUE dessiner ce modèle (aucune logique métier). jsPDF lui est passé : ce fichier ne le charge jamais.
   - Confidentialité : le client ne voit QUE le prix de vente. Ce fichier ne lit jamais un coût de revient, un résultat, une marge,
     une ligne de coût, un tarif ni un nom de papier. Champs lus d'un devis : numero, titre, client_nom, carnets, prix_total,
     entrees.moteur (carnets, jeux_par_carnet, couches[].nom, couverture.active, numerotation, saisie, nombre_de_modeles)
     et resultat_detail.totaux.prix_unitaire (le seul champ du détail du calcul lu : le prix unitaire de vente).
   - Police : Helvetica standard de jsPDF (codage WinAnsi). nettoyerTextePdf() remplace tout ce qu'elle ne sait pas dessiner.
   ========================================================= */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ImprimerieDevisPdf = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var MAX_LIGNES_PIED = 12;          // lignes de mentions au pied de page (borne la hauteur réservée)

  function isInt(v) { return typeof v === "number" && isFinite(v) && Math.floor(v) === v && Math.abs(v) <= Number.MAX_SAFE_INTEGER; }
  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }

  /* ---------- Nombre en lettres (français, 0 à 10 milliards) ---------- */

  var UNITES = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize"];
  var DIZAINES = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante"];

  // 1 à 99. pluriel = vrai : « quatre-vingts » prend son s quand rien ne le suit (ou quand un nom comme « millions » le suit).
  function moinsDeCent(n, pluriel) {
    if (n < 17) return UNITES[n];
    if (n < 20) return "dix-" + UNITES[n - 10];
    if (n < 70) {
      var d = Math.floor(n / 10), u = n % 10;
      if (u === 0) return DIZAINES[d];
      return DIZAINES[d] + (u === 1 ? " et un" : "-" + UNITES[u]);
    }
    if (n < 80) return n === 71 ? "soixante et onze" : "soixante-" + moinsDeCent(n - 60, false);   // 70 à 79
    if (n === 80) return pluriel ? "quatre-vingts" : "quatre-vingt";
    return "quatre-vingt-" + moinsDeCent(n - 80, false);                                            // 81 à 99
  }

  // 1 à 999
  function moinsDeMille(n, pluriel) {
    var c = Math.floor(n / 100), r = n % 100, s = "";
    if (c > 0) {
      s = (c > 1 ? UNITES[c] + " " : "") + "cent" + (c > 1 && r === 0 && pluriel ? "s" : "");
      if (r === 0) return s;
      s += " ";
    }
    return s + moinsDeCent(r, pluriel);
  }

  /** nombreEnLettres(n) : « sept mille cinq cents ». Retourne null si n n'est pas un entier de 0 à 10 000 000 000. */
  function nombreEnLettres(n) {
    if (typeof n !== "number" || !isInt(n) || n < 0 || n > 10000000000) return null;
    if (n === 0) return "zéro";
    var milliards = Math.floor(n / 1000000000), millions = Math.floor(n / 1000000) % 1000, milliers = Math.floor(n / 1000) % 1000, reste = n % 1000;
    var parts = [];
    if (milliards) parts.push(moinsDeMille(milliards, true) + " milliard" + (milliards > 1 ? "s" : ""));
    if (millions) parts.push(moinsDeMille(millions, true) + " million" + (millions > 1 ? "s" : ""));
    if (milliers) parts.push((milliers === 1 ? "" : moinsDeMille(milliers, false) + " ") + "mille");   // « mille » ne change jamais
    if (reste) parts.push(moinsDeMille(reste, true));
    return parts.join(" ");
  }

  // « sept mille cinq cents francs CFA » ; « un million de francs CFA » (le « de » après million et milliard)
  function sommeEnLettres(n) {
    var l = nombreEnLettres(n);
    if (l === null) return null;
    if (n === 1) return l + " franc CFA";
    return l + (n % 1000000 === 0 && n > 0 ? " de" : "") + " francs CFA";
  }

  /* ---------- Nettoyage du texte pour la police standard ---------- */

  // Ce que Helvetica (WinAnsi) sait dessiner : ASCII, Latin-1 (accents français), œ Œ, et quelques signes (– — … • €).
  var DESSINABLE = /[\x20-\x7E\u00A1-\u00AC\u00AE-\u00FF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u2013\u2014\u2026\u2022\u20AC\n]/;

  /**
   * nettoyerTextePdf(texte) : texte sûr pour la police standard.
   *  - espaces spéciales (insécable, fine insécable U+202F, fine U+2009, cadratins…) -> espace ordinaire ;
   *  - apostrophes et guillemets typographiques -> ' et " ; tirets spéciaux -> « - » ; retours à la ligne gardés (\n) ;
   *  - caractères invisibles (largeur nulle, sélecteurs de variante) retirés ;
   *  - tout autre caractère que la police ne sait pas dessiner (émoji, idéogramme…) -> « ? » (jamais de charabia).
   */
  function nettoyerTextePdf(texte) {
    var s = texte === null || texte === undefined ? "" : String(texte);
    if (typeof s.normalize === "function") s = s.normalize("NFC");
    s = s.replace(/\r\n?/g, "\n").replace(/\u2028|\u2029/g, "\n")
      .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ")
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFE00-\uFE0F\uFEFF\u00AD]/g, "")
      .replace(/[\u2018\u2019\u201A\u201B\u2032\u02BC`\u00B4]/g, "'")
      .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
      .replace(/[\u2010\u2011\u2012\u2015\u2212]/g, "-")
      .replace(/\t/g, " ")
      .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g, "");
    var out = "";
    Array.from(s).forEach(function (ch) { out += DESSINABLE.test(ch) ? ch : "?"; });
    return out;
  }

  // Texte d'une seule ligne : le nettoyage, puis les retours à la ligne deviennent des espaces et les espaces sont réduits.
  function ligneSimple(texte) { return nettoyerTextePdf(texte).replace(/\s+/g, " ").trim(); }
  // Texte de plusieurs lignes : liste de lignes non vides (retours à la ligne respectés).
  function lignesTexte(texte) {
    return nettoyerTextePdf(texte).split("\n").map(function (l) { return l.replace(/[ ]+/g, " ").trim(); }).filter(function (l) { return l !== ""; });
  }

  /* ---------- Montants et dates ---------- */

  /** formaterMontantPdf(7500) -> « 7 500 » (espace ordinaire, aucun caractère spécial). Pas un entier : « - ». */
  function formaterMontantPdf(n) {
    if (!isInt(n)) return "-";
    return (n < 0 ? "-" : "") + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  }

  function versDate(d) {
    var x = d instanceof Date ? d : (typeof d === "string" || typeof d === "number" ? new Date(d) : null);
    return x && !isNaN(x.getTime()) ? x : null;
  }
  function deux(n) { return (n < 10 ? "0" : "") + n; }

  /** dateFr(date) -> « 29/11/2026 » (jour local de l'appareil). Date illisible : « ». */
  function dateFr(date) {
    var d = versDate(date);
    return d ? deux(d.getDate()) + "/" + deux(d.getMonth() + 1) + "/" + d.getFullYear() : "";
  }

  /** dateValidite(date, jours) -> date + jours, en jj/mm/aaaa (changements de mois, d'année et années bissextiles gérés). null si la validité n'est pas un entier de 1 à 365. */
  function dateValidite(date, jours) {
    var d = versDate(date);
    if (!d || !isInt(jours) || jours < 1 || jours > 365) return null;
    return dateFr(new Date(d.getFullYear(), d.getMonth(), d.getDate() + jours));
  }

  /* ---------- Désignation de la ligne de travail ---------- */

  function moteurDe(ligne) {
    var e = isObj(ligne) ? ligne.entrees : null;
    if (!isObj(e)) return {};
    return isObj(e.moteur) ? e.moteur : e;
  }
  function carnetsDe(ligne) {
    var m = moteurDe(ligne);
    if (isInt(m.carnets) && m.carnets >= 1) return m.carnets;
    return isObj(ligne) && isInt(ligne.carnets) && ligne.carnets >= 1 ? ligne.carnets : null;
  }
  function pluriel(n, mot) { return formaterMontantPdf(n) + " " + mot + (n > 1 ? "s" : ""); }

  /**
   * designationDevis(devisLigne) -> { titre, sousLignes[] }, à partir des entrées stockées (entrees.moteur).
   * Les sous-lignes ne contiennent AUCUN prix, AUCUN nom de papier.
   */
  function designationDevis(ligne) {
    var m = moteurDe(ligne), carnets = carnetsDe(ligne), feuillets = isInt(m.jeux_par_carnet) && m.jeux_par_carnet >= 1 ? m.jeux_par_carnet : null;
    var titre = "Carnets à copies";
    if (carnets !== null) titre += " — " + pluriel(carnets, "carnet") + (feuillets !== null ? " de " + pluriel(feuillets, "feuillet") : "");
    var sous = [];
    var noms = (Array.isArray(m.couches) ? m.couches : []).filter(isObj).map(function (c, i) {
      var n = ligneSimple(c.nom);
      return n || "Exemplaire " + (i + 1);
    });
    if (noms.length) sous.push(noms.join(", "));
    if (isObj(m.couverture) && m.couverture.active === true) sous.push("Feuille de couverture");
    if (m.numerotation !== false) sous.push("Numérotation");
    if (m.saisie === true) {
      var k = isInt(m.nombre_de_modeles) && m.nombre_de_modeles >= 1 ? m.nombre_de_modeles : null;
      sous.push("Saisie et mise en page" + (k !== null ? " (" + pluriel(k, "modèle") + ")" : ""));
    }
    return { titre: ligneSimple(titre), sousLignes: sous.map(ligneSimple) };
  }

  /* ---------- Prix unitaire ---------- */

  // Prix unitaire de vente EXACT, ou null. Le prix unitaire enregistré (totaux.prix_unitaire) est utilisé s'il existe ; sinon l'arrondi au franc.
  // S'il ne multiplie pas exactement le total (division non entière, prix minimum du devis…), on n'affiche rien de trompeur : null.
  function prixUnitaireExact(ligne, carnets, total) {
    var enregistre = isObj(ligne) && isObj(ligne.resultat_detail) && isObj(ligne.resultat_detail.totaux) ? ligne.resultat_detail.totaux.prix_unitaire : null;
    var unite = isInt(enregistre) && enregistre >= 0 ? enregistre : Math.round(total / carnets);
    return unite * carnets === total ? unite : null;
  }

  /** nomFichier(numero) -> « Devis-12.pdf » (ASCII ; jamais un nom de client ni une donnée personnelle). */
  function nomFichier(numero) {
    var n = isInt(numero) && numero >= 0 ? String(numero) : String(numero === null || numero === undefined ? "" : numero).replace(/[^0-9]/g, "");
    return "Devis-" + (n || "0") + ".pdf";
  }

  /* ---------- Le modèle du document ---------- */

  /**
   * modeleDocument(devisLigne, reglages, maintenant) -> objet décrivant TOUT le contenu à dessiner, sans dessin.
   * Retourne null si le devis n'a pas de prix de vente (prix_total null ou 0) : aucun PDF n'est alors possible.
   * Tous les textes sont déjà nettoyés pour la police standard.
   */
  function modeleDocument(ligne, reglages, maintenant) {
    var d = isObj(ligne) ? ligne : {}, r = isObj(reglages) ? reglages : {};
    var total = d.prix_total, carnets = carnetsDe(d);
    if (!isInt(total) || total <= 0 || carnets === null) return null;
    var date = versDate(maintenant) || new Date();
    var numero = isInt(d.numero) ? d.numero : String(d.numero === null || d.numero === undefined ? "" : d.numero).replace(/[^0-9]/g, "");
    var jours = isInt(r.devis_validite_jours) ? r.devis_validite_jours : null;
    var fin = jours === null ? null : dateValidite(date, jours);
    var client = ligneSimple(d.client_nom), objet = ligneSimple(d.titre);
    var des = designationDevis(d);
    var unite = prixUnitaireExact(d, carnets, total);
    var lettres = sommeEnLettres(total);
    return {
      entete: { nom: ligneSimple(r.entreprise_nom), telephone: ligneSimple(r.entreprise_telephone), adresse: ligneSimple(r.entreprise_adresse) },
      titre: "DEVIS n° " + numero,
      date: "Date : " + dateFr(date),
      validite: fin ? "Valable jusqu'au " + fin : null,
      client: client ? "Client : " + client : null,
      objet: objet ? "Objet : " + objet : null,
      tableau: {
        colonnes: ["Désignation", "Quantité", "Prix unitaire", "Total"],
        ligne: { designation: des.titre, sousLignes: des.sousLignes, quantite: formaterMontantPdf(carnets), prixUnitaire: unite === null ? "-" : formaterMontantPdf(unite), total: formaterMontantPdf(total) }
      },
      total: "TOTAL : " + formaterMontantPdf(total) + " FCFA",
      arrete: lettres === null ? null : "Arrêté le présent devis à la somme de : " + lettres + ".",
      monnaie: "Montants en francs CFA (FCFA).",
      conditions: lignesTexte(r.devis_conditions),
      signature: "Bon pour accord — Date et signature du client",
      pied: { mentions: lignesTexte(r.entreprise_mentions), marque: "Document établi avec MAHOUTO+" }
    };
  }

  /** Tous les textes du modèle, à plat (pour les contrôles de confidentialité). */
  function textesDuModele(modele) {
    var out = [];
    (function w(v) {
      if (typeof v === "string") out.push(v);
      else if (Array.isArray(v)) v.forEach(w);
      else if (isObj(v)) Object.keys(v).forEach(function (k) { w(v[k]); });
    })(modele);
    return out;
  }

  /* ---------- Dessin (aucune logique métier) ---------- */

  var MM_PT = 25.4 / 72;
  var PAGE_L = 210, PAGE_H = 297, MARGE = 15, LARGEUR = PAGE_L - 2 * MARGE;
  var NOIR = [20, 20, 20], GRIS = [100, 100, 100], GRIS_CLAIR = [200, 200, 200], FOND = [240, 240, 240], TRES_CLAIR = [185, 185, 185];

  /**
   * dessinerPdf(jsPDF, modele) -> Uint8Array (les octets du PDF). Dessine le modèle tel quel : A4 portrait, marges de 15 mm,
   * une page (deux ou plus seulement si le texte l'exige, avec saut de page propre), pied de page répété sur chaque page.
   */
  function dessinerPdf(jsPDF, m) {
    var doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
    var t = function (s) { return nettoyerTextePdf(s); };
    var y = MARGE;

    // Pied de page : hauteur réservée connue d'avance (même sur chaque page).
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5);
    var mentions = [];
    (m.pied && m.pied.mentions || []).forEach(function (l) { doc.splitTextToSize(t(l), LARGEUR).forEach(function (x) { mentions.push(x); }); });
    if (mentions.length > MAX_LIGNES_PIED) { mentions = mentions.slice(0, MAX_LIGNES_PIED); mentions[MAX_LIGNES_PIED - 1] = mentions[MAX_LIGNES_PIED - 1].replace(/\s*\S{0,3}$/, "") + "..."; }
    var LH_PIED = 3.2, marque = m.pied && m.pied.marque ? t(m.pied.marque) : "";
    var hautPied = (mentions.length ? mentions.length * LH_PIED + 2 : 0) + (marque ? LH_PIED + 1 : 0);
    var bas = PAGE_H - MARGE - hautPied - (hautPied ? 3 : 0);

    function lh(taille) { return taille * MM_PT * 1.25; }
    function police(style, taille, couleur) { doc.setFont("helvetica", style); doc.setFontSize(taille); doc.setTextColor(couleur[0], couleur[1], couleur[2]); }
    function nouvellePage() { doc.addPage(); y = MARGE; }
    function assurer(h) { if (y + h > bas) nouvellePage(); }
    // Écrit un texte long en le coupant à la largeur : chaque ligne est vérifiée contre le bas de page.
    function paragraphe(texte, style, taille, couleur, largeur, x, align) {
      police(style, taille, couleur);
      doc.splitTextToSize(t(texte), largeur).forEach(function (l) {
        assurer(lh(taille));
        doc.text(l, align === "right" ? x + largeur : x, y + taille * MM_PT, align ? { align: align } : undefined);
        y += lh(taille);
      });
    }

    // 1. En-tête
    var e = m.entete || {};
    if (e.nom) paragraphe(e.nom, "bold", 18, NOIR, LARGEUR, MARGE);
    if (e.telephone) paragraphe(e.telephone, "normal", 10, GRIS, LARGEUR, MARGE);
    if (e.adresse) paragraphe(e.adresse, "normal", 10, GRIS, LARGEUR, MARGE);
    if (e.nom || e.telephone || e.adresse) {
      y += 2; doc.setDrawColor(GRIS_CLAIR[0], GRIS_CLAIR[1], GRIS_CLAIR[2]); doc.setLineWidth(0.3); doc.line(MARGE, y, PAGE_L - MARGE, y); y += 5;
    }

    // 2. Titre, date, validité
    paragraphe(m.titre, "bold", 16, NOIR, LARGEUR, MARGE);
    y += 1;
    paragraphe(m.date, "normal", 10, NOIR, LARGEUR, MARGE);
    if (m.validite) paragraphe(m.validite, "normal", 10, NOIR, LARGEUR, MARGE);
    y += 3;

    // 3. Client et objet
    if (m.client) paragraphe(m.client, "bold", 11, NOIR, LARGEUR, MARGE);
    if (m.objet) paragraphe(m.objet, "normal", 11, NOIR, LARGEUR, MARGE);
    if (m.client || m.objet) y += 3;

    // 4. Tableau
    var W = [92, 22, 32, 34], X = [MARGE, MARGE + W[0], MARGE + W[0] + W[1], MARGE + W[0] + W[1] + W[2]], PAD = 2.5;
    var tab = m.tableau, ligne = tab.ligne;
    function enteteTableau() {
      assurer(9);
      doc.setFillColor(FOND[0], FOND[1], FOND[2]); doc.setDrawColor(GRIS_CLAIR[0], GRIS_CLAIR[1], GRIS_CLAIR[2]); doc.setLineWidth(0.3);
      doc.rect(MARGE, y, LARGEUR, 8, "FD");
      police("bold", 9.5, NOIR);
      doc.text(t(tab.colonnes[0]), X[0] + PAD, y + 5.4);
      for (var i = 1; i < 4; i++) doc.text(t(tab.colonnes[i]), X[i] + W[i] - PAD, y + 5.4, { align: "right" });
      y += 8;
    }
    enteteTableau();
    police("bold", 10.5, NOIR);
    var titreL = doc.splitTextToSize(t(ligne.designation), W[0] - 2 * PAD);
    police("normal", 9, GRIS);
    var sousL = [];
    (ligne.sousLignes || []).forEach(function (s) { doc.splitTextToSize(t(s), W[0] - 2 * PAD).forEach(function (x) { sousL.push(x); }); });
    var hLigne = 3 + titreL.length * lh(10.5) + (sousL.length ? 1 + sousL.length * lh(9) : 0) + 3;
    if (y + hLigne > bas) { nouvellePage(); enteteTableau(); }
    var top = y;
    police("bold", 10.5, NOIR);
    titreL.forEach(function (l, i) { doc.text(l, X[0] + PAD, top + 3 + (i + 1) * lh(10.5) - 1.2); });
    var yy = top + 3 + titreL.length * lh(10.5) + 1;
    police("normal", 9, GRIS);
    sousL.forEach(function (l, i) { doc.text(l, X[0] + PAD, yy + (i + 1) * lh(9) - 1); });
    police("normal", 10.5, NOIR);
    doc.text(t(ligne.quantite), X[1] + W[1] - PAD, top + 3 + lh(10.5) - 1.2, { align: "right" });
    doc.text(t(ligne.prixUnitaire), X[2] + W[2] - PAD, top + 3 + lh(10.5) - 1.2, { align: "right" });
    doc.text(t(ligne.total), X[3] + W[3] - PAD, top + 3 + lh(10.5) - 1.2, { align: "right" });
    doc.setDrawColor(GRIS_CLAIR[0], GRIS_CLAIR[1], GRIS_CLAIR[2]);
    doc.rect(MARGE, top, LARGEUR, hLigne);
    for (var c = 1; c < 4; c++) doc.line(X[c], top, X[c], top + hLigne);
    y = top + hLigne + 6;

    // 5. Total général et somme en lettres
    assurer(24);
    paragraphe(m.total, "bold", 14, NOIR, LARGEUR, MARGE, "right");
    y += 2;
    if (m.arrete) paragraphe(m.arrete, "italic", 10, NOIR, LARGEUR, MARGE);
    y += 1;
    paragraphe(m.monnaie, "normal", 8.5, GRIS, LARGEUR, MARGE);
    y += 5;

    // 6. Conditions
    if (m.conditions && m.conditions.length) {
      assurer(lh(11) + lh(9.5) + 2);
      paragraphe("Conditions", "bold", 11, NOIR, LARGEUR, MARGE);
      y += 1;
      m.conditions.forEach(function (l) { paragraphe(l, "normal", 9.5, NOIR, LARGEUR, MARGE); });
      y += 5;
    }

    // 7. Bon pour accord : cadre vide, jamais coupé entre deux pages
    var hCadre = 30;
    assurer(hCadre + 2);
    police("bold", 9.5, NOIR);
    doc.text(t(m.signature), MARGE, y + 3.5);
    doc.setDrawColor(GRIS[0], GRIS[1], GRIS[2]); doc.setLineWidth(0.3);
    doc.rect(MARGE, y + 6, LARGEUR, hCadre - 6);
    y += hCadre;

    // 8. Pied de page, répété sur chaque page
    var pages = doc.internal.getNumberOfPages();
    for (var p = 1; p <= pages; p++) {
      doc.setPage(p);
      var yp = PAGE_H - MARGE - hautPied;
      if (mentions.length) {
        doc.setDrawColor(GRIS_CLAIR[0], GRIS_CLAIR[1], GRIS_CLAIR[2]); doc.setLineWidth(0.2); doc.line(MARGE, yp, PAGE_L - MARGE, yp);
        police("normal", 7.5, GRIS);
        mentions.forEach(function (l, i) { doc.text(l, MARGE, yp + 2 + (i + 1) * LH_PIED - 0.9); });
        yp += mentions.length * LH_PIED + 2;
      }
      if (marque) { police("normal", 7, TRES_CLAIR); doc.text(marque, MARGE, yp + LH_PIED - 0.6); }
      if (pages > 1) { police("normal", 7, TRES_CLAIR); doc.text("Page " + p + "/" + pages, PAGE_L - MARGE, PAGE_H - MARGE - 0.6, { align: "right" }); }
    }
    doc.setProperties({ title: "Devis " + String(m.titre || "").replace(/[^0-9]/g, "") });
    return new Uint8Array(doc.output("arraybuffer"));
  }

  return {
    nombreEnLettres: nombreEnLettres, sommeEnLettres: sommeEnLettres, nettoyerTextePdf: nettoyerTextePdf, formaterMontantPdf: formaterMontantPdf,
    dateFr: dateFr, dateValidite: dateValidite, designationDevis: designationDevis, modeleDocument: modeleDocument, textesDuModele: textesDuModele,
    nomFichier: nomFichier, dessinerPdf: dessinerPdf
  };
});
