/* „Kürzer, zwei Sätze“ mitten in der Antwort, verlangte Satzzahl, verhörter Name. Aufruf: node test/fassung.js satz|mitten|name */
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const was = process.argv[2] || 'satz', dir = __dirname; let gut = 0, falsch = 0;
const ok = (n, b, d) => { if (b) gut++; else { falsch++; console.log('XX ' + n + '\n      ' + JSON.stringify(d ?? '').slice(0, 900)); } };
(async () => {
  const attrappe = require('./attrappe.js');
  const seite = fs.readFileSync(path.join(dir, 'seite.html'), 'utf8').replace(/}\n<\/script>(?![\s\S]*}\n<\/script>)/, () => '\nself.__f={w:WIELANG,a:ANTWORTFORM,frage,bord,nameRein,ohneAnrede,ENG:t=>rufOhr.bestaetigt(t,false),einwurf:(t,e)=>einwurfFragen(t,e||{}),get u(){return letzteUnterbrechung},get nr(){return nr},get letzte(){return letzteAntwort},unterbrich,get zuege(){return zuege},get E(){return E}};}\n</script>');
  const sv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(seite); }); await new Promise(f => sv.listen(0, f));
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  await c.route(u => !/^http:\/\/localhost/.test(u.href), r => r.abort());
  const p = await c.newPage(), F = [], an = (f, a) => p.evaluate(f, a), zeit = ms => new Promise(r => setTimeout(r, ms)); p.on('pageerror', e => F.push(e.message));
  await p.addInitScript(() => localStorage.setItem('ion.einst', JSON.stringify({ name: 'Erika', ort: 'Nürnberg', tagesbericht: 'aus', m: { begruessung: false } }))); await p.addInitScript(attrappe, { leer: true }); await p.goto('http://localhost:' + sv.address().port + '/'); await p.waitForFunction(() => self.__f && self.__ion, null, { timeout: 30000 }); await zeit(900);
  await p.evaluate(() => { try { __ion.halt?.(); } catch {} });
  const LANG = 'Ebbe und Flut entstehen durch den Mond. Er zieht das Wasser an. Dazu kommt die Drehung der Erde. Zweimal am Tag steigt der Pegel. Bei Neumond fällt es stärker aus.';
  const frag = async t => { await an(t => __f.frage(t), t); await zeit(60); return an(() => __f.letzte); };
  if (was === 'satz') {
    const W = await an(() => ({ ja: ['Kürzer, zwei Sätze', 'Nein, kürzer bitte', 'Zu lang', 'In zwei Sätzen bitte', 'Mach das kürzer', 'Nur drei Punkte', 'Ausführlicher', 'Geht das auch kürzer?', 'Fass dich kurz', 'Bitte etwas ausführlicher'].filter(t => !__f.w.ist(t)),
      nein: ['Ab jetzt kürzer', 'Mach den Timer kürzer', 'Wie lang ist der Rhein', 'Mehr', 'Schreib Papa zwei Sätze', 'Zeig mir mehr Bilder', 'Nachts kürzer', 'Was heißt kurz auf Englisch', 'Übersetz die zwei Sätze'].filter(t => __f.w.ist(t)),
      g: ['Erklär mir Ebbe und Flut in genau zwei Sätzen', 'Erklär mir Ebbe und Flut, kürzer, zwei Sätze', 'Was ist ein Quasar? Ein Satz bitte', 'Nenn mir den Grund, höchstens drei Sätze'].map(t => __f.a.menge(t)?.n), k: ['Schreib eine Mail in drei Sätzen', 'Übersetz in zwei Sätzen', 'Was bedeuten die drei Sätze', 'Ich habe zwei Punkte'].map(t => { const m = __f.a.menge(t); return m && !m.nurRegel ? m : null }) }));
    ok('erkennt die Wünsche', !W.ja.length, W.ja); ok('lässt anderes in Ruhe', !W.nein.length, W.nein); ok('Zahl in der Frage', W.g.join() === '2,2,1,3', W.g); ok('fremde Texte nicht begrenzt', W.k.every(x => !x), W.k);
    await an(t => { self.antwort = t; }, LANG);
    let a = await frag('Erklär mir Ebbe und Flut in genau zwei Sätzen'); ok('Modell sagt fünf, heraus kommen zwei', await an(t => __f.w.zaehle(t), a) === 2, a);
    ok('die Länge steht im Auftrag', await an(() => anfragen.some(a => /LÄNGE: Antworte in genau 2 Sätzen/.test(JSON.stringify(a)))), await an(() => anfragen.map(a => JSON.stringify(a).slice(0, 90))));
    a = await frag('Erklär mir Ebbe und Flut'); ok('ohne Zahl ungekürzt', await an(t => __f.w.zaehle(t), a) >= 4, a);
    await an(() => { self.antwort = 'Der Mond zieht das Wasser an. Darum steigt und fällt es zweimal am Tag. Und noch ein dritter Satz.'; });
    a = await frag('Kürzer, zwei Sätze'); ok('danach genau zwei', await an(t => __f.w.zaehle(t), a) === 2 && /Mond/.test(a), a);
    const q = await an(() => JSON.stringify(anfragen.filter(a => /Deine Antwort war/.test(JSON.stringify(a))).at(-1) || '')); ok('die alte Antwort ist die Vorlage', /Ebbe und Flut/.test(q) && /Neumond/.test(q), q.slice(0, 400));
    const E0 = await an(() => __f.E.laenge); ok('die feste Länge bleibt', !E0 || E0 !== 'lang', E0);
    await an(() => { self.antwort = 'Bei Vollmond ist die Flut besonders hoch. Dann stehen Sonne, Mond und Erde in einer Linie. Das heißt Springflut.'; });
    a = await frag('Ausführlicher'); ok('ausführlicher ergänzt wirklich', /Springflut/.test(a), a);
    const Z = await an(() => [__f.w.zaehle('Inflation heißt: Dein Geld kauft weniger. Beispiel: Das Brötchen kostet erst 30, dann 45 Cent.'), __f.a.form('Inflation heißt: Dein Geld kauft weniger. Beispiel: Das Brötchen kostet mehr. Und noch etwas.', 'Erklär mir in zwei Sätzen, was Inflation ist', 1)]); ok('ein Doppelpunkt beendet keinen Satz', Z[0] === 2 && /Brötchen kostet mehr\.$/.test(Z[1]), Z);
    await an(() => { self.zahl = 0; }); ok('keine Seitenfehler', !F.length, F);
  }
  if (was === 'mitten') {
    await an(t => { self.antwort = t; }, LANG);
    await an(() => { __f.frage('Erklär mir Ebbe und Flut'); }); await p.waitForFunction(() => (self.gesagt || []).length || /Mond/.test(document.body.innerText), null, { timeout: 15000 });
    const n0 = await an(() => __f.nr), vor = await an(() => (self.gesagt || []).length);
    await an(() => { self.antwort = 'Der Mond zieht das Wasser an. Darum steigt es zweimal am Tag. Dritter Satz.'; }); const t0 = Date.now();
    await an(() => { __f.einwurf('Kürzer, zwei Sätze'); }); await p.waitForFunction(() => /zweimal am Tag\.?$/.test((__f.letzte || '').trim()), null, { timeout: 15000 }).catch(() => {});
    const a = await an(() => __f.letzte); ok('mitten in der Antwort: genau zwei Sätze', await an(t => __f.w.zaehle(t), a) === 2, a); ok('die alte Antwort gilt nicht mehr', await an(() => __f.nr) > n0, n0);
    await zeit(1500); const G = await an(v => (self.gesagt || []).slice(v).map(x => x.text || x).join(' '), vor); ok('von der alten kommt nichts nach', !/Neumond|Drehung/.test(G), G); ok('der dritte Satz wird nicht gesprochen', !/Dritter/.test(G), G);
    /* fertig geschrieben, aber erst halb gesprochen: auch dann gilt der Zuruf der laufenden Antwort */
    await an(t => { self.antwort = t; self.gesagt.length = 0; }, LANG); await an(() => { __f.frage('Und wie ist das bei Ebbe und Flut in der Ostsee'); }); await p.waitForFunction(() => self.gesagt.length > 0 && !/denkt/.test(document.body.dataset.z || ''), null, { timeout: 15000 }); await zeit(1400);
    await an(() => { self.antwort = 'Die Ostsee hat kaum Gezeiten. Der Hub beträgt nur wenige Zentimeter. Dritter Satz.'; __f.einwurf('Kürzer, zwei Sätze'); }); await zeit(1500);
    /* im Verlauf, weil die fehlgeschlagene Bildersuche der Attrappe sich danach noch meldet */ const a2 = await an(() => __f.zuege.filter(z => z.role === 'assistant' && /Hub|Gezeiten/.test(z.content)).at(-1)?.content || ''); ok('halb gesprochen: genau zwei Sätze', await an(t => __f.w.zaehle(t), a2) === 2 && /Ostsee/.test(a2), a2); ok('die Vorlage war die ganze alte Antwort', await an(() => anfragen.some(a => /Deine Antwort war/.test(JSON.stringify(a)) && /Neumond/.test(JSON.stringify(a)))), await an(() => anfragen.map(a => JSON.stringify(a).slice(0, 90))));
    const a3 = await frag('Weiter'); ok('„Weiter“ holt die alte Fassung nicht zurück', !/Neumond|Drehung/.test(a3), a3);
    ok('keine Seitenfehler', !F.length, F);
  }
  if (was === 'name') {
    const R = await an(() => ['LDO, wie spät ist es', 'Hey LDO, zeig mir den Eiffelturm', 'L.D.O. kannst du mich hören', 'Hallo Lio, was gibt es', 'LDO', 'L.E.O., stopp', 'Le O wie wird das Wetter'].map(t => [t, __f.nameRein(t)])); ok('verhörte Namen werden Leo', R.every(r => /(?:^|\s)Leo(?![a-zäöü])/.test(r[1])), R);
    const S = await an(() => ['Was ist ein LDO-Regler', 'Ein LDO liefert konstante Spannung', 'LDO Spannungsregler erklären', 'Ruf Lio an', 'Leonie hat Geburtstag', 'Layout ändern'].map(t => [t, __f.nameRein(t)])); ok('mitten im Satz bleibt alles', S.every(r => r[0] === r[1]), S);
    ok('„Hey LDO“ weckt', await an(() => ['Hey LDO', 'Hey L.D.O.', 'Hey Leo'].every(t => __f.ENG(t)) && !__f.ENG('Hey Leonie')), await an(() => ['Hey LDO', 'Hey L.D.O.', 'Hey Leo', 'Hey Leonie'].map(t => __f.ENG(t))));
    const a = await frag('LDO, wie spät ist es'); ok('und bekommt eine Antwort', /\d{1,2}[:. ]\d\d|Uhr/.test(a), a); ok('keine Seitenfehler', !F.length, F);
  }
  console.log(`${was}: ${gut} richtig, ${falsch} falsch`); await b.close(); sv.close(); process.exit(falsch ? 1 : 0);
})().catch(e => { console.log('XX Abbruch ' + e.message.slice(0, 600)); process.exit(1); });
