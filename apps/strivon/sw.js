// STRIVON – Service Worker der Web-Version (wird von tools/build-web.sh erzeugt, nicht von Hand ändern).
// Startet die App nach dem ersten Besuch auch ohne Internet. Alle Pfade sind relativ zum Ordner der App,
// damit es unter „/“ und unter „/strivon/“ gleich funktioniert. Daten der Nutzer:innen liegen nicht hier,
// sondern im Speicher des Browsers (localStorage) – der Service Worker speichert nur die App-Dateien.
const VERSION = '5abd13d638d8';
const PRECACHE = [
"./",
"manifest.webmanifest",
"css/admin.css",
"css/app.css",
"css/apple.css",
"css/applehealth.css",
"css/chat.css",
"css/chatmedien.css",
"css/coachbuddy.css",
"css/coachx.css",
"css/essen.css",
"css/extras.css",
"css/fonts.css",
"css/gesundheit.css",
"css/insights.css",
"css/loading.css",
"css/meal.css",
"css/motivation.css",
"css/plans.css",
"css/rekorde.css",
"css/sport.css",
"css/start.css",
"css/strivon-coach.css",
"css/web.css",
"js/app.js",
"js/apple.js",
"js/bodymap.js",
"js/brands.js",
"js/coachbuddy.js",
"js/coachfigure.js",
"js/coachtour.js",
"js/core/adminstats.js",
"js/core/barcode.js",
"js/core/body.js",
"js/core/chat.js",
"js/core/chatapi.js",
"js/core/chatmedien.js",
"js/core/coachkb.js",
"js/core/communityauto.js",
"js/core/correlate.js",
"js/core/cycle.js",
"js/core/dedupe.js",
"js/core/einkauf.js",
"js/core/erholung.js",
"js/core/erinnerungen.js",
"js/core/erkennen.js",
"js/core/fasten.js",
"js/core/fotos.js",
"js/core/freunde.js",
"js/core/gpx.js",
"js/core/insights.js",
"js/core/masse.js",
"js/core/mealcalc.js",
"js/core/mitteilungen.js",
"js/core/monatsbericht.js",
"js/core/motivation.js",
"js/core/nativehealth.js",
"js/core/nutrition.js",
"js/core/plan.js",
"js/core/plancodes.js",
"js/core/planimport.js",
"js/core/recovery.js",
"js/core/regeln.js",
"js/core/rekorde.js",
"js/core/runplan.js",
"js/core/schlaf.js",
"js/core/schnell.js",
"js/core/schritte.js",
"js/core/siri.js",
"js/core/sports.js",
"js/core/startbild.js",
"js/core/startlayout.js",
"js/core/stats.js",
"js/core/trainlog.js",
"js/core/units.js",
"js/core/util.js",
"js/core/voice.js",
"js/core/weekly.js",
"js/core/wetter.js",
"js/core/widgets.js",
"js/core/workouts.js",
"js/core/xp.js",
"js/core/ziele.js",
"js/data/exercises.js",
"js/data/foods.js",
"js/data/skills.js",
"js/data/usda.js",
"js/datenschutz.js",
"js/dictation.js",
"js/human.js",
"js/loader.js",
"js/main.js",
"js/musclemap.js",
"js/native-config.js",
"js/native.js",
"js/offline.js",
"js/platform.js",
"js/pwa.js",
"js/server.js",
"js/store.js",
"js/strivon-coach.js",
"js/ui.js",
"js/vendor/capacitor-core.js",
"js/vendor/three.min.js",
"js/vendor/zxing.min.js",
"js/viewer3d.js",
"js/views/account.js",
"js/views/admin.js",
"js/views/applehealth.js",
"js/views/avatar.js",
"js/views/bodysheet.js",
"js/views/camera.js",
"js/views/chat.js",
"js/views/chatgruppe.js",
"js/views/chatmedien.js",
"js/views/coach.js",
"js/views/coachx.js",
"js/views/common.js",
"js/views/community.js",
"js/views/connections.js",
"js/views/einkauf.js",
"js/views/einmalfoto.js",
"js/views/endurance.js",
"js/views/erholung.js",
"js/views/exercise.js",
"js/views/extras.js",
"js/views/fasten.js",
"js/views/fotoeditor.js",
"js/views/gesundheitkarten.js",
"js/views/goals.js",
"js/views/groups.js",
"js/views/health.js",
"js/views/healthtoday.js",
"js/views/insights.js",
"js/views/masse.js",
"js/views/mealscan.js",
"js/views/mitteilungen.js",
"js/views/monatsbericht.js",
"js/views/motivation.js",
"js/views/nutri-ai.js",
"js/views/nutri-overview.js",
"js/views/nutrition.js",
"js/views/onboarding.js",
"js/views/plancodes.js",
"js/views/planimport.js",
"js/views/profile.js",
"js/views/rekorde.js",
"js/views/rungoal.js",
"js/views/schlaf.js",
"js/views/schritte.js",
"js/views/session.js",
"js/views/skills.js",
"js/views/spitzname.js",
"js/views/sport.js",
"js/views/startanpassen.js",
"js/views/startkarten.js",
"js/views/startpath.js",
"js/views/sticker.js",
"js/views/today.js",
"js/views/tools.js",
"js/views/training.js",
"js/views/wetter.js",
"fonts/inter-latin-ext.woff2",
"fonts/inter-latin.woff2",
"fonts/manrope-latin-ext.woff2",
"fonts/manrope-latin.woff2",
"icons/apple-touch-icon.png",
"icons/icon-192.png",
"icons/icon-512.png",
"icons/icon.svg",
"assets/human-data.txt",
"assets/human.json",
"assets/photos/foto-01.webp",
"assets/photos/foto-02.webp",
"assets/photos/foto-03.webp",
"assets/photos/foto-04.webp",
"assets/photos/foto-05.webp",
"assets/photos/foto-06.webp",
"assets/photos/foto-07.webp",
"assets/photos/foto-08.webp",
"assets/photos/foto-09.webp",
"assets/photos/foto-10.webp",
"assets/photos/foto-11.webp",
"assets/photos/foto-12.webp",
"assets/photos/foto-13.webp"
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
    // Push-Abo einer früheren Seite unter dieser Adresse (z. B. Finanzseite) beenden; das eigene STRIVON-Abo
    // (Coach-Nachricht, von js/server.js im Laufzeit-Speicher als „__push-abo“ vermerkt) bleibt bestehen.
    try {
      const sub = self.registration.pushManager && await self.registration.pushManager.getSubscription();
      if (sub) {
        const mark = await (await caches.open(RUNTIME)).match(abs('__push-abo'));
        const eigen = mark ? (await mark.json()).endpoint === sub.endpoint : false;
        if (!eigen) await sub.unsubscribe();
      }
    } catch { /* egal */ }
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

// Mitteilungen (Dienst strivon-api): {title, body, tag, url, leise?, badge?} – Coach, Erinnerungen, Chats, Freunde.
// leise = Ruhezeit (ohne Ton/Vibration); badge = ungelesene Nachrichten am App-Symbol (installierte Web-App).
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  const zeigen = self.registration.showNotification(String(d.title || 'STRIVON').slice(0, 120), {
    body: String(d.body || '').slice(0, 500),
    tag: d.tag || 'strivon-coach',
    renotify: String(d.tag || '').startsWith('strivon-chat-'),
    silent: !!d.leise,
    icon: abs('icons/icon-192.png'),
    badge: abs('icons/icon-192.png'),
    lang: 'de',
    data: { url: d.url || './' }
  });
  const zahl = Number.isInteger(d.badge) && d.badge >= 0 && self.navigator?.setAppBadge
    ? (d.badge ? self.navigator.setAppBadge(d.badge) : self.navigator.clearAppBadge()).catch(() => {}) : null;
  e.waitUntil(Promise.all([zeigen, zahl]));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  let url = new URL(e.notification.data?.url || './', self.registration.scope);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) url = new URL(SHELL);
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find(c => new URL(c.url).pathname.startsWith(SCOPE));
    if (win) {
      try { await win.focus(); } catch { /* manche Browser erlauben nur openWindow */ }
      win.postMessage({ type: 'strivon:push-oeffnen', url: url.href });
      return;
    }
    await self.clients.openWindow(url.href);
  })());
});
