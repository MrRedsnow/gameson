import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const artwork = await readFile(new URL("../public/catan/robber-v2.png", import.meta.url));
const additionalArtwork = new Map(await Promise.all([
  "boats-directions-v1.png", "wildlife-atlas-v1.png", "field-forest-wildlife-v1.png", "clouds-atlas-v1.png",
  "sailboats-directions-v1.png", "pirate-ships-directions-v1.png", "terrain-atlas-v4.jpg", "sea-v4.jpg",
  "buildings-v4.png", "harbor-atlas-v3.png", "ambient-atlas-v1.png", "pasture-v2.png", "terrain-atlas-winter-v1.jpg", "pasture-winter-v1.jpg",
  "building-designs-v1.png", "building-previews-3d-v1.png",
  "sea-ice-v1.jpg", "ice-actors-v1.png",
  "ambient-atlas-winter-v1.png", "wildlife-atlas-winter-v1.png", "field-forest-wildlife-winter-v1.png", "robber-winter-v1.png",
].map(async (name) => [
  `/catan/${name}`, await readFile(new URL(`../public/catan/${name}`, import.meta.url)),
])));
const offlineArtwork = new Map([["/catan/robber-v2.png", artwork], ...additionalArtwork]);
const worker = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");

test("die Räubergrafik ist eine quadratische PNG mit echtem Alphakanal", () => {
  assert.deepEqual([...artwork.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(artwork.readUInt32BE(16), artwork.readUInt32BE(20));
  assert.ok([4, 6].includes(artwork[25]), "Der PNG-Farbtyp muss einen Alphakanal enthalten.");
});

test("die Weizenfeld- und Waldtiere besitzen eine PNG-Grafik mit echtem Alphakanal", () => {
  const animals = additionalArtwork.get("/catan/field-forest-wildlife-v1.png");
  assert.deepEqual([...animals.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(animals.readUInt32BE(16) > 0 && animals.readUInt32BE(20) > 0);
  assert.ok([4, 6].includes(animals[25]), "Die isolierten Tiere müssen sich mit transparentem Hintergrund über ihr Gelände legen.");
});

test("Wolken mit Schatten, Segelboot und Piratenschiff behalten transparente quadratische Atlaszellen", () => {
  for (const [name, columns, rows] of [["clouds-atlas-v1.png", 2, 2], ["sailboats-directions-v1.png", 3, 2], ["pirate-ships-directions-v1.png", 3, 2]]) {
    const atlas = additionalArtwork.get(`/catan/${name}`);
    assert.deepEqual([...atlas.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    const width = atlas.readUInt32BE(16); const height = atlas.readUInt32BE(20);
    assert.ok(width > 0 && height > 0);
    assert.equal(width % columns, 0); assert.equal(height % rows, 0);
    assert.equal(width / columns, height / rows, `${name} muss quadratische Zellen besitzen.`);
    assert.ok([4, 6].includes(atlas[25]), `${name} benötigt Alpha für die isolierten Sprites.`);
  }
});

test("der echte Service Worker aktualisiert Inselgrafiken und liefert die gesamte Darstellung auch ohne Netzwerk", async () => {
  const origin = "https://gameson.test"; const handlers = new Map();
  const buckets = new Map([["gameson-shell-v36", new Map()]]);
  let online = true; let fetches = 0;
  const key = (request) => new URL(typeof request === "string" ? request : request.url, origin).href;
  const fetch = async (request) => {
    assert.ok(online, "Ein Offline-Asset muss aus dem Cache geliefert werden."); fetches++;
    const path = new URL(key(request)).pathname;
    return new Response(offlineArtwork.get(path) ?? "shell", { headers: { "content-type": path.endsWith(".jpg") ? "image/jpeg" : "image/png" } });
  };
  const caches = {
    async open(name) {
      if (!buckets.has(name)) buckets.set(name, new Map());
      const entries = buckets.get(name);
      return {
        async addAll(urls) { for (const url of urls) entries.set(key(url), await fetch(url)); },
        async put(request, response) { entries.set(key(request), response.clone()); },
      };
    },
    async match(request) {
      for (const entries of buckets.values()) if (entries.has(key(request))) return entries.get(key(request)).clone();
    },
    async keys() { return [...buckets.keys()]; },
    async delete(name) { return buckets.delete(name); },
  };
  let skipped = false; let claimed = false;
  runInNewContext(worker, { URL, caches, fetch, self: {
    location: { origin }, addEventListener: (name, callback) => handlers.set(name, callback),
    skipWaiting: () => { skipped = true; }, clients: { claim: () => { claimed = true; } },
  } });
  async function lifecycle(name) {
    let pending; handlers.get(name)({ waitUntil: (promise) => { pending = promise; } }); await pending;
  }
  await lifecycle("install"); await lifecycle("activate");
  assert.ok(skipped && claimed); assert.equal(buckets.has("gameson-shell-v36"), false);
  assert.deepEqual([...buckets.keys()], ["gameson-shell-v39"]);
  for (const path of ["/datenschutz", "/nutzungsbedingungen"]) assert.ok(await caches.match(path), path);
  online = false; const fetchedBefore = fetches;
  for (const [path, expected] of offlineArtwork) {
    assert.ok(await caches.match(path), `${path} muss im Installationscache liegen.`);
    let response;
    handlers.get("fetch")({ request: new Request(`${origin}${path}`), respondWith: (promise) => { response = promise; } });
    const cached = await response;
    assert.equal(cached.headers.get("content-type"), path.endsWith(".jpg") ? "image/jpeg" : "image/png");
    assert.deepEqual(Buffer.from(await cached.arrayBuffer()), expected);
  }
  assert.equal(fetches, fetchedBefore, "Das Bild benötigt offline keinen neuen Netzwerkzugriff.");
});
