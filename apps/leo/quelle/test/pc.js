/* Teile: worte wege */
/* Die Seite in der PC-App: dieselbe Seite, andere Hülle. Was sie anbieten darf, steht im Quelltext der App (nativ/Windows). Alle Angaben erfunden, kein echter Dienst.
   node pc.js <worte|wege> [-v]   BILD=<Vorsatz> legt Bilder ab. */
process.env.TZ = 'Europe/Berlin';
const { chromium } = require('playwright'), fs = require('fs'), pfad = require('path'), attrappe = require('./attrappe.js'), teil = process.argv[2] || 'worte', viel = process.argv.includes('-v'), BILD = process.env.BILD, seite = 'https://ion.test/';
let gut = 0, schlecht = 0, b, p; const ok = (n, w, info = '') => { w ? gut++ : schlecht++; if (!w || viel) console.log(`${w ? 'ok' : 'XX'} ${n}${info === '' ? '' : '\n      ' + (typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 700)}`) };
const pause = ms => new Promise(r => setTimeout(r, ms)), W = pfad.join(__dirname, '../../nativ/Windows');
/* Die Aufrufe der echten App, aus ihren Quellen gelesen. So prüft diese Datei nie gegen eine Wunschliste. */
const KANN = [...new Set(['App', 'Kern'].flatMap(o => fs.readdirSync(pfad.join(W, o)).filter(f => f.endsWith('.cs')).flatMap(f => [...fs.readFileSync(pfad.join(W, o, f), 'utf8').matchAll(/Biete\("([a-z]+\.[a-z]+)"/g)].map(m => m[1]))))].filter(n => n !== 'hintergrund.bereit');
async function neu(opt = {}, einst = {}) {
  await p?.context().close(); const c = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: BILD ? 2 : 1, locale: 'de-DE', timezoneId: 'Europe/Berlin' }); p = await c.newPage(); p.fehler = []; p.on('pageerror', e => p.fehler.push(e.message));
  await c.route(/^https?:/, x => x.request().url() === seite ? x.fulfill({ path: __dirname + '/seite.html', contentType: 'text/html; charset=utf-8' }) : x.abort());
  await p.addInitScript(e => { localStorage.setItem('ion.eingerichtet', '1'); localStorage.setItem('ion.einst', JSON.stringify({ name: 'Alex Muster', ort: 'Nürnberg', tagesbericht: 'aus', m: { begruessung: false }, ...e })) }, einst);
  await p.addInitScript(attrappe, { leer: true, huelle: 'windows', kann: KANN, ...opt }); await p.goto(seite); await p.waitForFunction(() => self.__ion && document.body.dataset.z, null, { timeout: 15e3 }); await pause(900)
}
const an = (f, a) => p.evaluate(f, a), warte = (f, a, ms = 9e3) => p.waitForFunction(f, a, { timeout: ms, polling: 40 }).then(() => true, () => false);
const sag = async s => { const n = await an(s => { const n = gesagt.length; __ion.frage(s); return n }, s); await warte(n => gesagt.length > n && document.body.dataset.z !== 'denkt', n, 12e3); await pause(120); return an(() => document.querySelector('.er')?.textContent || '') };
const FREMD = /\b(?:Mac|macOS|Menüleiste|Dock|iPhone|FaceTime|iMessage|Kurzbefehle?|Systemeinstellungen|Befehlstaste|Finder)\b/;
const T = {
  async worte() {
    ok('App bietet nichts, was Windows nicht hergibt', !KANN.some(k => /^(?:kalender|kontakte|mail|kurzbefehl)\.|^nachricht\.lesen$|^telefon\.auflegen$/.test(k)) && KANN.length > 50, KANN.length); await neu();
    ok('Hülle ist da', await an(() => document.body.dataset.huelle === 'windows'));
    for (const blatt of ['Verbindungen', 'Freigaben', 'Einstellungen']) {
      await an(b => __ion.blatt(b), blatt); await pause(500); const t = await an(() => document.body.innerText), f = t.split('\n').filter(z => FREMD.test(z) && !/nur in der Mac-App/i.test(z));
      ok(`${blatt}: keine Worte vom Mac`, t.length > 200 && !f.length, f); if (BILD) await p.screenshot({ path: `${BILD}${blatt.toLowerCase()}.png` })
    }
    const v = await an(() => __ion.verbindungsListe()), von = id => v.find(e => e.id === id);
    ok('Kalender, Kontakte und Mail: ehrlich, dass es nicht geht', ['kalender', 'kontakte', 'mail'].every(i => von(i)?.stand === 'fehlt' && /auf dem PC nicht/i.test(von(i).text)), v.slice(0, 6)); ok('WhatsApp ja, SMS nicht genannt', von('nachrichten')?.name === 'WhatsApp' && von('nachrichten').stand === 'app');
    const w = await an(() => JSON.stringify(__ion.werkzeuge().map(w => [w.name, w.description, w.inputSchema]))); ok('Werkzeuge ohne FaceTime, SMS und Kurzbefehl', !/facetime|"sms"|oder SMS|"kurzbefehl"|Kurzbefehl starten/.test(w) && /programm_schliessen/.test(w), w.match(/.{60}(?:facetime|"sms"|oder SMS|"kurzbefehl"|Kurzbefehl starten).{20}/)?.[0]);
    const a = await sag('Schalte dich stumm'); ok('Stumm ohne Worte vom Mac', a.length > 10 && !FREMD.test(a), a); ok('keine Fehler', !p.fehler.length, p.fehler)
  },
  async wege() {
    await neu(); await an(() => __ion.kontakte.setze({ name: 'Petra Beispiel', spitz: '', nummer: '+49 171 5550114' })); const rufe = n => an(n => huelleRufe.filter(r => r[0] === n).map(r => r[1]), n);
    let a = await sag('Schreib Petra per SMS, dass ich später komme'); ok('SMS gibt es nicht: sagt es und fragt', /^SMS gehen vom PC aus nicht, deshalb über WhatsApp/.test(a) && /\?$/.test(a.trim()), a); ok('noch nichts gesendet', !(await rufe('nachricht.senden')).length);
    ok('kein SMS-Knopf auf der Karte', await an(() => !/SMS/.test([...document.querySelectorAll('.kachel')].map(e => e.textContent).join())));
    a = await sag('Ja'); let r = await rufe('nachricht.senden'); ok('nach dem Ja über WhatsApp', r.length === 1 && r[0].weg === 'whatsapp' && /später/.test(r[0].text), [a, r]);
    await an(() => { huelleStand['telefon.anrufen'] = 'tippen' }); a = await sag('Ruf Petra an'); r = await rufe('telefon.anrufen'); ok('Anruf geht an den Smartphone-Link und wartet auf die Bestätigung', r.length === 1 && /Bestätigung/.test(a), [a, r]);
    a = await sag('Schließ Spotify'); a = await sag('Fenster in die Taskleiste'); r = await rufe('programm.fenster'); ok('„In die Taskleiste“ legt das Fenster ab', r.at(-1)?.platz === 'ablegen', [a, r]);
    a = await sag('Schalte das Licht im Flur an'); ok('Licht: ehrlich nur auf dem Mac', /nur in der Mac-App/.test(a), a); a = await sag('Lies meine Mails vor'); ok('Mails: ehrlich', !/\bneue Mail/.test(a) && a.length > 10, a);
    ok('keine Fehler', !p.fehler.length, p.fehler)
  }
};
if (teil === '--teile') { console.log(Object.keys(T).join('\n')); process.exit(0) }
(async () => { b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); try { await T[teil]() } catch (e) { ok('Ablauf', false, e.stack) } await b.close(); console.log(`${gut} gut, ${schlecht} schlecht`); process.exit(schlecht ? 1 : 0) })();
