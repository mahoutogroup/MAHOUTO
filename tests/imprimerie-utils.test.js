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
const CalcE = require("../imprimerie-calc");
const PAPIERS_E = { blanc: { mode: "feuille", prix: 42 }, rose: { mode: "feuille", prix: 45 } };
const TARIFS_E = { papiers: PAPIERS_E, couverture: { mode: "feuille", prix: 110 }, calque: { mode: "global", prix: 128 }, plaque: { mode: "global", prix: 450 }, impression: { mode: "tranche", taille: 1000, prix: 900 }, numerotation: { mode: "tranche", taille: 1000, prix: 800 }, finition: { paliers: [{ jusqua: 10, prix: 1800 }, { jusqua: 20, prix: 4500 }] }, coupe: { mode: "paliers", paliers: [{ jusqua: 500, prix: 400 }, { jusqua: 1000, prix: 900 }] }, saisie: { prix: 400 } };
const ENTREES_E = { carnets: 5, jeux_par_carnet: 50, poses_manuel: 18, surplus: 2, couches: [{ nom: "Détachable", papier: "blanc" }, { nom: "Souche", papier: "rose" }], couverture: { active: true, poses: 20 }, prix_vente_unitaire: 1400, autres_charges: [{ libelle: "Main-d'œuvre", montant: 300 }] };
const base = (o) => Object.assign({ titre: "Carnets école", client: "Client fictif", statut: "brouillon", entrees: ENTREES_E, tarifs: TARIFS_E, resultat: CalcE.calculerDevis(ENTREES_E, TARIFS_E) }, o || {});
test("nettoyerTexte : retire les caractères de contrôle et les espaces en trop, tronque sans couper un caractère ; non-texte = vide", () => {
  assert.strictEqual(U.nettoyerTexte("  Carnets \u0007 école \n\t suite  ", 120), "Carnets école suite");
  assert.strictEqual(U.nettoyerTexte("abcdef", 3), "abc"); assert.strictEqual(U.nettoyerTexte("😀😀😀😀", 2), "😀😀"); assert.strictEqual(U.nettoyerTexte(null, 5), ""); assert.strictEqual(U.nettoyerTexte(42, 5), "");
});
test("tailleJsonb : jamais inférieure à la taille réelle du texte JSON (octets UTF-8) ; compte les accents sur 2 octets", () => {
  [{ a: 1, b: [1, 2, { c: "é€😀" }], d: null, e: true }, "é", [], {}, [[]], { "clé": "valeur" }].forEach((v) => assert.ok(U.tailleJsonb(v) >= Buffer.byteLength(JSON.stringify(v), "utf8"), JSON.stringify(v)));
  assert.strictEqual(U.tailleJsonb("é"), 4); assert.strictEqual(U.tailleJsonb({ a: 1, b: 2 }), Buffer.byteLength('{"a": 1, "b": 2}'));
});
test("construireLigneDevis : colonnes exactes, jamais numero/user_id/dates ; montants et résultat recopiés du moteur ; version ; copie JSON pure", () => {
  const r = U.construireLigneDevis(base()), l = r.ligne;
  assert.ok(r.ok); assert.strictEqual(JSON.stringify(Object.keys(l).sort()), JSON.stringify(["carnets", "client_nom", "cout", "entrees", "prix_total", "resultat", "resultat_detail", "statut", "tarifs_utilises", "titre", "version_calcul"]));
  assert.strictEqual(l.cout, 5580 + 300); assert.strictEqual(l.carnets, 5); assert.strictEqual(l.version_calcul, U.VERSION_CALCUL); assert.strictEqual(l.statut, "brouillon");
  assert.strictEqual(l.resultat_detail.totaux.cout, l.cout); assert.strictEqual(JSON.stringify(l.entrees), JSON.stringify(ENTREES_E)); assert.notStrictEqual(l.entrees, ENTREES_E, "copie");
  const t = U.construireLigneDevis(base({ statut: undefined, titre: "x".repeat(300) })); assert.strictEqual(t.ligne.statut, "brouillon"); assert.strictEqual(t.ligne.titre.length, 120);
});
test("construireLigneDevis : refuse un calcul invalide, un statut inconnu, des entrées absentes, un devis trop volumineux (message français, aucun envoi)", () => {
  const invalide = CalcE.calculerDevis(Object.assign({}, ENTREES_E, { carnets: 0 }), TARIFS_E);
  [base({ resultat: invalide }), base({ resultat: null }), base({ statut: "paye" }), base({ entrees: null }), U.construireLigneDevis(null)].forEach((p) => { const r = p && p.ok !== undefined ? p : U.construireLigneDevis(p); assert.ok(!r.ok && r.ligne === null && r.erreurs.length && r.erreurs.every((e) => /[a-zé]/.test(e))); });
  const gros = base({ entrees: Object.assign({}, ENTREES_E, { autres_charges: Array.from({ length: 2000 }, (_, i) => ({ libelle: "Charge numéro " + i + " ".repeat(10) + "é", montant: 1 })) }) });
  const r = U.construireLigneDevis(gros); assert.ok(!r.ok); assert.ok(/trop volumineux/.test(r.erreurs[0]));
  const un = U.construireLigneDevis(base({ resultat: Object.assign({}, base().resultat, { totaux: Object.assign({}, base().resultat.totaux, { cout: 1e12 }) }) })); assert.ok(!un.ok && /dépasse la limite/.test(un.erreurs[0]));
});
test("ligneDepuisDevisStocke : « Copie de … », brouillon, sans numero ni identifiant ; devis incomplet refusé", () => {
  const stocke = Object.assign({ id: "d1", numero: 12, user_id: "u", created_at: "x", updated_at: "y" }, U.construireLigneDevis(base({ statut: "accepte" })).ligne);
  const r = U.ligneDepuisDevisStocke(stocke, { prefixe: "Copie de ", statut: "brouillon" });
  assert.ok(r.ok); assert.strictEqual(r.ligne.titre, "Copie de Carnets école"); assert.strictEqual(r.ligne.statut, "brouillon"); ["id", "numero", "user_id", "created_at", "updated_at"].forEach((k) => assert.ok(!(k in r.ligne), k));
  assert.strictEqual(U.ligneDepuisDevisStocke(Object.assign({}, stocke, { titre: "y".repeat(120) }), { prefixe: "Copie de " }).ligne.titre.length, 120);
  assert.ok(!U.ligneDepuisDevisStocke({ titre: "a", entrees: {}, resultat_detail: null }).ok); assert.ok(!U.ligneDepuisDevisStocke(null).ok);
});
test("resultatStockeValide : accepte un résultat du moteur, refuse tout le reste", () => {
  assert.ok(U.resultatStockeValide(base().resultat)); [null, {}, { ok: false }, { ok: true, totaux: {}, lignes: [] }, "x", 3].forEach((v) => assert.ok(!U.resultatStockeValide(v)));
});
test("formulaireDepuisEntrees : aller-retour avec entreesDepuisFormulaire (les entrées retrouvées sont celles enregistrées) ; papier disparu = champ vide + message", () => {
  const f = U.formulaireDepuisEntrees(ENTREES_E, ["blanc", "rose"]); assert.deepStrictEqual(f.avertissements, []);
  const retour = U.entreesDepuisFormulaire(f.form, null); assert.ok(retour.ok, JSON.stringify(retour.erreurs));
  assert.strictEqual(JSON.stringify(retour.entrees), JSON.stringify(ENTREES_E));
  const sans = U.formulaireDepuisEntrees(ENTREES_E, ["blanc"]); assert.strictEqual(sans.form.couches[1].papier, ""); assert.strictEqual(sans.form.couches[0].papier, "blanc"); assert.deepStrictEqual(sans.avertissements, ["Le papier « rose » n'existe plus : choisissez-en un autre."]);
  const deux = U.formulaireDepuisEntrees({ couches: [{ nom: "A", papier: "x" }, { nom: "B", papier: "x" }] }, []); assert.strictEqual(deux.avertissements.length, 1, "un seul message par papier");
  const vide = U.formulaireDepuisEntrees(null, null); assert.strictEqual(vide.form.carnets, ""); assert.deepStrictEqual(vide.form.couches, []); assert.strictEqual(vide.form.numerotation, true);
  assert.strictEqual(U.formulaireDepuisEntrees({ numerotation: false }, []).form.numerotation, false);
  const nom = U.formulaireDepuisEntrees({ couches: [{ nom: "Mon nom", papier: "" }, { nom: "Souche", papier: "" }] }, []); assert.strictEqual(nom.form.couches[0].modifie, true);
});
test("filtreRechercheDevis : vide = null ; % _ \\ jamais des jokers ; guillemets et virgules sans casser le filtre ; 60 caractères au plus", () => {
  assert.strictEqual(U.filtreRechercheDevis("   "), null); assert.strictEqual(U.filtreRechercheDevis(null), null);
  assert.strictEqual(U.filtreRechercheDevis("école"), 'titre.ilike."%école%",client_nom.ilike."%école%"');
  const j = U.filtreRechercheDevis("100%_ok"); assert.ok(j.includes('"%100\\\\%\\\\_ok%"'), j);
  const q = U.filtreRechercheDevis('a"b,c(d)\\'); assert.ok(q.includes('"%a\\"b,c(d)\\\\\\\\%"'), q);
  assert.strictEqual(U.filtreRechercheDevis("a".repeat(100)).split(",")[0].length, "titre.ilike.".length + 64);
  // vérification de bout en bout : on retire les guillemets PostgREST puis l'échappement LIKE
  const motif = /ilike\."%(.*)%",client_nom/.exec(q)[1].replace(/\\(.)/g, "$1"); assert.strictEqual(motif, 'a"b,c(d)\\\\'.replace(/\\\\/, "\\\\"));
});
test("formatDateHeure et comparerResultats", () => {
  assert.strictEqual(U.formatDateHeure("nimporte quoi"), ""); assert.strictEqual(U.formatDateHeure(null), ""); assert.ok(/^\d\d\/\d\d\/2026 \d\d:\d\d$/.test(U.formatDateHeure("2026-11-28T14:05:00Z")));
  const a = base().resultat, b = CalcE.calculerDevis(ENTREES_E, Object.assign({}, TARIFS_E, { plaque: { mode: "global", prix: 1000 } }));
  const c = U.comparerResultats(a, b); assert.strictEqual(c.length, 4); assert.deepStrictEqual([c[0].libelle, c[0].avant, c[0].apres, c[0].ecart], ["Coût de revient", 5880, 6430, 550]);
  assert.strictEqual(c[2].ecart, -550); assert.strictEqual(c[3].pourcent, true); assert.strictEqual(U.comparerResultats(null, null)[0].ecart, null);
});
test("traduireErreurBase « devis » : limite de 2 000, trop volumineux, montant, valeur hors limites, devis disparu ; aucun texte technique", () => {
  const t = (e) => U.traduireErreurBase(e, "devis");
  assert.ok(t({ message: "Limite atteinte : 2000 devis par compte." }).includes(U.formatNombre(2000)));
  assert.ok(/trop volumineux/.test(t({ code: "23514", message: 'violates check constraint "imprimerie_devis_json_check"' })));
  assert.ok(/montant/.test(t({ code: "23514", message: 'violates check constraint "imprimerie_devis_montants_check"' })));
  assert.ok(/limites/.test(t({ code: "23514", message: "violates check constraint x" }))); assert.ok(/n'existe plus/.test(t({ code: "PGRST116", message: "0 rows" })));
  [{ message: "boom" }, new Error("Failed to fetch"), null].forEach((e) => assert.ok(!/boom|Failed|fetch|PGRST/.test(t(e))));
});
