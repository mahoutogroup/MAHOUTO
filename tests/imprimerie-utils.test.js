/* Fonctions pures de la page imprimerie (imprimerie-utils.js) : saisie des nombres, montants, pourcentages, assemblage des tarifs,
   conversion formulaire <-> base, messages. Aucune donnée réelle : tous les chiffres sont FICTIFS (mêmes tarifs que tests/imprimerie-calc.test.js).
   Aucun réseau, aucune base, aucun écran. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const U = require("../imprimerie-utils");
const Calc = require("../imprimerie-calc");

const clone = (o) => JSON.parse(JSON.stringify(o));
const FINE = " ", NBSP = " ";

// Lignes FICTIVES des tables (mêmes valeurs que les tarifs fictifs du moteur)
const PAPIERS = [
  { nom: "blanc", type: "cb", mode_prix: "feuille", prix: 42, actif: true },
  { nom: "rose", type: "cf", mode_prix: "feuille", prix: 45, actif: true }
];
const TARIFS = [
  { code: "couverture", config: { mode: "feuille", prix: 110 }, actif: true },
  { code: "calque", config: { mode: "global", prix: 128 }, actif: true },
  { code: "plaque", config: { mode: "global", prix: 450 }, actif: true },
  { code: "impression", config: { mode: "tranche", taille: 1000, prix: 900 }, actif: true },
  { code: "numerotation", config: { mode: "tranche", taille: 1000, prix: 800 }, actif: true },
  { code: "finition", config: { paliers: [{ jusqua: 10, prix: 1800 }, { jusqua: 20, prix: 4500 }] }, actif: true },
  { code: "coupe", config: { mode: "paliers", paliers: [{ jusqua: 500, prix: 400 }, { jusqua: 1000, prix: 900 }] }, actif: true },
  { code: "saisie", config: { prix: 400 }, actif: true }
];
const FORM_F1 = { carnets: "5", jeux: "50", poses: "18", surplus: "2", couches: [{ nom: "Original", papier: "blanc" }, { nom: "Duplicata", papier: "rose" }], couverture: { actif: true, poses: "20" }, prixVente: "1400" };

test("parseNombre : espaces (ordinaires, insécables, fines), virgule, entiers, négatifs refusés, 0, grands nombres", () => {
  const ok = (raw, v, o) => { const r = U.parseNombre(raw, o); assert.deepStrictEqual([r.empty, r.value, r.error], [false, v, null], JSON.stringify(raw)); };
  ok("1200", 1200); ok("1 200", 1200); ok("1" + NBSP + "200", 1200); ok("1" + FINE + "200", 1200); ok("  42  ", 42); ok("0", 0); ok(7, 7); ok("999999999999999", 999999999999999);
  ok("2,5", 2.5, { entier: false }); ok("2.5", 2.5, { entier: false }); ok("12,34", 12.34, { entier: false, decimales: 2 });
  ["", "   ", null, undefined].forEach((v) => assert.strictEqual(U.parseNombre(v).empty, true));
  ["-5", "−5", "- 5"].forEach((v) => assert.match(U.parseNombre(v).error, /négative/));
  assert.match(U.parseNombre("1,5").error, /entier/); assert.match(U.parseNombre("1.5").error, /entier/);
  ["abc", "12a", "1e3", "1 2 a", "--3", ".5", "5.", "0x10", "٣"].forEach((v) => assert.ok(U.parseNombre(v).error, String(v)));
  [NaN, Infinity, -Infinity].forEach((v) => assert.ok(U.parseNombre(v).error));
  assert.ok(U.parseNombre("1234567890123456").error, "trop de chiffres");
  assert.match(U.parseNombre("2,123", { entier: false, decimales: 2 }).error, /après la virgule/);
  assert.match(U.parseNombre("5", { min: 10 }).error, /au moins 10/); assert.match(U.parseNombre("50", { max: 10 }).error, /au plus 10/); assert.strictEqual(U.parseNombre("10", { min: 10, max: 10 }).value, 10);
});
test("formatFcfa et formatNombre : « 6 375 F » avec espace fine entre les milliers et espace insécable avant F", () => {
  assert.strictEqual(U.formatFcfa(6375), "6" + FINE + "375" + NBSP + "F"); assert.strictEqual(U.formatFcfa(0), "0" + NBSP + "F"); assert.strictEqual(U.formatFcfa(999), "999" + NBSP + "F");
  assert.strictEqual(U.formatFcfa(1234567), "1" + FINE + "234" + FINE + "567" + NBSP + "F"); assert.strictEqual(U.formatFcfa(-250), "-250" + NBSP + "F");
  [1.5, NaN, Infinity, null, undefined, "5", {}].forEach((v) => assert.strictEqual(U.formatFcfa(v), "—"));
  assert.strictEqual(U.formatNombre(12000), "12" + FINE + "000"); assert.strictEqual(U.formatNombre(1.2), "—");
  assert.strictEqual(U.formatPourcent(20.29), "20,29" + NBSP + "%"); assert.strictEqual(U.formatPourcent(20), "20" + NBSP + "%"); assert.strictEqual(U.formatPourcent(NaN), "—");
});
test("valeur_prix_bp (centièmes de pour cent) <-> pourcentage lisible, dans les deux sens, sans erreur d'arrondi", () => {
  [[2000, "20"], [1250, "12,5"], [5, "0,05"], [1234, "12,34"], [0, "0"], [10, "0,1"], [100, "1"], [9999, "99,99"], [100000, "1000"]].forEach(([bp, t]) => {
    assert.strictEqual(U.bpVersPourcent(bp), t, "bp " + bp); const r = U.pourcentVersBp(t); assert.deepStrictEqual([r.value, r.error], [bp, null], "texte " + t);
  });
  assert.strictEqual(U.pourcentVersBp("12.5").value, 1250); assert.strictEqual(U.pourcentVersBp(" 20 ").value, 2000); assert.strictEqual(U.pourcentVersBp("0,29").value, 29, "pas de dérive : 0,29 x 100");
  assert.strictEqual(U.pourcentVersBp("20,29").value, 2029); assert.strictEqual(U.pourcentVersBp("1,1").value, 110);
  ["-1", "abc", "1001", "12,345"].forEach((t) => assert.ok(U.pourcentVersBp(t).error, t)); assert.strictEqual(U.pourcentVersBp("").empty, true);
  [null, undefined, -5, 1.5, NaN, "20"].forEach((v) => assert.strictEqual(U.bpVersPourcent(v), "", String(v)));
});

test("assemblerTarifs : papiers actifs seulement, étapes actives seulement, tout part vide, rien n'est inventé", () => {
  assert.deepStrictEqual(U.assemblerTarifs({ papiers: [], tarifs: [] }), { papiers: {} }); assert.deepStrictEqual(U.assemblerTarifs(), { papiers: {} }); assert.deepStrictEqual(U.assemblerTarifs(null), { papiers: {} });
  const t = U.assemblerTarifs({ papiers: PAPIERS, tarifs: TARIFS });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(t.papiers)), { blanc: { mode: "feuille", prix: 42 }, rose: { mode: "feuille", prix: 45 } });
  assert.deepStrictEqual(Object.keys(t).sort(), ["calque", "coupe", "couverture", "finition", "impression", "numerotation", "papiers", "plaque", "saisie"]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(t.impression)), { mode: "tranche", taille: 1000, prix: 900 });
  const inactifs = U.assemblerTarifs({ papiers: [{ nom: "vieux", mode_prix: "feuille", prix: 10, actif: false }, ...PAPIERS], tarifs: [{ code: "coupe", config: { mode: "paliers" }, actif: false }, ...TARIFS.filter((x) => x.code !== "coupe")] });
  assert.ok(!("vieux" in inactifs.papiers), "papier inactif ignoré"); assert.ok(!("coupe" in inactifs), "étape inactive ignorée");
  const bizarres = U.assemblerTarifs({ papiers: [null, 5, {}, { nom: "", mode_prix: "feuille", prix: 1, actif: true }, { nom: "x", mode_prix: "inconnu", prix: 1, actif: true }, { nom: "y", mode_prix: "feuille", prix: 1.5, actif: true }, { nom: "z", mode_prix: "rame", prix: 20000, actif: true }], tarifs: [null, { code: "inconnu", config: { a: 1 }, actif: true }, { code: "calque", config: {}, actif: true }, { code: "plaque", config: "x", actif: true }] });
  assert.deepStrictEqual(Object.keys(bizarres.papiers), ["z"]); assert.deepStrictEqual(Object.keys(bizarres), ["papiers"]);
  const copie = clone(TARIFS); const a = U.assemblerTarifs({ papiers: PAPIERS, tarifs: copie }); a.impression.prix = 1; assert.strictEqual(copie[3].config.prix, 900, "copie profonde : les lignes d'origine ne sont pas modifiées");
  const proto = U.assemblerTarifs({ papiers: [{ nom: "__proto__", mode_prix: "feuille", prix: 5, actif: true }], tarifs: [] }); assert.deepStrictEqual(Object.keys(proto.papiers), ["__proto__"]); assert.strictEqual(Object.getPrototypeOf(proto.papiers), Object.prototype);
  assert.strictEqual(U.tarifsVides({ papiers: {} }), true); assert.strictEqual(U.tarifsVides(null), true); assert.strictEqual(U.tarifsVides(t), false); assert.strictEqual(U.tarifsVides({ papiers: { a: { mode: "feuille", prix: 1 } } }), false); assert.strictEqual(U.tarifsVides({ papiers: {}, saisie: { prix: 1 } }), false);
});
test("assemblerTarifs : papier à la rame ou à la feuille conservé pour le moteur (prix / 500 calculé par le moteur)", () => {
  const t = U.assemblerTarifs({ papiers: [{ nom: "blanc", mode_prix: "rame", prix: 20000, actif: true }, { nom: "rose", mode_prix: "feuille", prix: 45, actif: true }], tarifs: TARIFS });
  assert.strictEqual(t.papiers.blanc.mode, "rame"); assert.strictEqual(t.papiers.rose.mode, "feuille");
  const e = U.entreesDepuisFormulaire(FORM_F1, null).entrees; const r = Calc.calculerDevis(e, t);
  assert.strictEqual(r.lignes.find((l) => l.code === "papier_1").montant, 640, "16 feuilles x 20 000 / 500"); assert.strictEqual(r.lignes.find((l) => l.code === "papier_2").montant, 720);
});
test("prixDepuisReglages : marge ou majoration seulement si le mode et la valeur existent ; arrondi et minimum repris", () => {
  assert.deepStrictEqual(U.prixDepuisReglages({ mode_prix: "marge", valeur_prix_bp: 2000, arrondi_prix: 50, prix_minimum_devis: 10000 }), { mode: "marge", valeur: 20, arrondi: 50, minimum: 10000 });
  assert.deepStrictEqual(U.prixDepuisReglages({ mode_prix: "majoration", valeur_prix_bp: 1250 }), { mode: "majoration", valeur: 12.5 });
  [null, undefined, {}, { mode_prix: null, valeur_prix_bp: 2000 }, { mode_prix: "marge", valeur_prix_bp: null }, { mode_prix: "autre", valeur_prix_bp: 5 }, { mode_prix: "marge", valeur_prix_bp: -1 }].forEach((r) => assert.strictEqual(U.prixDepuisReglages(r), null, JSON.stringify(r)));
  assert.strictEqual("minimum" in U.prixDepuisReglages({ mode_prix: "marge", valeur_prix_bp: 100, prix_minimum_devis: 0 }), false);
});

test("configDepuisFormulaire / formulaireDepuisConfig : chaque étape garde EXACTEMENT la forme attendue par le moteur, dans les deux sens", () => {
  TARIFS.forEach((t) => { const champs = U.formulaireDepuisConfig(t.code, t.config); const r = U.configDepuisFormulaire(t.code, champs); assert.ok(r.ok, t.code + " " + JSON.stringify(r.erreurs)); assert.deepStrictEqual(r.config, t.config, t.code + " : aller-retour identique"); });
  assert.deepStrictEqual(U.configDepuisFormulaire("impression", { mode: "unitaire", prix: "3" }).config, { mode: "unitaire", prix: 3 }, "taille inutile hors tranche");
  assert.deepStrictEqual(U.configDepuisFormulaire("coupe", { mode: "proportionnel", prix_par_feuille: "2", minimum: "400", compter_couverture: "non" }).config, { mode: "proportionnel", prix_par_feuille: 2, minimum: 400, compter_couverture: false });
  assert.deepStrictEqual(U.configDepuisFormulaire("coupe", { mode: "proportionnel", prix_par_feuille: "2" }).config, { mode: "proportionnel", prix_par_feuille: 2 }, "minimum facultatif");
  assert.deepStrictEqual(U.configDepuisFormulaire("finition", { paliers: [{ jusqua: "10", prix: "1 800" }, { jusqua: "", prix: "" }], a_partir_de: "5" }).config, { paliers: [{ jusqua: 10, prix: 1800 }], a_partir_de: 5 }, "ligne vide ignorée, espaces acceptés");
  assert.deepStrictEqual(U.configDepuisFormulaire("calque", { mode: "par_couleur", prix: "128" }).config, { mode: "par_couleur", prix: 128 }); assert.deepStrictEqual(U.configDepuisFormulaire("calque", { mode: "n'importe quoi", prix: "128" }).config, { mode: "global", prix: 128 });
  // erreurs : vides, négatifs, décimaux, paliers non croissants
  assert.ok(U.configDepuisFormulaire("couverture", { prix: "" }).erreurs.prix); assert.ok(U.configDepuisFormulaire("saisie", { prix: "-3" }).erreurs.prix); assert.ok(U.configDepuisFormulaire("saisie", { prix: "2,5" }).erreurs.prix);
  assert.ok(U.configDepuisFormulaire("impression", { mode: "tranche", prix: "900", taille: "" }).erreurs.taille); assert.ok(U.configDepuisFormulaire("impression", { mode: "tranche", prix: "900", taille: "0" }).erreurs.taille);
  assert.ok(U.configDepuisFormulaire("finition", { paliers: [{ jusqua: "20", prix: "1" }, { jusqua: "10", prix: "2" }] }).erreurs.paliers, "non croissants"); assert.ok(U.configDepuisFormulaire("finition", { paliers: [] }).erreurs.paliers); assert.ok(U.configDepuisFormulaire("finition", { paliers: [{ jusqua: "10", prix: "" }] }).erreurs.paliers);
  assert.strictEqual(U.configDepuisFormulaire("inconnu", {}).ok, false); assert.strictEqual(U.configDepuisFormulaire("saisie", null).ok, false);
  assert.deepStrictEqual(U.formulaireDepuisConfig("impression", null), { mode: "tranche", taille: "", prix: "" }); assert.deepStrictEqual(U.formulaireDepuisConfig("finition", undefined), { paliers: [], a_partir_de: "" });
  assert.strictEqual(U.formulaireDepuisConfig("coupe", { mode: "paliers", compter_couverture: false }).compter_couverture, "non");
});
test("papierDepuisFormulaire / formulaireDepuisPapier : ligne sans propriétaire, bornes, défauts", () => {
  const r = U.papierDepuisFormulaire({ nom: "  Papier   test ", type: "cb", grammage: "55", largeur_mm: "650", hauteur_mm: "1 000", mode_prix: "rame", prix: "20 000" });
  assert.deepStrictEqual(r.ligne, { nom: "Papier test", type: "cb", grammage: 55, largeur_mm: 650, hauteur_mm: 1000, mode_prix: "rame", prix: 20000, actif: true });
  assert.ok(!("user_id" in r.ligne) && !("id" in r.ligne), "jamais de propriétaire dans la ligne");
  assert.strictEqual(U.papierDepuisFormulaire({ nom: "x", largeur_mm: "650", hauteur_mm: "1000", prix: "5", grammage: "" }).ligne.grammage, null, "grammage facultatif");
  assert.strictEqual(U.papierDepuisFormulaire({ nom: "x", type: "inconnu", mode_prix: "inconnu", largeur_mm: "1", hauteur_mm: "1", prix: "0" }).ligne.type, "simple");
  assert.strictEqual(U.papierDepuisFormulaire({ nom: "x", largeur_mm: "1", hauteur_mm: "1", prix: "0", actif: false }).ligne.actif, false);
  ["", "   "].forEach((n) => assert.ok(U.papierDepuisFormulaire({ nom: n, largeur_mm: "1", hauteur_mm: "1", prix: "1" }).erreurs.nom)); assert.ok(U.papierDepuisFormulaire({ nom: "x".repeat(81), largeur_mm: "1", hauteur_mm: "1", prix: "1" }).erreurs.nom);
  const base = { nom: "x", largeur_mm: "650", hauteur_mm: "1000", prix: "5" };
  [["largeur_mm", "0"], ["largeur_mm", "5001"], ["hauteur_mm", ""], ["hauteur_mm", "-1"], ["prix", "-5"], ["prix", "1000000001"], ["prix", ""], ["prix", "1,5"], ["grammage", "10001"], ["grammage", "-2"]].forEach(([k, v]) => assert.ok(U.papierDepuisFormulaire(Object.assign({}, base, { [k]: v })).erreurs[k], k + "=" + v));
  assert.deepStrictEqual(U.formulaireDepuisPapier(null), { nom: "", type: "simple", grammage: "", largeur_mm: "650", hauteur_mm: "1000", mode_prix: "feuille", prix: "", actif: true }, "format proposé 650 x 1000, modifiable");
  assert.deepStrictEqual(U.formulaireDepuisPapier(PAPIERS[0]).prix, "42");
});
test("reglagesDepuisFormulaire / formulaireDepuisReglages : jamais de compteur, de dates ni de propriétaire ; bornes", () => {
  const r = U.reglagesDepuisFormulaire({ surplus_defaut: "2", arrondi_prix: "50", mode_prix: "marge", valeur_prix: "20", prix_minimum_devis: "10 000" });
  assert.deepStrictEqual(r.ligne, { surplus_defaut: 2, arrondi_prix: 50, mode_prix: "marge", valeur_prix_bp: 2000, prix_minimum_devis: 10000 });
  ["compteur_devis", "created_at", "updated_at", "user_id"].forEach((k) => assert.ok(!(k in r.ligne), k));
  assert.deepStrictEqual(U.reglagesDepuisFormulaire({}).ligne, { surplus_defaut: 0, arrondi_prix: 25, mode_prix: null, valeur_prix_bp: null, prix_minimum_devis: null }, "tout vide : valeurs neutres, aucun tarif inventé");
  assert.ok(U.reglagesDepuisFormulaire({ arrondi_prix: "30" }).erreurs.arrondi_prix); assert.ok(U.reglagesDepuisFormulaire({ mode_prix: "marge", valeur_prix: "" }).erreurs.valeur_prix); assert.ok(U.reglagesDepuisFormulaire({ mode_prix: "marge", valeur_prix: "100" }).erreurs.valeur_prix, "marge < 100 %");
  assert.ok(U.reglagesDepuisFormulaire({ mode_prix: "majoration", valeur_prix: "150" }).ok, "majoration > 100 % permise"); assert.ok(U.reglagesDepuisFormulaire({ surplus_defaut: "-1" }).erreurs.surplus_defaut); assert.ok(U.reglagesDepuisFormulaire({ prix_minimum_devis: "abc" }).erreurs.prix_minimum_devis);
  assert.strictEqual(U.reglagesDepuisFormulaire({ mode_prix: "", valeur_prix: "20" }).ligne.valeur_prix_bp, null, "sans mode, pas de pourcentage");
  assert.deepStrictEqual(U.formulaireDepuisReglages({ surplus_defaut: 2, arrondi_prix: 50, mode_prix: "marge", valeur_prix_bp: 1250, prix_minimum_devis: 10000 }), { surplus_defaut: "2", arrondi_prix: "50", mode_prix: "marge", valeur_prix: "12,5", prix_minimum_devis: "10000" });
  assert.deepStrictEqual(U.formulaireDepuisReglages(null), { surplus_defaut: "", arrondi_prix: "25", mode_prix: "", valeur_prix: "", prix_minimum_devis: "" });
});

test("entreesDepuisFormulaire : les champs du calculateur deviennent les entrées EXACTES du moteur ; vides facultatifs absents ; erreurs par champ", () => {
  const r = U.entreesDepuisFormulaire(FORM_F1, null);
  assert.deepStrictEqual(r.entrees, { carnets: 5, jeux_par_carnet: 50, poses_manuel: 18, surplus: 2, couches: [{ nom: "Original", papier: "blanc" }, { nom: "Duplicata", papier: "rose" }], couverture: { active: true, poses: 20 }, prix_vente_unitaire: 1400 }); assert.ok(r.ok);
  const complet = U.entreesDepuisFormulaire({ carnets: "12", jeux: "50", poses: "18", surplus: "0", couches: [{ nom: "A", papier: "p" }], couverture: { actif: false }, coupe: true, coupeManuel: "700", saisie: true, modeles: "2", numerotation: false, zemidjan: "700", finitionManuel: "6 000", prixVente: "", plaques: "2", couleurs: "3", autres: [{ libelle: "Électricité", montant: "300" }, { libelle: "", montant: "" }] }, { mode_prix: "majoration", valeur_prix_bp: 2500, arrondi_prix: 100 });
  assert.deepStrictEqual(complet.entrees, { carnets: 12, jeux_par_carnet: 50, poses_manuel: 18, surplus: 0, couches: [{ nom: "A", papier: "p" }], coupe: true, coupe_manuel: 700, saisie: true, nombre_de_modeles: 2, numerotation: false, zemidjan: 700, finition_manuel: 6000, plaques: 2, couleurs: 3, autres_charges: [{ libelle: "Électricité", montant: 300 }], prix: { mode: "majoration", valeur: 25, arrondi: 100 } });
  const mauvais = U.entreesDepuisFormulaire({ carnets: "-5", jeux: "abc", poses: "1,5", zemidjan: "x", couverture: { actif: true, poses: "0" }, autres: [{ libelle: "x", montant: "" }] }, null);
  assert.strictEqual(mauvais.ok, false); ["carnets", "jeux_par_carnet", "poses_manuel", "zemidjan", "couverture.poses", "autres_charges[0].montant"].forEach((id) => assert.ok(mauvais.erreurs[id], id));
  assert.deepStrictEqual(U.entreesDepuisFormulaire(null, null).entrees, { couches: [] }); assert.deepStrictEqual(U.entreesDepuisFormulaire({ couches: "x" }, null).entrees.couches, []);
});

test("traduction : erreurs et avertissements du moteur en phrases françaises vouvoyées, champ relié au formulaire ; erreurs de la base sans jargon technique", () => {
  const e = Calc.calculerDevis({ carnets: 5, jeux_par_carnet: 50, couches: [{ nom: "A", papier: "p" }], poses_manuel: 18 }, { papiers: { p: { prix: 1 } } });
  assert.strictEqual(e.ok, false);
  e.erreurs.forEach((x) => { const t = U.traduireErreurMoteur(x); assert.ok(t.message.length > 5); assert.ok(!/\b(tu|ton|ta|tes)\b/i.test(t.message), t.message); });
  const t1 = U.traduireErreurMoteur({ champ: "finition_manuel", message: "Au-delà de 20 carnets, aucun tarif." }); assert.deepStrictEqual([t1.id, t1.message], ["finition_manuel", "Au-delà de 20 carnets, aucun tarif."]);
  assert.strictEqual(U.traduireErreurMoteur({ champ: "couches[1].papier", message: "m" }).id, "couche-papier-1"); assert.strictEqual(U.traduireErreurMoteur({ champ: "autres_charges[2].montant", message: "m" }).id, "autres_charges[2].montant"); assert.strictEqual(U.traduireErreurMoteur({ champ: "poses", message: "m" }).id, "poses_manuel");
  assert.match(U.traduireErreurMoteur({ champ: "tarifs.impression", message: "Le tarif de « impression » n'est pas renseigné." }).message, /Mes tarifs/); assert.strictEqual(U.traduireErreurMoteur({ champ: "tarifs.impression", message: "m" }).id, null);
  assert.ok(U.traduireErreurMoteur(null).message); assert.ok(U.traduireErreurMoteur({}).message); assert.strictEqual(U.traduireErreurMoteur({ champ: "inconnu", message: "m" }).id, null);
  assert.strictEqual(U.traduireAvertissement("  Texte  "), "Texte"); assert.ok(U.traduireAvertissement(null).length > 5); assert.ok(U.traduireAvertissement("").length > 5);
  const b = (o, c) => U.traduireErreurBase(o, c);
  assert.match(b({ code: "23505", message: "duplicate key value violates unique constraint" }, "papier"), /porte déjà ce nom/); assert.match(b({ code: "23514", message: "new row violates check constraint" }), /limites autorisées/);
  assert.match(b({ code: "42501", message: "new row violates row-level security policy" }), /Reconnectez-vous/); assert.match(b({ message: "Limite atteinte : 100 papiers au maximum." }), /limite de 100 papiers/); assert.match(b({ message: "Failed to fetch" }), /Pas de connexion/);
  assert.match(b({ code: "XX000", message: "internal" }, "lecture"), /Impossible de charger/); assert.match(b(null, "papier"), /n'a pas pu être effectué/);
  ["23505", "23514", "42501", "XX000"].forEach((c) => assert.ok(!/constraint|policy|violates|postgres|sql|RLS/i.test(b({ code: c, message: "x" }, "papier")), "pas de jargon : " + c));
});

test("BOUT EN BOUT : lignes fictives des tables → tarifs assemblés → moteur : cas F1 (coût 5 580, prix 7 000, marge 20,29 %), avec coupe, prix suggéré, et cas F2", () => {
  const tarifs = U.assemblerTarifs({ papiers: PAPIERS, tarifs: TARIFS });
  const r = Calc.calculerDevis(U.entreesDepuisFormulaire(FORM_F1, null).entrees, tarifs);
  assert.ok(r.ok, JSON.stringify(r.erreurs)); assert.deepStrictEqual([r.totaux.cout, r.totaux.cout_par_carnet, r.totaux.prix_total, r.totaux.resultat_brut, r.totaux.marge_ca_pct], [5580, 1116, 7000, 1420, 20.29]);
  const avecCoupe = Calc.calculerDevis(U.entreesDepuisFormulaire(Object.assign({}, FORM_F1, { coupe: true }), null).entrees, tarifs); assert.deepStrictEqual([avecCoupe.totaux.cout, avecCoupe.totaux.marge_ca_pct], [5980, 14.57]);
  const suggere = Calc.calculerDevis(U.entreesDepuisFormulaire(Object.assign({}, FORM_F1, { prixVente: "" }), { mode_prix: "marge", valeur_prix_bp: 2000, arrondi_prix: 25 }).entrees, tarifs);
  assert.deepStrictEqual([suggere.totaux.prix_unitaire, suggere.totaux.prix_total, suggere.totaux.source_prix], [1400, 7000, "suggere"]);
  const f2 = Calc.calculerDevis(U.entreesDepuisFormulaire(Object.assign({}, FORM_F1, { carnets: "12", coupe: true, prixVente: "" }), null).entrees, tarifs); assert.deepStrictEqual([f2.totaux.cout, f2.totaux.cout_par_carnet], [12120, 1010]);
  const saisie = Calc.calculerDevis(U.entreesDepuisFormulaire(Object.assign({}, FORM_F1, { saisie: true, modeles: "2", zemidjan: "700", autres: [{ libelle: "Électricité", montant: "300" }] }), null).entrees, tarifs); assert.strictEqual(saisie.totaux.cout, 5580 + 800 + 700 + 300);
  assert.ok(!saisie.avertissements.some((a) => /charges non renseignées/.test(a)));
  const vide = Calc.calculerDevis(U.entreesDepuisFormulaire(FORM_F1, null).entrees, U.assemblerTarifs({ papiers: [], tarifs: [] })); assert.strictEqual(vide.ok, false, "sans tarif : erreur du moteur, jamais un coût inventé");
});
test("imprimerie-utils.js : pur et sans valeur réelle (aucun accès écran, réseau, stockage ; aucun prix en dur)", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "imprimerie-utils.js"), "utf8");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.replace(/\/\/.*$/, "")).map((l) => l.replace(/\{\d+(?:,\d*)?\}/g, "{}")).map((l) => l.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/'(?:[^'\\]|\\.)*'/g, "''"));
  code.forEach((l, i) => { const n = (l.match(/(?<![\w.])\d+(?:\.\d+)?(?![\w])/g) || []).filter((x) => !["0", "1", "2"].includes(x)); if (n.length) assert.ok(/^\s*var [A-Z_]+ = /.test(l), "ligne " + (i + 1) + " : nombre en dur : " + l.trim()); });
  const texte = code.join("\n");
  ["42", "45", "110", "128", "450", "900", "800", "1800", "4500", "400", "1400", "1395"].forEach((n) => assert.ok(!new RegExp("(?<![\\w.])" + n + "(?![\\w])").test(texte), "valeur de test dans le fichier : " + n));
  assert.ok(!/document\.|window\.|localStorage|sessionStorage|fetch\(|XMLHttpRequest|supabase|console\./i.test(texte), "pur");
});
