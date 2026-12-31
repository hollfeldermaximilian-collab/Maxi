/* Teile: web apps grenzen */
/* „Tritt dem Meeting bei“: der Link aus dem Termin. Alle Termine und Adressen erfunden, geöffnet wird nichts.   node besprechung.js <web|apps|grenzen> [-v] */
process.env.TZ = 'Europe/Berlin';
const { chromium } = require('playwright'), attrappe = require('./attrappe.js'), teil = process.argv[2] || 'web', viel = process.argv.includes('-v'), seite = 'https://leo.pruef.example/';
let gut = 0, schlecht = 0, b, p; const ok = (n, w, info = '') => { w ? gut++ : schlecht++; if (!w || viel) console.log(`${w ? 'ok' : 'XX'} ${n}${info === '' ? '' : '\n      ' + (typeof info === 'string' ? info : JSON.stringify(info))}`) };
const pause = ms => new Promise(r => setTimeout(r, ms)), an = (f, a) => p.evaluate(f, a), warte = (f, a, ms = 9e3) => p.waitForFunction(f, a, { timeout: ms, polling: 40 }).then(() => true, () => false);
/* T: [Titel, Minuten ab jetzt, Dauer, Ort] */
async function neu(huelle, T, opt = {}) {
  await p?.context().close(); const c = await b.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' }); p = await c.newPage(); p.fehler = []; p.on('pageerror', e => p.fehler.push(e.message));
  await c.route(/^https?:/, x => x.request().url() === seite ? x.fulfill({ path: __dirname + '/seite.html', contentType: 'text/html; charset=utf-8' }) : x.abort());
  await p.addInitScript(() => { localStorage.setItem('ion.eingerichtet', '1'); localStorage.setItem('ion.einst', JSON.stringify({ name: 'Alex Muster', tagesbericht: 'aus', m: { begruesst: 1 } })) });
  await p.addInitScript(attrappe, { leer: true, ...(huelle ? { huelle } : {}), ...opt });
  await p.addInitScript(T => { termine.length = 0; T.forEach(([titel, ab, dauer, ort], i) => { const d = new Date(Date.now() + ab * 6e4); termine.push({ id: 'b' + i, titel, d, ende: new Date(+d + dauer * 6e4), ort }) }); if (self.__ionHuelle) self.kalPc = [{ name: 'Arbeit', fehlt: false }]; self.auf = []; self.open = u => { auf.push(String(u)); return {} } }, T);
  await p.goto(seite); await p.waitForFunction(() => self.__ion && document.body.dataset.z, null, { timeout: 15e3 }); await pause(500)
}
const sag = async s => { const n = await an(s => { const n = gesagt.length; __ion.frage(s); return n }, s); await warte(n => gesagt.length > n && document.body.dataset.z !== 'denkt', n, 12e3); await pause(250); return an(n => gesagt.slice(n).join(' '), n) };
const offen = () => an(() => (self.huelleRufe || []).filter(r => r[0] === 'adresse.oeffnen').map(r => r[1].url)), links = () => an(() => [...document.querySelectorAll('a[href]')].map(a => a.href).filter(h => /zoom|teams|meet/.test(h)));
const ZOOM = 'https://eu01web.zoom.us/j/123?pwd=a.1', TEAMS = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0', MEET = 'https://meet.google.com/abc-defg-hij';
const T = {
  async web() {
    await neu('', [['Teamrunde', -5, 60, ZOOM], ['Friseur', 60, 30, 'Beispielweg 3']], { verbunden: ['Google Calendar'] }); let a = await sag('Tritt dem Meeting bei');
    ok('Artefakt: Link liegt als Knopf bereit oder ist offen', /Zoom für Teamrunde/.test(a) && ((await links()).includes(ZOOM) || (await an(() => auf)).includes(ZOOM)), [a, await links(), await an(() => auf)]); ok('keine Fehler', !p.fehler.length, p.fehler)
  },
  async apps() {
    for (const h of ['mac', 'windows']) {
      await neu(h, [['Teamrunde', -5, 60, ZOOM], ['Planung', 300, 30, TEAMS]], h === 'windows' ? { mehr: ['kalender.lesen', 'kalender.stand', 'kalender.verbinden', 'kalender.trennen'] } : {}); let a = await sag('Geh in das Meeting'); if (/\?$/.test(a.trim())) a = await sag('Ja');
      ok(`${h}: öffnet die laufende`, (await offen()).join() === ZOOM, [a, await offen()]);
      a = await sag('Öffne den Link zur Planung'); ok(`${h}: die spätere erst nach Rückfrage`, /Planung beginnt erst .*Trotzdem jetzt öffnen\?/.test(a) && (await offen()).length === 1, a); a = await sag('Nein'); ok(`${h}: Nein lässt sie zu`, (await offen()).length === 1, a);
      a = await sag('Wann ist mein nächstes Online-Meeting?'); ok(`${h}: nennt die laufende`, /Teamrunde läuft schon, über Zoom/.test(a), a); ok(`${h}: keine Fehler`, !p.fehler.length, p.fehler)
    }
  },
  async grenzen() {
    await neu('mac', [['Runde A', -5, 60, ZOOM], ['Runde B', 10, 60, MEET]]); let a = await sag('Tritt der Besprechung bei'); ok('zwei gleichzeitig: fragt', /Zwei kommen infrage/.test(a) && !(await offen()).length, a); a = await sag('Runde B'); if (/öffnen\?$/.test(a.trim())) a = await sag('Ja'); ok('die gewählte geht auf', (await offen()).join() === MEET, [a, await offen()]);
    await neu('mac', [['Falle', -5, 60, 'https://zoom.us.boese.example/j/1'], ['Falle zwei', -5, 60, 'http://zoom.us/j/1'], ['Arzt', 20, 30, 'Praxis']]); a = await sag('Tritt dem Meeting bei'); ok('fremde Adressen öffnet er nicht', /kein Besprechungslink/.test(a) && !(await offen()).length, [a, await offen()]);
    await neu('mac', [['Vorbei', -90, 60, ZOOM]]); a = await sag('Starte die Videokonferenz'); ok('Vergangenes zählt nicht', /kein Besprechungslink/.test(a), a); a = await sag('Öffne den Link zu Quartalszahlen'); ok('ohne passenden Termin bleibt der Satz frei', !/Besprechungslink/.test(a), a); a = await sag('Öffne den Zoom-Link zu Quartalszahlen'); ok('nach einem Zoom-Link gefragt: sagt, dass keiner da ist', /keinen Besprechungslink/.test(a), a);
    ok('keine Fehler', !p.fehler.length, p.fehler)
  }
};
if (teil === '--teile') { console.log(Object.keys(T).join('\n')); process.exit(0) }
(async () => { b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); try { await T[teil]() } catch (e) { ok('Ablauf', false, e.stack) } await b.close(); console.log(`${gut} gut, ${schlecht} schlecht`); process.exit(schlecht ? 1 : 0) })();
