const CACHE = "gameson-shell-v39";
const SHELL = [
  "/datenschutz", "/nutzungsbedingungen",
  "/", "/imposter", "/werwolf", "/catan", "/stadt-land-fluss", "/hive", "/core-ball", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png",
  "/catan/terrain-atlas-v4.jpg", "/catan/sea-v4.jpg", "/catan/buildings-v4.png", "/catan/harbor-atlas-v3.png", "/catan/robber-v2.png",
  "/catan/building-designs-v1.png", "/catan/building-previews-3d-v1.png",
  "/catan/terrain-atlas-winter-v1.jpg", "/catan/pasture-winter-v1.jpg", "/catan/sea-ice-v1.jpg", "/catan/ice-actors-v1.png",
  "/catan/ambient-atlas-winter-v1.png", "/catan/wildlife-atlas-winter-v1.png",
  "/catan/field-forest-wildlife-winter-v1.png", "/catan/robber-winter-v1.png",
  "/catan/ambient-atlas-v1.png", "/catan/pasture-v2.png",
  "/catan/boats-directions-v1.png", "/catan/wildlife-atlas-v1.png",
  "/catan/field-forest-wildlife-v1.png",
  "/catan/clouds-atlas-v1.png", "/catan/sailboats-directions-v1.png",
  "/catan/pirate-ships-directions-v1.png",
  "/audio/catan/v1/resource-wood-planks-gain.mp3", "/audio/catan/v1/resource-brick-gain.mp3",
  "/audio/catan/v1/resource-wool-gain.mp3", "/audio/catan/v1/resource-grain-gain.mp3", "/audio/catan/v1/resource-ore-gain.mp3",
  "/audio/catan/v1/dice-roll.mp3", "/audio/catan/v1/build-road.mp3", "/audio/catan/v1/build-settlement.mp3", "/audio/catan/v1/build-city.mp3",
  "/audio/catan/v1/development-draw.mp3", "/audio/catan/v1/development-play.mp3",
  "/audio/catan/v1/trade-offer-received.mp3", "/audio/catan/v1/trade-complete.mp3",
  "/audio/catan/v1/robber-seven.mp3", "/audio/catan/v1/robber-move.mp3", "/audio/catan/v1/resource-steal.mp3",
  "/audio/catan/v1/turn-start.mp3", "/audio/catan/v1/special-award.mp3", "/audio/catan/v1/game-won.mp3",
  "/audio/catan/v1/ui-cancel.mp3", "/audio/catan/v1/ui-error.mp3",
  "/audio/werwolf/role-reveal.mp3", "/audio/werwolf/mayor-vote.mp3",
  "/audio/werwolf/thief.mp3", "/audio/werwolf/cupid.mp3", "/audio/werwolf/wild-child.mp3",
  "/audio/werwolf/healer.mp3", "/audio/werwolf/seer.mp3", "/audio/werwolf/wolves.mp3",
  "/audio/werwolf/witch.mp3", "/audio/werwolf/white-werewolf.mp3", "/audio/werwolf/piper.mp3",
  "/audio/werwolf/discussion-start.mp3", "/audio/werwolf/day-vote.mp3", "/audio/werwolf/runoff.mp3",
  "/audio/werwolf/hunter.mp3", "/audio/werwolf/night-start.mp3", "/audio/werwolf/day-start.mp3",
  "/audio/werwolf/day-resolution.mp3",
  "/audio/werwolf/sleep-all.mp3", "/audio/werwolf/sleep-again.mp3",
  "/audio/werwolf/victory-village.mp3", "/audio/werwolf/victory-wolves.mp3",
  "/audio/werwolf/victory-piper.mp3", "/audio/werwolf/victory-white-werewolf.mp3",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (event.request.mode === "navigate") {
    event.respondWith(fetch(event.request).then((response) => { const copy = response.clone(); caches.open(CACHE).then((cache) => cache.put(url.pathname, copy)); return response; }).catch(() => caches.match(url.pathname).then((cached) => cached || caches.match("/"))));
    return;
  }
  event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request).then((response) => { if (response.ok) { const copy = response.clone(); caches.open(CACHE).then((cache) => cache.put(event.request, copy)); } return response; })));
});
