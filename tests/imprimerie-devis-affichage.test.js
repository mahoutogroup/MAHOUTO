/* Mesure réelle avec Chromium (390 × 844) de la liste « Mes devis » : le bouton « Ouvrir » existe, est visible et assez grand, le menu du statut est à part.
   Client de données SIMULÉ dans le navigateur : aucune donnée réelle, aucun accès au réseau. Test ignoré si Playwright n'est pas installé (ce qui est le cas de la CI). */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");

let chromium = null;
try { chromium = require("playwright").chromium; } catch (e) { chromium = null; }
const root = path.join(__dirname, "..");

const FAUX_CLIENT = `(function () {
  var devis = [[12, "Carnets de commande", "Client Fictif C", "accepte"], [11, "Carnets de reçus", "Client Fictif B", "envoye"], [10, "Carnets facturiers avec un titre volontairement très long pour vérifier le retour à la ligne", "Client Fictif A", "brouillon"]].map(function (x) {
    return { id: "d" + x[0], numero: x[0], titre: x[1], client_nom: x[2], statut: x[3], carnets: 5, cout: 5580, prix_total: 7000, resultat: 1420, created_at: "2026-11-2" + (x[0] - 10) + "T09:00:00", updated_at: "2026-11-20T09:00:00" };
  });
  function builder(table) {
    var api = { select: function () { return api; }, order: function () { return api; }, eq: function () { return api; }, or: function () { return api; }, range: function () { return api; }, maybeSingle: function () { return api; }, single: function () { return api; },
      then: function (res, rej) { return Promise.resolve({ data: table === "imprimerie_devis" ? devis : table === "imprimerie_reglages" ? null : [], error: null }).then(res, rej); } };
    return api;
  }
  window.supabase = { createClient: function () { return { from: builder, auth: { getSession: function () { return Promise.resolve({ data: { session: { user: { id: "u-fictif" } } } }); }, onAuthStateChange: function () {} } }; } };
})();`;

test("Chromium 390 × 844 : chaque devis a un bouton « Ouvrir » visible (plus de 40 px, dans la fenêtre), séparé du menu du statut ; toucher le menu n'ouvre rien", { skip: chromium ? false : "Playwright absent : mesure ignorée" }, async () => {
  const serveur = http.createServer((req, res) => { const f = path.join(root, decodeURIComponent(req.url.split("?")[0]).replace(/^\//, "")); fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { "Content-Type": f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : "text/html" }); res.end(d); } }); });
  await new Promise((r) => serveur.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + serveur.address().port + "/";
  const navigateur = await chromium.launch();
  try {
    const page = await (await navigateur.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await page.route("**/*", (route) => {
      const u = route.request().url();
      if (u === base + "imprimerie.html") return route.fulfill({ contentType: "text/html", body: fs.readFileSync(path.join(root, "imprimerie.html"), "utf8").replace(/ integrity="[^"]+"/, "").replace(/ crossorigin="anonymous"/, "") });
      if (/cdn\.jsdelivr\.net.*supabase/.test(u)) return route.fulfill({ contentType: "text/javascript", body: FAUX_CLIENT });
      if (u.startsWith(base)) return route.continue();
      return route.abort();
    });
    await page.goto(base + "imprimerie.html"); await page.waitForSelector("#app:not(.hidden)");
    await page.click("#onglet-devis"); await page.waitForSelector(".devis-ouvrir");
    const mesures = await page.evaluate(() => Array.from(document.querySelectorAll(".devis-carte")).map((carte) => {
      carte.scrollIntoView({ block: "center" });
      const o = carte.querySelector(".devis-ouvrir"), s = carte.querySelector("select"), l = carte.querySelector(".devis-ligne");
      const r = (n) => { const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      const ro = r(o), rs = r(s), centre = document.elementFromPoint(ro.x + ro.w / 2, ro.y + ro.h / 2);
      const st = getComputedStyle(o);
      return { texte: o.textContent, ouvrir: ro, statut: rs, visible: st.display !== "none" && st.visibility !== "hidden" && Number(st.opacity) > 0, surLeBouton: centre === o || o.contains(centre), debord: document.documentElement.scrollWidth > window.innerWidth, ligneDansLaCarte: l.parentElement === carte, selectDansLigne: l.contains(s) || o.contains(s) };
    }));
    assert.strictEqual(mesures.length, 3, "trois devis, trois cartes");
    mesures.forEach((m, i) => {
      assert.strictEqual(m.texte, "Ouvrir", "carte " + i); assert.ok(m.visible, "visible"); assert.ok(m.ouvrir.w > 40 && m.ouvrir.h > 40, "taille " + JSON.stringify(m.ouvrir));
      assert.ok(m.ouvrir.x >= 0 && m.ouvrir.x + m.ouvrir.w <= 390 && m.ouvrir.y >= 0 && m.ouvrir.y + m.ouvrir.h <= 844, "dans la fenêtre : " + JSON.stringify(m.ouvrir));
      assert.ok(m.surLeBouton, "rien ne le recouvre"); assert.ok(!m.debord, "pas de débordement horizontal"); assert.ok(m.ligneDansLaCarte && !m.selectDansLigne, "menu du statut séparé");
      assert.ok(m.statut.y >= m.ouvrir.y + m.ouvrir.h, "le menu du statut est sous le bouton, sans chevauchement"); assert.ok(m.statut.h >= 40, "menu du statut assez grand");
    });
    // toucher le menu du statut n'ouvre pas le devis
    await page.locator(".devis-statut select").first().click({ trial: true });
    assert.ok(await page.locator("#devis-vue-zone").evaluate((n) => n.classList.contains("hidden")), "aucun devis ouvert");
    await page.locator(".devis-ouvrir").first().click(); await page.waitForSelector("#btn-retour-devis");
    assert.ok(await page.locator("#devis-liste-zone").evaluate((n) => n.classList.contains("hidden")), "le bouton Ouvrir ouvre le devis");
  } finally { await navigateur.close(); serveur.close(); }
});
