/* =========================================================
   imprimerie-page.js — imprimerie.html : tarifs, papiers et calculateur de devis pour imprimeurs.

   - Accès : membres connectés seulement. Visiteur ou session ANONYME (claim is_anonymous, fournisseur « anonymous » : même
     règle que la page de création de carte) : message et bouton de connexion existant (login-sheet.js). AUCUNE requête vers les tables
     imprimerie_* tant que la personne n'est pas un membre.
   - Données : tables imprimerie_reglages, imprimerie_papiers, imprimerie_tarifs (RLS : chaque membre ne voit que ses lignes).
     Le navigateur n'envoie JAMAIS le propriétaire (user_id vaut auth.uid() par défaut), ni compteur_devis, created_at, updated_at.
   - Calcul : côté navigateur, avec imprimerie-calc.js (aucun appel réseau pour calculer).
   - Confidentialité : aucun tarif en localStorage ni dans l'adresse, aucun journal console, aucun outil de mesure sur cette page.
   - Tout texte dynamique passe par textContent : aucun innerHTML.
   ========================================================= */
(function () {
  "use strict";

  var U = window.ImprimerieUtils, Calc = window.ImprimerieCalc, cfg = window.MAHOUTO_CONFIG;
  var $ = function (id) { return document.getElementById(id); };

  var COLONNES_PAPIER = "id, nom, type, grammage, largeur_mm, hauteur_mm, mode_prix, prix, actif";
  var COLONNES_TARIF = "code, config, actif";
  var COLONNES_REGLAGES = "surplus_defaut, arrondi_prix, mode_prix, valeur_prix_bp, prix_minimum_devis";

  // Liste légère (sans les trois colonnes JSON) et détail complet d'un devis.
  var COLONNES_DEVIS_LISTE = "id, numero, titre, client_nom, statut, carnets, cout, prix_total, resultat, updated_at";
  var COLONNES_DEVIS_DETAIL = COLONNES_DEVIS_LISTE + ", entrees, tarifs_utilises, resultat_detail, version_calcul";
  var PAGE_DEVIS = 50;
  var MSG_PERTE = "Vous avez des modifications non enregistrées. Continuer sans les enregistrer ?";

  var supabase = null;
  var donnees = { papiers: [], tarifs: [], reglages: null };
  var chargees = false, occupe = false, edition = null;
  var calc = { couches: [], autres: [], valeurs: {} };
  var dernier = null;            // dernier calcul valide : { entrees, tarifs, res }
  var devisCourant = null;       // devis enregistré en cours de modification : { id, numero } ; null = nouveau devis
  var reference = "";            // instantané du formulaire au dernier enregistrement / chargement
  var liste = { lignes: [], plus: false, filtre: "", recherche: "", charge: false, occupe: false };
  var ouvert = null;             // devis affiché dans le détail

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
    if (o.select) {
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
        supabase.from("imprimerie_reglages").select(COLONNES_REGLAGES).maybeSingle()
      ]);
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
      donnees.reglages = rep.data;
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

  function afficherResultat(res, entrees) {
    var zone = $("calc-resultat-zone");
    vider(zone);
    zone.appendChild(el("h2", { text: "Résultat" }));
    dessinerResultat(zone, res);
  }

  // Affiche un résultat du moteur (calcul en direct ou résultat enregistré) dans la zone donnée.
  function dessinerResultat(zone, res) {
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
        el("div", { class: "i-top" }, [el("span", { class: "i-label", text: l.libelle }), el("span", { class: "i-amount", text: U.formatFcfa(l.montant) })]),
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
    var zone = $("calc-resultat-zone");
    if (!zone) return;
    dernier = null;
    try { recalculerInterne(zone); } finally { majEnreg(); }
  }

  function recalculerInterne(zone) {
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
    afficherResultat(res, conv.entrees);
    dernier = { entrees: conv.entrees, tarifs: tarifs, res: res };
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
      aller.addEventListener("click", function () { choisirOnglet("tarifs"); });
      zone.appendChild(aller);
    }
    var etaitModifie = modifie();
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
    if (!etaitModifie) poserReference();
  }

  /* ---------- Enregistrement d'un devis ---------- */

  function instantane() {
    return JSON.stringify([lireFormulaireCalcul(), valeur("devis-titre"), valeur("devis-client"), valeur("devis-statut")]);
  }
  function poserReference() { reference = $("carnets") ? instantane() : ""; }
  function modifie() { return !!$("carnets") && instantane() !== reference; }
  function confirmerPerte() {
    if (!modifie()) return true;
    return typeof window.confirm !== "function" || window.confirm(MSG_PERTE);
  }

  function rendreEnreg(titre, client, statut) {
    var zone = $("calc-enreg-zone");
    if (!zone) return;
    vider(zone);
    zone.appendChild(el("h2", { text: devisCourant ? "Devis n° " + devisCourant.numero : "Enregistrer ce devis" }));
    if (devisCourant) zone.appendChild(el("p", { class: "hint", text: "Vous modifiez un devis déjà enregistré." }));
    var g = el("div", { class: "grid" });
    g.appendChild(champ("devis-titre", "Titre du devis", { pleine: true, texte: true, max: 120, valeur: titre || "" }).wrap);
    g.appendChild(champ("devis-client", "Client", { pleine: true, texte: true, max: 120, valeur: client || "" }).wrap);
    g.appendChild(champ("devis-statut", "Statut", { pleine: true, select: U.STATUTS_DEVIS.map(function (s) { return [s, U.LIBELLES_STATUT[s]]; }), valeur: statut || "brouillon" }).wrap);
    zone.appendChild(g);
    $("devis-statut").value = statut || "brouillon";
    zone.appendChild(el("div", { class: "err", id: "err-enreg", role: "alert" }));
    zone.appendChild(el("p", { class: "hint", id: "enreg-aide" }));
    var barre = el("div", { class: "actions" });
    var b1 = el("button", { type: "button", class: "btn btn-gold", id: "btn-enreg", text: devisCourant ? "Enregistrer les modifications" : "Enregistrer le devis" });
    b1.addEventListener("click", function () { enregistrerDevis(false); });
    barre.appendChild(b1);
    if (devisCourant) {
      var b2 = el("button", { type: "button", class: "btn btn-ghost", id: "btn-enreg-nouveau", text: "Enregistrer comme nouveau devis" });
      b2.addEventListener("click", function () { enregistrerDevis(true); });
      var b3 = el("button", { type: "button", class: "btn btn-ghost", id: "btn-nouveau", text: "Nouveau devis" });
      b3.addEventListener("click", nouveauDevis);
      barre.appendChild(b2); barre.appendChild(b3);
    }
    zone.appendChild(barre);
    majEnreg();
  }
  function majEnreg() {
    var b = $("btn-enreg"), b2 = $("btn-enreg-nouveau"), aide = $("enreg-aide");
    if (b) b.disabled = !dernier || occupe;
    if (b2) b2.disabled = !dernier || occupe;
    if (aide) aide.textContent = dernier ? "" : "Le bouton s'active quand le résultat est affiché sans erreur.";
  }

  async function enregistrerDevis(commeNouveau) {
    if (occupe) return;
    var err = $("err-enreg");
    if (err) err.textContent = "";
    if (!dernier) { if (err) err.textContent = "Le calcul doit être valide avant l'enregistrement."; return; }
    var b = U.construireLigneDevis({ titre: valeur("devis-titre"), client: valeur("devis-client"), statut: valeur("devis-statut"), entrees: dernier.entrees, tarifs: dernier.tarifs, resultat: dernier.res });
    if (!b.ok) { if (err) err.textContent = b.erreurs.join(" "); return; }
    var modif = !!devisCourant && !commeNouveau;
    occupe = true; majEnreg();
    try {
      var table = supabase.from("imprimerie_devis");
      var rep = modif ? await table.update(b.ligne).eq("id", devisCourant.id).select(COLONNES_DEVIS_LISTE).single() : await table.insert(b.ligne).select(COLONNES_DEVIS_LISTE).single();
      if (rep.error || !rep.data) { message(U.traduireErreurBase(rep.error || {}, "devis"), true); return; }
      devisCourant = { id: rep.data.id, numero: rep.data.numero };
      rendreEnreg(valeur("devis-titre"), valeur("devis-client"), valeur("devis-statut"));
      poserReference();
      liste.charge = false;
      message("Devis n° " + rep.data.numero + " enregistré.", false);
    } catch (e) { message(U.traduireErreurBase(e, "devis"), true); } finally { occupe = false; majEnreg(); }
  }

  function nouveauDevis() {
    if (!confirmerPerte()) return;
    calc.valeurs = {}; calc.couches = []; calc.autres = [];
    devisCourant = null;
    rendreEnreg("", "", "brouillon");
    rendreFormulaireCalcul(); recalculer();
    poserReference();
    message("", false);
  }

  /* ---------- Mes devis : liste ---------- */

  function vueListe(oui) { montrer("devis-vue-liste", oui); montrer("devis-detail", !oui); }

  async function chargerListe(ajouter) {
    if (liste.occupe) return;
    liste.occupe = true;
    var debut = ajouter ? liste.lignes.length : 0;
    try {
      var q = supabase.from("imprimerie_devis").select(COLONNES_DEVIS_LISTE);
      if (liste.filtre) q = q.eq("statut", liste.filtre);
      var f = U.filtreRechercheDevis(liste.recherche);
      if (f) q = q.or(f);
      var rep = await q.order("numero", { ascending: false }).range(debut, debut + PAGE_DEVIS);
      if (rep.error) { message(U.traduireErreurBase(rep.error, "devis-lecture"), true); return; }
      var lignes = Array.isArray(rep.data) ? rep.data : [];
      liste.plus = lignes.length > PAGE_DEVIS;
      if (liste.plus) lignes = lignes.slice(0, PAGE_DEVIS);
      liste.lignes = ajouter ? liste.lignes.concat(lignes) : lignes;
      liste.charge = true;
      rendreListe();
    } catch (e) { message(U.traduireErreurBase(e, "devis-lecture"), true); } finally { liste.occupe = false; }
  }

  function rendreListe() {
    var zone = $("devis-liste");
    if (!zone) return;
    vider(zone);
    if (!liste.lignes.length) {
      var filtre = liste.filtre || U.filtreRechercheDevis(liste.recherche);
      zone.appendChild(el("p", { class: "hint", text: filtre ? "Aucun devis ne correspond à votre recherche." : "Aucun devis enregistré pour le moment. Calculez un devis dans le calculateur, puis enregistrez-le." }));
    }
    liste.lignes.forEach(function (d) {
      var statut = el("select", { "aria-label": "Statut du devis n° " + d.numero });
      U.STATUTS_DEVIS.forEach(function (s) { statut.appendChild(el("option", { value: s, text: U.LIBELLES_STATUT[s] })); });
      statut.value = d.statut;
      statut.addEventListener("change", function () { changerStatut(d, statut); });
      var ouvrir = el("button", { type: "button", class: "btn btn-ghost", text: "Ouvrir", "aria-label": "Ouvrir le devis n° " + d.numero });
      ouvrir.addEventListener("click", function () { ouvrirDevis(d.id); });
      var prix = d.prix_total === null || d.prix_total === undefined ? "Prix non fixé" : U.formatFcfa(d.prix_total);
      var infos = [d.client_nom, U.formatDateHeure(d.updated_at), U.formatNombre(d.carnets) + " carnets", "Coût " + U.formatFcfa(d.cout)].filter(function (x) { return x; }).join(" · ");
      zone.appendChild(el("div", { class: "item" }, [
        el("div", { class: "i-top" }, [el("span", { class: "i-label", text: "n° " + d.numero + " · " + (d.titre || "Sans titre") }), el("span", { class: "i-amount", text: prix })]),
        el("div", { class: "i-detail", text: infos }),
        el("div", { class: "actions" }, [statut, ouvrir])
      ]));
    });
    montrer("btn-plus", liste.plus);
  }

  async function changerStatut(d, select) {
    if (occupe) { select.value = d.statut; return; }
    occupe = true;
    try {
      var rep = await supabase.from("imprimerie_devis").update({ statut: select.value }).eq("id", d.id).select(COLONNES_DEVIS_LISTE).single();
      if (rep.error || !rep.data) { select.value = d.statut; message(U.traduireErreurBase(rep.error || {}, "devis"), true); return; }
      liste.lignes = liste.lignes.map(function (x) { return x.id === d.id ? rep.data : x; });
      if (liste.filtre && rep.data.statut !== liste.filtre) liste.lignes = liste.lignes.filter(function (x) { return x.id !== d.id; });
      message("Statut du devis n° " + d.numero + " : " + U.LIBELLES_STATUT[rep.data.statut] + ".", false);
      rendreListe();
    } catch (e) { select.value = d.statut; message(U.traduireErreurBase(e, "devis"), true); } finally { occupe = false; }
  }

  function lancerRecherche() {
    liste.filtre = valeur("devis-filtre");
    liste.recherche = valeur("devis-recherche");
    chargerListe(false);
  }

  /* ---------- Mes devis : détail d'un devis ---------- */

  async function ouvrirDevis(id) {
    if (occupe) return;
    occupe = true;
    try {
      var rep = await supabase.from("imprimerie_devis").select(COLONNES_DEVIS_DETAIL).eq("id", id).single();
      if (rep.error || !rep.data) { message(U.traduireErreurBase(rep.error || {}, "devis-lecture"), true); return; }
      ouvert = rep.data;
      message("", false);
      rendreDetail();
    } catch (e) { message(U.traduireErreurBase(e, "devis-lecture"), true); } finally { occupe = false; }
  }

  function rendreDetail(comparaison) {
    var zone = $("devis-detail");
    var d = ouvert;
    if (!zone || !d) return;
    vider(zone);
    vueListe(false);
    var retour = el("button", { type: "button", class: "btn btn-ghost", id: "btn-retour-liste", text: "← Retour à la liste" });
    retour.addEventListener("click", function () { ouvert = null; vueListe(true); if (!liste.charge) chargerListe(false); });
    zone.appendChild(retour);
    zone.appendChild(el("h2", { text: "Devis n° " + d.numero + (d.titre ? " · " + d.titre : "") }));
    var meta = [d.client_nom ? "Client : " + d.client_nom : "", "Statut : " + (U.LIBELLES_STATUT[d.statut] || d.statut)].filter(function (x) { return x; }).join(" · ");
    zone.appendChild(el("p", { class: "hint", text: meta }));
    var valide = U.resultatStockeValide(d.resultat_detail);
    if (valide) {
      var date = U.formatDateHeure(d.updated_at);
      zone.appendChild(boite("info", "Calculé le " + date + " avec les tarifs de ce jour-là. Vos tarifs actuels peuvent être différents."));
      var rz = el("div", { id: "devis-resultat" });
      zone.appendChild(rz);
      dessinerResultat(rz, d.resultat_detail);
    } else {
      zone.appendChild(boite("error", "Ce devis est incomplet : son résultat enregistré est illisible. Vous pouvez le supprimer."));
    }
    var barre = el("div", { class: "actions" });
    var ajout = function (id, classe, texte, fn) { var b = el("button", { type: "button", class: "btn " + classe, id: id, text: texte }); b.addEventListener("click", fn); barre.appendChild(b); };
    if (valide) {
      ajout("btn-recalculer", "btn-gold", "Recalculer avec mes tarifs actuels", recalculerOuvert);
      ajout("btn-modifier", "btn-ghost", "Modifier", modifierOuvert);
      ajout("btn-dupliquer", "btn-ghost", "Dupliquer", dupliquerOuvert);
    }
    ajout("btn-supprimer", "btn-danger", "Supprimer", supprimerOuvert);
    zone.appendChild(barre);
    zone.appendChild(el("div", { id: "devis-comparaison", "aria-live": "polite" }));
    if (comparaison) dessinerComparaison(comparaison);
  }

  // Recalcule avec les tarifs d'aujourd'hui : ne change RIEN dans la base, montre seulement les écarts.
  function recalculerOuvert() {
    var d = ouvert;
    if (!d) return;
    var entrees = JSON.parse(JSON.stringify(d.entrees || {}));
    var px = U.prixDepuisReglages(donnees.reglages);
    if (px) entrees.prix = px; else delete entrees.prix;
    var res = null;
    try { res = Calc.calculerDevis(entrees, U.assemblerTarifs(donnees)); } catch (e) { res = null; }
    var zone = $("devis-comparaison");
    if (!zone) return;
    vider(zone);
    if (!res) { zone.appendChild(boite("error", "Le calcul n'a pas pu être effectué.")); return; }
    if (!res.ok) {
      var msgs = (res.erreurs || []).map(function (e) { return U.traduireErreurMoteur(e).message; });
      zone.appendChild(boite("error", "Impossible de recalculer avec vos tarifs actuels : " + (msgs.join(" ") || "vérifiez « Mes tarifs ».")));
      return;
    }
    dessinerComparaison(res);
  }
  function dessinerComparaison(res) {
    var zone = $("devis-comparaison");
    if (!zone || !ouvert) return;
    vider(zone);
    zone.appendChild(el("h3", { text: "Avec vos tarifs actuels" }));
    U.comparerResultats(ouvert.resultat_detail, res).forEach(function (l) {
      var f = function (v) { return v === null ? "—" : (l.pourcent ? U.formatPourcent(v) : U.formatFcfa(v)); };
      var ecart = l.ecart === null ? "" : (l.ecart === 0 ? " (inchangé)" : " (" + (l.ecart > 0 ? "+" : "−") + (l.pourcent ? U.formatPourcent(Math.abs(l.ecart)) : U.formatFcfa(Math.abs(l.ecart))) + ")");
      zone.appendChild(el("div", { class: "item" }, [el("div", { class: "i-top" }, [el("span", { class: "i-label", text: l.libelle }), el("span", { class: "i-amount", text: f(l.avant) + " → " + f(l.apres) + ecart })])]));
    });
    zone.appendChild(el("p", { class: "hint", text: "Ce calcul n'est pas enregistré : le devis garde son résultat d'origine." }));
  }

  function modifierOuvert() {
    var d = ouvert;
    if (!d || !U.resultatStockeValide(d.resultat_detail)) return;
    if (!confirmerPerte()) return;
    var noms = papiersActifs().map(function (p) { return p.nom; });
    var r = U.formulaireDepuisEntrees(d.entrees, noms);
    var f = r.form;
    calc.valeurs = { carnets: f.carnets, jeux: f.jeux, poses: f.poses, surplus: f.surplus, couverturePoses: f.couverture.poses, couvertureActif: f.couverture.actif, coupe: f.coupe, numerotation: f.numerotation, saisie: f.saisie, modeles: f.modeles, zemidjan: f.zemidjan, finitionManuel: f.finitionManuel, coupeManuel: f.coupeManuel, plaques: f.plaques, couleurs: f.couleurs, prixVente: f.prixVente };
    calc.couches = f.couches; calc.autres = f.autres;
    devisCourant = { id: d.id, numero: d.numero };
    rendreEnreg(d.titre, d.client_nom, d.statut);
    rendreFormulaireCalcul(); recalculer();
    poserReference();
    choisirOnglet("calc");
    message(r.avertissements.length ? r.avertissements.join(" ") : "Devis n° " + d.numero + " chargé dans le calculateur.", false);
  }

  async function dupliquerOuvert() {
    var d = ouvert;
    if (!d || occupe) return;
    var b = U.ligneDepuisDevisStocke(d, { prefixe: "Copie de ", statut: "brouillon" });
    if (!b.ok) { message(b.erreurs.join(" "), true); return; }
    occupe = true;
    try {
      var rep = await supabase.from("imprimerie_devis").insert(b.ligne).select(COLONNES_DEVIS_LISTE).single();
      if (rep.error || !rep.data) { message(U.traduireErreurBase(rep.error || {}, "devis"), true); return; }
      ouvert = null; liste.charge = false;
      vueListe(true);
      message("Devis copié : n° " + rep.data.numero + " (brouillon).", false);
    } catch (e) { message(U.traduireErreurBase(e, "devis"), true); } finally { occupe = false; }
    if (!ouvert) chargerListe(false);
  }

  async function supprimerOuvert() {
    var d = ouvert;
    if (!d || occupe) return;
    if (typeof window.confirm === "function" && !window.confirm("Supprimer définitivement le devis n° " + d.numero + " ? Cette action est irréversible.")) return;
    occupe = true;
    try {
      var rep = await supabase.from("imprimerie_devis").delete().eq("id", d.id);
      if (rep.error) { message(U.traduireErreurBase(rep.error, "devis-suppression"), true); return; }
      if (devisCourant && devisCourant.id === d.id) { devisCourant = null; rendreEnreg(valeur("devis-titre"), valeur("devis-client"), valeur("devis-statut")); }
      ouvert = null; liste.charge = false;
      vueListe(true);
      message("Devis n° " + d.numero + " supprimé.", false);
    } catch (e) { message(U.traduireErreurBase(e, "devis-suppression"), true); } finally { occupe = false; }
    if (!ouvert) chargerListe(false);
  }

  /* ---------- Onglets ---------- */

  function choisirOnglet(nom) {
    ["tarifs", "calc", "devis"].forEach(function (n) {
      $("onglet-" + n).setAttribute("aria-selected", n === nom ? "true" : "false");
      montrer("panneau-" + n, n === nom);
    });
    if (nom === "devis" && !liste.charge && !liste.occupe) chargerListe(false);
  }

  /* ---------- Démarrage ---------- */

  async function demarrerMembre() {
    montrer("bloc-acces", false);
    montrer("app", true);
    if (!chargees) { var ok = await charger(); if (!ok) return; }
    rendrePapiers(); rendreEtapes(); rendreReglages(); rendreEnreg("", "", "brouillon"); majCalculateur();
    vueListe(true);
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
    $("onglet-tarifs").addEventListener("click", function () { choisirOnglet("tarifs"); });
    $("onglet-calc").addEventListener("click", function () { choisirOnglet("calc"); });
    $("onglet-devis").addEventListener("click", function () { choisirOnglet("devis"); });
    $("btn-recherche").addEventListener("click", lancerRecherche);
    $("devis-filtre").addEventListener("change", lancerRecherche);
    $("btn-plus").addEventListener("click", function () { chargerListe(true); });
    if (typeof window.addEventListener === "function") window.addEventListener("beforeunload", function (e) { if (modifie()) { e.preventDefault(); e.returnValue = ""; } });
    if (supabase && supabase.auth && typeof supabase.auth.onAuthStateChange === "function") {
      supabase.auth.onAuthStateChange(function (evenement) {
        if (evenement === "SIGNED_OUT") { chargees = false; donnees = { papiers: [], tarifs: [], reglages: null }; liste = { lignes: [], plus: false, filtre: "", recherche: "", charge: false, occupe: false }; ouvert = null; devisCourant = null; dernier = null; reference = ""; demarrer(); }
      });
    }
    demarrer();
  }
  init();
})();
