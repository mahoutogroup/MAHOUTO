/* =========================================================
   imprimerie-page.js — imprimerie.html : tarifs, papiers et calculateur de devis pour imprimeurs.

   - Accès : membres connectés seulement. Visiteur ou session ANONYME (claim is_anonymous, fournisseur « anonymous » : même
     règle que la page de création de carte) : message et bouton de connexion existant (login-sheet.js). AUCUNE requête vers les tables
     imprimerie_* tant que la personne n'est pas un membre.
   - Données : tables imprimerie_reglages, imprimerie_papiers, imprimerie_tarifs (RLS : chaque membre ne voit que ses lignes).
     Le navigateur n'envoie JAMAIS le propriétaire (user_id vaut auth.uid() par défaut), ni compteur_devis, created_at, updated_at.
   - Devis : table imprimerie_devis. Le navigateur n'envoie JAMAIS numero (attribué par la base), user_id, id, created_at ni updated_at. La liste ne lit
     JAMAIS les trois colonnes jsonb (entrees, tarifs_utilises, resultat_detail) : elles ne sont lues que pour UN devis ouvert. Un devis ouvert est
     affiché tel qu'enregistré (jamais recalculé tout seul). Le brouillon en cours reste en mémoire de la page (aucun stockage navigateur).
   - Calcul : côté navigateur, avec imprimerie-calc.js (aucun appel réseau pour calculer).
   - Confidentialité : aucun tarif en localStorage ni dans l'adresse, aucun journal console, aucun outil de mesure sur cette page.
   - Tout texte dynamique passe par textContent : aucun innerHTML.
   ========================================================= */
(function () {
  "use strict";

  var U = window.ImprimerieUtils, Calc = window.ImprimerieCalc, Pdf = window.ImprimerieDevisPdf, cfg = window.MAHOUTO_CONFIG;
  var $ = function (id) { return document.getElementById(id); };

  var COLONNES_PAPIER = "id, nom, type, grammage, largeur_mm, hauteur_mm, mode_prix, prix, actif";
  var COLONNES_TARIF = "code, config, actif";
  var COLONNES_REGLAGES = "surplus_defaut, arrondi_prix, mode_prix, valeur_prix_bp, prix_minimum_devis";
  var COLONNES_ENTETE = U.COLONNES_ENTETE.join(", ");           // nom, téléphone, adresse, mentions, validité et conditions du devis
  var COLONNES_REGLAGES_ENTETE = COLONNES_REGLAGES + ", " + COLONNES_ENTETE;
  var COLONNES_LISTE = "id, numero, titre, client_nom, statut, carnets, cout, prix_total, resultat, created_at, updated_at";
  var COLONNES_DEVIS = COLONNES_LISTE + ", version_calcul, entrees, tarifs_utilises, resultat_detail";

  var supabase = null;
  var donnees = { papiers: [], tarifs: [], reglages: null };
  var chargees = false, occupe = false, edition = null;
  var enteteDisponible = true;          // faux tant que imprimerie-entete.sql n'est pas exécuté (les colonnes n'existent pas)
  var calc = { couches: [], autres: [], valeurs: {} };
  function etatDevisVide() { return { lignes: [], plus: false, filtre: "", recherche: "", aJour: false, vue: null, ouvert: null, seq: 0 }; }
  var devis = etatDevisVide();          // liste, devis affiché, devis ouvert dans le calculateur (en mémoire seulement)
  var dernierCalcul = null;             // dernier calcul valide : { entrees, tarifs, resultat } (ce que le moteur a reçu et rendu)
  var avisPapiers = [];                 // papiers d'un devis rouvert qui n'existent plus
  var instantane = "", ongletCourant = "tarifs";

  /* ---------- Aides d'affichage ---------- */

  function el(tag, props, children) {
    var n = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === "text") n.textContent = props[k];
      else if (k === "class") n.className = props[k];
      else n.setAttribute(k, props[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function vider(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function montrer(id, oui) { var n = $(id); if (n) n.classList[oui ? "remove" : "add"]("hidden"); }
  function message(texte, erreur) {
    var s = $("msg-global");
    s.textContent = texte || "";
    s.classList[erreur ? "add" : "remove"]("error");
  }

  // Champ avec son libellé relié et sa zone d'erreur annoncée.
  function champ(id, libelle, options) {
    var o = options || {};
    var wrap = el("div", { class: "field" + (o.pleine ? " full" : "") });
    var entree;
    if (o.zone) {
      entree = el("textarea", { id: id, rows: "3", maxlength: String(o.max || 500), autocomplete: "off" });
    } else if (o.select) {
      entree = el("select", { id: id });
      o.select.forEach(function (opt) { entree.appendChild(el("option", { value: opt[0], text: opt[1] })); });
    } else if (o.case) {
      entree = el("input", { type: "checkbox", id: id });
      wrap.appendChild(el("label", { class: "check", for: id }, [entree, el("span", { text: libelle })]));
    } else {
      entree = el("input", { type: "text", id: id, inputmode: o.decimal ? "decimal" : "numeric", autocomplete: "off", maxlength: String(o.max || 40) });
      if (o.texte) { entree.setAttribute("inputmode", "text"); }
      if (o.placeholder) entree.setAttribute("placeholder", o.placeholder);
    }
    if (!o.case) { wrap.appendChild(el("label", { for: id, text: libelle })); wrap.appendChild(entree); }
    if (o.aide) wrap.appendChild(el("div", { class: "hint", id: "aide-" + id, text: o.aide }));
    wrap.appendChild(el("div", { class: "err", id: "err-" + id, role: "alert" }));
    if (o.valeur !== undefined) { if (o.case) entree.checked = o.valeur === true; else entree.value = o.valeur; }
    return { wrap: wrap, entree: entree };
  }
  function erreurChamp(id, texte) {
    var e = $("err-" + id), i = $(id);
    if (e) e.textContent = texte || "";
    if (i) { i.classList[texte ? "add" : "remove"]("invalid"); i.setAttribute("aria-invalid", texte ? "true" : "false"); }
  }
  function effacerErreurs(prefixe) {
    var zone = $(prefixe);
    if (!zone) return;
    Array.prototype.forEach.call(zone.querySelectorAll ? zone.querySelectorAll(".err") : [], function (e) { e.textContent = ""; });
  }
  function valeur(id) { var n = $(id); return n ? n.value : ""; }
  function coche(id) { var n = $(id); return !!(n && n.checked); }

  /* ---------- Accès ---------- */

  function estMembre(utilisateur) {
    return !!(utilisateur && utilisateur.id && utilisateur.is_anonymous !== true &&
      !(utilisateur.app_metadata && utilisateur.app_metadata.provider === "anonymous"));
  }
  function afficherAcces(texte, avecBouton) {
    montrer("app", false);
    montrer("bloc-acces", true);
    $("acces-message").textContent = texte;
    montrer("btn-connexion", !!avecBouton);
  }
  function ouvrirConnexion() {
    if (!window.MahoutoLogin || !supabase) { afficherAcces("La connexion n'est pas disponible pour le moment. Réessayez dans un instant.", false); return; }
    window.MahoutoLogin.open({
      doc: document, win: window, supabase: supabase, redirectPath: "imprimerie.html",
      title: "Se connecter pour utiliser la gestion de l'imprimerie",
      onSignedIn: function () { demarrer(); }
    });
  }

  /* ---------- Lecture et écriture ---------- */

  async function charger() {
    message("Chargement…", false);
    try {
      var r = await Promise.all([
        supabase.from("imprimerie_papiers").select(COLONNES_PAPIER).order("nom", { ascending: true }),
        supabase.from("imprimerie_tarifs").select(COLONNES_TARIF),
        supabase.from("imprimerie_reglages").select(COLONNES_REGLAGES_ENTETE).maybeSingle()
      ]);
      enteteDisponible = true;
      if (r[2].error && U.colonneAbsente(r[2].error)) {
        // Le SQL de l'en-tête n'est pas encore exécuté : on relit sans ces colonnes, la page reste utilisable.
        enteteDisponible = false;
        r[2] = await supabase.from("imprimerie_reglages").select(COLONNES_REGLAGES).maybeSingle();
      }
      var echec = r[0].error || r[1].error || r[2].error;
      if (echec) { message(U.traduireErreurBase(echec, "lecture"), true); return false; }
      donnees.papiers = Array.isArray(r[0].data) ? r[0].data : [];
      donnees.tarifs = Array.isArray(r[1].data) ? r[1].data : [];
      donnees.reglages = r[2].data || null;
      chargees = true;
      message("", false);
      return true;
    } catch (e) {
      message(U.traduireErreurBase(e, "lecture"), true);
      return false;
    }
  }

  /* ---------- Mes tarifs : papiers ---------- */

  var LIBELLES_TYPE = U.LIBELLES_TYPE_PAPIER;
  var LIBELLES_MODE_PAPIER = { feuille: "À la feuille", rame: "À la rame (500 feuilles)" };

  function rendrePapiers() {
    var zone = $("zone-papiers");
    vider(zone);
    zone.appendChild(el("h2", { text: "Mes papiers" }));
    zone.appendChild(el("p", { class: "hint", text: "Ajoutez chaque papier que vous achetez, avec son prix. Vous choisirez ensuite ces papiers dans le calculateur." }));
    if (!donnees.papiers.length) zone.appendChild(el("div", { class: "box info", text: "Vous n'avez pas encore de papier. Ajoutez-en un ci-dessous." }));
    donnees.papiers.forEach(function (p) {
      var ligne = el("div", { class: "item" + (p.actif === false ? " inactive" : "") }, [
        el("div", { class: "i-top" }, [
          el("span", { class: "i-label", text: p.nom }),
          el("span", { class: "i-amount", text: U.formatFcfa(p.prix) + " · " + (LIBELLES_MODE_PAPIER[p.mode_prix] || "") })
        ]),
        el("div", { class: "i-detail", text: (LIBELLES_TYPE[p.type] || "") + " · " + U.mmVersCm(p.largeur_mm) + " × " + U.mmVersCm(p.hauteur_mm) + " cm" + (p.grammage ? " · " + p.grammage + " g" : "") + (p.actif === false ? " · désactivé" : "") })
      ]);
      var actions = el("div", { class: "actions" });
      var modifier = el("button", { type: "button", class: "btn btn-ghost", text: "Modifier" });
      modifier.addEventListener("click", function () { edition = p.id; rendrePapiers(); var n = $("papier-nom"); if (n && n.focus) n.focus(); });
      var basculer = el("button", { type: "button", class: "btn btn-ghost", text: p.actif === false ? "Activer" : "Désactiver" });
      basculer.addEventListener("click", function () { basculerPapier(p); });
      var supprimer = el("button", { type: "button", class: "btn btn-danger", text: "Supprimer" });
      supprimer.addEventListener("click", function () { supprimerPapier(p); });
      [modifier, basculer, supprimer].forEach(function (b) { actions.appendChild(b); });
      ligne.appendChild(actions);
      zone.appendChild(ligne);
    });
    var courant = edition ? donnees.papiers.filter(function (p) { return p.id === edition; })[0] : null;
    var f = U.formulaireDepuisPapier(courant || null);
    zone.appendChild(el("h3", { text: courant ? "Modifier le papier" : "Ajouter un papier" }));
    var grille = el("div", { class: "grid" });
    var c1 = champ("papier-nom", "Nom du papier", { pleine: true, texte: true, max: 80, valeur: f.nom });
    var c2 = champ("papier-type", "Type", { select: U.TYPES_PAPIER.map(function (t) { return [t, LIBELLES_TYPE[t]]; }), valeur: f.type });
    var c3 = champ("papier-grammage", "Grammage en g/m² (facultatif)", { valeur: f.grammage });
    var c4 = champ("papier-largeur_cm", "Largeur de la feuille (cm)", { decimal: true, valeur: f.largeur_cm, aide: "Une décimale au plus, par exemple 14,8." });
    var c5 = champ("papier-hauteur_cm", "Hauteur de la feuille (cm)", { decimal: true, valeur: f.hauteur_cm });
    var c6 = champ("papier-mode_prix", "Prix", { select: U.MODES_PRIX_PAPIER.map(function (m) { return [m, LIBELLES_MODE_PAPIER[m]]; }), valeur: f.mode_prix });
    var c7 = champ("papier-prix", "Prix en francs (F)", { valeur: f.prix });
    [c1, c2, c3, c4, c5, c6, c7].forEach(function (c) { grille.appendChild(c.wrap); });
    c2.entree.value = f.type; c6.entree.value = f.mode_prix;
    zone.appendChild(grille);
    var barre = el("div", { class: "actions" });
    var enregistrer = el("button", { type: "button", class: "btn btn-gold", text: courant ? "Enregistrer les changements" : "Ajouter ce papier" });
    enregistrer.addEventListener("click", function () { enregistrerPapier(courant); });
    barre.appendChild(enregistrer);
    if (courant) { var annuler = el("button", { type: "button", class: "btn btn-ghost", text: "Annuler" }); annuler.addEventListener("click", function () { edition = null; rendrePapiers(); }); barre.appendChild(annuler); }
    zone.appendChild(barre);
  }

  function lirePapierFormulaire(actif) {
    return { nom: valeur("papier-nom"), type: valeur("papier-type"), grammage: valeur("papier-grammage"), largeur_cm: valeur("papier-largeur_cm"), hauteur_cm: valeur("papier-hauteur_cm"), mode_prix: valeur("papier-mode_prix"), prix: valeur("papier-prix"), actif: actif };
  }
  async function enregistrerPapier(courant) {
    if (occupe) return;
    var r = U.papierDepuisFormulaire(lirePapierFormulaire(courant ? courant.actif !== false : true));
    ["nom", "type", "grammage", "largeur_cm", "hauteur_cm", "prix"].forEach(function (k) { erreurChamp("papier-" + k, r.erreurs[k] || ""); });
    if (!r.ok) { message("Corrigez les champs signalés.", true); return; }
    occupe = true; message("Enregistrement…", false);
    try {
      var rep = courant
        ? await supabase.from("imprimerie_papiers").update(r.ligne).eq("id", courant.id).select(COLONNES_PAPIER).single()
        : await supabase.from("imprimerie_papiers").insert(r.ligne).select(COLONNES_PAPIER).single();
      if (rep.error) { message(U.traduireErreurBase(rep.error, "papier"), true); return; }
      if (courant) donnees.papiers = donnees.papiers.map(function (p) { return p.id === courant.id ? rep.data : p; });
      else donnees.papiers.push(rep.data);
      donnees.papiers.sort(function (a, b) { return a.nom < b.nom ? -1 : a.nom > b.nom ? 1 : 0; });
      edition = null; message(courant ? "Papier modifié." : "Papier ajouté.", false);
      rendrePapiers(); majCalculateur();
    } catch (e) { message(U.traduireErreurBase(e, "papier"), true); } finally { occupe = false; }
  }
  async function basculerPapier(p) {
    if (occupe) return;
    occupe = true;
    try {
      var rep = await supabase.from("imprimerie_papiers").update({ actif: p.actif === false }).eq("id", p.id).select(COLONNES_PAPIER).single();
      if (rep.error) { message(U.traduireErreurBase(rep.error, "papier"), true); return; }
      donnees.papiers = donnees.papiers.map(function (x) { return x.id === p.id ? rep.data : x; });
      message(rep.data.actif === false ? "Papier désactivé." : "Papier activé.", false);
      rendrePapiers(); majCalculateur();
    } catch (e) { message(U.traduireErreurBase(e, "papier"), true); } finally { occupe = false; }
  }
  async function supprimerPapier(p) {
    if (occupe) return;
    if (typeof window.confirm === "function" && !window.confirm("Supprimer le papier « " + p.nom + " » ?")) return;
    occupe = true;
    try {
      var rep = await supabase.from("imprimerie_papiers").delete().eq("id", p.id);
      if (rep.error) { message(U.traduireErreurBase(rep.error, "suppression"), true); return; }
      donnees.papiers = donnees.papiers.filter(function (x) { return x.id !== p.id; });
      if (edition === p.id) edition = null;
      message("Papier supprimé.", false);
      rendrePapiers(); majCalculateur();
    } catch (e) { message(U.traduireErreurBase(e, "suppression"), true); } finally { occupe = false; }
  }

  /* ---------- Mes tarifs : étapes ---------- */

  var ETAPES = [
    { code: "couverture", titre: "Feuille de couverture", aide: "Prix d'une grande feuille utilisée pour les couvertures. Dans le calculateur, vous indiquez combien de couvertures tiennent sur une feuille." },
    { code: "calque", titre: "Calque", aide: "Le calque (le film) est en général compté une seule fois pour tout le travail. Choisissez comment vous le facturez." },
    { code: "plaque", titre: "Plaque et insolation", aide: "Même principe que le calque : une seule plaque pour tout le travail, ou un prix par plaque, par couleur ou par exemplaire." },
    { code: "impression", titre: "Impression offset", aide: "Le plus souvent, un prix par tranche commencée de feuillets imprimés. Indiquez la taille de la tranche et son prix. Un feuillet est une feuille physique, quel que soit son format." },
    { code: "numerotation", titre: "Numérotation", aide: "Même principe que l'impression : un prix par tranche commencée de feuillets numérotés." },
    { code: "finition", titre: "Finition", aide: "Ajoutez des paliers « jusqu'à N carnets : prix ». Au-delà du dernier palier, aucun prix n'est proposé : vous saisirez le montant à chaque devis." },
    { code: "coupe", titre: "Coupe des grandes feuilles", aide: "Au choix : des paliers selon le nombre de feuilles, ou un prix par feuille avec un minimum." },
    { code: "saisie", titre: "Saisie et mise en page", aide: "Prix pour un modèle (un modèle de carnet, une couleur)." }
  ];
  var LIBELLES_MODE_PLAQUE = { global: "Un seul pour tout le travail", par_plaque: "Par plaque", par_couleur: "Par couleur", par_exemplaire: "Par exemplaire" };
  var LIBELLES_MODE_FEUILLETS = { tranche: "Par tranche commencée de feuillets", unitaire: "Par feuillet", forfait: "Forfait pour tout le travail" };

  function ligneTarif(code) { return donnees.tarifs.filter(function (t) { return t.code === code; })[0] || null; }

  function rendrePaliers(zone, code, lignes, uniteLimite) {
    var conteneur = el("div", { id: "paliers-" + code });
    var etat = lignes.length ? lignes.slice() : [{ jusqua: "", prix: "" }];
    function dessiner() {
      vider(conteneur);
      etat.forEach(function (p, i) {
        var a = champ("etape-" + code + "-jusqua-" + i, "Jusqu'à (" + uniteLimite + ")", { valeur: p.jusqua });
        var b = champ("etape-" + code + "-prix-" + i, "Prix (F)", { valeur: p.prix });
        a.entree.addEventListener("input", function () { etat[i].jusqua = a.entree.value; });
        b.entree.addEventListener("input", function () { etat[i].prix = b.entree.value; });
        var rm = el("button", { type: "button", class: "rm", "aria-label": "Retirer le palier " + (i + 1), text: "✕" });
        rm.addEventListener("click", function () { etat.splice(i, 1); if (!etat.length) etat.push({ jusqua: "", prix: "" }); dessiner(); });
        conteneur.appendChild(el("div", { class: "palier" }, [a.wrap, b.wrap, rm]));
      });
      var ajout = el("button", { type: "button", class: "btn btn-ghost", text: "+ Ajouter un palier" });
      ajout.addEventListener("click", function () { etat.push({ jusqua: "", prix: "" }); dessiner(); });
      conteneur.appendChild(ajout);
    }
    dessiner();
    zone.appendChild(conteneur);
    return function () { return etat.map(function (p) { return { jusqua: p.jusqua, prix: p.prix }; }); };
  }

  function rendreEtape(e) {
    var ligne = ligneTarif(e.code);
    var f = U.formulaireDepuisConfig(e.code, ligne ? ligne.config : null);
    var actif = ligne ? ligne.actif !== false : true;
    var etat = ligne ? (actif ? "Réglée" : "Désactivée") : "À régler";
    var details = el("details", { class: "etape", id: "etape-" + e.code }, [
      el("summary", {}, [el("span", { text: e.titre }), el("span", { class: "etat" + (ligne && actif ? " ok" : ""), text: etat })])
    ]);
    var corps = el("div", { class: "corps" });
    corps.appendChild(el("p", { class: "hint", text: e.aide }));
    var lirePaliersEtat = null;
    var grille = el("div", { class: "grid" });
    var id = function (k) { return "etape-" + e.code + "-" + k; };
    if (e.code === "couverture") {
      grille.appendChild(champ(id("mode"), "Prix", { select: U.MODES_PRIX_PAPIER.map(function (m) { return [m, LIBELLES_MODE_PAPIER[m]]; }), valeur: f.mode }).wrap);
      grille.appendChild(champ(id("prix"), "Prix en francs (F)", { valeur: f.prix }).wrap);
    } else if (e.code === "calque" || e.code === "plaque") {
      grille.appendChild(champ(id("mode"), "Façon de facturer", { pleine: true, select: U.MODES_PLAQUE.map(function (m) { return [m, LIBELLES_MODE_PLAQUE[m]]; }), valeur: f.mode }).wrap);
      grille.appendChild(champ(id("prix"), "Prix en francs (F)", { valeur: f.prix }).wrap);
    } else if (e.code === "impression" || e.code === "numerotation") {
      grille.appendChild(champ(id("mode"), "Façon de facturer", { pleine: true, select: U.MODES_FEUILLETS.map(function (m) { return [m, LIBELLES_MODE_FEUILLETS[m]]; }), valeur: f.mode }).wrap);
      grille.appendChild(champ(id("taille"), "Taille de la tranche (feuillets)", { valeur: f.taille, aide: "Utilisée seulement pour « par tranche »." }).wrap);
      grille.appendChild(champ(id("prix"), "Prix en francs (F)", { valeur: f.prix }).wrap);
    } else if (e.code === "saisie") {
      grille.appendChild(champ(id("prix"), "Prix par modèle en francs (F)", { pleine: true, valeur: f.prix }).wrap);
    } else if (e.code === "coupe") {
      grille.appendChild(champ(id("mode"), "Façon de facturer", { pleine: true, select: [["paliers", "Par paliers de feuilles"], ["proportionnel", "Par feuille, avec un minimum"]], valeur: f.mode }).wrap);
      grille.appendChild(champ(id("prix_par_feuille"), "Prix par feuille (F)", { valeur: f.prix_par_feuille, aide: "Utilisé seulement pour « par feuille »." }).wrap);
      grille.appendChild(champ(id("minimum"), "Minimum (F)", { valeur: f.minimum }).wrap);
      grille.appendChild(champ(id("compter_couverture"), "Compter la feuille de couverture dans le total", { case: true, pleine: true, valeur: f.compter_couverture !== "non" }).wrap);
    } else if (e.code === "finition") {
      grille.appendChild(champ(id("a_partir_de"), "À partir de combien de carnets (facultatif)", { pleine: true, valeur: f.a_partir_de, aide: "En dessous, le montant sera à saisir dans le calculateur." }).wrap);
    }
    corps.appendChild(grille);
    if (e.code === "finition") { corps.appendChild(el("h3", { text: "Paliers" })); lirePaliersEtat = rendrePaliers(corps, e.code, f.paliers, "carnets"); }
    if (e.code === "coupe") { corps.appendChild(el("h3", { text: "Paliers (mode « par paliers »)" })); lirePaliersEtat = rendrePaliers(corps, e.code, f.paliers, "feuilles"); }
    var caseActif = champ(id("actif"), "Utiliser cette étape dans le calculateur", { case: true, pleine: true, valeur: actif });
    corps.appendChild(caseActif.wrap);
    corps.appendChild(el("div", { class: "err", id: "err-" + id("global"), role: "alert" }));
    var barre = el("div", { class: "actions" });
    var save = el("button", { type: "button", class: "btn btn-gold", text: "Enregistrer cette étape" });
    save.addEventListener("click", function () { enregistrerEtape(e, lirePaliersEtat); });
    barre.appendChild(save);
    if (ligne) {
      var retirer = el("button", { type: "button", class: "btn btn-danger", text: "Retirer ce tarif" });
      retirer.addEventListener("click", function () { retirerEtape(e); });
      barre.appendChild(retirer);
    }
    corps.appendChild(barre);
    details.appendChild(corps);
    return details;
  }

  function rendreEtapes() {
    var zone = $("zone-etapes");
    vider(zone);
    zone.appendChild(el("h2", { text: "Mes étapes de fabrication" }));
    zone.appendChild(el("p", { class: "hint", text: "Réglez chaque étape avec vos propres prix. Une étape laissée vide ou désactivée n'est pas utilisée dans le calcul." }));
    ETAPES.forEach(function (e) { zone.appendChild(rendreEtape(e)); });
  }

  function lireChampsEtape(e, lirePaliersEtat) {
    var id = function (k) { return "etape-" + e.code + "-" + k; };
    var c = { mode: valeur(id("mode")), prix: valeur(id("prix")), taille: valeur(id("taille")), prix_par_feuille: valeur(id("prix_par_feuille")), minimum: valeur(id("minimum")), a_partir_de: valeur(id("a_partir_de")), compter_couverture: coche(id("compter_couverture")) ? "oui" : "non" };
    if (lirePaliersEtat) c.paliers = lirePaliersEtat();
    return c;
  }
  async function enregistrerEtape(e, lirePaliersEtat) {
    if (occupe) return;
    var id = function (k) { return "etape-" + e.code + "-" + k; };
    var r = U.configDepuisFormulaire(e.code, lireChampsEtape(e, lirePaliersEtat));
    ["mode", "prix", "taille", "prix_par_feuille", "minimum", "a_partir_de"].forEach(function (k) { erreurChamp(id(k), r.erreurs[k] || ""); });
    var general = r.erreurs.paliers || r.erreurs.code || "";
    erreurChamp(id("global"), general);
    if (!r.ok) { message("Corrigez les champs signalés dans « " + e.titre + " ».", true); return; }
    occupe = true; message("Enregistrement…", false);
    try {
      var rep = await supabase.from("imprimerie_tarifs").upsert({ code: e.code, config: r.config, actif: coche(id("actif")) }, { onConflict: "user_id,code" }).select(COLONNES_TARIF).single();
      if (rep.error) { message(U.traduireErreurBase(rep.error, "tarif"), true); return; }
      donnees.tarifs = donnees.tarifs.filter(function (t) { return t.code !== e.code; }).concat([rep.data]);
      message("« " + e.titre + " » enregistré.", false);
      rendreEtapes(); majCalculateur();
    } catch (err) { message(U.traduireErreurBase(err, "tarif"), true); } finally { occupe = false; }
  }
  async function retirerEtape(e) {
    if (occupe) return;
    if (typeof window.confirm === "function" && !window.confirm("Retirer le tarif « " + e.titre + " » ?")) return;
    occupe = true;
    try {
      var rep = await supabase.from("imprimerie_tarifs").delete().eq("code", e.code);
      if (rep.error) { message(U.traduireErreurBase(rep.error, "suppression"), true); return; }
      donnees.tarifs = donnees.tarifs.filter(function (t) { return t.code !== e.code; });
      message("Tarif retiré.", false);
      rendreEtapes(); majCalculateur();
    } catch (err) { message(U.traduireErreurBase(err, "suppression"), true); } finally { occupe = false; }
  }

  /* ---------- Mes tarifs : Mon imprimerie (en-tête des devis) ---------- */

  function rendreEntete() {
    var zone = $("zone-entete");
    vider(zone);
    zone.appendChild(el("h2", { text: "Mon imprimerie" }));
    zone.appendChild(el("p", { class: "hint", text: "Ces informations apparaîtront sur vos devis en PDF. Elles sont privées : personne d'autre ne peut les voir. Tous les champs sont facultatifs." }));
    if (!enteteDisponible) zone.appendChild(boite("warn", "Cette fonction n'est pas encore activée dans votre base."));
    var f = U.formulaireDepuisEntete(donnees.reglages);
    var grille = el("div", { class: "grid" });
    grille.appendChild(champ("entete-nom", "Nom de l'imprimerie", { pleine: true, texte: true, max: U.MAX_ENTREPRISE_NOM, valeur: f.nom }).wrap);
    grille.appendChild(champ("entete-telephone", "Téléphone", { pleine: true, texte: true, max: U.MAX_ENTREPRISE_TELEPHONE, valeur: f.telephone }).wrap);
    grille.appendChild(champ("entete-adresse", "Adresse", { pleine: true, texte: true, max: U.MAX_ENTREPRISE_ADRESSE, valeur: f.adresse }).wrap);
    grille.appendChild(champ("entete-mentions", "Mentions légales (RCCM, IFU…)", { pleine: true, zone: true, max: U.MAX_ENTREPRISE_MENTIONS, valeur: f.mentions }).wrap);
    grille.appendChild(champ("entete-validite", "Validité du devis (en jours)", { pleine: true, valeur: f.validite, aide: "De " + U.MIN_VALIDITE_JOURS + " à " + U.MAX_VALIDITE_JOURS + " jours." }).wrap);
    grille.appendChild(champ("entete-conditions", "Conditions (délai, acompte, paiement…)", { pleine: true, zone: true, max: U.MAX_DEVIS_CONDITIONS, valeur: f.conditions }).wrap);
    zone.appendChild(grille);
    zone.appendChild(el("div", { class: "err", id: "err-entete", role: "alert" }));
    var barre = el("div", { class: "actions" });
    var save = el("button", { type: "button", class: "btn btn-gold", id: "btn-enregistrer-entete", text: "Enregistrer" });
    save.addEventListener("click", enregistrerEntete);
    barre.appendChild(save);
    zone.appendChild(barre);
  }

  // N'envoie QUE les six colonnes de l'en-tête (jamais user_id, compteur_devis, created_at, updated_at) : les autres réglages restent tels quels.
  async function enregistrerEntete() {
    if (occupe) return;
    var r = U.enteteDepuisFormulaire({ nom: valeur("entete-nom"), telephone: valeur("entete-telephone"), adresse: valeur("entete-adresse"), mentions: valeur("entete-mentions"), validite: valeur("entete-validite"), conditions: valeur("entete-conditions") });
    erreurChamp("entete-validite", r.erreurs.validite || "");
    var general = $("err-entete"); if (general) general.textContent = "";
    if (!r.ok) { message("Corrigez le champ signalé.", true); return; }
    occupe = true; message("Enregistrement…", false);
    var bouton = $("btn-enregistrer-entete"); if (bouton) bouton.disabled = true;
    try {
      var rep = await supabase.from("imprimerie_reglages").upsert(r.ligne, { onConflict: "user_id" }).select(COLONNES_ENTETE).single();
      if (rep.error) { var m = U.traduireErreurBase(rep.error, "entete"); if (general) general.textContent = m; message(m, true); return; }
      donnees.reglages = Object.assign({}, donnees.reglages, rep.data);
      enteteDisponible = true;
      rendreEntete();
      message("Informations de l'imprimerie enregistrées.", false);
    } catch (e) { var m2 = U.traduireErreurBase(e, "entete"); if (general) general.textContent = m2; message(m2, true); } finally { occupe = false; var b2 = $("btn-enregistrer-entete"); if (b2) b2.disabled = false; }
  }

  /* ---------- Mes tarifs : réglages généraux ---------- */

  function rendreReglages() {
    var zone = $("zone-reglages");
    vider(zone);
    zone.appendChild(el("h2", { text: "Réglages généraux" }));
    var f = U.formulaireDepuisReglages(donnees.reglages);
    var grille = el("div", { class: "grid" });
    grille.appendChild(champ("reglage-surplus_defaut", "Surplus par exemplaire (feuilles en plus)", { valeur: f.surplus_defaut, aide: "Feuilles ajoutées pour le calage et les pertes. Vous pouvez le changer à chaque devis." }).wrap);
    grille.appendChild(champ("reglage-arrondi_prix", "Arrondi du prix par carnet", { select: U.ARRONDIS.map(function (a) { return [String(a), "Au multiple supérieur de " + a + " F"]; }), valeur: f.arrondi_prix }).wrap);
    grille.appendChild(champ("reglage-mode_prix", "Prix de vente suggéré", { select: [["", "Aucun (je saisis mon prix)"], ["marge", "Selon ma marge (% du prix de vente)"], ["majoration", "Selon ma majoration (% du coût)"]], valeur: f.mode_prix }).wrap);
    grille.appendChild(champ("reglage-valeur_prix", "Pourcentage (%)", { decimal: true, valeur: f.valeur_prix, aide: "La marge est calculée sur le prix de vente. La majoration est ajoutée au coût." }).wrap);
    grille.appendChild(champ("reglage-prix_minimum_devis", "Prix minimum d'un devis en francs (facultatif)", { pleine: true, valeur: f.prix_minimum_devis }).wrap);
    zone.appendChild(grille);
    $("reglage-arrondi_prix").value = f.arrondi_prix; $("reglage-mode_prix").value = f.mode_prix;
    var barre = el("div", { class: "actions" });
    var save = el("button", { type: "button", class: "btn btn-gold", text: "Enregistrer les réglages" });
    save.addEventListener("click", enregistrerReglages);
    barre.appendChild(save);
    zone.appendChild(barre);
  }
  async function enregistrerReglages() {
    if (occupe) return;
    var r = U.reglagesDepuisFormulaire({ surplus_defaut: valeur("reglage-surplus_defaut"), arrondi_prix: valeur("reglage-arrondi_prix"), mode_prix: valeur("reglage-mode_prix"), valeur_prix: valeur("reglage-valeur_prix"), prix_minimum_devis: valeur("reglage-prix_minimum_devis") });
    ["surplus_defaut", "arrondi_prix", "valeur_prix", "prix_minimum_devis"].forEach(function (k) { erreurChamp("reglage-" + k, r.erreurs[k] || ""); });
    if (!r.ok) { message("Corrigez les champs signalés.", true); return; }
    occupe = true; message("Enregistrement…", false);
    try {
      var rep = await supabase.from("imprimerie_reglages").upsert(r.ligne, { onConflict: "user_id" }).select(COLONNES_REGLAGES).single();
      if (rep.error) { message(U.traduireErreurBase(rep.error, "reglages"), true); return; }
      donnees.reglages = Object.assign({}, donnees.reglages, rep.data);   // garde l'en-tête déjà lu
      message("Réglages enregistrés.", false);
      majCalculateur();
    } catch (e) { message(U.traduireErreurBase(e, "reglages"), true); } finally { occupe = false; }
  }

  /* ---------- Calculateur ---------- */


  function papiersActifs() { return donnees.papiers.filter(function (p) { return p.actif !== false; }); }

  function optionsPapier() {
    return [["", "— Choisir un papier —"]].concat(papiersActifs().map(function (p) { return [p.nom, p.nom]; }));
  }

  function rendreFormulaireCalcul() {
    var zone = $("calc-form-zone");
    vider(zone);
    zone.appendChild(el("h2", { text: "Le devis" }));
    var v = calc.valeurs;
    var g1 = el("div", { class: "grid" });
    g1.appendChild(champ("carnets", "Nombre de carnets", { valeur: v.carnets || "" }).wrap);
    g1.appendChild(champ("jeux_par_carnet", "Feuillets par carnet", { valeur: v.jeux || "", aide: "Un feuillet = un détachable avec ses souches." }).wrap);
    g1.appendChild(champ("poses_manuel", "Poses par feuille", { valeur: v.poses || "", aide: "Combien de carnets (de pages) tiennent sur une grande feuille." }).wrap);
    g1.appendChild(champ("surplus", "Surplus par exemplaire (feuilles)", { valeur: v.surplus !== undefined ? v.surplus : (donnees.reglages && Number.isInteger(donnees.reglages.surplus_defaut) ? String(donnees.reglages.surplus_defaut) : "") }).wrap);
    g1.appendChild(champ("prix_vente_unitaire", "Prix de vente par carnet (F)", { pleine: true, valeur: v.prixVente || "", aide: "Laissez vide pour voir le prix suggéré par vos réglages." }).wrap);
    zone.appendChild(g1);

    zone.appendChild(el("h3", { text: "Exemplaires et papiers" }));
    zone.appendChild(el("div", { id: "zone-couches" }));
    zone.appendChild(el("div", { class: "err", id: "err-couches", role: "alert" }));
    var addCouche = el("button", { type: "button", class: "btn btn-ghost", id: "btn-ajout-couche", text: "+ Ajouter un exemplaire" });
    addCouche.addEventListener("click", function () {
      lireCouches();
      if (calc.couches.length >= U.MAX_EXEMPLAIRES) return;
      calc.couches.push({ nom: "", papier: "", modifie: false });
      calc.couches = U.appliquerNomsParDefaut(calc.couches);
      dessinerCouches(); recalculer();
    });
    zone.appendChild(addCouche);

    zone.appendChild(el("h3", { text: "Options" }));
    var g2 = el("div", { class: "grid" });
    g2.appendChild(champ("opt-couverture", "Feuille de couverture", { case: true, pleine: true, valeur: v.couvertureActif === true }).wrap);
    g2.appendChild(champ("couverture.poses", "Couvertures par grande feuille", { valeur: v.couverturePoses || "" }).wrap);
    g2.appendChild(champ("opt-coupe", "Coupe des grandes feuilles", { case: true, pleine: true, valeur: v.coupe === true }).wrap);
    g2.appendChild(champ("opt-numerotation", "Numérotation", { case: true, pleine: true, valeur: v.numerotation !== false }).wrap);
    g2.appendChild(champ("opt-saisie", "Saisie et mise en page", { case: true, pleine: true, valeur: v.saisie === true }).wrap);
    g2.appendChild(champ("nombre_de_modeles", "Nombre de modèles", { valeur: v.modeles || "" }).wrap);
    g2.appendChild(champ("zemidjan", "Zémidjan (déplacement) en francs", { pleine: true, valeur: v.zemidjan || "" }).wrap);
    zone.appendChild(g2);

    zone.appendChild(el("h3", { text: "Autres charges" }));
    zone.appendChild(el("p", { class: "hint", text: "Main-d'œuvre, électricité, loyer… : ce que vous voulez compter dans le coût." }));
    zone.appendChild(el("div", { id: "zone-autres" }));
    var addCharge = el("button", { type: "button", class: "btn btn-ghost", id: "btn-ajout-charge", text: "+ Ajouter une charge" });
    addCharge.addEventListener("click", function () { lireAutres(); calc.autres.push({ libelle: "", montant: "" }); dessinerAutres(); recalculer(); });
    zone.appendChild(addCharge);

    var det = el("details", { class: "etape", id: "avance" }, [el("summary", {}, [el("span", { text: "Montants à saisir et réglages avancés" })])]);
    var corps = el("div", { class: "corps" });
    corps.appendChild(el("p", { class: "hint", text: "À remplir seulement si votre tarif de finition ou de coupe ne couvre pas ce devis, ou si vous facturez par plaque ou par couleur." }));
    var g3 = el("div", { class: "grid" });
    g3.appendChild(champ("finition_manuel", "Finition : montant à saisir (F)", { valeur: v.finitionManuel || "" }).wrap);
    g3.appendChild(champ("coupe_manuel", "Coupe : montant à saisir (F)", { valeur: v.coupeManuel || "" }).wrap);
    g3.appendChild(champ("plaques", "Nombre de plaques", { valeur: v.plaques || "", aide: "Seulement si vous facturez « par plaque »." }).wrap);
    g3.appendChild(champ("couleurs", "Nombre de couleurs", { valeur: v.couleurs || "", aide: "Seulement si vous facturez « par couleur »." }).wrap);
    corps.appendChild(g3);
    det.appendChild(corps);
    zone.appendChild(det);

    dessinerCouches(); dessinerAutres();
    ["carnets", "jeux_par_carnet", "poses_manuel", "surplus", "couverture.poses", "nombre_de_modeles", "zemidjan", "finition_manuel", "coupe_manuel", "plaques", "couleurs", "prix_vente_unitaire"].forEach(function (id) {
      var n = $(id); if (n) n.addEventListener("input", recalculer);
    });
    ["opt-couverture", "opt-coupe", "opt-numerotation", "opt-saisie"].forEach(function (id) { var n = $(id); if (n) n.addEventListener("change", recalculer); });
  }

  function dessinerCouches() {
    var zone = $("zone-couches");
    if (!zone) return;
    vider(zone);
    if (!calc.couches.length) calc.couches.push({ nom: "", papier: "", modifie: false });
    calc.couches = U.appliquerNomsParDefaut(calc.couches);
    var ajout = $("btn-ajout-couche");
    if (ajout) ajout.disabled = calc.couches.length >= U.MAX_EXEMPLAIRES;
    calc.couches.forEach(function (c, i) {
      var nom = champ("couche-nom-" + i, "Nom de l'exemplaire", { texte: true, max: 80, valeur: c.nom });
      var pap = champ("couche-papier-" + i, "Papier", { select: optionsPapier(), valeur: c.papier });
      pap.entree.value = c.papier;
      nom.entree.addEventListener("input", recalculer); pap.entree.addEventListener("change", recalculer);
      var rm = el("button", { type: "button", class: "rm", "aria-label": "Retirer l'exemplaire " + (i + 1), text: "✕" });
      rm.addEventListener("click", function () { lireCouches(); calc.couches.splice(i, 1); calc.couches = U.appliquerNomsParDefaut(calc.couches); dessinerCouches(); recalculer(); });
      zone.appendChild(el("div", { class: "rang" }, [nom.wrap, pap.wrap, calc.couches.length > 1 ? rm : null]));
    });
  }
  function lireCouches() {
    // Un nom écrit à la main est conservé ; un nom vide ou égal au nom par défaut reste « par défaut ».
    var total = calc.couches.length;
    calc.couches = calc.couches.map(function (c, i) {
      var nom = $("couche-nom-" + i) ? valeur("couche-nom-" + i) : c.nom;
      var modifie = nom.trim() !== "" && nom.trim() !== U.nomExemplaireParDefaut(i, total);
      return { nom: nom, papier: $("couche-papier-" + i) ? valeur("couche-papier-" + i) : c.papier, modifie: modifie };
    });
  }
  function dessinerAutres() {
    var zone = $("zone-autres");
    if (!zone) return;
    vider(zone);
    calc.autres.forEach(function (c, i) {
      var lib = champ("autres_charges[" + i + "].libelle", "Libellé", { texte: true, max: 80, valeur: c.libelle });
      var mt = champ("autres_charges[" + i + "].montant", "Montant (F)", { valeur: c.montant });
      lib.entree.addEventListener("input", recalculer); mt.entree.addEventListener("input", recalculer);
      var rm = el("button", { type: "button", class: "rm", "aria-label": "Retirer la charge " + (i + 1), text: "✕" });
      rm.addEventListener("click", function () { lireAutres(); calc.autres.splice(i, 1); dessinerAutres(); recalculer(); });
      zone.appendChild(el("div", { class: "rang rang-charge" }, [lib.wrap, mt.wrap, rm]));
    });
  }
  function lireAutres() {
    calc.autres = calc.autres.map(function (c, i) { return { libelle: $("autres_charges[" + i + "].libelle") ? valeur("autres_charges[" + i + "].libelle") : c.libelle, montant: $("autres_charges[" + i + "].montant") ? valeur("autres_charges[" + i + "].montant") : c.montant }; });
  }

  function lireFormulaireCalcul() {
    lireCouches(); lireAutres();
    return {
      carnets: valeur("carnets"), jeux: valeur("jeux_par_carnet"), poses: valeur("poses_manuel"), surplus: valeur("surplus"),
      couches: calc.couches, couverture: { actif: coche("opt-couverture"), poses: valeur("couverture.poses") },
      coupe: coche("opt-coupe"), coupeManuel: valeur("coupe_manuel"), saisie: coche("opt-saisie"), modeles: valeur("nombre_de_modeles"),
      numerotation: coche("opt-numerotation"), zemidjan: valeur("zemidjan"), finitionManuel: valeur("finition_manuel"),
      prixVente: valeur("prix_vente_unitaire"), plaques: valeur("plaques"), couleurs: valeur("couleurs"), autres: calc.autres
    };
  }

  function nettoyerErreursCalcul() {
    var zone = $("calc-form-zone");
    if (!zone || !zone.querySelectorAll) return;
    Array.prototype.forEach.call(zone.querySelectorAll(".err"), function (e) { e.textContent = ""; });
    Array.prototype.forEach.call(zone.querySelectorAll(".invalid"), function (i) { i.classList.remove("invalid"); i.setAttribute("aria-invalid", "false"); });
  }

  function boite(classe, texte) { return el("div", { class: "box " + classe, text: texte }); }

  function afficherResultat(res, zone, couches) {
    vider(zone);
    zone.appendChild(el("h2", { text: "Résultat" }));
    (res.avertissements || []).forEach(function (a) { zone.appendChild(boite("warn", U.traduireAvertissement(a))); });
    var t = res.totaux;
    var kpis = el("div", { class: "kpis" });
    var kpi = function (libelle, valeurTexte, sous) { return el("div", { class: "kpi" }, [el("div", { class: "k-label", text: libelle }), el("div", { class: "k-value", text: valeurTexte }), sous ? el("div", { class: "k-sub", text: sous }) : null]); };
    kpis.appendChild(kpi("Coût de revient", U.formatFcfa(t.cout), U.formatFcfa(t.cout_par_carnet) + " par carnet"));
    if (t.prix_total !== null) {
      kpis.appendChild(kpi("Prix de vente", U.formatFcfa(t.prix_total), U.formatFcfa(t.prix_unitaire) + " par carnet · " + (t.source_prix === "suggere" ? "suggéré" : "saisi")));
      kpis.appendChild(kpi("Résultat (bénéfice)", U.formatFcfa(t.resultat_brut), U.formatFcfa(t.resultat_par_carnet) + " par carnet"));
      kpis.appendChild(kpi("Marge sur le prix de vente", U.formatPourcent(t.marge_ca_pct), t.minimum_applique ? "Prix minimum du devis appliqué" : ""));
    }
    zone.appendChild(kpis);
    if (t.source_prix === "saisi" && t.prix_suggere) zone.appendChild(boite("info", "Prix suggéré par vos réglages : " + U.formatFcfa(t.prix_suggere.prix_unitaire) + " par carnet (" + U.formatFcfa(t.prix_suggere.prix_total) + " au total)."));
    zone.appendChild(el("h3", { text: "Détail du coût" }));
    res.lignes.forEach(function (l) {
      zone.appendChild(el("div", { class: "item" }, [
        el("div", { class: "i-top" }, [el("span", { class: "i-label", text: U.libelleLigneCout(l, couches) }), el("span", { class: "i-amount", text: U.formatFcfa(l.montant) })]),
        l.detail ? el("div", { class: "i-detail", text: l.detail }) : null
      ]));
    });
    var q = res.details.quantites, ft = res.details.feuilles, po = res.details.poses;
    zone.appendChild(el("h3", { text: "Quantités" }));
    [
      "Pièces par exemplaire : " + U.formatNombre(q.pieces_par_couche) + " (" + U.formatNombre(q.carnets) + " carnets × " + U.formatNombre(q.jeux_par_carnet) + " feuillets)",
      "Feuillets physiques : " + U.formatNombre(q.feuillets_physiques) + " (" + q.exemplaires + " exemplaire(s))",
      "Poses par feuille : " + po.retenu,
      "Grandes feuilles achetées : " + U.formatNombre(ft.achetees_total) + (ft.couverture ? " + " + ft.couverture + " pour la couverture" : "")
    ].forEach(function (s) { zone.appendChild(el("div", { class: "hint", text: s })); });
  }

  function afficherErreursMoteur(res) {
    var zone = $("calc-resultat-zone");
    vider(zone);
    zone.appendChild(el("h2", { text: "Résultat" }));
    var generales = [];
    res.erreurs.forEach(function (e) {
      var t = U.traduireErreurMoteur(e);
      if (t.id && $("err-" + t.id)) erreurChamp(t.id, t.message);
      else generales.push(t.message);
    });
    zone.appendChild(boite("error", "Le calcul n'est pas possible pour le moment : corrigez les points signalés" + (generales.length ? "." : " dans le formulaire.")));
    generales.forEach(function (m) { zone.appendChild(boite("error", m)); });
  }

  function recalculer() {
    dernierCalcul = null;
    calculer();
    majEnregistrement(); majAvisCalc();
  }

  function calculer() {
    var zone = $("calc-resultat-zone");
    if (!zone) return;
    nettoyerErreursCalcul();
    var f = lireFormulaireCalcul();
    var conv = U.entreesDepuisFormulaire(f, donnees.reglages);
    Object.keys(conv.erreurs).forEach(function (id) { erreurChamp(id, conv.erreurs[id]); });
    vider(zone);
    zone.appendChild(el("h2", { text: "Résultat" }));
    if (!conv.ok) { zone.appendChild(boite("info", "Corrigez les champs signalés pour voir le résultat.")); return; }
    var tarifs = U.assemblerTarifs(donnees);
    if (U.tarifsVides(tarifs)) return;   // le message « réglez vos tarifs » est dans la zone du haut
    var manque = [];
    if (!conv.entrees.carnets) manque.push("le nombre de carnets");
    if (!conv.entrees.jeux_par_carnet) manque.push("les feuillets par carnet");
    if (!conv.entrees.poses_manuel) manque.push("les poses par feuille");
    if (!conv.entrees.couches.some(function (c) { return c.papier; })) manque.push("le papier d'au moins un exemplaire");
    if (manque.length) { zone.appendChild(boite("info", "Pour calculer, renseignez : " + manque.join(", ") + ".")); return; }
    var res;
    try { res = Calc.calculerDevis(conv.entrees, tarifs); } catch (e) { res = null; }
    if (!res) { zone.appendChild(boite("error", "Le calcul n'a pas pu être effectué. Vérifiez vos saisies puis réessayez.")); return; }
    if (!res.ok) { afficherErreursMoteur(res); return; }
    afficherResultat(res, zone, conv.entrees.couches);
    dernierCalcul = { entrees: conv.entrees, tarifs: tarifs, resultat: res };
  }

  function majCalculateur() {
    var zone = $("calc-vide-zone");
    if (!zone) return;
    vider(zone);
    var vide = U.tarifsVides(U.assemblerTarifs(donnees));
    montrer("calc-vide-zone", vide);
    if (vide) {
      zone.appendChild(el("h2", { text: "Réglez d'abord vos tarifs" }));
      zone.appendChild(el("p", { text: "Aucun tarif n'est encore réglé. Ajoutez vos papiers et vos étapes dans « Mes tarifs », puis revenez ici." }));
      var aller = el("button", { type: "button", class: "btn btn-gold", text: "Aller à « Mes tarifs »" });
      aller.addEventListener("click", function () { allerOnglet("tarifs"); });
      zone.appendChild(aller);
    }
    // Garde les saisies : on relit le formulaire avant de le redessiner.
    if ($("carnets")) {
      var f = lireFormulaireCalcul();
      calc.valeurs = { carnets: f.carnets, jeux: f.jeux, poses: f.poses, surplus: f.surplus, couverturePoses: f.couverture.poses, couvertureActif: f.couverture.actif, coupe: f.coupe, numerotation: f.numerotation, saisie: f.saisie, modeles: f.modeles, zemidjan: f.zemidjan, finitionManuel: f.finitionManuel, coupeManuel: f.coupeManuel, plaques: f.plaques, couleurs: f.couleurs, prixVente: f.prixVente };
      // un papier retiré ou désactivé ne reste pas sélectionné
      var noms = papiersActifs().map(function (p) { return p.nom; });
      calc.couches = calc.couches.map(function (c) { return { nom: c.nom, papier: noms.indexOf(c.papier) !== -1 ? c.papier : "", modifie: c.modifie === true }; });
    }
    rendreFormulaireCalcul();
    recalculer();
  }


  /* ---------- Devis : enregistrement depuis le calculateur ---------- */

  function signature() {
    if (!$("carnets")) return "";
    return JSON.stringify([lireFormulaireCalcul(), valeur("devis-titre"), valeur("devis-client"), valeur("devis-statut"), devis.ouvert ? devis.ouvert.id : null]);
  }
  function figerInstantane() { instantane = signature(); }
  function estSale() { return signature() !== instantane; }
  // Vrai si l'on peut continuer : rien à perdre, ou la personne accepte de continuer sans enregistrer.
  function confirmerPerte() {
    if (!estSale()) return true;
    return typeof window.confirm === "function" ? window.confirm("Vous avez des modifications non enregistrées. Continuer sans enregistrer ?") : true;
  }

  function rendreEnregistrement() {
    var zone = $("calc-enreg-zone");
    vider(zone);
    zone.appendChild(el("h2", { text: "Enregistrer ce devis" }));
    var grille = el("div", { class: "grid" });
    grille.appendChild(champ("devis-titre", "Titre du devis (facultatif)", { pleine: true, texte: true, max: U.MAX_TEXTE_DEVIS, placeholder: "Par exemple : Carnets facturiers" }).wrap);
    grille.appendChild(champ("devis-client", "Nom du client (facultatif)", { pleine: true, texte: true, max: U.MAX_TEXTE_DEVIS }).wrap);
    grille.appendChild(champ("devis-statut", "Statut", { pleine: true, select: U.STATUTS_DEVIS.map(function (st) { return [st, U.LIBELLES_STATUT[st]]; }), valeur: "brouillon" }).wrap);
    zone.appendChild(grille);
    zone.appendChild(el("div", { class: "hint", id: "devis-info", text: "" }));
    zone.appendChild(el("div", { class: "err", id: "err-devis", role: "alert" }));
    var barre = el("div", { class: "actions" });
    var b = el("button", { type: "button", class: "btn btn-gold", id: "btn-enregistrer-devis", text: "Enregistrer ce devis" });
    b.addEventListener("click", enregistrerDevis);
    barre.appendChild(b);
    zone.appendChild(barre);
  }

  function majEnregistrement() {
    var zone = $("calc-enreg-zone");
    if (!zone) return;
    montrer("calc-enreg-zone", !!dernierCalcul);
    var b = $("btn-enregistrer-devis"), info = $("devis-info");
    if (b) b.textContent = devis.ouvert ? "Enregistrer les modifications" : "Enregistrer ce devis";
    if (info) info.textContent = devis.ouvert ? "Vous modifiez le devis n° " + devis.ouvert.numero + " : son numéro ne change pas." : "Rien n'est enregistré tant que vous n'appuyez pas sur ce bouton.";
  }

  function majAvisCalc() {
    var zone = $("calc-avis-zone");
    if (!zone) return;
    vider(zone);
    if (devis.ouvert) {
      var nouveau = el("button", { type: "button", class: "btn btn-ghost", text: "Nouveau devis" });
      nouveau.addEventListener("click", nouveauDevis);
      zone.appendChild(el("div", { class: "box info" }, [el("div", { text: "Vous modifiez le devis n° " + devis.ouvert.numero + "." }), el("div", { class: "actions" }, [nouveau])]));
    }
    avisPapiers.forEach(function (a) {
      var c = calc.couches[a.index];
      if (c && c.papier === "") zone.appendChild(boite("warn", "Le papier « " + a.nom + " » n'existe plus : choisissez-en un autre."));
    });
  }

  function remplirChampsDevis(titre, client, statut) {
    var t = $("devis-titre"), c = $("devis-client"), s = $("devis-statut");
    if (t) t.value = titre || "";
    if (c) c.value = client || "";
    if (s) s.value = U.STATUTS_DEVIS.indexOf(statut) !== -1 ? statut : "brouillon";
    var e = $("err-devis"); if (e) e.textContent = "";
  }

  function nouveauDevis() {
    if (occupe || !confirmerPerte()) return;
    calc = { couches: [], autres: [], valeurs: {} };
    devis.ouvert = null; avisPapiers = [];
    remplirChampsDevis("", "", "brouillon");
    rendreFormulaireCalcul(); recalculer(); figerInstantane();
    message("", false);
  }

  async function enregistrerDevis() {
    if (occupe) return;
    var err = $("err-devis"); if (err) err.textContent = "";
    if (!dernierCalcul) { message("Le calcul n'est pas complet : corrigez le devis avant de l'enregistrer.", true); return; }
    var r = U.construireLigneDevis({ entrees: dernierCalcul.entrees, tarifs: dernierCalcul.tarifs, resultat: dernierCalcul.resultat, titre: valeur("devis-titre"), client: valeur("devis-client"), statut: valeur("devis-statut"), maintenant: new Date().toISOString() });
    if (!r.ok) { if (err) err.textContent = r.erreur; message(r.erreur, true); return; }
    occupe = true; message("Enregistrement…", false);
    var bouton = $("btn-enregistrer-devis"); if (bouton) bouton.disabled = true;
    try {
      var ouvert = devis.ouvert;
      var rep = ouvert
        ? await supabase.from("imprimerie_devis").update(r.ligne).eq("id", ouvert.id).select(COLONNES_LISTE).single()
        : await supabase.from("imprimerie_devis").insert(r.ligne).select(COLONNES_LISTE).single();
      if (rep.error || !rep.data || !rep.data.id) { var m = U.traduireErreurBase(rep.error || {}, "devis"); if (err) err.textContent = m; message(m, true); return; }
      devis.ouvert = { id: rep.data.id, numero: rep.data.numero };
      devis.aJour = false;
      remplirChampsDevis(r.ligne.titre, r.ligne.client_nom, r.ligne.statut);
      figerInstantane(); majEnregistrement(); majAvisCalc();
      message("Devis n° " + rep.data.numero + (ouvert ? " mis à jour." : " enregistré."), false);
    } catch (e) { var m2 = U.traduireErreurBase(e, "devis"); if (err) err.textContent = m2; message(m2, true); } finally { occupe = false; if (bouton) bouton.disabled = false; }
  }

  /* ---------- Devis : onglet « Mes devis » ---------- */

  function preparerOngletDevis() {
    var zone = $("devis-liste-zone");
    vider(zone);
    zone.appendChild(el("h2", { text: "Mes devis" }));
    var filtres = el("div", { class: "filtres" });
    var statuts = champ("devis-filtre", "Statut", { select: [["", "Tous"]].concat(U.STATUTS_DEVIS.map(function (st) { return [st, U.LIBELLES_STATUT[st]]; })), valeur: "" });
    statuts.entree.addEventListener("change", function () { devis.filtre = U.STATUTS_DEVIS.indexOf(statuts.entree.value) !== -1 ? statuts.entree.value : ""; chargerListeDevis(false); });
    var rech = champ("devis-recherche", "Rechercher (titre ou client)", { texte: true, max: U.MAX_TEXTE_DEVIS });
    var lancer = el("button", { type: "button", class: "btn btn-ghost", id: "btn-recherche-devis", text: "Rechercher" });
    function chercher() { devis.recherche = rech.entree.value; chargerListeDevis(false); }
    lancer.addEventListener("click", chercher);
    rech.entree.addEventListener("keydown", function (ev) { if (ev && ev.key === "Enter") chercher(); });
    filtres.appendChild(statuts.wrap);
    filtres.appendChild(el("div", { class: "rech" }, [rech.wrap, lancer]));
    zone.appendChild(filtres);
    zone.appendChild(el("div", { id: "devis-liste" }));
    zone.appendChild(el("div", { class: "actions", id: "devis-plus" }));
    montrer("devis-liste-zone", true); montrer("devis-vue-zone", false);
  }

  function ouvrirOngletDevis() {
    if (devis.vue) { montrer("devis-liste-zone", false); montrer("devis-vue-zone", true); return; }
    montrer("devis-liste-zone", true); montrer("devis-vue-zone", false);
    if (!devis.aJour) chargerListeDevis(false);
  }

  // garder = true : on ne touche pas au message affiché (par exemple « Devis n° 13 supprimé. »).
  async function chargerListeDevis(plus, garder) {
    var n = ++devis.seq;
    var debut = plus ? devis.lignes.length : 0;
    if (!garder) message("Chargement…", false);
    if (!plus) {
      // Aucune ancienne ligne ne reste affichée pendant la lecture (par exemple un devis qui vient d'être supprimé).
      var zoneListe = $("devis-liste");
      if (zoneListe) { vider(zoneListe); zoneListe.appendChild(el("p", { class: "hint", text: "Chargement de vos devis…" })); }
      var zonePlus = $("devis-plus"); if (zonePlus) vider(zonePlus);
    }
    try {
      // Liste LÉGÈRE : jamais entrees, tarifs_utilises ni resultat_detail. Une ligne de plus que la page, pour savoir s'il en reste.
      var q = supabase.from("imprimerie_devis").select(COLONNES_LISTE).order("created_at", { ascending: false }).order("numero", { ascending: false });
      if (devis.filtre) q = q.eq("statut", devis.filtre);
      var f = U.filtreRecherche(devis.recherche);
      if (f) q = q.or(f);
      var rep = await q.range(debut, debut + U.PAGE_DEVIS);
      if (n !== devis.seq) return;
      if (rep.error) { message(U.traduireErreurBase(rep.error, "lecture"), true); return; }
      var data = Array.isArray(rep.data) ? rep.data : [];
      devis.plus = data.length > U.PAGE_DEVIS;
      devis.lignes = (plus ? devis.lignes : []).concat(data.slice(0, U.PAGE_DEVIS));
      devis.aJour = true;
      if (!garder) message("", false);
      rendreListeDevis();
    } catch (e) { if (n === devis.seq) message(U.traduireErreurBase(e, "lecture"), true); }
  }

  function ligneDevis(d) {
    var item = el("div", { class: "devis-carte" });
    // Toute la zone (titre, client, prix) ouvre le devis ; le bouton « Ouvrir » fait la même chose, bien visible ; le menu du statut est à part.
    var bouton = el("button", { type: "button", class: "devis-ligne", "aria-label": "Ouvrir le devis n° " + d.numero }, [
      el("div", { class: "i-top" }, [
        el("span", { class: "i-label", text: "n° " + d.numero + " · " + (d.titre ? d.titre : "Sans titre") }),
        el("span", { class: "i-amount", text: d.prix_total === null || d.prix_total === undefined ? "Prix non fixé" : U.formatFcfa(d.prix_total) })
      ]),
      el("div", { class: "i-detail", text: (d.client_nom ? d.client_nom : "Sans client") + " · " + U.formatDateFr(d.created_at) }),
      el("div", { class: "i-detail", text: "Résultat : " + (d.resultat === null || d.resultat === undefined ? "—" : U.formatFcfa(d.resultat)) + " · " + U.formatNombre(d.carnets) + " carnet(s)" })
    ]);
    bouton.addEventListener("click", function () { ouvrirDevis(d.id); });
    item.appendChild(bouton);
    var ouvrir = el("button", { type: "button", class: "btn btn-gold devis-ouvrir", text: "Ouvrir", "aria-label": "Ouvrir le devis n° " + d.numero });
    ouvrir.addEventListener("click", function () { ouvrirDevis(d.id); });
    item.appendChild(ouvrir);
    var idSel = "devis-statut-" + d.id;
    var sel = el("select", { id: idSel });
    U.STATUTS_DEVIS.forEach(function (st) { sel.appendChild(el("option", { value: st, text: U.LIBELLES_STATUT[st] })); });
    sel.value = d.statut;
    sel.addEventListener("change", function () { changerStatut(d, sel); });
    item.appendChild(el("div", { class: "devis-statut" }, [el("label", { for: idSel, text: "Statut du devis" }), sel]));
    return item;
  }

  function rendreListeDevis() {
    var zone = $("devis-liste");
    if (!zone) return;
    vider(zone);
    if (!devis.lignes.length) {
      var filtre = devis.filtre || U.filtreRecherche(devis.recherche);
      zone.appendChild(boite("info", filtre ? "Aucun devis ne correspond à votre recherche." : "Aucun devis pour l'instant. Calculez un devis puis enregistrez-le."));
    }
    devis.lignes.forEach(function (d) { zone.appendChild(ligneDevis(d)); });
    var plus = $("devis-plus");
    vider(plus);
    if (devis.plus) {
      var b = el("button", { type: "button", class: "btn btn-ghost", id: "btn-plus-devis", text: "Afficher plus" });
      b.addEventListener("click", function () { chargerListeDevis(true); });
      plus.appendChild(b);
    }
  }

  // Changement rapide du statut : la requête ne contient QUE « statut ».
  async function changerStatut(d, sel) {
    var nouveau = sel.value;
    if (nouveau === d.statut) return;
    if (occupe || U.STATUTS_DEVIS.indexOf(nouveau) === -1) { sel.value = d.statut; return; }
    occupe = true;
    try {
      var rep = await supabase.from("imprimerie_devis").update({ statut: nouveau }).eq("id", d.id).select(COLONNES_LISTE).single();
      if (rep.error || !rep.data) { sel.value = d.statut; message(U.traduireErreurBase(rep.error || {}, "devis"), true); return; }
      d.statut = rep.data.statut;
      if (devis.ouvert && devis.ouvert.id === d.id) { var sale = estSale(); remplirChampsDevis(valeur("devis-titre"), valeur("devis-client"), d.statut); if (!sale) figerInstantane(); }
      message("Statut du devis n° " + d.numero + " : " + U.LIBELLES_STATUT[d.statut] + ".", false);
      if (devis.filtre) chargerListeDevis(false, true);
    } catch (e) { sel.value = d.statut; message(U.traduireErreurBase(e, "devis"), true); } finally { occupe = false; }
  }

  /* ---------- Devis : un devis ouvert, tel qu'enregistré ---------- */

  async function ouvrirDevis(id) {
    if (occupe) return;
    occupe = true; message("Chargement…", false);
    try {
      var rep = await supabase.from("imprimerie_devis").select(COLONNES_DEVIS).eq("id", id).single();
      if (rep.error || !rep.data) { message(U.traduireErreurBase(rep.error || {}, rep.error && rep.error.code === "PGRST116" ? "devis" : "lecture"), true); return; }
      devis.vue = rep.data;
      message("", false);
      rendreVue();
    } catch (e) { message(U.traduireErreurBase(e, "lecture"), true); } finally { occupe = false; }
  }

  function retourListe(garder) {
    devis.vue = null;
    montrer("devis-vue-zone", false); montrer("devis-liste-zone", true);
    if (!devis.aJour) chargerListeDevis(false, garder === true); else rendreListeDevis();
  }

  function rendreVue() {
    var d = devis.vue, zone = $("devis-vue-zone");
    vider(zone);
    montrer("devis-liste-zone", false); montrer("devis-vue-zone", true);
    var retour = el("button", { type: "button", class: "btn btn-ghost", id: "btn-retour-devis", text: "← Retour à mes devis" });
    retour.addEventListener("click", function () { retourListe(false); });
    zone.appendChild(retour);
    zone.appendChild(el("h2", { text: "Devis n° " + d.numero + (d.titre ? " · " + d.titre : "") }));
    var st = U.lireEntreesStockees(d.entrees);
    zone.appendChild(el("div", { class: "hint", text: "Client : " + (d.client_nom ? d.client_nom : "non indiqué") + " · Statut : " + (U.LIBELLES_STATUT[d.statut] || "") }));
    zone.appendChild(el("div", { class: "hint", id: "devis-calcule-le", text: "Calculé le " + U.formatDateFr(st.calcule_le || d.created_at) + " avec les tarifs de ce jour-là." }));
    if (st.papiers.length) zone.appendChild(el("div", { class: "hint", text: "Papiers : " + st.papiers.join(", ") + "." }));
    var res = d.resultat_detail;
    var zres = el("div", { id: "devis-vue-resultat", "aria-live": "polite" });
    if (U.resultatLisible(res)) afficherResultat(res, zres, st.moteur.couches);
    else {
      zres.appendChild(boite("warn", "Le détail de ce devis n'a pas pu être relu. Voici ses chiffres principaux."));
      zres.appendChild(el("div", { class: "hint", text: "Coût de revient : " + U.formatFcfa(d.cout) + " · Prix de vente : " + U.formatFcfa(d.prix_total) + " · Résultat : " + U.formatFcfa(d.resultat) }));
    }
    zone.appendChild(zres);
    var barre = el("div", { class: "actions" });
    [["Recalculer avec mes tarifs actuels", "btn btn-ghost", recalculerVue], ["Modifier", "btn btn-gold", modifierDevis], ["Dupliquer", "btn btn-ghost", dupliquerDevis], ["Supprimer", "btn btn-danger", supprimerDevis]].forEach(function (b) {
      var n = el("button", { type: "button", class: b[1], text: b[0] });
      n.addEventListener("click", b[2]);
      barre.appendChild(n);
    });
    zone.appendChild(barre);
    zone.appendChild(rendrePdf(d));
    zone.appendChild(el("div", { id: "devis-comparaison", "aria-live": "polite" }));
  }

  /* ---------- Devis : PDF pour le client (produit sur l'appareil, jamais envoyé à un serveur) ---------- */

  var jspdfPret = null;
  // jsPDF n'est chargé qu'au clic, depuis NOTRE fichier seulement (aucun CDN). Hors ligne : voir le message d'échec.
  function chargerJsPdf() {
    if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve();
    if (jspdfPret) return jspdfPret;
    jspdfPret = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.onload = function () { if (window.jspdf && window.jspdf.jsPDF) resolve(); else reject(new Error("jspdf")); };
      s.onerror = function () { reject(new Error("jspdf")); };
      s.src = "assets/jspdf.umd.min.js";
      (document.head || document.body).appendChild(s);
    }).catch(function (e) { jspdfPret = null; throw e; });
    return jspdfPret;
  }

  function peutPartagerPdf() {
    try {
      if (typeof navigator === "undefined" || !navigator || typeof navigator.share !== "function" || typeof navigator.canShare !== "function" || typeof File !== "function") return false;
      return navigator.canShare({ files: [new File(["%PDF"], "Devis.pdf", { type: "application/pdf" })] }) === true;
    } catch (e) { return false; }
  }

  function rendrePdf(d) {
    var zone = el("div", { id: "devis-pdf-zone" });
    if (!(typeof d.prix_total === "number" && d.prix_total > 0)) {
      zone.appendChild(boite("info", "Ce devis n'a pas de prix de vente : saisissez-en un dans le calculateur, puis enregistrez-le."));
      return zone;
    }
    var barre = el("div", { class: "actions" });
    var tel = el("button", { type: "button", class: "btn btn-gold", id: "btn-pdf-telecharger", text: "Télécharger le PDF" });
    tel.addEventListener("click", function () { produirePdf(d, false); });
    barre.appendChild(tel);
    if (peutPartagerPdf()) {
      var part = el("button", { type: "button", class: "btn btn-ghost", id: "btn-pdf-partager", text: "Partager" });
      part.addEventListener("click", function () { produirePdf(d, true); });
      barre.appendChild(part);
    }
    zone.appendChild(barre);
    zone.appendChild(el("div", { class: "hint", text: "Le PDF est préparé sur votre appareil : il n'est envoyé nulle part, sauf si vous le partagez vous-même. Il ne montre que le prix de vente." }));
    var nom = donnees.reglages && typeof donnees.reglages.entreprise_nom === "string" ? donnees.reglages.entreprise_nom.trim() : "";
    if (!nom) zone.appendChild(el("div", { class: "hint", id: "devis-pdf-aide", text: "Complétez « Mon imprimerie » dans « Mes tarifs » pour un devis plus professionnel." }));
    return zone;
  }

  async function produirePdf(d, partager) {
    if (occupe) return;
    occupe = true; message("Préparation du PDF…", false);
    try {
      try { await chargerJsPdf(); } catch (e) { message("Le PDF n'a pas pu être préparé. Vérifiez votre connexion puis réessayez.", true); return; }
      var modele = Pdf.modeleDocument(d, donnees.reglages, new Date());
      if (!modele) { message("Ce devis n'a pas de prix de vente : saisissez-en un dans le calculateur, puis enregistrez-le.", true); return; }
      var nom = Pdf.nomFichier(d.numero);
      var blob = new Blob([Pdf.dessinerPdf(window.jspdf.jsPDF, modele)], { type: "application/pdf" });
      if (partager) {
        try { await navigator.share({ files: [new File([blob], nom, { type: "application/pdf" })], title: "Devis n° " + d.numero }); message("", false); }
        catch (e) { message(e && e.name === "AbortError" ? "" : "Le partage n'a pas abouti. Vous pouvez télécharger le PDF puis l'envoyer vous-même.", !(e && e.name === "AbortError")); }
        return;
      }
      var lien = document.createElement("a");
      var adresse = URL.createObjectURL(blob);
      lien.href = adresse; lien.download = nom;
      (document.body || document.head).appendChild(lien);
      lien.click();
      if (lien.parentNode && lien.parentNode.removeChild) lien.parentNode.removeChild(lien);
      setTimeout(function () { URL.revokeObjectURL(adresse); }, 10000);
      message("PDF du devis n° " + d.numero + " prêt (" + nom + ").", false);
    } catch (e) { message("Le PDF n'a pas pu être préparé. Réessayez dans un instant.", true); } finally { occupe = false; }
  }

  // Recalcul À PART avec les tarifs d'aujourd'hui : on montre la différence, rien n'est écrasé ni envoyé.
  function recalculerVue() {
    var d = devis.vue, zone = $("devis-comparaison");
    if (!d || !zone) return;
    vider(zone);
    zone.appendChild(el("h3", { text: "Avec vos tarifs actuels" }));
    var st = U.lireEntreesStockees(d.entrees);
    var res;
    try { res = Calc.calculerDevis(U.entreesPourRecalcul(st.moteur, donnees.reglages), U.assemblerTarifs(donnees)); } catch (e) { res = null; }
    if (!res) { zone.appendChild(boite("error", "Le calcul n'a pas pu être effectué.")); return; }
    if (!res.ok) {
      zone.appendChild(boite("error", "Le recalcul n'est pas possible avec vos tarifs actuels. Vérifiez « Mes tarifs » (papiers, étapes) puis réessayez."));
      res.erreurs.forEach(function (e) { zone.appendChild(boite("error", U.traduireErreurMoteur(e).message)); });
      return;
    }
    U.comparerResultats(d.resultat_detail, res).forEach(function (c) {
      var fmt = c.cle === "marge_ca_pct" ? U.formatPourcent : U.formatFcfa;
      var ecart = c.cle === "marge_ca_pct" ? U.formatEcartPoints(c.ecart) : U.formatEcartFcfa(c.ecart);
      zone.appendChild(el("div", { class: "item" }, [
        el("div", { class: "i-top" }, [el("span", { class: "i-label", text: c.libelle }), el("span", { class: "i-amount", text: ecart })]),
        el("div", { class: "i-detail", text: "Enregistré : " + (c.avant === null ? "—" : fmt(c.avant)) + " · Maintenant : " + (c.apres === null ? "—" : fmt(c.apres)) })
      ]));
    });
    zone.appendChild(boite("info", "Rien n'est modifié : le devis reste tel qu'il a été enregistré."));
  }

  // Charge le devis dans le calculateur. Un papier supprimé ou désactivé depuis reste « à choisir » (message clair, jamais de plantage).
  function modifierDevis() {
    var d = devis.vue;
    if (!d || occupe || !confirmerPerte()) return;
    var f = U.entreesVersFormulaire(U.lireEntreesStockees(d.entrees).moteur, papiersActifs().map(function (p) { return p.nom; }));
    calc = { couches: f.couches, autres: f.autres, valeurs: f.valeurs };
    avisPapiers = f.papiersManquants;
    devis.ouvert = { id: d.id, numero: d.numero };
    devis.vue = null; devis.aJour = false;   // le devis va changer : au retour sur « Mes devis », la liste est relue
    montrer("devis-vue-zone", false); montrer("devis-liste-zone", true);
    remplirChampsDevis(d.titre, d.client_nom, d.statut);
    rendreFormulaireCalcul(); recalculer(); figerInstantane();
    message("", false);
    choisirOnglet("calc");
  }

  async function dupliquerDevis() {
    var d = devis.vue;
    if (!d || occupe) return;
    var r = U.ligneDuplication(d);
    if (!r.ok) { message(r.erreur, true); return; }
    occupe = true; message("Duplication…", false);
    try {
      var rep = await supabase.from("imprimerie_devis").insert(r.ligne).select(COLONNES_LISTE).single();
      if (rep.error || !rep.data) { message(U.traduireErreurBase(rep.error || {}, "devis"), true); return; }
      devis.aJour = false;
      message("Devis n° " + rep.data.numero + " créé : copie du devis n° " + d.numero + ".", false);
      retourListe(true);
    } catch (e) { message(U.traduireErreurBase(e, "devis"), true); } finally { occupe = false; }
  }

  async function supprimerDevis() {
    var d = devis.vue;
    if (!d || occupe) return;
    if (typeof window.confirm !== "function" || !window.confirm("Supprimer définitivement le devis n° " + d.numero + " ? Cette action est irréversible.")) return;
    occupe = true;
    try {
      var rep = await supabase.from("imprimerie_devis").delete().eq("id", d.id);
      if (rep.error) { message(U.traduireErreurBase(rep.error, "suppression"), true); return; }
      if (devis.ouvert && devis.ouvert.id === d.id) { devis.ouvert = null; majEnregistrement(); majAvisCalc(); }
      devis.aJour = false;
      message("Devis n° " + d.numero + " supprimé.", false);
      retourListe(true);
    } catch (e) { message(U.traduireErreurBase(e, "suppression"), true); } finally { occupe = false; }
  }

  /* ---------- Onglets ---------- */

  function choisirOnglet(nom) {
    ongletCourant = nom;
    ["tarifs", "calc", "devis"].forEach(function (n) {
      $("onglet-" + n).setAttribute("aria-selected", n === nom ? "true" : "false");
      montrer("panneau-" + n, n === nom);
    });
  }
  // Changement d'onglet demandé par la personne : on prévient si le devis en cours n'est pas enregistré.
  function allerOnglet(nom) {
    if (nom === ongletCourant) return;
    if (ongletCourant === "calc" && !confirmerPerte()) return;
    choisirOnglet(nom);
    if (nom === "devis") ouvrirOngletDevis();
  }

  /* ---------- Démarrage ---------- */

  async function demarrerMembre() {
    montrer("bloc-acces", false);
    montrer("app", true);
    if (!chargees) { var ok = await charger(); if (!ok) return; }
    rendreEntete(); rendrePapiers(); rendreEtapes(); rendreReglages();
    preparerOngletDevis(); rendreEnregistrement(); majCalculateur();
    figerInstantane();
    choisirOnglet("tarifs");
  }

  async function demarrer() {
    if (!supabase) { afficherAcces("Le service est indisponible pour le moment. Réessayez dans un instant.", false); return; }
    var utilisateur = null;
    try {
      var s = await supabase.auth.getSession();
      utilisateur = s && s.data && s.data.session ? s.data.session.user : null;
    } catch (e) { utilisateur = null; }
    if (!utilisateur) { afficherAcces("Connectez-vous pour utiliser la gestion de l'imprimerie.", true); return; }
    if (!estMembre(utilisateur)) { afficherAcces("Connectez-vous pour utiliser la gestion de l'imprimerie. Un accès sans compte ne suffit pas : utilisez votre adresse e-mail ou votre compte Google.", true); return; }
    await demarrerMembre();
  }

  function init() {
    try {
      if (window.supabase && typeof window.supabase.createClient === "function" && cfg) supabase = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    } catch (e) { supabase = null; }
    $("btn-connexion").addEventListener("click", ouvrirConnexion);
    $("onglet-tarifs").addEventListener("click", function () { allerOnglet("tarifs"); });
    $("onglet-calc").addEventListener("click", function () { allerOnglet("calc"); });
    $("onglet-devis").addEventListener("click", function () { allerOnglet("devis"); });
    if (typeof window.addEventListener === "function") {
      window.addEventListener("beforeunload", function (ev) { if (estSale() && ev) { ev.preventDefault(); ev.returnValue = ""; } });
    }
    if (supabase && supabase.auth && typeof supabase.auth.onAuthStateChange === "function") {
      supabase.auth.onAuthStateChange(function (evenement) {
        if (evenement === "SIGNED_OUT") {
          chargees = false; donnees = { papiers: [], tarifs: [], reglages: null };
          calc = { couches: [], autres: [], valeurs: {} }; devis = etatDevisVide(); dernierCalcul = null; avisPapiers = []; instantane = ""; ongletCourant = "tarifs";
          demarrer();
        }
      });
    }
    demarrer();
  }
  init();
})();
