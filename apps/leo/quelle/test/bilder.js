/* Wikipedia, Wikidata und Commons als Quelle: wovon eine Frage handelt, die Karte folgt den ausgesprochenen Orten, freie Aufnahmen für Hologramm und Moodboard. Fotos erscheinen hier nirgends, die prüft moodboard.js.
   Das Netz ist nachgestellt (wiki.js), kein echter Dienst wird berührt.
   node bilder.js <Teil> [Bildordner] [-v]   vorher: python3 ../bau.py --pruefe */
/* Teile: themen folgt privat netz fund ruhig */
process.env.TZ = 'Europe/Berlin';
const { chromium } = require('playwright'), attrappe = require('./attrappe.js'), wiki = require('./wiki.js'), fs = require('fs');
const [, , teil = 'themen', ordner = ''] = process.argv, seite = 'file://' + __dirname + '/seite.html', laut = process.argv.includes('-v'), mitBild = ordner && ordner[0] !== '-';
let gut = 0, schlecht = 0, b, p, c, M;
const ok = (n, w, info = '') => { w ? gut++ : schlecht++; if (!w || laut) console.log(`${w ? 'ok' : 'XX'} ${n}${info !== '' ? '\n      ' + String(info).slice(0, 700) : ''}`) };
const pause = ms => new Promise(r => setTimeout(r, ms)), warte = (f, a, ms = 15000) => p.waitForFunction(f, a, { timeout: ms, polling: 40 }).then(() => true, () => false), an = (f, a) => p.evaluate(f, a);
const bild = async n => { if (mitBild) { fs.mkdirSync(ordner, { recursive: true }); await p.screenshot({ path: `${ordner}/${n}.png` }) } };
async function neu(w = 1440, h = 900, { opt = {}, mehr, netz = {} } = {}) {
  await c?.close(); c = await b.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: 'dark', viewport: { width: w, height: h }, hasTouch: w < 1000, ...mehr }); p = await c.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', e => ok('Seitenfehler', false, e.stack.split('\n').slice(0, 4).join(' | '))); p.on('console', m => /error|warning/.test(m.type()) && !/Failed to load|Fetch API cannot load|ERR_|net::|GPU stall|GL Driver|GroupMarker|Content Security Policy/.test(m.text()) && ok('Konsole', false, m.text()));
  await c.route(/^https?:/, x => x.abort()); M = await wiki(c, netz); await p.addInitScript(attrappe, opt);
  await p.addInitScript(() => { self.BI = () => __ion.HOLO.hilf.BILDER; self.schlichtTest = t => t.toLowerCase().replace(/[?.!]/g, '').trim(); self.dran = () => BI().G.dran?.titel || ''; self.orte = () => BI().G.S.map(s => s.titel); self.fotos = () => document.querySelectorAll('.spalte img,#buehne img,.mb').length; self.war = []; setInterval(() => { if (!self.__ion) return; const g = BI().G, d = g.dran; if (d && war.at(-1)?.[0] !== d.titel) { war.push([d.titel, __ion.HOLO.lupe, __ion.B.z]) } }, 30) });
  await p.goto(seite); await pause(900)
}
/* fragt und lässt Leo so lange reden, wie die Prüfung braucht */
const frage = (t, antwort, redet = 9000) => an(([t, a, r]) => { self.redet = r; self.langsam = 5; self.antwort = a; __ion.frage(t) }, [t, antwort, redet]);
const folgt = (n, ms) => warte(n => war.some(v => v[0] === n), n, ms);
const T = {
  /* wovon die Frage handelt, und wann es keine Bilder gibt */
  async themen() {
    await neu(); const S = t => an(t => { const T = BI().hilf.themaVon(t); return T ? T.art + ':' + (T.name || T.ort || T.land.name) + (T.fragt ? '/' + T.fragt : '') : null }, t);
    for (const [t, e] of [
      ['Erzähl mir etwas über Indien', 'land:Indien'], ['Was weißt du über Deutschland?', 'land:Deutschland'], ['Wie sieht die Flagge von Frankreich aus?', 'land:Frankreich/flagge'], ['Was ist die Hauptstadt von Indien?', 'land:Indien/hauptstadt'], ['Wer ist der Präsident von Frankreich?', 'land:Frankreich/staat'], ['Wer ist Bundeskanzler?', 'land:Deutschland/regierung'], ['Wie viele Einwohner hat Indien?', 'land:Indien/zahl'],
      ['Erzähl mir etwas über Paris', 'ort:Paris'], ['Wie hoch ist der Eiffelturm?', 'ding:Eiffelturm'], ['Wer war Albert Einstein?', 'name:Albert Einstein'], ['Wann wurde Albert Einstein geboren?', 'name:Albert Einstein'], ['Was weißt du über den Kölner Dom?', 'ding:Kölner Dom'], ['Was ist Sushi?', 'ding:Sushi'],
      ['Wer ist Lena Berger?', null], ['Wer bist du?', null], ['Wie spät ist es in Indien', null], ['Wie wird das Wetter in Paris', null], ['Ruf Papa an', null], ['Setz Sushi auf die Einkaufsliste', null], ['Was ist mein nächster Termin?', null], ['Was steht heute an?', null], ['Schreib Lena, dass ich komme', null], ['Wie geht es dir?', null], ['Was hat Mama geschrieben?', null], ['Wo ist mein Handy?', null], ['Spiel Musik', null]
    ]) { const r = await S(t); ok(`„${t}“`, r === e, `${r} statt ${e}`) }
    const Q = await an(() => [['Wer hat Amerika entdeckt?', 1], ['Was hat Lena geschrieben?', 0], ['Wo ist das Paket?', 0], ['Was steht im Vertrag?', 0], ['Wann kommt Lena?', 0], ['Wie geht es dir?', 0], ['Welche Städte liegen am Rhein?', 1]].filter(([t, e]) => BI().hilf.wissensfrage(schlichtTest(t)) !== !!e).map(v => v[0]).join()); ok('Antwortnamen nur bei Wissensfragen', !Q, Q);
    const N = await an(() => BI().hilf.namenIn('Im Norden fließt der Ganges. Lena Berger wohnt in Frankfurt am Main, nahe dem Turm von Pisa und der Sagrada Família.').map(v => v.W.join(' '))); ok('Namen in der Antwort, keine Kontakte', N.join('|') === 'Norden|Ganges|Frankfurt am Main|Turm von Pisa|Sagrada Família', N.join('|'));
    const g = await an(() => [['Eiffelturms', 'Eiffelturm'], ['Roten Meer', 'Rotes Meer'], ['Brandenburger Tores', 'Brandenburger Tor'], ['Ganges', 'Ganges']].filter(([a, b]) => !BI().hilf.grund(a).includes(b)).join()); ok('Grundform gefunden', !g, g);
    const A = await an(() => [[{ title: 'Ganges', description: 'Strom in Indien', coordinates: [{ lat: 25, lon: 83, primary: true, globe: 'earth' }] }, 'ort'], [{ title: 'Albert Einstein', description: 'theoretischer Physiker (1879–1955)' }, 'person'], [{ title: 'Kölner Dom', description: 'Kirche in Köln', coordinates: [{ lat: 50, lon: 6, primary: true }] }, 'bauwerk'], [{ title: 'Tiger', description: 'Art der Gattung Panthera' }, 'tier'], [{ title: 'Hinduismus', description: 'Religion' }, null], [{ title: 'Tycho', description: 'Krater', coordinates: [{ lat: 1, lon: 2, globe: 'moon' }] }, null]].map(([p, e]) => [BI().hilf.artVon(p), e, p.title]).filter(v => v[0] !== v[1]).join(' ')); ok('Arten erkannt', !A, A)
  },
  /* L.E.O. nennt einen Ort: Die Karte rückt ihm entgegen, im Takt der Stimme, und nirgends erscheint ein Foto */
  async folgt() {
    await neu(); await frage('Wie viele Einwohner hat Indien?', 'Indien hat rund 1,4 Milliarden Einwohner und eine sehr alte Geschichte mit vielen Sprachen. Durch den Norden fließt der Ganges, das ist der heilige Strom des Landes. Das wirtschaftliche Zentrum im Westen heißt Mumbai, und im Wald lebt der Tiger.', 12000);
    ok('die Karte von Indien steht', await warte(() => document.body.dataset.h === 'land')); ok('sie folgt zum Ganges', await folgt('Ganges', 22000), await an(() => [orte(), war])); await pause(900); ok('und rückt dabei näher', await an(() => __ion.HOLO.lupe > 1.03), await an(() => __ion.HOLO.lupe)); await bild('ganges'); ok('dann nach Mumbai', await folgt('Mumbai', 16000), await an(() => war)); ok('Tier, Religion und Wetterwörter sind kein Ort', await an(() => !orte().some(t => /Tiger|Hinduismus|Regen/.test(t))), await an(() => orte())); ok('kein Foto, nirgends', await an(() => fotos() === 0)); ok('und keins geladen', !M.bilder.length, M.bilder); ok('höchstens fünfzig Titel je Abfrage', M.rufe.every(r => r.split('|').length <= 50));
    ok('am Ende steht die Karte wieder ruhig', await warte(() => __ion.B.z === 'ruhe' && Math.abs(__ion.HOLO.lupe - 1) < .02, 0, 30000), await an(() => __ion.HOLO.lupe));
    await neu(); await frage('Wann wurde Albert Einstein geboren?', 'Er wurde 1879 in Ulm geboren.', 5000); ok('ein Mensch: die Karte seines Geburtsorts', await warte(() => document.body.dataset.h === 'land' && /Ulm/.test(JSON.stringify(__ion.HOLO.jetzt?.daten || '')), 0, 12000), await an(() => [document.body.dataset.h, __ion.HOLO.jetzt?.daten?.ort])); ok('auch hier kein Foto', await an(() => fotos() === 0) && !M.bilder.length);
    await neu(); await frage('Was ist ein Quarkbeutelsieb?', 'Das kenne ich nicht.', 1500); await pause(2500); ok('Unbekanntes: nichts Erfundenes', await an(() => !orte().length && fotos() === 0))
  },
  async privat() {
    await neu(); const sag = async (t, a = 'Claude antwortet.', ms = 1800) => { M.rufe.length = 0; await frage(t, a, 1500); await pause(ms); return M.rufe.join(' ; ') };
    for (const t of ['Zeig mir ein Bild von Lena', 'Zeig mir Bilder von meinem Urlaub']) { const r = await sag(t); ok(`„${t}“ geht nicht ins Netz`, !/Lena|Urlaub/i.test(r), r) }
    const r = await sag('Was hat Lena geschrieben?', 'Lena schreibt, das Treffen in Mumbai mit Erika Beispiel fällt aus.', 3500); ok('Namen aus Nachrichten gehen nicht ins Netz', !r, r)
  },
  /* kein Netz, gesperrt, überlastet */
  async netz() {
    const P = () => an(() => new Promise(f => dispatchEvent(new CustomEvent('ion:bildprobe', { detail: { namen: ['Indien', 'Berlin', 'Eiffelturm', 'Albert Einstein'], fertig: f } })))), satz = 'Indien hat viele Einwohner. Durch Indien fließt der Ganges.';
    for (const [n, o] of [['kein Netz', { aus: 1 }], ['überlastet auf beiden Wegen', { status: 429, kurz: 429 }]]) { await neu(1440, 900, { netz: o }); await frage('Wie viele Einwohner hat Indien?', satz, 3500); await pause(4000); ok(`${n}: die Karte bleibt`, await an(() => document.body.dataset.h === 'land')); ok(`${n}: es wird nicht weiter angefragt`, M.rufe.length < 8, M.rufe.length) }
    await neu(1440, 900, { netz: { status: 429 } }); await frage('Wie viele Einwohner hat Indien?', satz, 9000); ok('überlastet: der Ersatzweg findet den Ort', await folgt('Ganges', 14000), [await an(() => war), M.rufe]); ok('die große Schnittstelle wird dabei geschont', M.rufe.filter(r => !/ kurz /.test(r)).length < 8, M.rufe.join(' | '));
    await neu(); let r = await P(); ok('Selbstprobe', r.length === 4 && r.every(z => z.startsWith('gut')) && /Hauptstadt Neu-Delhi, Staatsoberhaupt Erika Beispiel, Regierung Max Beispiel/.test(r[0]), r.join('\n      ')); await neu(1440, 900, { netz: { stoert: 1 } }); r = await P(); ok('die Selbstprobe wartet Pausen ab', r.length === 4 && r.every(v => v.startsWith('gut')), r.join(' | '));
    await neu(); await an(() => { const m = document.createElement('meta'); m.httpEquiv = 'Content-Security-Policy'; m.content = "connect-src 'none'; img-src data: blob:"; document.head.append(m) }); await frage('Wie viele Einwohner hat Indien?', satz, 2500); await pause(3000); ok('gesperrt: gemerkt, und es bleibt dabei', await an(() => BI().G.sperre === Infinity) && M.rufe.length === 0, [await an(() => String(BI().G.sperre)), M.rufe.length])
  },
  /* die Aufnahmen, aus denen das Hologramm wird, in den Apps ohne Konnektoren */
  async fund() {
    const V = n => an(n => __ion.sieh('FUND').hilf.wiki(n).then(r => r.V.map(v => v.titel)), n), kat = L => L.filter(t => /^Eiffelturm \d+$/.test(t)).length;
    await neu(1440, 900, { netz: { kategorie: 40 } }); let L = await V('eiffelturm'); ok('klein geschrieben: neun Aufnahmen, zuerst das Bild des Artikels', L.length === 9 && L[0] === 'Eiffelturm', L.join(' | ')); ok('nichts, was anders heißt', !L.some(t => /Beifang/.test(t)), L.join(' | ')); L = await V('Eiffelturm'); ok('Suche und Kategorie gemischt', L.some(t => /Ansicht/.test(t)) && kat(L) > 3, L.join(' | '));
    await neu(1440, 900, { netz: { kategorie: 40, vollesuche: 1 } }); L = await V('Eiffelturm'); ok('Suche überlastet: die Kategorie genügt', L.length === 9 && kat(L) === 8, L.join(' | '));
    await neu(1440, 900, { netz: { vollesuche: 1 } }); L = await V('Eiffelturm'); ok('ohne Kategorie bleibt das Bild des Artikels', L.length >= 1 && L[0] === 'Eiffelturm', L.join(' | '))
  },
  async ruhig() {
    await neu(1440, 900, { mehr: { reducedMotion: 'reduce' } }); await frage('Wie viele Einwohner hat Indien?', 'Durch Indien fließt der Ganges, ein langer Strom.', 6000); await folgt('Ganges', 14000); await pause(600); ok('ohne Bewegung steht die Karte still', await an(() => document.body.dataset.h === 'land' && (__ion.HOLO.lupe || 1) === 1), await an(() => __ion.HOLO.lupe))
  }
};
(async () => { b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); try { for (const t of teil === 'alle' ? Object.keys(T) : [teil]) { await T[t](); console.log(`${t}: ${gut} gut, ${schlecht} schlecht`) } } catch (e) { ok('Abbruch', false, e.stack) } await b.close(); process.exit(schlecht ? 1 : 0) })();
