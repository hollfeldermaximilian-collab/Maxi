/* Drucken, Bildschirmhelligkeit, Ordner beobachten. Alles erfunden, nichts wird gedruckt.   node geraet.js <helligkeit|drucken|ordner|seite> [-v] */
/* Teile: helligkeit drucken ordner seite */
process.env.TZ = 'Europe/Berlin';
const { chromium } = require('playwright'), attrappe = require('./attrappe.js'), teil = process.argv[2] || 'helligkeit', viel = process.argv.includes('-v'), seite = 'https://leo.pruef.example/';
let gut = 0, schlecht = 0, b, p; const ok = (n, w, info = '') => { w ? gut++ : schlecht++; if (!w || viel) console.log(`${w ? 'ok' : 'XX'} ${n}${info === '' ? '' : '\n      ' + (typeof info === 'string' ? info : JSON.stringify(info))}`) };
const pause = ms => new Promise(r => setTimeout(r, ms)), an = (f, a) => p.evaluate(f, a), warte = (f, a, ms = 9e3) => p.waitForFunction(f, a, { timeout: ms, polling: 40 }).then(() => true, () => false);
async function neu(huelle, vor = {}) {
  await p?.context().close(); const c = await b.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' }); p = await c.newPage(); p.fehler = []; p.on('pageerror', e => p.fehler.push(e.message));
  await c.route(/^https?:/, x => x.request().url() === seite ? x.fulfill({ path: __dirname + '/seite.html', contentType: 'text/html; charset=utf-8' }) : x.abort());
  await p.addInitScript(v => { localStorage.setItem('ion.eingerichtet', '1'); localStorage.setItem('ion.einst', JSON.stringify({ name: 'Alex Muster', tagesbericht: 'aus', m: { begruesst: 1 } })); for (const [k, w] of Object.entries(v)) if (!localStorage.getItem('ion.' + k)) localStorage.setItem('ion.' + k, JSON.stringify(w)) }, vor);
  await p.addInitScript(attrappe, huelle ? { huelle } : {}); await p.goto(seite); await p.waitForFunction(() => self.__ion && document.body.dataset.z, null, { timeout: 15e3 }); await pause(700)
}
const sag = async (s, ms = 14e3) => { const n = await an(s => { const n = gesagt.length; __ion.frage(s); return n }, s); await warte(n => gesagt.length > n && document.body.dataset.z !== 'denkt', n, ms); await pause(300); return an(n => gesagt.slice(n).join(' '), n) };
const rufe = w => an(w => (self.huelleRufe || []).filter(r => r[0] === w).map(r => r[1]), w), claude = () => an(() => anfragen.length), letzter = async w => (await rufe(w)).at(-1);
const T = {
  async helligkeit() {
    for (const h of ['mac', 'windows']) {
      await neu(h); let a;
      for (const [s, soll] of [['Mach den Bildschirm heller', 80], ['Bildschirm etwas dunkler', 70], ['Noch dunkler', 50], ['Stell die Helligkeit auf 30 Prozent', 30], ['Bildschirmhelligkeit hoch', 50], ['Mach die Monitore viel heller', 90], ['Kannst du den Bildschirm dunkler machen?', 70], ['Bildschirm auf fünfzig Prozent', 50], ['Der Bildschirm ist zu hell', 30], ['Senk die Helligkeit', 10], ['Bildschirm ganz hell', 100]]) { a = await sag(s); ok(`${h}: ${s}`, new RegExp(`stehen auf ${soll} Prozent`).test(a), a) }
      a = await sag('Bildschirm heller'); ok(`${h}: am Anschlag ehrlich`, /Heller geht es nicht/.test(a), a); await an(() => { self.hell = [20, 80] }); a = await sag('Wie hell ist mein Bildschirm?'); ok(`${h}: nennt beide`, /20 und 80 Prozent/.test(a), a);
      await sag('Helligkeit auf 60'); a = await sag('Rückgängig'); ok(`${h}: zurück, je Bildschirm`, (await an(() => self.hell)).join() === '20,80', [a, await an(() => self.hell)]); await an(() => { huelleFehler['system.helligkeit'] = 'nicht_da|Diesen Bildschirm kann ich nicht stellen.' }); a = await sag('Bildschirm heller'); ok(`${h}: Fehler als Satz`, /kann ich nicht stellen/.test(a), a)
      const v = (await rufe('system.helligkeit')).length; for (const s of ['Mach das Licht heller', 'Mach das Hologramm heller', 'Was sehe ich auf dem Bildschirm?']) await sag(s); ok(`${h}: Licht und Hologramm sind nicht gemeint`, (await rufe('system.helligkeit')).length === v); ok(`${h}: keine Fehler`, !p.fehler.length, p.fehler)
    }
  },
  async drucken() {
    for (const h of ['mac', 'windows']) {
      await neu(h); await sag('Setz Milch und Brot auf die Einkaufsliste'); let a = await sag('Druck die Einkaufsliste aus'), d = await letzter('datei.drucken'); ok(`${h}: Einkaufsliste`, /Druckfenster/.test(a) && d?.name === 'einkaufsliste.pdf' && /Milch/.test(Buffer.from(d.daten, 'base64').toString('latin1')), [a, d?.name]); ok(`${h}: behauptet nicht, gedruckt zu haben`, !/gedruckt/.test(a), a);
      a = await sag('Kannst du bitte die Einkaufsliste ausdrucken?'); ok(`${h}: andere Wortstellung`, /Druckfenster/.test(a), a); a = await sag('Druck die Gartenliste aus'); ok(`${h}: unbekannte Liste`, /kenne ich nicht/.test(a), a);
      await an(() => { self.auswahl = null }); a = await sag('Druck diese Datei'); ok(`${h}: markierte Datei`, /Druckfenster|markiert|druckst du am besten/.test(a), a);
      const n = (await rufe('datei.drucken')).length, c = await claude(); for (const s of ['Druck die Taste', 'Was ist ein Drucker?', 'Wie hoch ist der Druck im Reifen?']) await sag(s); ok(`${h}: nicht gemeint`, (await rufe('datei.drucken')).length === n && await claude() > c); ok(`${h}: keine Fehler`, !p.fehler.length, p.fehler)
    }
  },
  async ordner() {
    for (const h of ['mac', 'windows']) {
      await neu(h); await an(() => { self.laufend = 1 }); let a = await sag('Sag Bescheid, wenn der Download fertig ist'); ok(`${h}: einmal`, /sobald er durch ist/.test(a) && (await letzter('ordner.wache')).orte.join() === 'Downloads', [a, await letzter('ordner.wache')]);
      let n = await an(() => gesagt.length); await an(() => __ionEreignis('ordner.neu', { ort: 'Downloads', name: 'Downloads', zahl: 1, dateien: [{ name: 'Urlaub.zip', groesse: 12e6 }] })); await warte(n => gesagt.length > n, n); a = await an(n => gesagt.slice(n).join(' '), n); ok(`${h}: meldet den fertigen Download`, /Download ist fertig: Urlaub/.test(a), a); await pause(300); ok(`${h}: danach ist Schluss`, (await letzter('ordner.wache')).orte.length === 0, await letzter('ordner.wache'));
      a = await sag('Sag mir immer Bescheid, wenn in meinem Download-Ordner etwas Neues liegt'); ok(`${h}: dauerhaft`, /solange ich laufe/.test(a), a); a = await sag('Beobachte den Ordner Rechnungen'); ok(`${h}: eigener Ordner`, (await letzter('ordner.wache')).orte.join() === 'Downloads,Rechnungen', [a, await letzter('ordner.wache')]); a = await sag('Welche Ordner beobachtest du?'); ok(`${h}: zählt auf`, /Downloads und Rechnungen/.test(a), a);
      n = await an(() => gesagt.length); await an(() => __ionEreignis('ordner.neu', { ort: 'Rechnungen', name: 'Rechnungen', zahl: 5, dateien: ['a.pdf', 'b.pdf', 'c.pdf', 'd.pdf', 'e.pdf'].map(name => ({ name, groesse: 9 })) })); await warte(n => gesagt.length > n, n); a = await an(n => gesagt.slice(n).join(' '), n); ok(`${h}: viele auf einmal`, /Fünf neue Dateien im Ordner Rechnungen/.test(a), a);
      a = await sag('Beobachte den Download-Ordner nicht mehr'); ok(`${h}: hört auf`, (await letzter('ordner.wache')).orte.join() === 'Rechnungen', [a, await letzter('ordner.wache')]); await an(() => { huelleFehler['ordner.wache'] = 'nicht_da|Den Ordner „Quark“ finde ich nicht.' }); a = await sag('Beobachte den Ordner Quark'); ok(`${h}: unbekannter Ordner`, /finde ich nicht/.test(a) && (await an(() => localStorage.getItem('ion.ordnerwache'))).includes('Quark') === false, a); ok(`${h}: keine Fehler`, !p.fehler.length, p.fehler)
    }
    await neu('mac', { ordnerwache: [{ ort: 'Downloads', immer: true }] }); ok('nach dem Neustart gilt es weiter', (await letzter('ordner.wache'))?.orte.join() === 'Downloads')
  },
  async seite() {
    await neu(''); for (const [s, re] of [['Mach den Bildschirm heller', /nur in der eigenen App/], ['Sag Bescheid, wenn der Download fertig ist', /nur in der eigenen App/], ['Druck diese Datei', /Mac- und PC-App/]]) { const a = await sag(s); ok(s, re.test(a), a) }
    await sag('Setz Milch auf die Einkaufsliste'); const a = await sag('Druck die Einkaufsliste aus'); ok('Liste kommt als PDF', /liegt als PDF bereit/.test(a), a); ok('keine Fehler', !p.fehler.length, p.fehler)
  }
};
(async () => { b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); try { await T[teil]() } catch (e) { ok('Ablauf', false, e.stack) } await b.close(); console.log(`${gut} gut, ${schlecht} schlecht`); process.exit(schlecht ? 1 : 0) })();
