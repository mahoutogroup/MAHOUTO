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
  const r = U.papierDepuisFormulaire({ nom: "  Papier   test ", type: "cb", grammage: "55", largeur_cm: "65", hauteur_cm: "100", mode_prix: "rame", prix: "20 000" });
  assert.deepStrictEqual(r.ligne, { nom: "Papier test", type: "cb", grammage: 55, largeur_mm: 650, hauteur_mm: 1000, mode_prix: "rame", prix: 20000, actif: true });
  assert.ok(!("user_id" in r.ligne) && !("id" in r.ligne), "jamais de propriétaire dans la ligne");
  assert.strictEqual(U.papierDepuisFormulaire({ nom: "x", largeur_cm: "65", hauteur_cm: "100", prix: "5", grammage: "" }).ligne.grammage, null, "grammage facultatif");
  assert.strictEqual(U.papierDepuisFormulaire({ nom: "x", mode_prix: "inconnu", largeur_cm: "1", hauteur_cm: "1", prix: "0" }).ligne.type, "simple", "type absent : papier simple");
  assert.ok(U.papierDepuisFormulaire({ nom: "x", type: "inconnu", largeur_cm: "1", hauteur_cm: "1", prix: "0" }).erreurs.type, "type inconnu refusé");
  assert.strictEqual(U.papierDepuisFormulaire({ nom: "x", largeur_cm: "1", hauteur_cm: "1", prix: "0", actif: false }).ligne.actif, false);
  ["", "   "].forEach((n) => assert.ok(U.papierDepuisFormulaire({ nom: n, largeur_cm: "1", hauteur_cm: "1", prix: "1" }).erreurs.nom)); assert.ok(U.papierDepuisFormulaire({ nom: "x".repeat(81), largeur_cm: "1", hauteur_cm: "1", prix: "1" }).erreurs.nom);
  const base = { nom: "x", largeur_cm: "65", hauteur_cm: "100", prix: "5" };
  [["largeur_cm", "0"], ["largeur_cm", "501"], ["largeur_cm", "14,85"], ["largeur_cm", "abc"], ["hauteur_cm", ""], ["hauteur_cm", "-1"], ["prix", "-5"], ["prix", "1000000001"], ["prix", ""], ["prix", "1,5"], ["grammage", "10001"], ["grammage", "-2"]].forEach(([k, v]) => assert.ok(U.papierDepuisFormulaire(Object.assign({}, base, { [k]: v })).erreurs[k], k + "=" + v));
  assert.deepStrictEqual(U.formulaireDepuisPapier(null), { nom: "", type: "simple", grammage: "", largeur_cm: "65", hauteur_cm: "100", mode_prix: "feuille", prix: "", actif: true }, "format proposé 65 x 100 cm, modifiable");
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

// ====================== PR D : vocabulaire, formats en centimètres, nouveaux types ======================
test("cmVersMm : centimètres saisis -> millimètres entiers, calcul exact (14,8 -> 148, 0,1 -> 1, 0,7 -> 7, 65, 100, 21, 29,7, 5000/10)", () => {
  [["14,8", 148], ["14.8", 148], ["0,1", 1], ["0,7", 7], ["65", 650], ["100", 1000], ["21", 210], ["29,7", 297], [5000 / 10, 5000], ["500", 5000], ["0,5", 5], ["10,1", 101], ["14,80", 148], [14.8, 148], [0.7, 7], [29.7, 297], ["1 000", null], ["  21  ", 210]].forEach(([raw, mm]) => {
    const r = U.cmVersMm(raw); if (mm === null) assert.ok(r.error, String(raw)); else assert.deepStrictEqual([r.value, r.error], [mm, null], "cm " + raw);
  });
  for (let d = 1; d <= 5000; d += 1) { const cm = U.mmVersCm(d); assert.strictEqual(U.cmVersMm(cm).value, d, "aller-retour " + d + " mm = " + cm + " cm"); }
  assert.match(U.cmVersMm("-3").error, /négative/); assert.match(U.cmVersMm("0").error, /supérieure à zéro/); assert.match(U.cmVersMm("0,0").error, /supérieure à zéro/); assert.match(U.cmVersMm("14,85").error, /une décimale/); assert.match(U.cmVersMm("0,05").error, /une décimale/);
  assert.match(U.cmVersMm("501").error, /au plus 500 cm/); assert.match(U.cmVersMm("500,1").error, /au plus 500 cm|décimale/);
  ["abc", "12a", "1e2", "--3", "٣", "14,8,2"].forEach((t) => assert.ok(U.cmVersMm(t).error, t)); [NaN, Infinity, -Infinity].forEach((t) => assert.ok(U.cmVersMm(t).error));
  assert.strictEqual(U.cmVersMm("").empty, true); assert.strictEqual(U.cmVersMm(null).empty, true); assert.strictEqual(U.cmVersMm(undefined).empty, true);
});
test("mmVersCm : millimètres -> centimètres lisibles (148 -> « 14,8 », 650 -> « 65 ») ; valeur invalide -> vide", () => {
  [[148, "14,8"], [650, "65"], [1000, "100"], [210, "21"], [297, "29,7"], [1, "0,1"], [7, "0,7"], [5000, "500"], [10, "1"], [101, "10,1"]].forEach(([mm, cm]) => assert.strictEqual(U.mmVersCm(mm), cm, mm + " mm"));
  [0, -5, 5001, 1.5, NaN, Infinity, null, undefined, "148", {}].forEach((v) => assert.strictEqual(U.mmVersCm(v), "", String(v)));
});
test("papier : le formulaire saisit des centimètres et enregistre des millimètres entiers (14,8 x 21 cm -> 148 x 210 mm) ; défaut 65 x 100 cm", () => {
  const r = U.papierDepuisFormulaire({ nom: "A5", largeur_cm: "14,8", hauteur_cm: "21", prix: "10" }); assert.deepStrictEqual([r.ok, r.ligne.largeur_mm, r.ligne.hauteur_mm], [true, 148, 210]);
  const g = U.papierDepuisFormulaire({ nom: "Grande", largeur_cm: "65", hauteur_cm: "100", prix: "10" }); assert.deepStrictEqual([g.ligne.largeur_mm, g.ligne.hauteur_mm], [650, 1000]);
  assert.ok(!("largeur_cm" in g.ligne) && !("hauteur_cm" in g.ligne), "la base ne reçoit que des colonnes en millimètres");
  const f = U.formulaireDepuisPapier({ nom: "x", type: "simple", largeur_mm: 148, hauteur_mm: 210, mode_prix: "feuille", prix: 5, actif: true }); assert.deepStrictEqual([f.largeur_cm, f.hauteur_cm], ["14,8", "21"], "modification : affichage en cm");
  const d = U.formulaireDepuisPapier(null); assert.deepStrictEqual([d.largeur_cm, d.hauteur_cm], ["65", "100"]);
  ["0", "-1", "501", "14,85", "abc", ""].forEach((v) => { assert.ok(U.papierDepuisFormulaire({ nom: "x", largeur_cm: v, hauteur_cm: "21", prix: "1" }).erreurs.largeur_cm, "largeur " + v); assert.ok(U.papierDepuisFormulaire({ nom: "x", largeur_cm: "21", hauteur_cm: v, prix: "1" }).erreurs.hauteur_cm, "hauteur " + v); });
  assert.deepStrictEqual(U.papierDepuisFormulaire({ nom: "x", largeur_cm: "21", hauteur_cm: "29,7", prix: "1" }).ligne.hauteur_mm, 297);
});
test("types de papier : huit types, étiquettes sans sigle ni « autocopiant » ; couché et bristol acceptés, type inconnu refusé", () => {
  assert.deepStrictEqual(U.TYPES_PAPIER, ["simple", "cb", "cfb", "cf", "couche", "bristol", "carton", "autre"]);
  assert.deepStrictEqual(U.LIBELLES_TYPE_PAPIER, { simple: "Papier simple", cb: "Chimique — dessus (détachable)", cfb: "Chimique — milieu", cf: "Chimique — dessous (dernière souche)", couche: "Papier couché", bristol: "Bristol", carton: "Carton", autre: "Autre" });
  U.TYPES_PAPIER.forEach((t) => { assert.ok(U.LIBELLES_TYPE_PAPIER[t], t); assert.ok(!/CB|CFB|CF\b|autocopiant|carbone/i.test(U.LIBELLES_TYPE_PAPIER[t]), "étiquette : " + U.LIBELLES_TYPE_PAPIER[t]); });
  U.TYPES_PAPIER.forEach((t) => assert.strictEqual(U.papierDepuisFormulaire({ nom: "x", type: t, largeur_cm: "65", hauteur_cm: "100", prix: "5" }).ligne.type, t, "type accepté : " + t));
  ["inconnu", "Couche", "couché", "autocopiant", "carbone", "cf ", "x".repeat(50)].forEach((t) => assert.ok(U.papierDepuisFormulaire({ nom: "x", type: t, largeur_cm: "65", hauteur_cm: "100", prix: "5" }).erreurs.type, "refusé : " + t));
  assert.strictEqual(U.formulaireDepuisPapier({ nom: "x", type: "bristol", largeur_mm: 1, hauteur_mm: 1, prix: 1 }).type, "bristol"); assert.strictEqual(U.formulaireDepuisPapier({ nom: "x", type: "futur", largeur_mm: 1, hauteur_mm: 1, prix: 1 }).type, "simple");
  // le calcul ne dépend pas du type : seulement du prix, du mode de prix et du format
  const t = (type) => U.assemblerTarifs({ papiers: [{ nom: "p", type, mode_prix: "feuille", prix: 42, actif: true }], tarifs: [] });
  U.TYPES_PAPIER.forEach((ty) => assert.deepStrictEqual(JSON.parse(JSON.stringify(t(ty).papiers)), { p: { mode: "feuille", prix: 42 } }, "assemblage identique pour " + ty));
});
test("noms d'exemplaires par défaut : Détachable, puis Souche (2 exemplaires) ou Souche 1, Souche 2… (3 et plus) ; un nom saisi à la main n'est jamais écrasé", () => {
  const noms = (n, c) => U.appliquerNomsParDefaut(c || Array.from({ length: n }, () => ({ nom: "", papier: "" }))).map((x) => x.nom);
  assert.deepStrictEqual(noms(1), ["Détachable"]); assert.deepStrictEqual(noms(2), ["Détachable", "Souche"]); assert.deepStrictEqual(noms(3), ["Détachable", "Souche 1", "Souche 2"]); assert.deepStrictEqual(noms(4), ["Détachable", "Souche 1", "Souche 2", "Souche 3"]);
  assert.strictEqual(U.nomExemplaireParDefaut(0, 5), "Détachable"); assert.strictEqual(U.nomExemplaireParDefaut(1, 2), "Souche"); assert.strictEqual(U.nomExemplaireParDefaut(2, 3), "Souche 2");
  // ajout : 2 -> 3 exemplaires, noms par défaut recalculés
  let c = U.appliquerNomsParDefaut([{ nom: "", papier: "blanc" }, { nom: "", papier: "rose" }]); assert.deepStrictEqual(c.map((x) => x.nom), ["Détachable", "Souche"]); c.push({ nom: "", papier: "", modifie: false }); c = U.appliquerNomsParDefaut(c);
  assert.deepStrictEqual(c.map((x) => x.nom), ["Détachable", "Souche 1", "Souche 2"]); assert.deepStrictEqual(c.map((x) => x.papier), ["blanc", "rose", ""], "les papiers choisis sont conservés");
  // retrait : 3 -> 2 exemplaires
  c.splice(1, 1); c = U.appliquerNomsParDefaut(c); assert.deepStrictEqual(c.map((x) => x.nom), ["Détachable", "Souche"]);
  // nom écrit à la main : conservé à l'ajout comme au retrait
  let m = [{ nom: "Détachable", modifie: false }, { nom: "Ma souche bleue", modifie: true }]; m.push({ nom: "", modifie: false }); m = U.appliquerNomsParDefaut(m); assert.deepStrictEqual(m.map((x) => x.nom), ["Détachable", "Ma souche bleue", "Souche 2"]);
  m.splice(2, 1); m = U.appliquerNomsParDefaut(m); assert.deepStrictEqual(m.map((x) => x.nom), ["Détachable", "Ma souche bleue"]); m.splice(0, 1); m = U.appliquerNomsParDefaut(m); assert.deepStrictEqual(m.map((x) => x.nom), ["Ma souche bleue"], "un nom saisi à la main reste, même en première place");
  assert.deepStrictEqual(U.appliquerNomsParDefaut([{ nom: "  ", modifie: true }]).map((x) => x.nom), ["Détachable"], "nom vide : redevient le nom par défaut");
  assert.deepStrictEqual(U.appliquerNomsParDefaut(null), []); assert.deepStrictEqual(U.appliquerNomsParDefaut([null, 5]).map((x) => x.nom), ["Détachable", "Souche"]);
  ["Original", "Duplicata", "Triplicata", "Quadruplicata"].forEach((mot) => assert.ok(!noms(4).join(" ").includes(mot)));
});
test("erreurs : type de papier pas encore activé dans la base (contrainte), message du moteur sur les exemplaires sans vocabulaire ancien", () => {
  const m = U.traduireErreurBase({ code: "23514", message: 'new row for relation "imprimerie_papiers" violates check constraint "imprimerie_papiers_type_check"' }, "papier");
  assert.strictEqual(m, "Ce type de papier n'est pas encore activé dans votre base. Choisissez « Autre » pour l'instant."); assert.ok(!/constraint|check|violates|imprimerie_papiers/i.test(m));
  assert.strictEqual(U.traduireErreurBase({ message: 'violates check constraint "imprimerie_papiers_type_check"' }, "papier"), m, "sans code");
  assert.match(U.traduireErreurBase({ code: "23514", message: 'violates check constraint "imprimerie_papiers_prix_check"' }, "papier"), /limites autorisées/, "les autres contraintes gardent leur message");
  assert.strictEqual(U.traduireErreurMoteur({ champ: "couches", message: "Indiquez de 1 à 10 exemplaires (original, duplicata…), chacun avec son papier." }).message, "Indiquez de 1 à 10 exemplaires (détachable, souches…), chacun avec son papier.");
  assert.ok(!/original|duplicata/i.test(U.traduireErreurMoteur({ champ: "couches", message: "x" }).message)); assert.strictEqual(U.MAX_EXEMPLAIRES, Calc.LIMITES.MAX_COUCHES);
});

// ====================== PR E : devis enregistrés ======================
const F1_FORM = { carnets: "5", jeux: "50", poses: "18", surplus: "2", couches: [{ nom: "Détachable", papier: "blanc" }, { nom: "Souche", papier: "rose" }], couverture: { actif: true, poses: "20" }, prixVente: "1400", autres: [{ libelle: "Main-d'œuvre", montant: "300" }] };
function f1() {
  const conv = U.entreesDepuisFormulaire(F1_FORM, null);
  const tarifs = U.assemblerTarifs({ papiers: PAPIERS, tarifs: TARIFS });
  const resultat = Calc.calculerDevis(conv.entrees, tarifs);
  return { entrees: conv.entrees, tarifs, resultat };
}
const COLONNES_INTERDITES = ["numero", "user_id", "id", "created_at", "updated_at"];

test("construireLigneDevis : champs, entiers, null ; jamais numero, user_id, id, dates ; entrées exactes, tarifs copiés, résultat complet", () => {
  const { entrees, tarifs, resultat } = f1();
  const r = U.construireLigneDevis({ entrees, tarifs, resultat, titre: "  Carnets   facturiers ", client: "Client fictif", statut: "envoye", maintenant: "2026-11-29T10:00:00.000Z" });
  assert.strictEqual(r.ok, true, r.erreur);
  const l = r.ligne;
  assert.deepStrictEqual(Object.keys(l).sort(), ["carnets", "client_nom", "cout", "entrees", "prix_total", "resultat", "resultat_detail", "statut", "tarifs_utilises", "titre", "version_calcul"]);
  COLONNES_INTERDITES.forEach((k) => assert.ok(!(k in l), k));
  assert.deepStrictEqual([l.titre, l.client_nom, l.statut, l.version_calcul], ["Carnets facturiers", "Client fictif", "envoye", U.VERSION_CALCUL]);
  assert.strictEqual(U.VERSION_CALCUL, "1");
  assert.deepStrictEqual([l.carnets, l.cout, l.prix_total, l.resultat], [5, resultat.totaux.cout, resultat.totaux.prix_total, resultat.totaux.resultat_brut]);
  [l.carnets, l.cout, l.prix_total, l.resultat].forEach((n) => assert.ok(Number.isInteger(n)));
  assert.deepStrictEqual(l.entrees.moteur, entrees, "entrées EXACTES passées au moteur"); assert.deepStrictEqual(l.entrees.papiers, ["blanc", "rose"]); assert.strictEqual(l.entrees.calcule_le, "2026-11-29T10:00:00.000Z");
  assert.deepStrictEqual(l.tarifs_utilises, tarifs); assert.deepStrictEqual(l.resultat_detail, resultat);
  assert.notStrictEqual(l.tarifs_utilises, tarifs, "copie, pas la même référence");
  const vide = U.construireLigneDevis({ entrees, tarifs, resultat, titre: null, client: undefined });
  assert.strictEqual(vide.ok, true); assert.deepStrictEqual([vide.ligne.titre, vide.ligne.client_nom, vide.ligne.statut], ["", "", "brouillon"], "par défaut : vides, Brouillon");
});

test("construireLigneDevis : sans prix de vente, prix_total et resultat valent null ; statut inconnu, calcul absent ou en erreur, montants hors limites refusés", () => {
  const conv = U.entreesDepuisFormulaire(Object.assign({}, F1_FORM, { prixVente: "" }), null);
  const tarifs = U.assemblerTarifs({ papiers: PAPIERS, tarifs: TARIFS });
  const resultat = Calc.calculerDevis(conv.entrees, tarifs);
  assert.strictEqual(resultat.totaux.prix_total, null);
  const r = U.construireLigneDevis({ entrees: conv.entrees, tarifs, resultat });
  assert.deepStrictEqual([r.ok, r.ligne.prix_total, r.ligne.resultat], [true, null, null]);
  const { entrees } = f1();
  assert.strictEqual(U.construireLigneDevis({ entrees, tarifs, resultat, statut: "paye" }).ok, false);
  assert.strictEqual(U.construireLigneDevis({ entrees, tarifs, resultat: null }).ok, false);
  assert.strictEqual(U.construireLigneDevis({ entrees, tarifs, resultat: { ok: false, erreurs: [], totaux: null } }).ok, false);
  assert.strictEqual(U.construireLigneDevis({}).ok, false);
  const gros = clone(f1().resultat); gros.totaux.cout = 20000000000;
  assert.match(U.construireLigneDevis({ entrees, tarifs, resultat: gros }).erreur, /dépassent les limites/);
});

test("taille des JSON : comptée comme la base (jsonb::text, octets UTF-8) ; juste sous la limite acceptée, au-dessus refusée, marge de sécurité", () => {
  assert.strictEqual(U.tailleJsonbOctets({ a: 1, b: [1, 2] }), Buffer.byteLength('{"a": 1, "b": [1, 2]}'), "espaces comme jsonb");
  assert.strictEqual(U.tailleJsonbOctets({ t: "é€😀" }), Buffer.byteLength('{"t": "é€😀"}'), "octets UTF-8 et non caractères");
  assert.strictEqual(U.octetsUtf8("é€😀"), 2 + 3 + 4);
  assert.strictEqual(U.MAX_JSON_OCTETS, 65536); assert.ok(U.LIMITE_JSON_UTILE < U.MAX_JSON_OCTETS && U.LIMITE_JSON_UTILE >= 60000);
  const { entrees, tarifs, resultat } = f1();
  const avecNote = (octets) => { const t = clone(tarifs); t.note = ""; const base = U.tailleJsonbOctets(t); t.note = "x".repeat(octets - base); assert.strictEqual(U.tailleJsonbOctets(t), octets); return t; };
  const ok = U.construireLigneDevis({ entrees, tarifs: avecNote(U.LIMITE_JSON_UTILE), resultat }); assert.strictEqual(ok.ok, true, "pile à la limite utile : accepté");
  const trop = U.construireLigneDevis({ entrees, tarifs: avecNote(U.LIMITE_JSON_UTILE + 1), resultat }); assert.strictEqual(trop.ok, false); assert.match(trop.erreur, /trop volumineux/); assert.match(trop.erreur, /tarifs/); assert.ok(!/65536|jsonb|octet/i.test(trop.erreur), "message clair, pas technique");
  const e2 = clone(entrees); e2.note = "x".repeat(U.MAX_JSON_OCTETS); assert.match(U.construireLigneDevis({ entrees: e2, tarifs, resultat }).erreur, /saisies/);
  const r2 = clone(resultat); r2.note = "x".repeat(U.MAX_JSON_OCTETS); assert.match(U.construireLigneDevis({ entrees, tarifs, resultat: r2 }).erreur, /détail du calcul/);
  assert.strictEqual(U.construireLigneDevis({ entrees, tarifs: avecNote(U.MAX_JSON_OCTETS - 10), resultat }).ok, false, "même sous le plafond de la base, la marge protège");
});

test("nettoyerTexte : caractères de contrôle retirés, espaces réduits, coupé à 120 caractères sans casser un caractère ; titre et client tronqués dans la ligne", () => {
  assert.strictEqual(U.nettoyerTexte("a\tb\nc\u0000d\u0085e"), "a b c d e");
  assert.strictEqual(U.nettoyerTexte("  x   y  "), "x y"); assert.strictEqual(U.nettoyerTexte(null), ""); assert.strictEqual(U.nettoyerTexte(undefined), ""); assert.strictEqual(U.nettoyerTexte(42), "42");
  assert.strictEqual(U.nettoyerTexte("a".repeat(130)).length, 120); assert.strictEqual(U.MAX_TEXTE_DEVIS, 120);
  const emojis = U.nettoyerTexte("😀".repeat(130)); assert.strictEqual(Array.from(emojis).length, 120); assert.ok(!/[\uD800-\uDBFF]$/.test(emojis), "pas de demi-caractère");
  const { entrees, tarifs, resultat } = f1();
  const l = U.construireLigneDevis({ entrees, tarifs, resultat, titre: "T".repeat(300) + "\u0007", client: "C\u0000".repeat(200) }).ligne;
  assert.ok(Array.from(l.titre).length <= 120 && Array.from(l.client_nom).length <= 120); assert.ok(!/[\u0000-\u001F\u007F-\u009F]/.test(l.titre + l.client_nom));
});

test("ligneDuplication : « Copie de … » tronqué à 120, Brouillon, sans numero ni id ni dates, mêmes données et mêmes trois JSON", () => {
  const { entrees, tarifs, resultat } = f1();
  const src = Object.assign({ id: "u1", numero: 12, user_id: "x", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" }, U.construireLigneDevis({ entrees, tarifs, resultat, titre: "Carnets", client: "Client", statut: "accepte" }).ligne);
  const r = U.ligneDuplication(src); assert.strictEqual(r.ok, true);
  assert.strictEqual(r.ligne.titre, "Copie de Carnets"); assert.strictEqual(r.ligne.statut, "brouillon"); assert.strictEqual(r.ligne.client_nom, "Client");
  COLONNES_INTERDITES.forEach((k) => assert.ok(!(k in r.ligne), k));
  ["carnets", "cout", "prix_total", "resultat", "version_calcul", "entrees", "tarifs_utilises", "resultat_detail"].forEach((k) => assert.deepStrictEqual(r.ligne[k], src[k], k));
  assert.notStrictEqual(r.ligne.entrees, src.entrees);
  assert.strictEqual(Array.from(U.ligneDuplication(Object.assign({}, src, { titre: "L".repeat(120) })).ligne.titre).length, 120);
  assert.strictEqual(U.ligneDuplication(Object.assign({}, src, { titre: "" })).ligne.titre, "Copie de devis");
  assert.strictEqual(U.ligneDuplication({}).ok, false);
});

test("entreesVersFormulaire : un devis enregistré revient dans les champs ; papier supprimé ou désactivé = champ à choisir + liste, sans plantage", () => {
  const { entrees } = f1();
  const f = U.entreesVersFormulaire(entrees, ["blanc", "rose"]);
  assert.deepStrictEqual(f.papiersManquants, []);
  assert.deepStrictEqual([f.valeurs.carnets, f.valeurs.jeux, f.valeurs.poses, f.valeurs.surplus, f.valeurs.couvertureActif, f.valeurs.couverturePoses, f.valeurs.prixVente, f.valeurs.numerotation], ["5", "50", "18", "2", true, "20", "1400", true]);
  assert.deepStrictEqual(f.couches.map((c) => [c.nom, c.papier, c.modifie]), [["Détachable", "blanc", false], ["Souche", "rose", false]]);
  assert.deepStrictEqual(f.autres, [{ libelle: "Main-d'œuvre", montant: "300" }]);
  const retour = U.entreesDepuisFormulaire({ carnets: f.valeurs.carnets, jeux: f.valeurs.jeux, poses: f.valeurs.poses, surplus: f.valeurs.surplus, couches: f.couches, couverture: { actif: f.valeurs.couvertureActif, poses: f.valeurs.couverturePoses }, prixVente: f.valeurs.prixVente, autres: f.autres, numerotation: f.valeurs.numerotation }, null).entrees;
  assert.deepStrictEqual(retour, entrees, "le formulaire relu redonne EXACTEMENT les mêmes entrées pour le moteur");
  const m = U.entreesVersFormulaire(entrees, ["blanc"]);
  assert.deepStrictEqual(m.papiersManquants, [{ nom: "rose", index: 1 }]); assert.strictEqual(m.couches[1].papier, "", "le champ reste à choisir"); assert.strictEqual(m.couches[0].papier, "blanc");
  assert.strictEqual(U.entreesVersFormulaire(entrees, []).papiersManquants.length, 2);
  assert.strictEqual(U.entreesVersFormulaire({ couches: [{ nom: "Mon nom", papier: "blanc" }] }, ["blanc"]).couches[0].modifie, true);
  [null, undefined, {}, "x", [], { couches: "x", autres_charges: 3, couverture: 5 }].forEach((v) => { const r = U.entreesVersFormulaire(v, null); assert.ok(r.couches.length >= 1 && Array.isArray(r.autres)); });
  assert.deepStrictEqual(U.lireEntreesStockees({ moteur: { carnets: 1 }, papiers: ["a"], calcule_le: "d" }), { moteur: { carnets: 1 }, papiers: ["a"], calcule_le: "d" });
  assert.strictEqual(U.lireEntreesStockees({ carnets: 1, couches: [{ papier: "z" }] }).moteur.carnets, 1, "ancienne forme sans enveloppe tolérée");
  assert.deepStrictEqual(U.lireEntreesStockees(null).moteur, {});
});

test("entreesPourRecalcul et comparerResultats : prix suggéré des réglages d'aujourd'hui ; écarts de coût, prix, résultat et marge", () => {
  const { entrees, tarifs, resultat } = f1();
  const e = clone(entrees); e.prix = { mode: "marge", valeur: 5 };
  assert.strictEqual(U.entreesPourRecalcul(e, null).prix, undefined, "sans réglage, plus de suggestion ancienne");
  assert.deepStrictEqual(U.entreesPourRecalcul(e, { mode_prix: "marge", valeur_prix_bp: 2000, arrondi_prix: 25 }).prix, { mode: "marge", valeur: 20, arrondi: 25 });
  assert.deepStrictEqual(e.prix, { mode: "marge", valeur: 5 }, "l'original n'est pas modifié");
  const t2 = clone(tarifs); t2.calque.prix = 228;
  const c = U.comparerResultats(resultat, Calc.calculerDevis(entrees, t2));
  assert.deepStrictEqual(c.map((x) => x.cle), ["cout", "prix_total", "resultat_brut", "marge_ca_pct"]);
  assert.deepStrictEqual([c[0].ecart, c[1].ecart, c[2].ecart], [100, 0, -100]); assert.ok(c[3].ecart < 0);
  assert.strictEqual(U.comparerResultats(null, resultat)[0].ecart, null);
  assert.strictEqual(U.formatEcartFcfa(220), "+220" + NBSP + "F"); assert.strictEqual(U.formatEcartFcfa(-50).charAt(0), "-"); assert.strictEqual(U.formatEcartFcfa(null), "—");
  assert.strictEqual(U.formatEcartPoints(1.5), "+1,5" + NBSP + "points"); assert.strictEqual(U.formatEcartPoints(-0.5), "-0,5" + NBSP + "point");
});

test("recherche : % _ \\ échappés pour ilike, mis entre guillemets ; virgules et parenthèses tapées ne cassent pas le filtre ; vide = pas de filtre", () => {
  assert.strictEqual(U.echapperRecherche("50%_a\\b"), "50\\%\\_a\\\\b");
  assert.strictEqual(U.filtreRecherche("   "), null); assert.strictEqual(U.filtreRecherche(null), null); assert.strictEqual(U.filtreRecherche('""'), null);
  const f = U.filtreRecherche("50%"); assert.strictEqual(f, 'titre.ilike."%50\\\\%%",client_nom.ilike."%50\\\\%%"');
  assert.ok(U.filtreRecherche("a,b)(c_").includes('"%a,b)(c\\\\_%"'));
  assert.strictEqual((U.filtreRecherche('x"y').match(/"/g) || []).length, 4, "un guillemet tapé ne referme pas la citation");
});

test("formatDateFr : jj/mm/aaaa dans le fuseau du navigateur, avec heure facultative ; date illisible = tiret", () => {
  const d = new Date(2026, 10, 9, 8, 5);
  assert.strictEqual(U.formatDateFr(d.toISOString()), "09/11/2026"); assert.strictEqual(U.formatDateFr(d.toISOString(), true), "09/11/2026 à 8 h 05");
  ["n'importe quoi", null, undefined, ""].forEach((v) => assert.strictEqual(U.formatDateFr(v), "—"));
});

test("traduireErreurBase (devis) : limite de 2 000 devis, contraintes, devis disparu, droits, réseau, session ; jamais de message technique", () => {
  const t = (e, c) => U.traduireErreurBase(e, c || "devis");
  assert.match(t({ code: "P0001", message: "Limite atteinte : 2000 devis au maximum." }), /limite de 2 000 devis/);
  assert.match(t({ code: "23514", message: 'violates check constraint "imprimerie_devis_json_check"' }), /trop volumineux/);
  assert.match(t({ code: "23514", message: 'violates check constraint "imprimerie_devis_montants_check"' }), /dépassent les limites/);
  assert.match(t({ code: "23514", message: 'violates check constraint "imprimerie_devis_textes_check"' }), /120 caractères/);
  assert.match(t({ code: "23514", message: "check constraint other" }), /en dehors des limites/);
  assert.match(t({ code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" }), /n'existe plus/);
  assert.match(t({ code: "23505", message: 'duplicate key value violates unique constraint "imprimerie_devis_numero_unique"' }), /numéro du devis est déjà pris/);
  assert.match(t({ code: "42501", message: "new row violates row-level security policy" }), /Action non autorisée/);
  assert.match(t({ message: "Failed to fetch" }), /Pas de connexion internet/); assert.match(t({ message: "JWT expired" }), /session a expiré/);
  assert.match(t({ code: "XX000", message: "boom" }), /n'a pas pu être effectué/); assert.match(t(null), /n'a pas pu/);
  assert.match(t({ message: "boom" }, "suppression"), /suppression n'a pas pu/);
  ["Limite atteinte : 2000 devis", "imprimerie_devis_json_check", "imprimerie_devis_montants_check", "row-level security policy", "boom"].forEach((m) => { const r = t({ code: "P0001", message: m }); assert.ok(!/imprimerie_devis|row-level|boom|Limite atteinte/.test(r), r); });
  assert.match(U.traduireErreurBase({ message: "Limite atteinte : 100 papiers au maximum." }, "papier"), /limite de 100 papiers/, "papiers inchangé");
});

test("imprimerie-utils.js : les nouvelles fonctions ne construisent ni numero ni user_id et ne touchent ni écran ni stockage", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "imprimerie-utils.js"), "utf8");
  const bloc = src.slice(src.indexOf("Devis enregistrés : construction"), src.indexOf("Messages : erreurs du moteur")).replace(/\/\/.*$/gm, "");
  assert.ok(!/(^|[^\w.])(numero|user_id)\s*:/.test(bloc), "aucune clé numero ou user_id construite");
  assert.ok(!/localStorage|sessionStorage|document\.|window\./.test(bloc));
});

test("libelleLigneCout : « Papier — Détachable (blanc) » devient « Détachable — papier : blanc » ; autres lignes inchangées ; noms avec parenthèses", () => {
  const { entrees, tarifs, resultat } = f1();
  const lib = resultat.lignes.map((l) => U.libelleLigneCout(l, entrees.couches));
  assert.ok(lib.includes("Détachable — papier : blanc") && lib.includes("Souche — papier : rose")); assert.ok(!lib.some((t) => /^Papier — /.test(t)));
  resultat.lignes.filter((l) => !/^papier_/.test(l.code)).forEach((l) => assert.strictEqual(U.libelleLigneCout(l, entrees.couches), l.libelle));
  assert.strictEqual(U.libelleLigneCout({ code: "papier_1", libelle: "Papier — Détachable (Chimique blanc (A4))" }, [{ nom: "Détachable", papier: "Chimique blanc (A4)" }]), "Détachable — papier : Chimique blanc (A4)");
  assert.strictEqual(U.libelleLigneCout({ code: "papier_1", libelle: "Papier — Souche (rose)" }), "Souche — papier : rose", "sans les entrées : lecture du libellé");
  assert.strictEqual(U.libelleLigneCout({ code: "calque", libelle: "Calque" }), "Calque"); assert.strictEqual(U.libelleLigneCout(null), "");
  assert.strictEqual(resultat.lignes[0].libelle.startsWith("Papier — "), true, "la ligne du moteur n'est pas modifiée");
});

// ====================== PR G : informations de l'en-tête des devis ======================
const ENTETE_COLS = ["entreprise_nom", "entreprise_telephone", "entreprise_adresse", "entreprise_mentions", "devis_validite_jours", "devis_conditions"];
const FICTIF = { nom: "Imprimerie Exemple", telephone: "00 00 00 00", adresse: "Rue Exemple", mentions: "RCCM exemple\nIFU exemple", validite: "30", conditions: "Acompte exemple\nDélai exemple" };

test("enteteDepuisFormulaire : six colonnes exactement, jamais user_id, compteur_devis ni dates ; champs vides = null ; validité en entier", () => {
  const r = U.enteteDepuisFormulaire(FICTIF); assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(Object.keys(r.ligne), ENTETE_COLS); ["user_id", "compteur_devis", "created_at", "updated_at", "id"].forEach((k) => assert.ok(!(k in r.ligne), k));
  assert.deepStrictEqual(r.ligne, { entreprise_nom: "Imprimerie Exemple", entreprise_telephone: "00 00 00 00", entreprise_adresse: "Rue Exemple", entreprise_mentions: "RCCM exemple\nIFU exemple", devis_validite_jours: 30, devis_conditions: "Acompte exemple\nDélai exemple" });
  const vide = U.enteteDepuisFormulaire({}); assert.strictEqual(vide.ok, true); assert.deepStrictEqual(Object.values(vide.ligne), [null, null, null, null, null, null], "tout vide = six null");
  const blancs = U.enteteDepuisFormulaire({ nom: "   ", telephone: "\t", adresse: "\n", mentions: " \n ", validite: " ", conditions: "" }); assert.deepStrictEqual(Object.values(blancs.ligne), [null, null, null, null, null, null], "espaces seuls = null");
  [undefined, null, 5, "x"].forEach((v) => assert.strictEqual(U.enteteDepuisFormulaire(v).ok, true));
  assert.strictEqual(U.enteteDepuisFormulaire({ validite: "1 0" }).ligne.devis_validite_jours, 10, "espaces dans le nombre ignorés (comme les autres champs numériques)");
});
test("enteteDepuisFormulaire : validité de 1 à 365 (0, 366, négatif, décimale, texte refusés) ; erreur nommée, aucune ligne", () => {
  ["1", "30", "365", " 365 "].forEach((v) => assert.strictEqual(U.enteteDepuisFormulaire({ validite: v }).ok, true, v));
  ["0", "366", "-5", "2,5", "abc", "1e2", "99999999999999999999"].forEach((v) => { const r = U.enteteDepuisFormulaire({ validite: v }); assert.strictEqual(r.ok, false, v); assert.strictEqual(r.ligne, null); assert.match(r.erreurs.validite, /^Validité : /); });
  assert.match(U.enteteDepuisFormulaire({ validite: "0" }).erreurs.validite, /au moins 1/); assert.match(U.enteteDepuisFormulaire({ validite: "366" }).erreurs.validite, /au plus 365/);
});
test("enteteDepuisFormulaire : textes coupés aux limites de la base (120, 60, 200, 300, 500 caractères) et nettoyés des caractères de contrôle ; sauts de ligne gardés seulement dans mentions et conditions", () => {
  const r = U.enteteDepuisFormulaire({ nom: "n".repeat(130), telephone: "1".repeat(70), adresse: "a".repeat(210), mentions: "m".repeat(310), conditions: "c".repeat(510), validite: "10" }).ligne;
  assert.deepStrictEqual([r.entreprise_nom.length, r.entreprise_telephone.length, r.entreprise_adresse.length, r.entreprise_mentions.length, r.devis_conditions.length], [120, 60, 200, 300, 500]);
  const emojis = U.enteteDepuisFormulaire({ nom: "😀".repeat(130), mentions: "😀".repeat(310) }).ligne; assert.strictEqual(Array.from(emojis.entreprise_nom).length, 120); assert.strictEqual(Array.from(emojis.entreprise_mentions).length, 300);
  const sale = U.enteteDepuisFormulaire({ nom: "a\tb\nc\u0000d\u0007e", telephone: "1\n2", adresse: "x\ry", mentions: "l1\r\nl2\rl3\tfin\u0007\u0085", conditions: "  a  \n\n  b\n\n\n" }).ligne;
  assert.strictEqual(sale.entreprise_nom, "a b c d e"); assert.strictEqual(sale.entreprise_telephone, "1 2"); assert.strictEqual(sale.entreprise_adresse, "x y", "une ligne : aucun saut de ligne");
  assert.strictEqual(sale.entreprise_mentions, "l1\nl2\nl3 fin", "sauts de ligne gardés (\\r\\n et \\r deviennent \\n), tabulation et contrôle retirés"); assert.strictEqual(sale.devis_conditions, "a\n\nb");
  [sale.entreprise_nom, sale.entreprise_telephone, sale.entreprise_adresse].forEach((t) => assert.ok(!/[\u0000-\u001F\u007F-\u009F]/.test(t))); [sale.entreprise_mentions, sale.devis_conditions].forEach((t) => assert.ok(!/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/.test(t)));
  assert.strictEqual(U.nettoyerTexteLong("a\nb", 3), "a\nb"); assert.strictEqual(U.nettoyerTexteLong("a\nb", 2), "a"); assert.strictEqual(U.nettoyerTexteLong(null, 5), "");
});
test("formulaireDepuisEntete : ligne -> champs texte ; colonnes absentes ou nulles = champs vides ; aller-retour stable", () => {
  const ligne = U.enteteDepuisFormulaire(FICTIF).ligne;
  assert.deepStrictEqual(U.formulaireDepuisEntete(ligne), FICTIF); assert.deepStrictEqual(U.enteteDepuisFormulaire(U.formulaireDepuisEntete(ligne)).ligne, ligne);
  const vide = { nom: "", telephone: "", adresse: "", mentions: "", validite: "", conditions: "" };
  [null, undefined, {}, "x", { surplus_defaut: 2 }, { entreprise_nom: null, devis_validite_jours: null }, { devis_validite_jours: "30" }].forEach((v) => assert.deepStrictEqual(U.formulaireDepuisEntete(v), vide));
});
test("colonneAbsente et traduireErreurBase(« entete ») : colonnes pas encore créées = « Cette fonction n'est pas encore activée dans votre base. » ; autres erreurs en français ; jamais de texte technique", () => {
  const absentes = [{ code: "PGRST204", message: "Could not find the 'entreprise_nom' column of 'imprimerie_reglages' in the schema cache" }, { code: "42703", message: "column imprimerie_reglages.entreprise_nom does not exist" }, { message: 'column "devis_conditions" of relation "imprimerie_reglages" does not exist' }, { message: "Could not find the 'x' column of 'y' in the schema cache" }];
  absentes.forEach((e) => { assert.strictEqual(U.colonneAbsente(e), true); assert.strictEqual(U.traduireErreurBase(e, "entete"), "Cette fonction n'est pas encore activée dans votre base."); });
  [{ code: "42501", message: "permission denied" }, { code: "23514", message: "check constraint" }, { message: "Failed to fetch" }, null, undefined, {}].forEach((e) => assert.strictEqual(U.colonneAbsente(e), false));
  assert.match(U.traduireErreurBase({ code: "23514", message: 'violates check constraint "imprimerie_reglages_entete_chk"' }, "entete"), /en dehors des limites/);
  assert.match(U.traduireErreurBase({ code: "42501", message: "row-level security" }, "entete"), /Action non autorisée/); assert.match(U.traduireErreurBase({ message: "Failed to fetch" }, "entete"), /Pas de connexion internet/);
  assert.match(U.traduireErreurBase({ code: "XX000", message: "boom" }, "entete"), /n'a pas pu être effectué/);
  assert.ok(!/PGRST|schema cache|column|does not exist/i.test(U.traduireErreurBase(absentes[0], "entete")));
  assert.notStrictEqual(U.traduireErreurBase(absentes[0], "lecture"), "Cette fonction n'est pas encore activée dans votre base.", "message réservé à l'enregistrement de l'en-tête");
});
