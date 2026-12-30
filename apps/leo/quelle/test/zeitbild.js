/* Uhr, Timer und Stoppuhr aus Lichtpunkten, dazu die Bühne darunter. NODE_PATH=$(npm root -g) node test/zeitbild.js [uhr timer klingelt stoppuhr saetze boden schmal ruhig] */
const { chromium } = require('playwright'), path = require('path'), attrappe = require('./attrappe.js');
let b, c, p, gut = 0, schlecht = 0; const ok = (n, x, m = '') => { x ? gut++ : schlecht++; console.log((x ? 'ok ' : 'XX ') + n); if (!x && m !== '') console.log('      ' + JSON.stringify(m).slice(0, 500)) }, pause = ms => p.waitForTimeout(ms), an = (f, a) => p.evaluate(f, a);
async function warte(f, a, ms = 7000) { for (const t = Date.now(); Date.now() - t < ms; await pause(80)) if (await an(f, a)) return true; return false }
async function neu(w = 1440, h = 900, mehr = {}) {
  await c?.close(); c = await b.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', viewport: { width: w, height: h }, ...mehr }); p = await c.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', e => ok('Seitenfehler', false, e.stack.split('\n').slice(0, 4).join(' | '))); await c.route(/^https?:/, x => x.abort()); await p.addInitScript(() => { self.__punkte = 256 }); await p.addInitScript(attrappe, {}); await p.goto('file://' + path.join(__dirname, 'seite.html')); await pause(900);
  await an(() => { __ion.halt(); self.sagt = () => [...document.querySelectorAll('.er')].at(-1)?.textContent || ''; self.timer = () => __ion.erinnerungen.items.find(r => r.art === 'timer');
    /* wie viele Sandkörner noch in den Ziffern stecken: Sand ist gelb, oben ist über dem Boden der Ziffern */
    self.sand = () => { const g = __ion.KERN.roh; let o = 0, n = 0; for (let i = 0; i < g.hell.length; i++) if (g.farben[i * 3] > g.farben[i * 3 + 2] * 1.5 && g.hell[i] > .1) { n++; if (g.orte[i * 3 + 1] > .15) o++ } return n ? o / n : 0 } })
}
const frage = async (s, f = 'uhr') => { await an(s => __ion.frage(s), s); return warte(f => __ion.HOLO.jetzt?.form === f, f) };
const T = {
  async uhr() {
    await neu(); ok('Uhr steht in der Mitte', await frage('Zeig mir die Uhrzeit')); ok('sagt die Zeit dazu', await warte(() => /^Es ist \d+:?\d* ?Uhr/.test(sagt())), await an(() => sagt()));
    ok('die Ziffern sind die echte Zeit', await an(() => { const n = new Date(), t = __ion.HOLO.hilf.ZEITBILD.stand({}).text; return t === String(n.getHours()).padStart(2, '0') + ':' + String(n.getMinutes()).padStart(2, '0') }));
    ok('läuft mit', await warte(() => __ion.KERN.morph > 1.7)); const h = () => an(() => { const g = __ion.KERN.roh; let s = 0; for (let i = 0; i < g.hell.length; i++) if (g.orte[i * 3 + 1] < -.35) s += g.hell[i]; return s }), a = await h(); await pause(3100); const z = await h(); ok('die Sekundenreihe füllt sich', Math.abs(z - a) > a * .02, [a, z]);
    ok('bleibt stehen, auch wenn niemand spricht', await (async () => { await pause(2500); return an(() => __ion.HOLO.jetzt?.form === 'uhr') })()); await an(() => __ion.frage('Hologramm weg')); ok('geht auf Zuruf', await warte(() => !__ion.HOLO.jetzt))
  },
  async timer() {
    await neu(); ok('ein gestellter Timer zeigt sich', await frage('Timer Nudeln 9 Minuten')); ok('mit seinem Namen', await an(() => /Nudeln/.test(document.getElementById('hschild').textContent))); await pause(400); const voll = await an(() => sand()); ok('anfangs sind die Ziffern voll', voll > .85, voll);
    await an(() => __ion.erinnerungen.setze({ ...timer(), faellig: Date.now() + 2.7e5 })); await frage('Zeig mir den Timer'); ok('sagt, was bleibt', await warte(() => /^Noch .*(?:Minute|vier|4)/.test(sagt())), await an(() => sagt())); const halb = await an(() => sand()); ok('bei halber Zeit ist der halbe Sand unten', halb > .35 && halb < .62, halb);
    ok('zeigt mm:ss', await an(() => /^04:\d\d$/.test(__ion.HOLO.hilf.ZEITBILD.stand(__ion.HOLO.jetzt.daten).text)), await an(() => __ion.HOLO.hilf.ZEITBILD.stand(__ion.HOLO.jetzt.daten).text));
    await an(() => __ion.frage('Halt den Timer an')); await warte(() => timer()?.pausiert); const s1 = await an(() => __ion.HOLO.hilf.ZEITBILD.stand(__ion.HOLO.hilf.ZEITBILD.timerDaten(timer()))); await pause(1300); const s2 = await an(() => __ion.HOLO.hilf.ZEITBILD.stand(__ion.HOLO.hilf.ZEITBILD.timerDaten(timer()))); ok('angehalten steht auch der Sand', s1.text === s2.text && !s2.geht, [s1, s2]);
    await an(() => { __ion.erinnerungen.loesche(timer().id) }); ok('gelöscht verschwindet er', await warte(() => __ion.HOLO.jetzt?.form !== 'uhr')); await an(() => __ion.frage('Zeig mir den Timer')); ok('ohne Timer sagt er das', await warte(() => /kein Timer/.test(sagt())))
  },
  async klingelt() {
    await neu(); await frage('Timer Tee 5 Minuten'); await an(() => { __ion.holoWeg(); __ion.erinnerungen.setze({ ...timer(), faellig: Date.now() + 900 }); __ion.tick?.() }); ok('abgelaufen steht er in der Mitte', await warte(() => __ion.HOLO.jetzt?.form === 'uhr', 0, 9000)); ok('auf null', await an(() => __ion.HOLO.hilf.ZEITBILD.stand(__ion.HOLO.jetzt.daten).text === '00:00')); await pause(2600); ok('bleibt, solange es klingelt', await an(() => __ion.HOLO.jetzt?.form === 'uhr')); await an(() => __ion.frage('Stopp')); ok('nach „Stopp“ geht er', await warte(() => __ion.HOLO.jetzt?.form !== 'uhr'))
  },
  async stoppuhr() {
    await neu(); await an(() => __ion.frage('Zeig mir die Stoppuhr')); ok('läuft keine, sagt er das', await warte(() => /läuft nicht/.test(sagt()))); await an(() => __ion.frage('Starte die Stoppuhr')); await pause(1500); ok('Stoppuhr steht in der Mitte', await frage('Zeig mir die Stoppuhr')); ok('zählt', await warte(() => { const [m, s] = __ion.HOLO.hilf.ZEITBILD.stand(__ion.HOLO.jetzt.daten).text.split(':'); return +m * 60 + +s >= 2 }))
  },
  /* „die Uhr“ meint die Zeit, „eine Uhr“ eine Sache */
  async saetze() {
    await neu(); const f = []; for (const [s, ja] of [['Zeig die Uhrzeit', 1], ['Zeig mir bitte die aktuelle Uhrzeit an', 1], ['Zeig mir mal die Uhr', 1], ['Blende die Uhrzeit groß ein', 1], ['Zeig die Zeit als Hologramm', 1], ['Zeig mir die Zeit', 1], ['Zeig die Uhrzeit als Hologramm', 1], ['Zeig mir eine Uhr', 0], ['Zeig mir eine goldene Uhr', 0], ['Zeig mir eine Sanduhr', 0], ['Zeig mir die Uhr von Big Ben', 0], ['Zeig mir die Zeitreise durch Berlin', 0]]) { await an(s => { __ion.halt(); __ion.holoWeg(); __ion.frage(s) }, s); const da = await warte(() => __ion.HOLO.jetzt?.form === 'uhr', 0, 1500); if (da !== !!ja) f.push(s) } ok('zwölf Sätze', !f.length, f)
  },
  async boden() {
    await neu(); await frage('Zeig mir die Uhrzeit'); await warte(() => __ion.KERN.morph > 2.6); const hell = (x, y, w, h) => p.screenshot({ clip: { x, y, width: w, height: h } }).then(B => an(async s => { const i = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob()), k = new OffscreenCanvas(i.width, i.height), c = k.getContext('2d'); c.drawImage(i, 0, 0); const D = c.getImageData(0, 0, i.width, i.height).data; let m = 0; for (let j = 0; j < D.length; j += 4) m = Math.max(m, D[j + 2]); return m }, B.toString('base64')));
    const [x, y, r] = await an(() => [__ion.KERN.x, __ion.KERN.y, __ion.KERN.r]), mit = await hell(x - r * .95, y + r * 1.16, r * .5, r * .2); ok('Ring oder Spiegelung am Boden zu sehen', mit > 70, mit); await an(() => __ion.holoWeg()); await pause(1800); const ohne = await hell(x - r * 1.02, y + r * 1.16, r * .3, r * .14); ok('in Ruhe ist der Boden leer', ohne < mit, [mit, ohne])
  },
  async schmal() { for (const [w, h] of [[390, 844], [844, 390]]) { await neu(w, h, { hasTouch: true, isMobile: true }); await frage('Timer Pizza 12 Minuten'); await warte(() => __ion.KERN.morph > 2.4); const r = await an(() => { const O = __ion.KERN.roh.orte; let a = 1e4, b = -1e4; for (let i = 0; i < O.length; i += 300) { const [x] = __ion.KERN.wo([O[i], O[i + 1], O[i + 2]], 1); a = Math.min(a, x); b = Math.max(b, x) } return [a, b, innerWidth] }); ok(`passt auf ${w} mal ${h}`, r[0] > 0 && r[1] < r[2], r) } },
  async ruhig() { await neu(1440, 900, { reducedMotion: 'reduce' }); ok('ruhige Bewegung: Uhr steht sofort', await frage('Zeig mir die Uhrzeit')); ok('ohne Aufbau', await an(() => __ion.KERN.m === 1)) }
};
(async () => { b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const w = process.argv.slice(2).filter(x => T[x]); for (const k of w.length ? w : Object.keys(T)) { const g = gut, s = schlecht, t = Date.now(); try { await T[k]() } catch (e) { ok(k + ' lief durch', false, String(e.message).slice(0, 400)) } console.log(`${k}: ${gut - g} richtig, ${schlecht - s} falsch, ${Math.round((Date.now() - t) / 1e3)} s`) } await b.close(); process.exit(schlecht ? 1 : 0) })();
