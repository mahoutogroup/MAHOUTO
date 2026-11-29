/* Audit du cache du service worker : aucune lecture Supabase privée en cache. Aucun réseau, aucun secret, aucune donnée réelle. */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(root, "sw.js"), "utf8");

// Charge sw.js dans un faux contexte de service worker.
function charger(opts) {
  opts = opts || {};
  const listeners = {};
  const stores = {}; // nom du cache -> Map(url -> réponse)
  (opts.cachesExistants || []).forEach((n) => { stores[n] = new Map(); });
  const puts = [];
  const fetches = [];
  const faux = (name) => ({
    put: async (req, res) => { puts.push({ cache: name, url: typeof req === "string" ? req : req.url }); stores[name].set(typeof req === "string" ? req : req.url, res); },
    match: async (req) => stores[name].get(typeof req === "string" ? req : req.url),
    keys: async () => [...stores[name].keys()].map((u) => ({ url: u })),
    delete: async (req) => stores[name].delete(typeof req === "string" ? req : req.url),
    addAll: async (urls) => { urls.forEach((u) => stores[name].set(u, new Response("x"))); }
  });
  const caches = {
    open: async (n) => { if (!stores[n]) stores[n] = new Map(); return faux(n); },
    keys: async () => Object.keys(stores),
    delete: async (n) => delete stores[n]
  };
  const self = {
    addEventListener: (t, f) => { listeners[t] = f; },
    location: { hostname: "exemple.test" },
    skipWaiting: () => {}, clients: { claim: async () => {} }
  };
  const ctx = {
    self, caches, URL, Response, Headers, console, setTimeout, Promise,
    importScripts: () => {},
    fetch: async (req) => { fetches.push(req.url); return new Response("ok", { status: 200 }); },
    crypto: { randomUUID: () => "id" }
  };
  vm.runInNewContext(opts.source || SRC, ctx);
  return { listeners, stores, puts, fetches };
}

// Simule un évènement fetch ; renvoie { intercepte, promesse }.
async function requete(sw, url, { method = "GET", headers = {}, mode = "cors" } = {}) {
  let repondu = null;
  const waits = [];
  const ev = {
    request: { url, method, headers: new Headers(headers), mode },
    respondWith: (p) => { repondu = Promise.resolve(p); },
    waitUntil: (p) => waits.push(p)
  };
  sw.listeners.fetch(ev);
  if (repondu) { try { await repondu; } catch (e) { /* hors-ligne simulé */ } }
  await Promise.all(waits);
  return { intercepte: repondu !== null };
}

const SB = "https://projet.supabase.co";

test("version du cache : v156", () => {
  assert.match(SRC, /const CACHE_NAME = "mahoutoplus-shell-v156";/);
  assert.ok(!/shell-v155/.test(SRC));
});

test("lectures Supabase privées : jamais interceptées ni mises en cache (rest, rpc, storage, functions, realtime)", async () => {
  const urls = [
    "/rest/v1/profiles?select=*", "/rest/v1/purchases?select=*", "/rest/v1/dm_messages?select=*",
    "/rest/v1/certificates?select=*", "/rest/v1/serigraphie_my_orders?select=*",
    "/rest/v1/imprimerie_devis?select=*", "/rest/v1/imprimerie_tarifs", "/rest/v1/rpc/dm_mes_blocages",
    "/storage/v1/object/sign/digital-products/x", "/functions/v1/une-fonction", "/realtime/v1/websocket"
  ];
  for (const u of urls) {
    const sw = charger();
    const r = await requete(sw, SB + u);
    assert.strictEqual(r.intercepte, false, u + " doit passer au réseau");
    assert.strictEqual(sw.puts.length, 0, u + " ne doit rien écrire dans le cache");
    assert.strictEqual(sw.fetches.length, 0, u + " : le service worker ne doit pas faire le fetch lui-même");
  }
});

test("règle imprimerie_ gardée explicite, avant la règle générale et avant tout cache", () => {
  assert.match(SRC, /if \(url\.pathname\.indexOf\("\/rest\/v1\/imprimerie_"\) === 0\) \{\s*return;\s*\}/);
  assert.ok(SRC.indexOf('"/rest/v1/imprimerie_"') < SRC.indexOf("mustBypassCache(event.request)"));
  assert.ok(SRC.indexOf("mustBypassCache(event.request)") < SRC.indexOf('event.request.method === "GET" && isHtmlDocument'));
});

test("/auth/v1/ jamais en cache, même sur un autre hôte et sans Authorization", async () => {
  for (const u of [SB + "/auth/v1/user", SB + "/auth/v1/token?grant_type=refresh_token", "https://autre.test/auth/v1/session"]) {
    const sw = charger();
    assert.strictEqual((await requete(sw, u)).intercepte, false, u);
    assert.strictEqual(sw.puts.length, 0, u);
  }
});

test("toute requête avec en-tête Authorization est exclue (même vers un fichier statique ou une URL de la liste blanche)", async () => {
  for (const u of ["https://exemple.test/theme.css", "https://exemple.test/donnees.json", SB + "/rest/v1/formations?select=*"]) {
    const sw = charger();
    const r = await requete(sw, u, { headers: { Authorization: "Bearer jeton-factice" } });
    assert.strictEqual(r.intercepte, false, u);
    assert.strictEqual(sw.puts.length, 0, u);
  }
});

test("non-GET (POST, PATCH, PUT, DELETE) : jamais interceptés ni mis en cache", async () => {
  for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
    for (const u of ["https://exemple.test/theme.css", "https://exemple.test/index.html", SB + "/rest/v1/messages", SB + "/rest/v1/rpc/dm_bloquer"]) {
      const sw = charger();
      const r = await requete(sw, u, { method });
      assert.strictEqual(r.intercepte, false, method + " " + u);
      assert.strictEqual(sw.puts.length, 0, method + " " + u);
    }
  }
});

test("liste blanche du groupe C : vide, et seule exception possible (GET sans Authorization)", () => {
  assert.match(SRC, /const SUPABASE_READ_ALLOWLIST = \[\];/);
  // Le seul chemin qui laisse passer une requête Supabase vers le cache est cette liste.
  assert.strictEqual((SRC.match(/SUPABASE_READ_ALLOWLIST/g) || []).length >= 2, true);
  const apres = SRC.slice(SRC.indexOf("function mustBypassCache"));
  assert.match(apres, /if \(isSupabaseUrl\(url\)\) \{\s*return !SUPABASE_READ_ALLOWLIST\.some/);
});

test("liste blanche : une entrée ajoutée (GET sans Authorization) est la seule lecture Supabase éligible", async () => {
  const modifie = SRC.replace("const SUPABASE_READ_ALLOWLIST = [];", 'const SUPABASE_READ_ALLOWLIST = ["/rest/v1/catalogue_public"];');
  assert.notStrictEqual(modifie, SRC);
  const essai = async (u, headers) => (await requete(charger({ source: modifie }), u, { headers })).intercepte;
  assert.strictEqual(await essai(SB + "/rest/v1/catalogue_public?select=*"), true, "entrée de la liste blanche : éligible");
  assert.strictEqual(await essai(SB + "/rest/v1/catalogue_public?select=*", { Authorization: "Bearer x" }), false, "avec Authorization : exclue");
  assert.strictEqual(await essai(SB + "/rest/v1/profiles?select=*"), false, "hors liste : exclue");
});

test("fichiers de l'application : un GET statique reste servi par le service worker et mis en cache (coquille hors-ligne)", async () => {
  const sw = charger();
  const r = await requete(sw, "https://exemple.test/theme.css");
  assert.strictEqual(r.intercepte, true);
  assert.ok(sw.puts.some((p) => p.url === "https://exemple.test/theme.css"));
});

test("activation : anciens caches supprimés, caches courant et partage conservés", async () => {
  const sw = charger({ cachesExistants: ["mahoutoplus-shell-v155", "mahoutoplus-shell-v154", "mahoutoplus-shell-v156", "mahoutoplus-share-v1", "autre-cache"] });
  let p; sw.listeners.activate({ waitUntil: (x) => { p = x; } }); await p;
  assert.deepStrictEqual(Object.keys(sw.stores).sort(), ["mahoutoplus-share-v1", "mahoutoplus-shell-v156"]);
});

test("activation : une entrée Supabase déjà stockée dans le cache courant est supprimée, les fichiers de l'application restent", async () => {
  const sw = charger({ cachesExistants: ["mahoutoplus-shell-v156"] });
  const s = sw.stores["mahoutoplus-shell-v156"];
  s.set(SB + "/rest/v1/profiles?select=*", new Response("x"));
  s.set(SB + "/rest/v1/imprimerie_devis?select=*", new Response("x"));
  s.set("https://exemple.test/theme.css", new Response("x"));
  let p; sw.listeners.activate({ waitUntil: (x) => { p = x; } }); await p;
  assert.deepStrictEqual([...s.keys()], ["https://exemple.test/theme.css"]);
});

test("installation : précache des fichiers de l'application, avec le bon nom de cache", async () => {
  const sw = charger();
  let p; sw.listeners.install({ waitUntil: (x) => { p = x; } }); await p;
  assert.ok(sw.stores["mahoutoplus-shell-v156"].has("/index.html"));
});

test("précache : chaque fichier listé existe dans le dépôt (sauf « / »), sans doublon", () => {
  const bloc = SRC.slice(SRC.indexOf("const APP_SHELL = ["), SRC.indexOf("];", SRC.indexOf("const APP_SHELL = [")));
  const liste = [...bloc.matchAll(/"(\/[^"]*)"/g)].map((m) => m[1]);
  assert.ok(liste.length > 50);
  assert.strictEqual(new Set(liste).size, liste.length, "doublon dans APP_SHELL");
  liste.filter((f) => f !== "/").forEach((f) => assert.ok(fs.existsSync(path.join(root, f)), "fichier précaché manquant : " + f));
});

test("service worker : aucune clé, aucun jeton, aucune URL de projet Supabase en dur", () => {
  assert.ok(!/eyJ[A-Za-z0-9_-]{10,}/.test(SRC));
  assert.ok(!/[a-z0-9]{20}\.supabase\.co/.test(SRC));
});
