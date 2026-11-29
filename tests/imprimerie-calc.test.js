/* Moteur de calcul de l'imprimerie (imprimerie-calc.js) : imposition, tranche commencée, devis complet.
   TOUTES les valeurs ci-dessous sont FICTIVES (dépôt public). Aucun réseau, aucune base. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../imprimerie-calc");

const clone = (o) => JSON.parse(JSON.stringify(o));
const FEUILLE = { largeur: 650, hauteur: 1000, marge_gauche: 5, marge_droite: 5, pince: 10, queue: 5, ecart: 3 };   // zone utile 640 x 985 (fictif)

// Tarifs FICTIFS
const TARIFS = {
  papiers: { blanc: { mode: "feuille", prix: 42 }, rose: { mode: "feuille", prix: 45 } },
  couverture: { prix: 110 },
  calque: { mode: "global", prix: 128 },
  plaque: { mode: "global", prix: 450 },
  impression: { mode: "tranche", taille: 1000, prix: 900 },
  numerotation: { mode: "tranche", taille: 1000, prix: 800 },
  finition: { paliers: [{ jusqua: 10, prix: 1800 }, { jusqua: 20, prix: 4500 }] },
  coupe: { mode: "paliers", paliers: [{ jusqua: 500, prix: 400 }, { jusqua: 1000, prix: 900 }] },
  saisie: { prix: 400 }
};
const entrees = (o) => Object.assign({
  carnets: 5, jeux_par_carnet: 50, couches: [{ nom: "Original", papier: "blanc" }, { nom: "Duplicata", papier: "rose" }],
  poses_manuel: 18, surplus: 2, couverture: { active: true, poses: 20 }, coupe: false, saisie: false, zemidjan: 0, prix_vente_unitaire: 1400
}, o || {});
const devis = (o, t) => C.calculerDevis(entrees(o), t || clone(TARIFS));
const ligne = (r, code) => (r.lignes.find((l) => l.code === code) || {}).montant;

// ---------------------------------------------------------------- 1. tranche
test("tranche() : tranche COMMENCÉE (100/500/1000 → 1 ; 1001/1500/2000 → 2 ; 2001 → 3)", () => {
  const cfg = { taille: 1000, prix: 800 };
  [[100, 800], [500, 800], [1000, 800], [1001, 1600], [1500, 1600], [2000, 1600], [2001, 2400]].forEach(([q, m]) => {
    const r = C.tranche(q, cfg); assert.ok(r.ok, String(q)); assert.strictEqual(r.montant, m, "quantité " + q);
  });
  assert.strictEqual(C.tranche(2001, cfg).tranches, 3);
  [0, -1, 1.5, NaN, Infinity, "10", null].forEach((q) => { const r = C.tranche(q, cfg); assert.strictEqual(r.ok, false, String(q)); assert.ok(r.erreurs.length > 0); });
  assert.match(C.tranche(0, cfg).erreurs[0].message, /au moins 1/);
  [{ taille: 0, prix: 1 }, { taille: 1000, prix: -1 }, { taille: 1.5, prix: 1 }, null, {}].forEach((c) => assert.strictEqual(C.tranche(10, c).ok, false));
});

// ---------------------------------------------------------------- 2. imposition
test("imposer() : A5 → 18 (rotation), A6 → 36, A4 → 9 sur 650 x 1000 (pince 10, queue 5, côtés 5, écart 3)", () => {
  const a5 = C.imposer(FEUILLE, { largeur: 148, hauteur: 210 });
  assert.deepStrictEqual([a5.ok, a5.poses, a5.orientation, a5.sans_rotation, a5.avec_rotation], [true, 18, "tournee", 16, 18]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(a5.zone)), { largeur: 640, hauteur: 985 }); assert.deepStrictEqual(JSON.parse(JSON.stringify(a5.grille)), { colonnes: 3, lignes: 6 });
  const a6 = C.imposer(FEUILLE, { largeur: 105, hauteur: 148 }); assert.deepStrictEqual([a6.poses, a6.sans_rotation, a6.avec_rotation], [36, 30, 36]);
  const a4 = C.imposer(FEUILLE, { largeur: 210, hauteur: 297 }); assert.deepStrictEqual([a4.poses, a4.sans_rotation, a4.avec_rotation], [9, 9, 8]); assert.strictEqual(a4.orientation, "normale");
  const defaut = C.imposer(undefined, { largeur: 100, hauteur: 100 }); assert.ok(defaut.ok && defaut.poses === 60, "feuille par défaut 650 x 1000, sans marge ni écart : 6 x 10");
});
test("imposer() : interdire la rotation change le résultat quand il le faut ; pose trop grande = erreur claire", () => {
  assert.strictEqual(C.imposer(FEUILLE, { largeur: 148, hauteur: 210 }, { interdire_rotation: true }).poses, 16, "A5 sans rotation : 16 au lieu de 18");
  assert.strictEqual(C.imposer(FEUILLE, { largeur: 105, hauteur: 148 }, { interdire_rotation: true }).poses, 30);
  assert.strictEqual(C.imposer(FEUILLE, { largeur: 210, hauteur: 297 }, { interdire_rotation: true }).poses, 9, "A4 : même résultat");
  const trop = C.imposer(FEUILLE, { largeur: 700, hauteur: 1100 }); assert.strictEqual(trop.ok, false); assert.strictEqual(trop.poses, 0);
  assert.match(trop.erreurs[0].message, /plus grande que la zone utile/);
  const sansRot = C.imposer({ largeur: 650, hauteur: 1000 }, { largeur: 800, hauteur: 600 }, { interdire_rotation: true }); assert.strictEqual(sansRot.ok, false); assert.match(sansRot.erreurs[0].message, /autorisez la rotation/);
  assert.strictEqual(C.imposer({ largeur: 650, hauteur: 1000 }, { largeur: 800, hauteur: 600 }).ok, true, "tournée, elle tient (rotation autorisée)");
  assert.strictEqual(C.imposer({ largeur: 650, hauteur: 1000, marge_gauche: 400, marge_droite: 300 }, { largeur: 10, hauteur: 10 }).ok, false, "marges absurdes : aucune zone utile");
});

// ---------------------------------------------------------------- 3. cas F1, F2, prix suggéré
test("cas F1 (sans coupe) : valeurs exactes", () => {
  const r = devis();
  assert.strictEqual(r.ok, true, JSON.stringify(r.erreurs));
  assert.deepStrictEqual(r.lignes.map((l) => [l.code, l.montant]), [["papier_1", 672], ["papier_2", 720], ["couverture", 110], ["calque", 128], ["plaque", 450], ["impression", 900], ["numerotation", 800], ["finition", 1800]]);
  assert.strictEqual(ligne(r, "papier_1") + ligne(r, "papier_2"), 1392);
  assert.strictEqual(ligne(r, "calque") + ligne(r, "plaque"), 578);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.details.quantites)), { carnets: 5, jeux_par_carnet: 50, exemplaires: 2, pieces_par_couche: 250, feuillets_physiques: 500 });
  assert.strictEqual(r.details.feuilles.par_couche[0].nettes, 14); assert.strictEqual(r.details.feuilles.par_couche[0].achetees, 16);
  const t = r.totaux; assert.deepStrictEqual([t.cout, t.cout_par_carnet, t.chiffre_affaires, t.resultat_brut, t.resultat_par_carnet, t.marge_ca_pct], [5580, 1116, 7000, 1420, 284, 20.29]);
  assert.strictEqual(t.source_prix, "saisi");
});
test("cas F1 avec coupe : 33 grandes feuilles (32 + couverture), palier jusqu'à 500 = 400", () => {
  const r = devis({ coupe: true });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.details.feuilles.grandes_feuilles_coupe, 33); assert.strictEqual(ligne(r, "coupe"), 400);
  const t = r.totaux; assert.deepStrictEqual([t.cout, t.cout_par_carnet, t.resultat_brut, t.resultat_par_carnet, t.marge_ca_pct], [5980, 1196, 1020, 204, 14.57]);
});
test("cas F2 : 12 carnets, coupe activée", () => {
  const r = devis({ carnets: 12, coupe: true, prix_vente_unitaire: null });
  assert.strictEqual(r.ok, true, JSON.stringify(r.erreurs));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.details.quantites)), { carnets: 12, jeux_par_carnet: 50, exemplaires: 2, pieces_par_couche: 600, feuillets_physiques: 1200 });
  assert.deepStrictEqual([r.details.feuilles.par_couche[0].nettes, r.details.feuilles.par_couche[0].achetees, r.details.feuilles.achetees_total], [34, 36, 72]);
  assert.strictEqual(ligne(r, "papier_1") + ligne(r, "papier_2"), 3132);
  assert.deepStrictEqual(["couverture", "calque", "plaque", "impression", "numerotation", "finition", "coupe"].map((c) => ligne(r, c)), [110, 128, 450, 1800, 1600, 4500, 400]);
  assert.strictEqual(r.details.feuilles.grandes_feuilles_coupe, 73);
  assert.deepStrictEqual([r.totaux.cout, r.totaux.cout_par_carnet], [12120, 1010]);
  assert.strictEqual(r.totaux.prix_unitaire, null, "aucun prix saisi ni marge : pas de prix inventé"); assert.ok(r.avertissements.some((a) => /Aucun prix de vente/.test(a)));
});
test("prix suggéré (marge 20 % sur coût 5 580) : 1 395 → arrondi supérieur 1 400 par carnet, 7 000 au total", () => {
  const r = devis({ prix_vente_unitaire: null, prix: { mode: "marge", valeur: 20 } });
  const s = r.totaux.prix_suggere; assert.deepStrictEqual([s.prix_unitaire, s.prix_total, s.arrondi], [1400, 7000, 25]);
  assert.deepStrictEqual([r.totaux.prix_unitaire, r.totaux.prix_total, r.totaux.source_prix, r.totaux.resultat_brut, r.totaux.marge_ca_pct], [1400, 7000, "suggere", 1420, 20.29]);
  // majoration : 5 580 x 1,25 = 6 975 → 1 395 → 1 400 ; arrondis 50 et 100 ; prix saisi prioritaire ; minimum du devis
  assert.strictEqual(devis({ prix_vente_unitaire: null, prix: { mode: "majoration", valeur: 25 } }).totaux.prix_unitaire, 1400);
  assert.strictEqual(devis({ prix_vente_unitaire: null, prix: { mode: "marge", valeur: 20, arrondi: 50 } }).totaux.prix_unitaire, 1400);
  assert.strictEqual(devis({ prix_vente_unitaire: null, prix: { mode: "marge", valeur: 20, arrondi: 100 } }).totaux.prix_unitaire, 1400);
  assert.strictEqual(devis({ prix_vente_unitaire: null, prix: { mode: "marge", valeur: 10, arrondi: 100 } }).totaux.prix_unitaire, 1300, "6 200 / 5 = 1 240 → 1 300");
  const saisi = devis({ prix_vente_unitaire: 1500, prix: { mode: "marge", valeur: 20 } }); assert.deepStrictEqual([saisi.totaux.prix_unitaire, saisi.totaux.source_prix, saisi.totaux.prix_suggere.prix_unitaire], [1500, "saisi", 1400]);
  const mini = devis({ prix_vente_unitaire: null, prix: { mode: "marge", valeur: 20, minimum: 10000 } }); assert.deepStrictEqual([mini.totaux.prix_total, mini.totaux.minimum_applique, mini.totaux.prix_unitaire, mini.totaux.resultat_brut], [10000, true, 2000, 4420]);
  [{ mode: "marge", valeur: 100 }, { mode: "marge", valeur: -1 }, { mode: "autre", valeur: 5 }, { mode: "marge", valeur: 20, arrondi: 30 }, { mode: "marge", valeur: NaN }].forEach((p) => assert.strictEqual(devis({ prix: p }).ok, false, JSON.stringify(p)));
});

// ---------------------------------------------------------------- 4. finition
test("finition : 10 carnets = 1 800 ; 11 = 4 500 ; 20 = 4 500 ; 21 sans montant saisi = ERREUR ; 21 avec montant saisi = ce montant", () => {
  assert.strictEqual(ligne(devis({ carnets: 10 }), "finition"), 1800);
  assert.strictEqual(ligne(devis({ carnets: 11 }), "finition"), 4500);
  assert.strictEqual(ligne(devis({ carnets: 20 }), "finition"), 4500);
  const e = devis({ carnets: 21 }); assert.strictEqual(e.ok, false); assert.strictEqual(e.erreurs[0].champ, "finition_manuel"); assert.match(e.erreurs[0].message, /Au-delà de 20 carnets, aucun tarif de finition/);
  const m = devis({ carnets: 21, finition_manuel: 6000 }); assert.ok(m.ok); assert.strictEqual(ligne(m, "finition"), 6000); assert.strictEqual(m.details.finition.source, "saisi");
  assert.strictEqual(devis({ carnets: 10 }).details.finition.source, "palier");
  assert.strictEqual(ligne(devis({ carnets: 5, finition_manuel: 999 }), "finition"), 999, "un montant saisi l'emporte sur le palier");
});
test("finition en dessous du seuil configuré (« a_partir_de ») : montant saisi exigé, jamais deviné", () => {
  const t = clone(TARIFS); t.finition.a_partir_de = 5;
  assert.strictEqual(ligne(devis({ carnets: 5 }, t), "finition"), 1800);
  const e = devis({ carnets: 4 }, t); assert.strictEqual(e.ok, false); assert.match(e.erreurs[0].message, /en dessous de 5 carnets/);
  assert.strictEqual(ligne(devis({ carnets: 4, finition_manuel: 1000 }, t), "finition"), 1000);
  assert.strictEqual(ligne(devis({ carnets: 1 }), "finition"), 1800, "sans seuil configuré : premier palier");
});

// ---------------------------------------------------------------- 5. coupe
// 2 exemplaires, 5 carnets x 50 jeux, 18 poses : 14 feuilles nettes par exemplaire ; grandes feuilles = 2 x (14 + surplus) (+ couverture si active).
const coupe = (surplus, extra, t) => devis(Object.assign({ coupe: true, surplus: surplus, couverture: { active: false } }, extra || {}), t);
test("coupe, mode PALIERS : minimum et passage au palier suivant ; au-delà du dernier palier : erreur, ou montant saisi", () => {
  const g = (s) => coupe(s).details.feuilles.grandes_feuilles_coupe;
  assert.deepStrictEqual([g(236), g(237)], [500, 502]);
  assert.strictEqual(ligne(coupe(236), "coupe"), 400, "500 feuilles : encore le premier palier (minimum)");
  assert.strictEqual(ligne(coupe(237), "coupe"), 900, "502 feuilles : palier suivant");
  assert.strictEqual(ligne(coupe(486), "coupe"), 900, "1 000 feuilles : dernier palier");
  const e = coupe(487); assert.strictEqual(e.ok, false); assert.strictEqual(e.erreurs[0].champ, "coupe_manuel"); assert.match(e.erreurs[0].message, /Au-delà de 1000 grandes feuilles/);
  const m = coupe(487, { coupe_manuel: 1500 }); assert.ok(m.ok); assert.strictEqual(ligne(m, "coupe"), 1500);
  assert.strictEqual(ligne(devis({ coupe: false }), "coupe"), undefined, "option désactivée : aucune ligne");
  assert.strictEqual(devis({ coupe: true }, (() => { const t = clone(TARIFS); delete t.coupe; return t; })()).ok, false, "option activée sans tarif : erreur");
});
test("coupe, mode PROPORTIONNEL avec minimum : minimum respecté, puis prix par feuille", () => {
  const t = clone(TARIFS); t.coupe = { mode: "proportionnel", prix_par_feuille: 2, minimum: 400 };   // valeurs fictives
  const r1 = coupe(36, {}, t); assert.strictEqual(r1.details.feuilles.grandes_feuilles_coupe, 100); assert.strictEqual(ligne(r1, "coupe"), 400, "100 x 2 = 200 < minimum 400"); assert.strictEqual(r1.details.coupe.source, "minimum");
  const r2 = coupe(86, {}, t); assert.strictEqual(r2.details.feuilles.grandes_feuilles_coupe, 200); assert.strictEqual(ligne(r2, "coupe"), 400, "200 x 2 = 400 : égal au minimum"); assert.strictEqual(r2.details.coupe.source, "proportionnel");
  const r3 = coupe(186, {}, t); assert.strictEqual(r3.details.feuilles.grandes_feuilles_coupe, 400); assert.strictEqual(ligne(r3, "coupe"), 800, "400 x 2 = 800 > minimum");
  const r4 = coupe(1186, {}, t); assert.strictEqual(ligne(r4, "coupe"), 2400 * 2 - 0 === 4800 ? 4800 : -1, "pas de plafond : proportionnel");
  const sansMin = clone(TARIFS); sansMin.coupe = { mode: "proportionnel", prix_par_feuille: 2 }; assert.strictEqual(ligne(coupe(36, {}, sansMin), "coupe"), 200, "minimum absent = 0");
});
test("coupe : la couverture compte dans le total des grandes feuilles (configurable)", () => {
  const avec = devis({ coupe: true, surplus: 236, couverture: { active: true, poses: 20 } });
  assert.strictEqual(avec.details.feuilles.grandes_feuilles_coupe, 501); assert.strictEqual(ligne(avec, "coupe"), 900);
  const t = clone(TARIFS); t.coupe.compter_couverture = false;
  const sans = devis({ coupe: true, surplus: 236, couverture: { active: true, poses: 20 } }, t);
  assert.strictEqual(sans.details.feuilles.grandes_feuilles_coupe, 500); assert.strictEqual(ligne(sans, "coupe"), 400);
});

// ---------------------------------------------------------------- 6. feuillets physiques
test("feuillets physiques : jeux, exemplaires et feuillets ne se confondent jamais", () => {
  const q = (o) => devis(Object.assign({ prix_vente_unitaire: null }, o)).details.quantites;
  assert.deepStrictEqual(JSON.parse(JSON.stringify(q({ carnets: 1, jeux_par_carnet: 100 }))), { carnets: 1, jeux_par_carnet: 100, exemplaires: 2, pieces_par_couche: 100, feuillets_physiques: 200 });
  assert.strictEqual(q({ carnets: 1, jeux_par_carnet: 50 }).feuillets_physiques, 100);
  const trois = q({ carnets: 2, jeux_par_carnet: 50, couches: [{ nom: "Original", papier: "blanc" }, { nom: "Duplicata", papier: "rose" }, { nom: "Triplicata", papier: "blanc" }] });
  assert.deepStrictEqual([trois.exemplaires, trois.pieces_par_couche, trois.feuillets_physiques], [3, 100, 300]);
  // l'impression compte les feuillets physiques : 1 000 → 1 tranche, 1 001 → 2 tranches
  assert.strictEqual(ligne(devis({ carnets: 10, jeux_par_carnet: 50 }), "impression"), 900, "10 x 50 x 2 = 1 000");
  assert.strictEqual(ligne(devis({ carnets: 10, jeux_par_carnet: 50, couches: [{ nom: "A", papier: "blanc" }, { nom: "B", papier: "rose" }, { nom: "C", papier: "blanc" }] }), "impression"), 1800, "1 500 feuillets");
});

// ---------------------------------------------------------------- 7. poses manuelles / théoriques
test("poses : théorique et retenu affichés ; saisie manuelle prioritaire ; imposition seule ; aucune des deux = erreur", () => {
  const fmt = { format: { largeur: 148, hauteur: 210 }, feuille: FEUILLE };
  const manuel = devis(Object.assign({ poses_manuel: 16 }, fmt)); assert.deepStrictEqual([manuel.details.poses.theorique, manuel.details.poses.retenu, manuel.details.poses.source], [18, 16, "manuel"]);
  assert.strictEqual(manuel.details.feuilles.par_couche[0].nettes, 16, "250 pièces / 16 poses → 16 feuilles");
  const theorie = devis(Object.assign({ poses_manuel: null }, fmt)); assert.deepStrictEqual([theorie.details.poses.theorique, theorie.details.poses.retenu, theorie.details.poses.source], [18, 18, "imposition"]);
  assert.strictEqual(theorie.details.poses.imposition.orientation, "tournee");
  assert.strictEqual(devis({ poses_manuel: null }).ok, false, "ni format ni poses");
  const tropGrand = devis({ poses_manuel: null, format: { largeur: 900, hauteur: 1200 }, feuille: FEUILLE }); assert.strictEqual(tropGrand.ok, false); assert.match(tropGrand.erreurs[0].message, /plus grande/);
  const secours = devis({ poses_manuel: 4, format: { largeur: 900, hauteur: 1200 }, feuille: FEUILLE }); assert.strictEqual(secours.ok, true); assert.ok(secours.avertissements.some((a) => /Imposition théorique impossible/.test(a)));
  assert.strictEqual(devis({ interdire_rotation: true, poses_manuel: null, format: { largeur: 148, hauteur: 210 }, feuille: FEUILLE }).details.poses.retenu, 16);
});
test("consommation réelle : écart avec la théorie affiché, sans changer le coût", () => {
  const r = devis({ feuilles_reelles: 30 }); assert.deepStrictEqual(JSON.parse(JSON.stringify(r.details.consommation)), { theorique: 32, reelle: 30, ecart: -2, ecart_sur_nettes: 2 });
  assert.strictEqual(r.totaux.cout, 5580); assert.strictEqual(devis().details.consommation, null);
});

// ---------------------------------------------------------------- 8. charges non renseignées
test("avertissement « charges non renseignées » : présent sans autres charges, absent avec au moins une", () => {
  const MSG = "Main-d'œuvre, électricité et autres charges non renseignées : le coût de revient est incomplet.";
  assert.ok(devis().avertissements.includes(MSG)); assert.ok(devis({ autres_charges: [] }).avertissements.includes(MSG));
  const r = devis({ autres_charges: [{ libelle: "Électricité", montant: 300 }] });
  assert.ok(!r.avertissements.includes(MSG)); assert.strictEqual(ligne(r, "autre_1"), 300); assert.strictEqual(r.totaux.cout, 5880);
  assert.strictEqual(devis({ autres_charges: [{ libelle: "", montant: 5 }] }).ok, false); assert.strictEqual(devis({ autres_charges: [{ libelle: "X", montant: -5 }] }).ok, false);
  assert.strictEqual(devis({ zemidjan: 700 }).totaux.cout, 6280); assert.strictEqual(ligne(devis({ zemidjan: 700 }), "zemidjan"), 700); assert.strictEqual(devis().lignes.some((l) => l.code === "zemidjan"), false, "zémidjan 0 : pas de ligne");
});

// ---------------------------------------------------------------- modes de tarification
test("modes de tarification : papier à la rame (prix / 500, arrondi sur la ligne), impression unitaire ou forfait, numérotation facultative, plaques par couleur / exemplaire", () => {
  const t = clone(TARIFS); t.papiers.blanc = { mode: "rame", prix: 20000 }; t.papiers.rose = { mode: "rame", prix: 20250 };
  const r = devis({}, t); assert.deepStrictEqual([ligne(r, "papier_1"), ligne(r, "papier_2")], [640, 648], "16 x 20 000 / 500 = 640 ; 16 x 20 250 / 500 = 648");
  t.papiers.blanc.prix = 20015; assert.strictEqual(ligne(devis({}, t), "papier_1"), 640, "640,48 → 640");
  t.papiers.blanc.prix = 20016; assert.strictEqual(ligne(devis({}, t), "papier_1"), 641, "640,512 → 641");
  const u = clone(TARIFS); u.impression = { mode: "unitaire", prix: 3 }; assert.strictEqual(ligne(devis({}, u), "impression"), 1500, "500 feuillets physiques x 3");
  u.impression = { mode: "forfait", prix: 1234 }; assert.strictEqual(ligne(devis({}, u), "impression"), 1234);
  u.numerotation = { mode: "unitaire", prix: 2 }; assert.strictEqual(ligne(devis({}, u), "numerotation"), 1000);
  assert.strictEqual(ligne(devis({ numerotation: false }), "numerotation"), undefined, "numérotation facultative"); assert.strictEqual(devis({ numerotation: false }).totaux.cout, 4780);
  const p = clone(TARIFS); p.plaque = { mode: "par_exemplaire", prix: 450 }; assert.strictEqual(ligne(devis({}, p), "plaque"), 900, "2 exemplaires");
  p.plaque = { mode: "par_couleur", prix: 450 }; assert.strictEqual(ligne(devis({ couleurs: 3 }, p), "plaque"), 1350); p.plaque = { mode: "par_plaque", prix: 450 }; assert.strictEqual(ligne(devis({ plaques: 4 }, p), "plaque"), 1800);
  assert.strictEqual(ligne(devis({}, p), "plaque"), 450, "plaques absent = 1");
  p.calque = { mode: "par_exemplaire", prix: 128 }; assert.strictEqual(ligne(devis({}, p), "calque"), 256, "calque et plaque : deux lignes séparées");
  p.calque = { mode: "inconnu", prix: 1 }; assert.strictEqual(devis({}, p).ok, false);
});
test("saisie et mise en page (option) : coût par modèle ; désactivée = 0 ; impression refusée sans tarif", () => {
  const r = devis({ saisie: true, nombre_de_modeles: 2 }); assert.strictEqual(ligne(r, "saisie"), 800); assert.strictEqual(r.totaux.cout, 6380);
  assert.strictEqual(devis({ saisie: false, nombre_de_modeles: 9 }).totaux.cout, 5580);
  assert.strictEqual(devis({ saisie: true }).ok, false, "nombre de modèles obligatoire"); assert.strictEqual(devis({ saisie: true, nombre_de_modeles: 0 }).ok, false);
  const t = clone(TARIFS); delete t.impression; assert.strictEqual(devis({}, t).ok, false);
});
test("couverture : ⌈carnets / couvertures par feuille⌉ feuilles ; option désactivée = aucune ligne", () => {
  assert.strictEqual(devis({ couverture: { active: true, poses: 2 } }).details.feuilles.couverture, 3); assert.strictEqual(ligne(devis({ couverture: { active: true, poses: 2 } }), "couverture"), 330);
  assert.strictEqual(devis({ couverture: { active: false, poses: 2 } }).details.feuilles.couverture, 0); assert.strictEqual(ligne(devis({ couverture: { active: false } }), "couverture"), undefined);
  assert.strictEqual(devis({ couverture: { active: true } }).ok, false, "couvertures par feuille obligatoires");
});

// ---------------------------------------------------------------- 9. validation : jamais d'exception
test("validation : NaN, Infinity, négatifs, décimaux, textes et valeurs énormes → ok = false, jamais d'exception", () => {
  const MAUVAIS = [NaN, Infinity, -Infinity, -1, 0.5, 1.5, "5", "", {}, [], true, 1e9 * 1e9, Number.MAX_SAFE_INTEGER, 1e308];
  ["carnets", "jeux_par_carnet", "surplus", "poses_manuel", "zemidjan", "finition_manuel", "coupe_manuel", "feuilles_reelles", "prix_vente_unitaire"].forEach((champ) => {
    MAUVAIS.forEach((v) => {
      let r; assert.doesNotThrow(() => { r = devis({ [champ]: v }); }, champ + "=" + String(v));
      assert.strictEqual(r.ok, false, champ + " = " + String(v));
      assert.ok(Array.isArray(r.erreurs) && Array.isArray(r.avertissements) && Array.isArray(r.lignes) && r.erreurs.length > 0);
    });
  });
  [undefined, null, 5, "x", [], true].forEach((v) => {
    assert.doesNotThrow(() => C.calculerDevis(v, clone(TARIFS))); assert.strictEqual(C.calculerDevis(v, clone(TARIFS)).ok, false);
    assert.doesNotThrow(() => C.calculerDevis(entrees(), v)); assert.strictEqual(C.calculerDevis(entrees(), v).ok, false);
    assert.doesNotThrow(() => C.imposer(v, v, v)); assert.strictEqual(C.imposer(v, v, v).ok, false);
    assert.doesNotThrow(() => C.tranche(v, v));
  });
  assert.strictEqual(C.calculerDevis().ok, false);
  assert.strictEqual(devis({ carnets: 100001 }).ok, false, "plafond de carnets"); assert.strictEqual(devis({ carnets: 100000, jeux_par_carnet: 10000 }).ok, false, "plafond de feuillets");
  assert.strictEqual(devis({ couches: [] }).ok, false); assert.strictEqual(devis({ couches: [{ nom: "X", papier: "inexistant" }] }).ok, false); assert.strictEqual(devis({ couches: "x" }).ok, false);
  assert.strictEqual(devis({ couches: Array.from({ length: 11 }, () => ({ nom: "X", papier: "blanc" })) }).ok, false, "au plus 10 exemplaires");
  const t = clone(TARIFS); t.papiers.blanc.prix = -3; assert.strictEqual(devis({}, t).ok, false); t.papiers.blanc.prix = 1e9 + 1; assert.strictEqual(devis({}, t).ok, false);
  t.papiers.blanc = { prix: 1e9 }; assert.strictEqual(devis({ surplus: 100000 }, t).ok, false, "montant de ligne trop élevé");
  assert.strictEqual(devis({}, { papiers: {} }).ok, false);
  const e = devis({ carnets: -5 }); assert.ok(e.erreurs.every((x) => typeof x.champ === "string" && /[a-zé]/i.test(x.message)), "erreurs lisibles");
  assert.ok(devis({ carnets: NaN }).erreurs.every((x) => !/\b(tu|ton|ta|tes)\b/i.test(x.message)), "vouvoiement");
  assert.strictEqual(devis({ surplus: null }).ok, true, "surplus absent = 0"); assert.strictEqual(devis({ zemidjan: null }).ok, true);
});
test("validation : fuzz de 500 entrées aléatoires (aucune exception, résultat toujours bien formé)", () => {
  let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const valeurs = [NaN, Infinity, -1, 0, 1, 2, 5, 18, 50, 1.5, "7", null, undefined, {}, [], 1e9, -1e9, 100, 1000, 100001];
  const pick = () => valeurs[Math.floor(rnd() * valeurs.length)];
  for (let i = 0; i < 500; i++) {
    const e = entrees({ carnets: pick(), jeux_par_carnet: pick(), poses_manuel: pick(), surplus: pick(), zemidjan: pick(), finition_manuel: pick(), prix_vente_unitaire: pick(), coupe: rnd() > 0.5 });
    const t = clone(TARIFS); if (rnd() > 0.5) t.impression.prix = pick(); if (rnd() > 0.7) t.finition.paliers = pick();
    let r; assert.doesNotThrow(() => { r = C.calculerDevis(e, t); });
    assert.strictEqual(typeof r.ok, "boolean"); assert.ok(r.ok ? r.totaux && Number.isInteger(r.totaux.cout) : r.erreurs.length > 0 && r.totaux === null);
  }
});

// ---------------------------------------------------------------- 10. propriétés
test("propriétés : poses ≥ 1, feuilles x poses ≥ pièces, résultat = CA − coût, coût = somme des lignes, montants entiers", () => {
  let seed = 987; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return 1 + Math.floor((seed / 2147483648) * n); };
  for (let i = 0; i < 300; i++) {
    const e = entrees({ carnets: rnd(300), jeux_par_carnet: rnd(200), poses_manuel: rnd(60), surplus: rnd(5) - 1, prix_vente_unitaire: rnd(5000), coupe: false, couverture: { active: true, poses: rnd(30) }, finition_manuel: rnd(9000), autres_charges: [{ libelle: "Test", montant: rnd(1000) }] });
    const r = C.calculerDevis(e, clone(TARIFS)); assert.ok(r.ok, JSON.stringify(r.erreurs));
    assert.ok(r.details.poses.retenu >= 1);
    r.details.feuilles.par_couche.forEach((c) => assert.ok(c.achetees * r.details.poses.retenu >= r.details.quantites.pieces_par_couche, "feuilles x poses ≥ pièces"));
    assert.strictEqual(r.totaux.cout, r.lignes.reduce((a, l) => a + l.montant, 0), "coût = somme des lignes");
    assert.strictEqual(r.totaux.resultat_brut, r.totaux.chiffre_affaires - r.totaux.cout, "résultat brut = CA − coût");
    assert.ok(r.lignes.every((l) => Number.isInteger(l.montant) && l.montant >= 0), "montants entiers");
    assert.ok(Number.isInteger(r.totaux.cout_par_carnet) && Number.isInteger(r.totaux.resultat_par_carnet));
    assert.ok(Math.abs(r.totaux.cout_par_carnet * e.carnets - r.totaux.cout) <= e.carnets, "coût par carnet cohérent à l'arrondi près");
    assert.strictEqual(r.details.quantites.feuillets_physiques, e.carnets * e.jeux_par_carnet * 2);
  }
});
test("propriétés : échanger largeur et hauteur ne change pas les poses (rotation permise) ; feuille plus large = jamais moins de poses ; entrées intactes, résultat déterministe", () => {
  let seed = 4242; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return 1 + Math.floor((seed / 2147483648) * n); };
  for (let i = 0; i < 400; i++) {
    const pose = { largeur: rnd(400), hauteur: rnd(400) }, f = { largeur: 650, hauteur: 1000, ecart: rnd(10) - 1, pince: rnd(20) - 1 };
    const a = C.imposer(f, pose), b = C.imposer(f, { largeur: pose.hauteur, hauteur: pose.largeur });
    assert.strictEqual(a.ok, b.ok);
    if (a.ok) { assert.strictEqual(a.poses, b.poses); assert.ok(a.poses >= 1); assert.strictEqual(a.poses, Math.max(a.sans_rotation, a.avec_rotation)); }
    const grande = C.imposer({ largeur: 700, hauteur: 1000, ecart: f.ecart, pince: f.pince }, pose); if (a.ok) assert.ok(grande.ok && grande.poses >= a.poses, "feuille plus large : jamais moins de poses");
  }
  const e = entrees(), copie = clone(e), t = clone(TARIFS); C.calculerDevis(e, t);
  assert.deepStrictEqual(e, copie, "le moteur ne modifie jamais ses entrées"); assert.deepStrictEqual(t, TARIFS);
  assert.deepStrictEqual(C.calculerDevis(e, t), C.calculerDevis(clone(e), clone(t)), "déterministe");
});
test("saisie des nombres et affichage : parseEntier et fmtMoney", () => {
  assert.deepStrictEqual(C.parseEntier("1 200"), { empty: false, value: 1200, error: null }); assert.strictEqual(C.parseEntier("").empty, true); assert.strictEqual(C.parseEntier(null).empty, true);
  ["1,5", "-3", "abc", "1e3", NaN, Infinity, "1234567890123456"].forEach((v) => assert.ok(C.parseEntier(v).error, String(v)));
  assert.strictEqual(C.fmtMoney(1392), "1 392 FCFA"); assert.strictEqual(C.fmtMoney(0), "0 FCFA"); assert.strictEqual(C.fmtMoney(1234567), "1 234 567 FCFA"); assert.strictEqual(C.fmtMoney(-250), "-250 FCFA"); assert.strictEqual(C.fmtMoney(1.5), "—");
  assert.ok(!/[  ]/.test(C.fmtMoney(1234567)), "espaces ordinaires (sûrs dans un PDF)");
});

// ---------------------------------------------------------------- 11. aucun tarif réel en dur
test("imprimerie-calc.js : aucun tarif en dur (seuls des plafonds et des unités sont des constantes nommées) ; aucune valeur fictive des tests dans le moteur", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "imprimerie-calc.js"), "utf8");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.replace(/\/\/.*$/, "")).map((l) => l.replace(/\{\d+(?:,\d*)?\}/g, "{}")).map((l) => l.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/'(?:[^'\\]|\\.)*'/g, "''"));
  code.forEach((l, i) => {
    const nombres = (l.match(/(?<![\w.])\d+(?:\.\d+)?(?![\w])/g) || []).filter((n) => !["0", "1", "2"].includes(n));
    if (nombres.length) assert.ok(/^\s*var [A-Z_]+ = /.test(l), "ligne " + (i + 1) + " : nombre en dur hors constante nommée : " + l.trim());
  });
  const texte = code.join("\n");
  ["42", "45", "110", "128", "450", "900", "800", "1800", "4500", "400", "1400", "1395"].forEach((n) => assert.ok(!new RegExp("(?<![\\w.])" + n + "(?![\\w])").test(texte), "valeur de test présente dans le moteur : " + n));
  assert.ok(!/(prix|tarif)\w*\s*[:=]\s*\d/i.test(texte.replace(/var [A-Z_]+ = [^;]*;/g, "")), "aucun prix par défaut");
  assert.ok(!/require\(|XMLHttpRequest|fetch\(|document\.|window\.|\bDate\b|Math\.random|localStorage|supabase/i.test(texte), "pur : ni écran, ni réseau, ni horloge, ni hasard, ni Supabase");
});
test("imprimerie-calc.js : chargé par imprimerie.html seulement (précache v150, en-tête noindex), rien dans api/", () => {
  const root = path.join(__dirname, "..");
  assert.ok(fs.readFileSync(path.join(root, "sw.js"), "utf8").includes('"/imprimerie-calc.js"'), "dans le précache avec la page");
  const pages = fs.readdirSync(root).filter((f) => f.endsWith(".html") && /imprimerie-calc/.test(fs.readFileSync(path.join(root, f), "utf8")));
  assert.deepStrictEqual(pages, ["imprimerie.html"], "une seule page charge le moteur");
  assert.ok(!fs.readdirSync(path.join(root, "api")).some((f) => /imprimerie/.test(f)), "rien dans api/");
});
