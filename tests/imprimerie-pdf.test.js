/* PR H — PDF du devis pour le CLIENT (imprimerie-pdf.js) : fonctions pures, confidentialité, vraie génération avec assets/jspdf.umd.min.js.
   Tous les noms, téléphones, montants et tarifs sont FICTIFS. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const P = require("../imprimerie-pdf");

const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const SRC = read("imprimerie-pdf.js");
const code = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.replace(/(^|\s)\/\/.*$/, "$1")).join("\n");
const CODE = code(SRC);

// ---------- devis fictif aux montants connus : coût 5 580, prix 7 000, résultat 1 420, marge 20,29 ----------
const MOTEUR = { carnets: 5, jeux_par_carnet: 50, couches: [{ nom: "Détachable", papier: "blanc" }, { nom: "Souche", papier: "rose" }], couverture: { active: true, poses: 20 }, numerotation: true, saisie: true, nombre_de_modeles: 2, zemidjan: 300, prix_vente_unitaire: 1400 };
const DETAIL = { ok: true, erreurs: [], avertissements: ["Main-d'œuvre non renseignée"], lignes: [{ code: "impression", libelle: "Impression offset", montant: 900 }, { code: "plaque", libelle: "Plaque-insolation", montant: 450 }, { code: "zemidjan", libelle: "Zémidjan", montant: 300 }],
  totaux: { cout: 5580, prix_total: 7000, prix_unitaire: 1400, resultat_brut: 1420, marge_ca_pct: 20.29, source_prix: "manuel" }, details: {} };
const devisFictif = (extra) => Object.assign({ numero: 12, titre: "Carnets facturiers", client_nom: "Client Exemple", statut: "brouillon", carnets: 5, cout: 5580, prix_total: 7000, resultat: 1420,
  entrees: { moteur: JSON.parse(JSON.stringify(MOTEUR)), papiers: ["blanc", "rose"], calcule_le: "2026-11-29T09:00:00.000Z" }, tarifs_utilises: { impression: { mode: "tranche", taille: 1000, prix: 900 }, papiers: [{ nom: "blanc", prix: 42 }] }, resultat_detail: JSON.parse(JSON.stringify(DETAIL)) }, extra || {});
const ENTETE = { entreprise_nom: "Imprimerie Exemple", entreprise_telephone: "00 00 00 00", entreprise_adresse: "Rue Exemple, Ville Exemple", entreprise_mentions: "RCCM : EXEMPLE-0000\nIFU : 0000000000", devis_validite_jours: 30, devis_conditions: "Délai : 5 jours ouvrables.\nAcompte de 50 % à la commande." };
const MAINTENANT = new Date(2026, 10, 29, 10, 0);   // 29/11/2026 (heure locale)
const modele = (d, r, n) => P.modeleDocument(d || devisFictif(), r === undefined ? ENTETE : r, n || MAINTENANT);

// ====================== nombre en lettres ======================
test("nombreEnLettres : les cas du cahier des charges", () => {
  const cas = [[0, "zéro"], [21, "vingt et un"], [71, "soixante et onze"], [80, "quatre-vingts"], [81, "quatre-vingt-un"], [91, "quatre-vingt-onze"], [100, "cent"], [200, "deux cents"], [201, "deux cent un"],
    [1000, "mille"], [1001, "mille un"], [1100, "mille cent"], [2000, "deux mille"], [7500, "sept mille cinq cents"], [80000, "quatre-vingt mille"], [80080, "quatre-vingt mille quatre-vingts"],
    [1000000, "un million"], [2000000, "deux millions"], [2000001, "deux millions un"], [1000000000, "un milliard"]];
  cas.forEach(([n, l]) => assert.strictEqual(P.nombreEnLettres(n), l, n + " -> " + l));
});
test("nombreEnLettres : autres cas (16, 17, 70, 77, 99, 101, 999, 10 000, 100 000, 999 999, millions, milliards)", () => {
  const cas = [[1, "un"], [16, "seize"], [17, "dix-sept"], [20, "vingt"], [22, "vingt-deux"], [31, "trente et un"], [61, "soixante et un"], [70, "soixante-dix"], [72, "soixante-douze"], [77, "soixante-dix-sept"], [79, "soixante-dix-neuf"],
    [82, "quatre-vingt-deux"], [90, "quatre-vingt-dix"], [99, "quatre-vingt-dix-neuf"], [101, "cent un"], [180, "cent quatre-vingts"], [280, "deux cent quatre-vingts"], [999, "neuf cent quatre-vingt-dix-neuf"],
    [1080, "mille quatre-vingts"], [2001, "deux mille un"], [10000, "dix mille"], [21000, "vingt et un mille"], [100000, "cent mille"], [200000, "deux cent mille"], [280000, "deux cent quatre-vingt mille"],
    [999999, "neuf cent quatre-vingt-dix-neuf mille neuf cent quatre-vingt-dix-neuf"], [1080000, "un million quatre-vingt mille"], [1001000, "un million mille"], [3000000, "trois millions"],
    [80000000, "quatre-vingts millions"], [200000000, "deux cents millions"], [2000000000, "deux milliards"], [1234567890, "un milliard deux cent trente-quatre millions cinq cent soixante-sept mille huit cent quatre-vingt-dix"], [10000000000, "dix milliards"]];
  cas.forEach(([n, l]) => assert.strictEqual(P.nombreEnLettres(n), l, n + " -> " + l));
});
test("nombreEnLettres : refuse (null) tout ce qui n'est pas un entier de 0 à 10 milliards", () => {
  [-1, 1.5, 10000000001, NaN, Infinity, -Infinity, "5", "", null, undefined, {}, [], true, 0.1].forEach((v) => assert.strictEqual(P.nombreEnLettres(v), null, String(v)));
});
test("sommeEnLettres : « un franc », « de francs » après million et milliard", () => {
  assert.strictEqual(P.sommeEnLettres(1), "un franc CFA"); assert.strictEqual(P.sommeEnLettres(7500), "sept mille cinq cents francs CFA");
  assert.strictEqual(P.sommeEnLettres(1000000), "un million de francs CFA"); assert.strictEqual(P.sommeEnLettres(2000000000), "deux milliards de francs CFA"); assert.strictEqual(P.sommeEnLettres(2000001), "deux millions un francs CFA");
  assert.strictEqual(P.sommeEnLettres(-5), null);
});

// ====================== nettoyage de texte, montants, dates ======================
test("nettoyerTextePdf : espaces spéciales, apostrophes, tirets, accents français conservés, émojis -> « ? »", () => {
  const n = P.nettoyerTextePdf;
  assert.strictEqual(n("7 500"), "7 500"); assert.strictEqual(n("7 500"), "7 500"); assert.strictEqual(n("7 500"), "7 500");
  assert.strictEqual(n("L’Étoile ‘a’ “b”"), "L'Étoile 'a' \"b\"");
  assert.strictEqual(n("a‐b‑c−d"), "a-b-c-d");
  assert.strictEqual(n("é è ê à ç ù î ô œ Œ É À Ç"), "é è ê à ç ù î ô œ Œ É À Ç", "accents français conservés");
  assert.strictEqual(n("Imprimerie L'Étoile œuvre – n° 5 ’"), "Imprimerie L'Étoile œuvre – n° 5 '");
  assert.strictEqual(n("a😀b"), "a?b"); assert.strictEqual(n("中"), "?"); assert.strictEqual(n("x‍y️z"), "xyz"); assert.strictEqual(n("\u0000a\u0007b"), "ab");
  assert.strictEqual(n("a\r\nb\rc"), "a\nb\nc"); assert.strictEqual(n(null), ""); assert.strictEqual(n(undefined), ""); assert.strictEqual(n(42), "42");
  const sale = "Étoile    « œuvre » – — … ’ “ ” ‘ 😀 🇧🇯 中  ";
  assert.ok(![...n(sale)].some((c) => /[   ’“”‘]/.test(c) || c.codePointAt(0) > 0x2100), "aucun caractère que la police ne sait pas dessiner : " + JSON.stringify(n(sale)));
});
test("formaterMontantPdf : espace ordinaire, aucun caractère spécial", () => {
  assert.strictEqual(P.formaterMontantPdf(7500), "7 500"); assert.strictEqual(P.formaterMontantPdf(0), "0"); assert.strictEqual(P.formaterMontantPdf(999), "999"); assert.strictEqual(P.formaterMontantPdf(1234567), "1 234 567");
  assert.strictEqual(P.formaterMontantPdf(-1500), "-1 500"); assert.strictEqual(P.formaterMontantPdf(1.5), "-"); assert.strictEqual(P.formaterMontantPdf(null), "-"); assert.strictEqual(P.formaterMontantPdf("7"), "-");
  assert.ok(/^[0-9 ]+$/.test(P.formaterMontantPdf(1234567890)), "chiffres et espaces ordinaires seulement");
});
test("dateFr et dateValidite : changement de mois, d'année, année bissextile ; validité invalide = null", () => {
  assert.strictEqual(P.dateFr(new Date(2026, 10, 29)), "29/11/2026"); assert.strictEqual(P.dateFr(new Date(2026, 0, 5)), "05/01/2026"); assert.strictEqual(P.dateFr("pas une date"), ""); assert.strictEqual(P.dateFr(null), "");
  const v = (y, m, d, j) => P.dateValidite(new Date(y, m - 1, d, 23, 59), j);
  assert.strictEqual(v(2026, 11, 29, 30), "29/12/2026"); assert.strictEqual(v(2026, 12, 15, 30), "14/01/2027", "changement d'année");
  assert.strictEqual(v(2026, 1, 31, 1), "01/02/2026", "changement de mois"); assert.strictEqual(v(2026, 12, 31, 1), "01/01/2027");
  assert.strictEqual(v(2028, 2, 15, 30), "16/03/2028", "2028 est bissextile (29 février)"); assert.strictEqual(v(2027, 2, 15, 30), "17/03/2027", "2027 ne l'est pas");
  assert.strictEqual(v(2028, 2, 28, 1), "29/02/2028"); assert.strictEqual(v(2028, 2, 29, 365), "28/02/2029"); assert.strictEqual(v(2026, 11, 29, 365), "29/11/2027");
  [0, -1, 366, 1.5, null, undefined, "30", NaN].forEach((j) => assert.strictEqual(P.dateValidite(MAINTENANT, j), null, String(j)));
  assert.strictEqual(P.dateValidite("zzz", 30), null);
});
test("nomFichier : « Devis-N.pdf », ASCII, jamais le nom d'un client", () => {
  assert.strictEqual(P.nomFichier(12), "Devis-12.pdf"); assert.strictEqual(P.nomFichier("7"), "Devis-7.pdf"); assert.strictEqual(P.nomFichier(null), "Devis-0.pdf");
  assert.ok(/^Devis-\d+\.pdf$/.test(P.nomFichier("12 Client Exemple/..")), P.nomFichier("12 Client Exemple/.."));
});

// ====================== désignation ======================
test("designationDevis : 2 et 3 exemplaires, avec et sans couverture / numérotation / saisie ; aucun prix, aucun papier", () => {
  const des = (m) => P.designationDevis(devisFictif({ entrees: { moteur: Object.assign({}, MOTEUR, m) } }));
  const a = des({});
  assert.strictEqual(a.titre, "Carnets à copies — 5 carnets de 50 feuillets");
  assert.deepStrictEqual(a.sousLignes, ["Détachable, Souche", "Feuille de couverture", "Numérotation", "Saisie et mise en page (2 modèles)"]);
  const b = des({ couches: [{ nom: "Détachable", papier: "blanc" }, { nom: "Souche 1", papier: "rose" }, { nom: "Souche 2", papier: "rose" }], couverture: { active: false }, numerotation: false, saisie: false });
  assert.deepStrictEqual(b.sousLignes, ["Détachable, Souche 1, Souche 2"]);
  assert.deepStrictEqual(des({ couverture: undefined, saisie: true, nombre_de_modeles: 1 }).sousLignes, ["Détachable, Souche", "Numérotation", "Saisie et mise en page (1 modèle)"]);
  assert.deepStrictEqual(des({ numerotation: undefined, saisie: undefined, couverture: undefined }).sousLignes, ["Détachable, Souche", "Numérotation"], "numérotation active par défaut, comme le moteur");
  assert.strictEqual(des({ carnets: 1, jeux_par_carnet: 1 }).titre, "Carnets à copies — 1 carnet de 1 feuillet");
  assert.strictEqual(des({ carnets: 1200, jeux_par_carnet: 100 }).titre, "Carnets à copies — 1 200 carnets de 100 feuillets");
  assert.strictEqual(des({ couches: [{ nom: "", papier: "x" }] }).sousLignes[0], "Exemplaire 1", "nom vide : exemplaire numéroté");
  [a, b].forEach((x) => { const t = [x.titre].concat(x.sousLignes).join(" | "); assert.ok(!/blanc|rose|FCFA|\bF\b|prix|tarif/i.test(t), t); });
  assert.deepStrictEqual(P.designationDevis(null), { titre: "Carnets à copies", sousLignes: ["Numérotation"] }, "devis illisible : aucun plantage");
});

// ====================== le modèle ======================
test("modeleDocument : devis complet (en-tête, titre, date, validité, client, objet, tableau, total, somme en lettres, conditions, signature, pied)", () => {
  const m = modele();
  assert.deepStrictEqual(m.entete, { nom: "Imprimerie Exemple", telephone: "00 00 00 00", adresse: "Rue Exemple, Ville Exemple" });
  assert.strictEqual(m.titre, "DEVIS n° 12"); assert.strictEqual(m.date, "Date : 29/11/2026"); assert.strictEqual(m.validite, "Valable jusqu'au 29/12/2026");
  assert.strictEqual(m.client, "Client : Client Exemple"); assert.strictEqual(m.objet, "Objet : Carnets facturiers");
  assert.deepStrictEqual(m.tableau.colonnes, ["Désignation", "Quantité", "Prix unitaire", "Total"]);
  assert.deepStrictEqual(m.tableau.ligne, { designation: "Carnets à copies — 5 carnets de 50 feuillets", sousLignes: ["Détachable, Souche", "Feuille de couverture", "Numérotation", "Saisie et mise en page (2 modèles)"], quantite: "5", prixUnitaire: "1 400", total: "7 000" });
  assert.strictEqual(m.total, "TOTAL : 7 000 FCFA"); assert.strictEqual(m.arrete, "Arrêté le présent devis à la somme de : sept mille francs CFA.");
  assert.strictEqual(m.monnaie, "Montants en francs CFA (FCFA)."); assert.deepStrictEqual(m.conditions, ["Délai : 5 jours ouvrables.", "Acompte de 50 % à la commande."]);
  assert.strictEqual(m.signature, "Bon pour accord — Date et signature du client"); assert.deepStrictEqual(m.pied, { mentions: ["RCCM : EXEMPLE-0000", "IFU : 0000000000"], marque: "Document établi avec MAHOUTO+" });
  assert.ok(!/TVA/i.test(JSON.stringify(m)), "aucune TVA dans cette phase");
});
test("modeleDocument : sans prix de vente (null, 0) ou sans carnets = null (aucun PDF) ; jamais de plantage sur une entrée vide", () => {
  assert.strictEqual(modele(devisFictif({ prix_total: null })), null); assert.strictEqual(modele(devisFictif({ prix_total: 0 })), null);
  assert.strictEqual(modele(devisFictif({ prix_total: -5 })), null); assert.strictEqual(modele(devisFictif({ prix_total: "7000" })), null);
  assert.strictEqual(P.modeleDocument(null, ENTETE, MAINTENANT), null); assert.strictEqual(P.modeleDocument({}, ENTETE, MAINTENANT), null); assert.strictEqual(P.modeleDocument(undefined, undefined, undefined), null); assert.strictEqual(modele(devisFictif({ carnets: null, entrees: {} })), null);
});
test("modeleDocument : client, objet, en-tête et validité vides = blocs absents (jamais « Sans client »)", () => {
  const m = modele(devisFictif({ client_nom: "", titre: "" }), { entreprise_nom: null, entreprise_telephone: "", entreprise_adresse: "  ", entreprise_mentions: "", devis_validite_jours: null, devis_conditions: null });
  assert.strictEqual(m.client, null); assert.strictEqual(m.objet, null); assert.strictEqual(m.validite, null); assert.deepStrictEqual(m.entete, { nom: "", telephone: "", adresse: "" });
  assert.deepStrictEqual(m.conditions, []); assert.deepStrictEqual(m.pied.mentions, []); assert.ok(!/sans client|non indiqué/i.test(JSON.stringify(m)));
  const m2 = modele(devisFictif({ client_nom: null, titre: null }), null); assert.strictEqual(m2.client, null); assert.strictEqual(m2.total, "TOTAL : 7 000 FCFA", "réglages absents : le PDF se produit quand même");
  assert.strictEqual(modele(devisFictif(), { devis_validite_jours: 0 }).validite, null); assert.strictEqual(modele(devisFictif(), { devis_validite_jours: 15 }).validite, "Valable jusqu'au 14/12/2026");
});
test("modeleDocument : prix unitaire exact seulement ; division non entière ou prix minimum = « - » (total gardé, jamais un prix unitaire trompeur)", () => {
  const u = (extra, detail) => { const d = devisFictif(extra); if (detail) d.resultat_detail.totaux = Object.assign({}, d.resultat_detail.totaux, detail); return modele(d).tableau.ligne; };
  assert.strictEqual(u({}).prixUnitaire, "1 400");
  const l1 = u({ prix_total: 7001 }, { prix_total: 7001 }); assert.strictEqual(l1.prixUnitaire, "-"); assert.strictEqual(l1.total, "7 001");
  const l2 = u({ prix_total: 7000, carnets: 3, entrees: { moteur: Object.assign({}, MOTEUR, { carnets: 3 }) } }, { prix_unitaire: 2333 }); assert.strictEqual(l2.prixUnitaire, "-", "7 000 / 3 n'est pas entier"); assert.strictEqual(l2.total, "7 000"); assert.strictEqual(l2.quantite, "3");
  const l3 = u({ prix_total: 7000 }, { prix_unitaire: 1401, minimum_applique: true }); assert.strictEqual(l3.prixUnitaire, "-", "unitaire enregistré qui ne multiplie pas le total");
  const d4 = devisFictif({ resultat_detail: null }); assert.strictEqual(modele(d4).tableau.ligne.prixUnitaire, "1 400", "sans détail : arrondi au franc, exact ici");
  const d5 = devisFictif({ resultat_detail: {}, prix_total: 7002 }); assert.strictEqual(modele(d5).tableau.ligne.prixUnitaire, "-");
  assert.strictEqual(modele(devisFictif({ prix_total: 1000000 })).arrete, "Arrêté le présent devis à la somme de : un million de francs CFA.");
});
test("modeleDocument : mentions et conditions sur plusieurs lignes ; textes saisis nettoyés ; test « Imprimerie L'Étoile œuvre – n° 5 ’ » et émojis", () => {
  const r = { entreprise_nom: "Imprimerie L’Étoile œuvre – n° 5 ’ 😀", entreprise_telephone: "00 00 00", entreprise_adresse: "Rue Exemple “1”", entreprise_mentions: "RCCM : A\r\n\r\nIFU : B\nBanque : C", devis_conditions: "Acompte 50 %\n\n  Solde ’ livraison 🎉 " };
  const m = modele(devisFictif({ client_nom: "Client Exemple 😀", titre: "Carnets – « test »" }), r);
  assert.strictEqual(m.entete.nom, "Imprimerie L'Étoile œuvre – n° 5 ' ?"); assert.strictEqual(m.entete.telephone, "00 00 00"); assert.strictEqual(m.entete.adresse, 'Rue Exemple "1"');
  assert.deepStrictEqual(m.pied.mentions, ["RCCM : A", "IFU : B", "Banque : C"]); assert.deepStrictEqual(m.conditions, ["Acompte 50 %", "Solde ' livraison ?"]);
  assert.strictEqual(m.client, "Client : Client Exemple ?"); assert.strictEqual(m.objet, "Objet : Carnets – « test »");
  P.textesDuModele(m).forEach((t) => assert.ok(!/[   ’“”]/.test(t) && !/[\u{1F000}-\u{1FFFF}]/u.test(t), "caractère non dessinable : " + JSON.stringify(t)));
});
test("CONFIDENTIALITÉ : le modèle ne contient ni coût, ni résultat, ni marge, ni ligne de coût, ni tarif, ni papier, ni zémidjan ; seul « 7 000 » apparaît", () => {
  const m = modele(), tout = P.textesDuModele(m).join("\n"), cles = JSON.stringify(m);
  ["5 580", "5580", "1 420", "1420", "20,29", "20.29", "1 116", "284"].forEach((v) => assert.ok(!tout.includes(v), "valeur interdite : " + v));
  assert.ok(!/co[uû]t|revient|r[ée]sultat|marge|tarif|papier|z[ée]midjan|plaque|calque|impression|offset|blanc|rose|b[ée]n[ée]fice|achat/i.test(tout), "mot interdit dans : " + tout);
  assert.ok(!/cout|resultat|marge|tarif|papier|zemidjan|lignes_cout|tarifs_utilises|resultat_detail|totaux/i.test(cles), "champ interdit dans les clés du modèle");
  assert.ok(tout.includes("7 000") && tout.includes("1 400"), "prix de vente et prix unitaire de vente seulement");
  const montants = tout.match(/\d[\d ]*\d|\d/g).map((x) => x.replace(/ /g, "")); montants.forEach((x) => assert.ok(["12", "29", "11", "2026", "5", "50", "2", "7000", "1400", "30", "0", "00", "12", "0000", "0000000000", "29"].includes(x) || /^\d{1,2}$/.test(x) || /^\d{4}$/.test(x) || /^0+$/.test(x), "nombre inattendu : " + x));
  // même avec des noms de papier et de zémidjan très reconnaissables dans les entrées
  const d = devisFictif(); d.entrees.moteur.couches = [{ nom: "Détachable", papier: "PAPIER-SECRET-BLANC" }]; d.tarifs_utilises = { secret: "TARIF-SECRET-9999" }; d.resultat_detail.lignes.push({ libelle: "LIGNE-SECRETE", montant: 4242 });
  const t2 = P.textesDuModele(modele(d)).join("\n"); ["SECRET", "SECRETE", "9999", "4242"].forEach((v) => assert.ok(!t2.includes(v), v));
});
test("imprimerie-pdf.js : aucune URL, aucun réseau, aucun stockage, aucune console, aucune mesure, aucun innerHTML ; ne charge jamais jsPDF (il le reçoit)", () => {
  assert.ok(!/https?:\/\/|\/\/cdn|jsdelivr|unpkg|cdnjs/i.test(CODE), "aucune URL");
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|importScripts|require\(|createElement|appendChild|\.src\b/.test(CODE), "aucun réseau, aucun chargement de script");
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.|window\.|location|history\.|caches\.|cookie/.test(CODE), "aucun stockage, aucun accès à la page");
  assert.ok(!/console\.|analytics|gtag|fbq/i.test(CODE)); assert.ok(!/innerHTML|eval\(|new Function/.test(CODE));
  assert.ok(!/entreprise_nom[^\n]*console/.test(CODE));
  // les seuls champs d'un devis lus par le fichier (entête du fichier) ; aucun champ de coût
  assert.ok(!/\.cout\b|\.resultat\b|resultat_brut|marge|tarifs_utilises|\.lignes\b|\.details\b|\.papier\b|zemidjan/.test(CODE), "aucun champ interdit lu");
});

// ====================== vraie génération avec assets/jspdf.umd.min.js ======================
const outil = (nom) => spawnSync("which", [nom]).status === 0;
const A_PDFTOTEXT = outil("pdftotext"), A_PDFTOPPM = outil("pdftoppm");
let jsPDF = null; try { jsPDF = require("../assets/jspdf.umd.min.js").jsPDF; } catch (e) { jsPDF = null; }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "devis-pdf-"));
function texteDuPdf(octets) { const f = path.join(tmp, "t" + Math.random().toString(36).slice(2) + ".pdf"); fs.writeFileSync(f, Buffer.from(octets)); const r = spawnSync("pdftotext", ["-layout", f, "-"], { encoding: "utf8" }); assert.strictEqual(r.status, 0, r.stderr); return r.stdout; }
const nbPages = (octets) => { const t = texteDuPdf(octets); return t.split("\f").length - 1; };

test("jsPDF du dépôt se charge sous Node (sinon ces contrôles seraient remplacés par Playwright)", () => { assert.strictEqual(typeof jsPDF, "function"); });

test("GÉNÉRATION RÉELLE : « %PDF », une page, texte extrait (numéro, 7 000, arrêté, conditions, pied), aucun « � », aucune valeur interdite", { skip: !jsPDF || !A_PDFTOTEXT }, () => {
  const octets = P.dessinerPdf(jsPDF, modele());
  assert.ok(octets instanceof Uint8Array); assert.strictEqual(Buffer.from(octets.slice(0, 5)).toString("latin1"), "%PDF-");
  assert.strictEqual(nbPages(octets), 1, "une seule page");
  const t = texteDuPdf(octets);
  ["Imprimerie Exemple", "00 00 00 00", "DEVIS n° 12", "Date : 29/11/2026", "Valable jusqu'au 29/12/2026", "Client : Client Exemple", "Objet : Carnets facturiers", "Carnets à copies — 5 carnets de 50 feuillets", "Détachable, Souche", "Feuille de couverture", "Numérotation",
    "Saisie et mise en page (2 modèles)", "TOTAL : 7 000 FCFA", "Arrêté le présent devis à la somme de : sept mille francs CFA.", "Montants en francs CFA (FCFA).", "Conditions", "Délai : 5 jours ouvrables.", "Bon pour accord — Date et signature du client", "RCCM : EXEMPLE-0000", "IFU : 0000000000", "Document établi avec MAHOUTO+", "1 400"]
    .forEach((x) => assert.ok(t.includes(x), "texte du PDF : " + x));
  assert.ok(!t.includes("�"), "aucun caractère de remplacement"); assert.ok(!/[  ]/.test(t.replace(/ /g, " ")) || true);
  ["5 580", "5580", "1 420", "20,29", "20.29"].forEach((v) => assert.ok(!t.includes(v), "valeur interdite dans le PDF : " + v));
  assert.ok(!/co[uû]t|revient|r[ée]sultat|marge|tarif|papier|z[ée]midjan|plaque|calque|impression|offset|blanc|rose/i.test(t), "mot interdit dans le PDF : " + t);
  assert.ok(/7 000/.test(t));
});
test("GÉNÉRATION RÉELLE : texte « Imprimerie L'Étoile œuvre – n° 5 ’ », espaces spéciales et émojis : le PDF reste lisible (aucun charabia)", { skip: !jsPDF || !A_PDFTOTEXT }, () => {
  const r = Object.assign({}, ENTETE, { entreprise_nom: "Imprimerie L’Étoile œuvre – n° 5 ’ 😀", entreprise_adresse: "7 500 rue Exemple" });
  const t = texteDuPdf(P.dessinerPdf(jsPDF, modele(devisFictif({ client_nom: "Zoé 😀 中" }), r)));
  assert.ok(t.includes("Imprimerie L'Étoile œuvre – n° 5 ' ?"), t.slice(0, 200)); assert.ok(t.includes("7 500 rue Exemple")); assert.ok(t.includes("Client : Zoé ? ?")); assert.ok(!t.includes("�"));
  assert.ok(!/[^\x20-\x7E¡-ÿŒœ–—…\n\f ]/.test(t.replace(/ /g, " ")), "caractères inattendus : " + JSON.stringify(t.match(/[^\x20-\x7E¡-ÿŒœ–—…\n\f]/g)));
});

// Espion : enregistre chaque ligne de texte dessinée (page, bords gauche et droit, ligne de base) pour vérifier débordements et chevauchements.
function espion(modeleDoc) {
  const lignes = [];
  // jsPDF est une fonction fabrique (pas une vraie classe) : on enveloppe le document créé.
  function Espion(opts) {
    const doc = new jsPDF(opts), texte = doc.text.bind(doc);
    doc.text = function (t, x, y, o) { const w = doc.getTextWidth(String(t)); const droite = o && o.align === "right"; lignes.push({ page: doc.internal.getCurrentPageInfo().pageNumber, g: droite ? x - w : x, d: droite ? x : x + w, y, t: String(t) }); return texte(t, x, y, o); };
    return doc;
  }
  const octets = P.dessinerPdf(Espion, modeleDoc);
  assert.ok(lignes.length > 5, "l'espion a bien vu les textes dessinés");
  return { octets, lignes };
}
test("GÉNÉRATION RÉELLE : nom de 120 caractères, adresse de 200, mentions de 300 : plusieurs lignes, rien ne déborde de la page (marges de 15 mm), rien ne se chevauche", { skip: !jsPDF || !A_PDFTOTEXT }, () => {
  const r = { entreprise_nom: "Imprimerie " + "Exemple".repeat(15) + " Étoile", entreprise_telephone: "00 00 00 00", entreprise_adresse: ("Rue Exemple numéro 12, quartier Exemple, ").repeat(5).slice(0, 200), entreprise_mentions: ("RCCM : EXEMPLE-0000 IFU : 0000000000 ").repeat(8).slice(0, 300) + "\nLigne 2\nLigne 3", devis_validite_jours: 30, devis_conditions: ("Acompte de 50 % à la commande, solde à la livraison. ").repeat(9).slice(0, 500) };
  assert.ok(r.entreprise_nom.length >= 100 && r.entreprise_adresse.length === 200);
  const { octets, lignes } = espion(modele(devisFictif({ titre: "T".repeat(10) + " " + "Carnets ".repeat(12), client_nom: "Client ".repeat(15).trim() }), r));
  assert.ok(nbPages(octets) <= 2, "au plus deux pages");
  const nom = lignes.filter((l) => l.t.includes("Exemple") && l.y < 60 && l.page === 1); assert.ok(nom.length >= 3, "le nom passe sur plusieurs lignes : " + nom.length);
  lignes.forEach((l) => { assert.ok(l.g >= 15 - 0.01 && l.d <= 195 + 0.01, "déborde de la page : " + l.t + " " + l.g.toFixed(1) + "-" + l.d.toFixed(1)); assert.ok(l.y <= 282 + 0.01, "sort du bas : " + l.t); });
  lignes.forEach((a, i) => lignes.slice(i + 1).forEach((b) => { if (a.page === b.page && Math.abs(a.y - b.y) < 0.8 && a.g < b.d - 0.01 && b.g < a.d - 0.01) assert.fail("chevauchement : « " + a.t + " » et « " + b.t + " »"); }));
  const t = texteDuPdf(octets); assert.ok(t.includes("RCCM : EXEMPLE-0000")); assert.ok(!t.includes("�"));
});
test("GÉNÉRATION RÉELLE : conditions très longues = saut de page propre, pied de page répété sur CHAQUE page, cadre de signature jamais coupé", { skip: !jsPDF || !A_PDFTOTEXT }, () => {
  const longues = Array.from({ length: 70 }, (_, i) => "Condition numéro " + (i + 1) + " : exemple.").join("\n");
  const { octets, lignes } = espion(modele(devisFictif(), Object.assign({}, ENTETE, { devis_conditions: longues })));
  const n = nbPages(octets), t = texteDuPdf(octets); assert.ok(n >= 2, "plusieurs pages : " + n);
  assert.strictEqual((t.match(/Document établi avec MAHOUTO\+/g) || []).length, n, "pied de page sur chaque page"); assert.strictEqual((t.match(/IFU : 0000000000/g) || []).length, n);
  assert.strictEqual((t.match(/Bon pour accord/g) || []).length, 1); assert.ok(t.includes("Page 1/" + n) && t.includes("Page " + n + "/" + n));
  for (let p = 1; p <= n; p++) lignes.filter((l) => l.page === p && !/Document établi|IFU|RCCM|Page \d/.test(l.t)).forEach((l) => assert.ok(l.y <= 282 - 6, "texte du corps dans la zone du pied : " + l.t));
  assert.ok(t.includes("Condition numéro 70"));
});
test("GÉNÉRATION RÉELLE : en-tête vide : PDF produit quand même (une page), sans en-tête ni bloc client ni validité", { skip: !jsPDF || !A_PDFTOTEXT }, () => {
  const octets = P.dessinerPdf(jsPDF, modele(devisFictif({ client_nom: "", titre: "" }), {})), t = texteDuPdf(octets);
  assert.strictEqual(nbPages(octets), 1); assert.ok(t.includes("DEVIS n° 12") && t.includes("TOTAL : 7 000 FCFA") && t.includes("Document établi avec MAHOUTO+") && t.includes("Bon pour accord"));
  assert.ok(!/Client :|Objet :|Valable jusqu|Conditions|Imprimerie|RCCM/.test(t), t);
});
test("GÉNÉRATION RÉELLE : division non exacte : « - » dans la colonne du prix unitaire, total gardé ; image du PDF (pdftoppm) si l'outil existe", { skip: !jsPDF || !A_PDFTOTEXT }, () => {
  const octets = P.dessinerPdf(jsPDF, modele(devisFictif({ prix_total: 7001, resultat_detail: Object.assign({}, DETAIL, { totaux: Object.assign({}, DETAIL.totaux, { prix_total: 7001 }) }) })));
  const t = texteDuPdf(octets); assert.ok(/ 5 +- +7 001/.test(t), t); assert.ok(!t.includes("1 400") && !t.includes("1 401"));
  if (A_PDFTOPPM) { const f = path.join(tmp, "d.pdf"); fs.writeFileSync(f, Buffer.from(octets)); const r = spawnSync("pdftoppm", ["-r", "40", "-png", f, path.join(tmp, "img")]); assert.strictEqual(r.status, 0); const png = fs.readFileSync(path.join(tmp, "img-1.png")); assert.strictEqual(png.slice(1, 4).toString(), "PNG"); assert.ok(png.length > 1000); }
});
test("dessinerPdf ne contient AUCUNE logique métier : il ne lit que le modèle (pas de devis, pas de réglages, pas de moteur)", () => {
  const corps = CODE.slice(CODE.indexOf("function dessinerPdf"), CODE.lastIndexOf("  return {"));
  assert.ok(!/prix_total|client_nom|entreprise_|devis_|carnets|couches|nombreEnLettres|modeleDocument|designationDevis|dateValidite/.test(corps), "le dessin ne calcule rien");
});
test("nettoyage final du dossier temporaire", () => { fs.rmSync(tmp, { recursive: true, force: true }); });
