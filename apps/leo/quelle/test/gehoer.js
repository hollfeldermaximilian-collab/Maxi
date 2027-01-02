/* Eigenes Gehör in echtem Chromium: Das Mikrofon spielt eine Aufnahme, der Browser hat keine eigene Spracherkennung (oder sie antwortet nicht). Kein Dienst, kein Netz. */
/* Teile: gespraech ruf ausweich nein */
/* node gehoer.js <Teil> [-v]   Braucht die Dateien aus quelle/gehoer/hole.py in apps/leo/gehoer oder GEHOER=<Ordner>, „ruf“ und „nein“ auch RUFWORT=<Ordner>, dazu eigene Aufnahmen
   AUFNAHMEN=<Ordner> mit frage.wav („Wie spät ist es?“), ruf.wav („Hey Leo, wie spät ist es?“), nein.wav („Hey Leon, kommst du heute mit?“). Fehlt etwas, wird übersprungen. */
const fs = require('fs'), pfad = require('path'), http = require('http'), I = pfad.join(__dirname, '../..'), teil = process.argv[2] || 'gespraech', viel = process.argv.includes('-v'), G = process.env.GEHOER || I + '/gehoer', R = process.env.RUFWORT || I + '/rufwort', A = process.env.AUFNAHMEN || '';
let gut = 0, schlecht = 0; const ok = (n, w, info = '') => { w ? gut++ : schlecht++; if (!w || viel) console.log(`${w ? 'ok' : 'XX'} ${n}${info === '' ? '' : '\n      ' + String(info).slice(0, 420)}`) };
const ART = { html: 'text/html; charset=utf-8', js: 'text/javascript', wasm: 'application/wasm', json: 'application/json' };
async function seite(datei, { ohneSR = true, einst = {}, ohneGehoer = false } = {}) {
  const { chromium } = require('playwright'), geholt = [], s = http.createServer((q, a) => { const p = q.url.split('?')[0]; geholt.push(p); const f = p === '/' ? __dirname + '/seite.html' : /^\/gehoer\/[\w.]+$/.test(p) && !ohneGehoer ? G + p.slice(7) : /^\/rufwort\/[\w.-]+$/.test(p) ? R + p.slice(8) : ''; if (!f || !fs.existsSync(f)) return a.writeHead(404).end(); a.writeHead(200, { 'content-type': ART[f.split('.').pop()] }).end(fs.readFileSync(f)) });
  await new Promise(f => s.listen(0, '127.0.0.1', f)); const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${A}/${datei}%noloop`] }), p = await (await b.newContext({ permissions: ['microphone'] })).newPage(), fehler = [];
  p.on('pageerror', e => fehler.push(e.message)); await p.addInitScript(([o, e]) => { if (o) for (const k of ['SpeechRecognition', 'webkitSpeechRecognition']) Object.defineProperty(self, k, { value: undefined, configurable: true }); try { localStorage.setItem('ion.einst', JSON.stringify({ auftakt: false, ...e })) } catch { } }, [ohneSR, einst]);
  await p.goto(`http://localhost:${s.address().port}/`); return { p, geholt, fehler, zu: async () => { await b.close(); s.close() }, lage: () => p.evaluate(() => ({ z: document.body.dataset.z, ohr: document.body.dataset.ohr, wach: __ion.wach, hoert: __ion.hoert, live: __ion.live, zuege: __ion.zuege.map(z => z.ich ?? z.u?.textContent ?? ''), log: document.getElementById('log').textContent, meldung: document.getElementById('meldung').innerText, ruf: [__ion.rufOhr.stand(), __ion.rufOhr.grund(), __ion.rufOhr.gezaehlt(), __ion.rufOhr.pegel()] })) };
}
const warte = async (p, f, ms, x) => p.waitForFunction(f, x, { timeout: ms, polling: 50 }).then(() => true, () => false);
const T = {
  async gespraech() {
    const b = await seite('frage.wav'), { p } = b; try {
      await p.waitForTimeout(600); await p.evaluate(() => { self.t0 = performance.now(); __ion.taste() }); ok('lädt nach dem ersten Klick und hört dann von selbst zu', await warte(p, () => __ion.hoert, 25000), JSON.stringify(await b.lage()));
      ok('Text wächst schon beim Sprechen', await warte(p, () => /wie sp/i.test(__ion.live), 15000), (await b.lage()).live); ok('Leo antwortet auf die gesprochene Frage', await warte(p, () => /\d{1,2}[:. ]\d{2}|uhr/i.test(document.getElementById('log').textContent), 9000), JSON.stringify(await b.lage()));
      ok('nur eigene Dateien geholt', b.geholt.every(x => /^\/$|^\/(?:gehoer|rufwort|stimme)\/|favicon/.test(x)), b.geholt); ok('keine Fehler auf der Seite', !b.fehler.length, b.fehler);
      ok('bietet danach einmal „Hey Leo“ an', await warte(p, () => /Hey L\.?E\.?O/i.test(document.getElementById('meldung').innerText) && !document.getElementById('meldung').hidden, 12000)); await p.locator('#meldung button').click(); await p.waitForTimeout(300); ok('ein Klick schaltet es dauerhaft ein', await p.evaluate(() => __ion.wach && __ion.E.rufwort && JSON.parse(localStorage.getItem('ion.einst')).rufwort));
      await p.evaluate(() => __ion.stummSchalten(true)); await p.waitForTimeout(300); ok('stumm gibt das Mikrofon frei', (await b.lage()).ohr === 'stumm');
    } finally { await b.zu() }
  },
  async ruf() {
    const b = await seite('ruf.wav', { einst: { rufwort: true } }), { p } = b; try {
      ok('lädt von selbst und wartet auf „Hey Leo“', await warte(p, () => __ion.wach && document.body.dataset.ohr === 'bereit', 25000), JSON.stringify(await b.lage())); await p.evaluate(() => Object.defineProperty(document, 'hidden', { get: () => true })); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(200); ok('auch im verdeckten Tab bereit', (await b.lage()).ohr === 'bereit');
      ok('Ruf und Frage in einem Atemzug: Leo antwortet', await warte(p, () => /uhr|\d{1,2}[:. ]\d{2}/i.test(document.getElementById('log').textContent), 30000), JSON.stringify(await b.lage())); ok('das Rufwort steht nicht in der Frage', !(await b.lage()).zuege.some(t => /\bion\b/i.test(t)), (await b.lage()).zuege);
      ok('danach wartet er wieder auf „Hey Leo“', await warte(p, () => document.body.dataset.z === 'ruhe' && document.body.dataset.ohr === 'bereit', 20000), JSON.stringify(await b.lage())); ok('keine Fehler auf der Seite', !b.fehler.length, b.fehler);
    } finally { await b.zu() }
  },
  async nein() {
    const b = await seite('nein.wav', { einst: { rufwort: true } }), { p } = b; try { ok('bereit', await warte(p, () => __ion.wach && document.body.dataset.ohr === 'bereit', 25000)); const vor = (await b.lage()).log; await p.waitForTimeout(16000); const l = await b.lage(); ok('ein Satz an jemand anderen bleibt ohne Reaktion', !l.zuege.length && l.log === vor, JSON.stringify(l)); ok('keine Fehler auf der Seite', !b.fehler.length, b.fehler) } finally { await b.zu() }
  },
  async ausweich() {
    const b = await seite('frage.wav', { ohneSR: false }), { p } = b; try { await p.waitForTimeout(900); ok('ohne Anlass wird das Modell nicht geladen', !b.geholt.some(x => /teil\d/.test(x)), b.geholt); await p.evaluate(() => __ion.taste()); ok('antwortet die Erkennung des Browsers nicht, hört Leo selbst', await warte(p, () => /uhr|\d{1,2}[:. ]\d{2}/i.test(document.getElementById('log').textContent), 40000), JSON.stringify(await b.lage())); ok('keine Fehler auf der Seite', !b.fehler.length, b.fehler) } finally { await b.zu() }
    const c = await seite('frage.wav', { ohneGehoer: true }); try { await c.p.waitForTimeout(700); await c.p.evaluate(() => __ion.taste()); ok('fehlt das Gehör, springt die Tastatur ein', await warte(c.p, () => 't' in document.body.dataset || 'k' in document.body.dataset, 5000), JSON.stringify(await c.lage())) } finally { await c.zu() }
  }
};
(async () => { const noetig = { frage: 'frage.wav', gespraech: 'frage.wav', ausweich: 'frage.wav', ruf: 'ruf.wav', nein: 'nein.wav' }[teil]; if (!A || !fs.existsSync(`${A}/${noetig}`) || !fs.existsSync(G + '/inhalt.json')) return console.log(`übersprungen: ${teil}, Dateien fehlen`); await T[teil](); console.log(`${teil}: ${gut} gut, ${schlecht} schlecht`); process.exit(schlecht ? 1 : 0) })().catch(e => { console.log('XX', e); process.exit(1) });
