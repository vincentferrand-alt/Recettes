// Service worker : l'appli fonctionne hors ligne (cuisine sans réseau).
const VERSION = '__BUILD__';
const SHELL = `shell-${VERSION}`;
const RUNTIME = 'runtime-v1';
const ASSETS = [
  './', 'index.html', 'css/app.css', 'js/app.js', 'js/store.js', 'js/importers.js', 'js/photos.js', 'js/zip.js', 'js/shopping.js', 'js/nutrition.js', 'js/vendor/qrcode.js', 'js/barcode.js', 'js/planning.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('shell-') && k !== SHELL).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) {
    // polices et photos externes : cache d'abord
    if (req.destination === 'image' || req.destination === 'font' || url.hostname.includes('fonts.g')) {
      e.respondWith(caches.open(RUNTIME).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok || res.type === 'opaque') c.put(req, res.clone());
        return res;
      }).catch(() => fetch(req)));
    }
    return;
  }
  // Recettes : réseau d'abord, cache si hors ligne
  if (url.pathname.endsWith('/data/recipes.json')) {
    e.respondWith(fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(RUNTIME).then((c) => c.put(url.pathname, copy));
      return res;
    }).catch(() => caches.match(url.pathname)));
    return;
  }
  // Photos du dépôt : cache d'abord
  if (url.pathname.includes('/images/')) {
    e.respondWith(caches.open(RUNTIME).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
    return;
  }
  // Appli : réseau d'abord (mises à jour immédiates), cache hors ligne
  e.respondWith(fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});
