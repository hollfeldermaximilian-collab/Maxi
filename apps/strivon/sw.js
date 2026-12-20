// STRIVON – Service Worker der Web-Version (wird von tools/build-web.sh erzeugt, nicht von Hand ändern).
// Startet die App nach dem ersten Besuch auch ohne Internet. Alle Pfade sind relativ zum Ordner der App,
// damit es unter „/“ und unter „/strivon/“ gleich funktioniert. Daten der Nutzer:innen liegen nicht hier,
// sondern im Speicher des Browsers (localStorage) – der Service Worker speichert nur die App-Dateien.
const VERSION = '0fe97656c4b1';
const PRECACHE = [
"./",
"manifest.webmanifest",
"css/app.css",
"css/fonts.css",
"js/app.js",
"js/bodymap.js",
"js/core/gpx.js",
"js/core/nutrition.js",
"js/core/plan.js",
"js/core/recovery.js",
"js/core/stats.js",
"js/core/units.js",
"js/core/util.js",
"js/core/voice.js",
"js/core/xp.js",
"js/data/exercises.js",
"js/data/foods.js",
"js/human.js",
"js/main.js",
"js/musclemap.js",
"js/platform.js",
"js/pwa.js",
"js/store.js",
"js/ui.js",
"js/vendor/three.min.js",
"js/vendor/zxing.min.js",
"js/viewer3d.js",
"js/views/coach.js",
"js/views/common.js",
"js/views/community.js",
"js/views/endurance.js",
"js/views/exercise.js",
"js/views/health.js",
"js/views/nutri-overview.js",
"js/views/nutrition.js",
"js/views/profile.js",
"js/views/session.js",
"js/views/today.js",
"js/views/training.js",
"js/views/welcome.js",
"fonts/inter-latin-ext.woff2",
"fonts/inter-latin.woff2",
"fonts/manrope-latin-ext.woff2",
"fonts/manrope-latin.woff2",
"icons/apple-touch-icon.png",
"icons/icon-192.png",
"icons/icon-512.png",
"icons/icon.svg",
"icons/maskable-512.png",
"assets/human-data.txt",
"assets/human.json"
];

const SCOPE = new URL(self.registration.scope).pathname;
const PREFIX = `strivon:${SCOPE}`;
const CACHE = `${PREFIX}:${VERSION}`;
const RUNTIME = `${PREFIX}:laufzeit`;
const abs = p => new URL(p, self.registration.scope).href;
const SHELL = abs('./');

self.addEventListener('install', e => {
  // Eine neue STRIVON-Version wartet, bis die Seite „Neu laden“ anbietet und der Nutzer zustimmt (nie mitten im Training).
  e.waitUntil((async () => {
    // Läuft hier noch kein STRIVON (z. B. der Push-Service-Worker der Finanzseite unter derselben Adresse),
    // gibt es nichts zu unterbrechen: dann sofort übernehmen statt auf „Neu laden“ zu warten.
    const frueher = (await caches.keys()).some(k => k.startsWith(`${PREFIX}:`) && k !== CACHE && k !== RUNTIME);
    const cache = await caches.open(CACHE);
    try {
      await Promise.all(PRECACHE.map(async p => {
        const url = abs(p);
        const res = await fetch(url, { cache: 'reload', credentials: 'same-origin' });
        if (!res.ok) throw new Error(`${p}: HTTP ${res.status}`);
        // Umgeleitete Antworten dürfen nicht für Seitenaufrufe benutzt werden → sauber neu verpacken.
        await cache.put(url, res.redirected ? new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers }) : res);
      }));
    } catch (err) {
      await caches.delete(CACHE);
      throw err;
    }
    if (self.registration.active && !frueher) await self.skipWaiting();
  })());
});

self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith(`${PREFIX}:`) && k !== CACHE && k !== RUNTIME) await caches.delete(k);
    // STRIVON nutzt keine Push-Nachrichten. Hatte eine frühere Seite unter dieser Adresse ein Push-Abo, wird es beendet.
    try { const sub = self.registration.pushManager && await self.registration.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch { /* egal */ }
    await self.clients.claim();
  })());
});

async function fromCache(key) {
  const cache = await caches.open(CACHE);
  return cache.match(key, { ignoreSearch: true });
}

async function networkFirst(req) {
  try {
    const res = await fetch(req);
    if (res.ok) { const c = await caches.open(RUNTIME); await c.put(req.url.split('?')[0], res.clone()); }
    return res;
  } catch (err) {
    const c = await caches.open(RUNTIME);
    const hit = await c.match(req.url.split('?')[0]);
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;
  const rel = url.pathname.slice(SCOPE.length);
  if (rel === 'sw.js') return;
  // Impressum und Datenschutz kommen vom Server: immer frisch, ohne Netz der zuletzt geladene Stand.
  if (rel === 'legal.json') { e.respondWith(networkFirst(req)); return; }
  if (req.mode === 'navigate') {
    if (rel === '' || rel === 'index.html') {
      e.respondWith(fromCache(SHELL).then(hit => hit || fetch(req)));
    } else {
      e.respondWith(fetch(req).catch(() => fromCache(SHELL).then(hit => hit || Response.error())));
    }
    return;
  }
  // App-Dateien: aus dem Speicher dieser Version, sonst aus dem Netz (wird nicht nachträglich gespeichert).
  e.respondWith(fromCache(req).then(hit => hit || fetch(req)));
});
