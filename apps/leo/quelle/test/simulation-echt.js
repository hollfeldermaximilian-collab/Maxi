/* Simulation und Wirklichkeit: Was nur gespielt ist, darf nirgends ankommen, weder im Speicher noch am Gerät noch bei einem Dienst. Alles erfunden. */
/* Teile: satz mac windows modus flucht wecker */
const { chromium } = (process.env.TZ = 'Europe/Berlin', require('playwright')), http = require('http'), fs = require('fs'), attrappe = require('./attrappe.js'), teil = process.argv[2] || 'satz', viel = process.argv.includes('-v');
let gut = 0, schlecht = 0; const ok = (n, w, info = '') => { w ? gut++ : schlecht++; if (!w || viel) console.log(`${w ? 'ok' : 'XX'} ${n}${info === '' ? '' : '\n      ' + JSON.stringify(info).slice(0, 900)}`) }, pause = ms => new Promise(r => setTimeout(r, ms));
const quelle = (() => { const q = fs.readFileSync(__dirname + '/seite.html', 'utf8'), i = q.lastIndexOf('}\n</script>'); return q.slice(0, i) + 'self.__s={TROCKEN,LISTEN,E,lies,leg,dienst,freigabe,loeschJa,legeDatei,get zuege(){return zuege},get dialog(){return dialog},planeGeraet};' + q.slice(i) })();
const server = http.createServer((a, r) => { if (a.url === '/') { r.setHeader('content-type', 'text/html; charset=utf-8'); return r.end(quelle) } r.statusCode = 404; r.end() });
let b, p;
async function neu(opt = {}, einst = {}) {
  await p?.context().close(); const c = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' }); p = await c.newPage(); p.fehler = []; p.on('pageerror', e => p.fehler.push(e.message)); p.fort = []; c.on('page', q => q !== p && p.fort.push(q.url()));
  await p.addInitScript(e => { if (!localStorage.getItem('ion.einst')) localStorage.setItem('ion.einst', JSON.stringify({ name: 'Erika', ort: 'Nürnberg', tagesbericht: 'aus', m: { begruessung: false }, ...e })) }, einst);
  await p.addInitScript(attrappe, opt); await p.goto(`http://localhost:${server.address().port}/`); await pause(900)
}
const an = (f, a) => p.evaluate(f, a), er = () => an(() => [...document.querySelectorAll('.er')].at(-1)?.textContent || ''), sag = async (t, ms = 700) => { await an(t => void __ion.frage(t), t); await pause(ms); return er() };
/* alles, was nach dem Ende der Sitzung noch da wäre: der Speicher des Browsers, der Kontospeicher der Attrappe und die Aufrufe ans Gerät */
const ALLES = () => an(() => JSON.stringify([Object.entries(localStorage).filter(([k]) => !/\.(?:chat|protokoll)$|ion\.p\./.test(k)), typeof daten === 'object' ? Object.fromEntries(Object.entries(daten).filter(([k]) => !/^(?:chat|protokoll)/.test(k))) : 0]));
const SCHREIBT = /^(?:kalender\.(?:eintragen|aendern|loeschen)|mail\.(?:senden|entwurf|archivieren)|nachricht\.senden|telefon\.anrufen|datei\.(?:sichern|kopieren|packen|drucken|teilen)|mitteilung\.|programm\.(?:oeffnen|schliessen)|musik\.tu|werk\.(?:beginne|tu)|arbeit\.(?!lesen)|kurzbefehl|system\.|zwischenablage\.schreiben|ordner\.|ordnen\.tu|leistung\.|spiel|kontakte\.(?!suchen))/;
const rufe = () => an(() => huelleRufe.map(r => r[0])), liste = n => an(n => __s.LISTEN[n].items.map(v => ({ t: v.text || v.name, s: !!v.simuliert })), n);
const T = {
  async satz() {
    await neu({ leer: true }); const S = s => an(s => { const r = __s.TROCKEN.satz(s), o = { an: __s.TROCKEN.an, einmal: __s.TROCKEN.einmal, text: r?.text, sag: r?.sag }; __s.TROCKEN.ende(); return o }, s);
    for (const s of ['Simuliere, dass du mich morgen um 18 Uhr an Squash erinnerst', 'Tu mal so, als würdest du mich morgen um 18 Uhr an Squash erinnern', 'Erinnere mich morgen um 18 Uhr an Squash, aber nur als Simulation', 'Erinnere mich morgen um 18 Uhr an Squash, nur zum Test', 'Erinnere mich testweise morgen um 18 Uhr an Squash'])
      { const r = await S(s); ok('ein Satz: ' + s, r.an && r.einmal && /^erinnere mich morgen um 18 uhr an squash$/i.test(r.text), r) }
    for (const s of ['Simuliere, dass du eine Mail an Erika schickst', 'Nur als Test: Trag Zahnarzt am Freitag um 9 Uhr ein', 'Schreib Papa, dass ich später komme, aber nicht wirklich senden', 'In einer Simulation: Bestell zwei Pizzen']) { const r = await S(s); ok('auch: ' + s, r.an, r) }
    for (const s of ['Starte eine Simulation', 'Wir machen jetzt eine Simulation', 'Simulation starten', 'Das ist nur eine Simulation', 'Das ist jetzt nur ein Test.', 'Ab jetzt ist alles nur simuliert', 'Lass uns das mal durchspielen', 'Simulation', 'Okay Leo, wir machen mal eine kleine Übung']) { const r = await S(s); ok('beginnt: ' + s, r.an && !r.einmal && /Simulation läuft/.test(r.sag || ''), r) }
    { const r = await S('Wir machen eine Simulation: Erinnere mich morgen um 18 Uhr an Squash'); ok('beginnt und führt gleich fort', r.an && !r.einmal && /^erinnere mich/i.test(r.text), r) }
    for (const s of ['Simuliere einen Vulkanausbruch', 'Zeig mir die Simulation vom Sonnensystem', 'Was ist eine Simulation', 'Simulation Ebbe und Flut', 'Wie kaufe ich ein Haus', 'Erinnere mich an den Test am Montag', 'Erinnere mich morgen an die Übung für Mathe', 'Trag die Probe für Freitag ein', 'Schreib Papa, der Test lief gut', 'Ich habe morgen einen Test', 'Wie war das Rollenspiel', 'Öffne die Datei Testlauf']) { const r = await S(s); ok('bleibt echt: ' + s, !r.an, r) }
    await an(() => __s.TROCKEN.beginn(false)); { const r = await S('Simulation beenden'); ok('beenden', !r.an && /beendet/.test(r.sag), r) }
    for (const s of ['Jetzt in echt: Erinnere mich morgen um 9 an Brot', 'Beende die Simulation. Erinnere mich morgen um 9 an Brot']) { await an(() => __s.TROCKEN.beginn(false)); const r = await S(s); ok('in echt geht es weiter: ' + s, !r.an && /^Erinnere mich morgen um 9 an Brot/.test(r.text || ''), r) }
    ok('keine Fehler', !p.fehler.length, p.fehler)
  },
  async mac() { await geraet('mac') }, async windows() { await geraet('windows') },
  /* eine Simulation über mehrere Sätze, im Browser mit verbundenem Konto */
  async modus() {
    await neu({}); await sag('Erinnere mich morgen um 9 Uhr an Brot'); ok('vorher steht eine echte Erinnerung', (await liste('erinnerungen')).some(v => /brot/i.test(v.t) && !v.s), await liste('erinnerungen')); await pause(300); const vor = await ALLES();
    let a = await sag('Starte eine Simulation'); ok('er sagt, dass nichts echt ist', /gespeichert, verschickt und geändert wird nichts/.test(a), a); ok('die Anzeige steht oben', await an(() => /Simulation, nichts wird gespeichert/.test(document.querySelector('#insel')?.textContent || '') && !document.querySelector('#insel').hidden));
    a = await sag('Erinnere mich morgen um 18 Uhr an Squash'); ok('Antwort nennt es Simulation, vorn und hinten', /^In der Simulation: /.test(a) && /Squash/.test(a) && /nur simuliert, gespeichert oder ausgeführt habe ich nichts/.test(a), a);
    ok('in der Simulation ist sie zu sehen', (await liste('erinnerungen')).some(v => /squash/i.test(v.t) && v.s), await liste('erinnerungen'));
    a = await sag('Trag Zahnarzt am Freitag um 9 Uhr ein'); ok('Termin nur simuliert', /nur simuliert/.test(a), a); a = await sag('Setz Pastinaken auf die Einkaufsliste'); ok('Liste nur simuliert', /nur simuliert/.test(a), a); a = await sag('Merk dir, dass ich gern rudere'); ok('Gemerktes nur simuliert', /nur simuliert/.test(a), a); a = await sag('Lösch die Erinnerung an Brot', 900); if (await an(() => !!__s.dialog)) a = await sag('Ja');
    a = await sag('Nenn mich ab jetzt Chef'); await an(() => { __s.E.name = 'Falsch'; __s.leg('einst', { kaputt: 1 }) }); ok('eine echte Frage dazwischen geht wie sonst', /\d/.test(a = await sag('Wie spät ist es')) && !/nur simuliert/.test(a), a);
    a = await sag('Simulation beenden'); ok('er sagt, dass nichts geblieben ist', /beendet/.test(a) && /Nichts davon wurde gespeichert/.test(a), a); await pause(400);
    const E = await liste('erinnerungen'); ok('danach ist nur die echte Erinnerung da', E.length === 1 && /brot/i.test(E[0].t) && !E[0].s, E); const nach = await ALLES(); ok('im Speicher steht dasselbe wie vorher', !/squash|zahnarzt|pastinak|rudere|Falsch|kaputt/i.test(nach), (nach.match(/.{60}(?:squash|zahnarzt|pastinak|rudere|Falsch|kaputt).{60}/i) || [''])[0]); ok('Name und Anrede wie vorher', await an(() => __s.E.name === 'Erika' && __s.E.anrede !== 'Chef' && __s.E.modus === 'normal'));
    const Z = await an(() => __s.zuege.filter(z => z.role === 'assistant').map(z => z.content)); ok('im Verlauf bleibt es als Simulation erkennbar', Z.filter(z => /squash|zahnarzt|pastinak/i.test(z)).every(z => /^(?:In der Simulation: |\(Simulation\) )/.test(z)), Z);
    await p.reload(); await pause(1200); const N = await liste('erinnerungen'); ok('auch nach dem Neuladen nichts Gespieltes', !N.some(v => v.s || /squash/i.test(v.t)) && !/squash|zahnarzt|pastinak|rudere/i.test(await ALLES()), N); ok('keine Fehler', !p.fehler.length, p.fehler)
  },
  /* Freigabe, Löschen, Dienste, Dateien und unbekannte Aufrufe: jeder Weg hinaus ist zu */
  async flucht() {
    await neu({ huelle: 'mac' }); await an(() => { self.getan = []; huelleRufe.length = 0; __s.TROCKEN.beginn(false) });
    const r = await an(async () => { const o = {}; o.frei = __s.freigabe('mail', { satz: 'Mail an Erika: „Hallo“. Soll ich sie senden?', tun: () => { getan.push('mail') } }); o.weg = __s.loeschJa('Alle Bilder löschen? Das sind 12.', () => { getan.push('weg') }); o.datei = await __s.legeDatei('probe.txt', 'x'); o.dienst = await __s.dienst('Gmail', 'send_message', { to: 'x' }).then(() => 'ging', e => e.code); o.fremd = await __s.dienst('Unbekannt', 'mach_was', {}).then(() => 'ging', e => e.code);
      for (const n of ['kalender.eintragen', 'mail.senden', 'nachricht.senden', 'telefon.anrufen', 'datei.sichern', 'mitteilung.planen', 'mitteilung.loeschen', 'werk.beginne', 'programm.oeffnen', 'musik.tu', 'adresse.oeffnen', 'gibt.es.noch.nicht']) o[n] = await __s.TROCKEN && await self.__ionHuelleTest?.(n) || ''; return o });
    ok('Freigabe fragt nicht und tut nichts', r.frei === 'Mail an Erika: „Hallo“.' && !(await an(() => getan.length)), r); ok('Löschen tut nichts', /12/.test(r.weg), r); ok('keine Datei', r.datei === '', r); ok('Dienst gesperrt', r.dienst === 'simulation' && r.fremd === 'simulation', r);
    const R = await rufe(); ok('am Gerät kam nichts Schreibendes an', !R.some(n => SCHREIBT.test(n)), R); await an(() => __s.TROCKEN.ende()); ok('keine Fehler', !p.fehler.length, p.fehler)
  },
  /* ein echter Wecker klingelt auch während der Simulation und ist danach wirklich weg */
  /* große Aufträge (65-arbeit, 65-liefern) laufen länger als die Simulation: Auch was danach fertig wird, bleibt nicht liegen */
  async arbeit() {
    await neu({ leer: true }); for (const t of ['Simulation: Erstell mir einen Trainingsplan für drei Tage und entwirf ein Logo für Nordlicht', 'Starte eine Simulation']) { await sag(t, 1500); if (/^Starte/.test(t)) { await sag('Erstell mir einen Trainingsplan für drei Tage', 1200) } await an(() => __s.TROCKEN.ende()); await pause(1500); const L = await an(() => [__s.LISTEN.arbeit?.items.length, Object.keys(localStorage).filter(k => /arbeit|training/.test(k)).map(k => localStorage[k]).join('')]); ok('Arbeitsliste bleibt leer: ' + t.slice(0, 24), L[0] === 0 && !/Training|Nordlicht/.test(L[1]), L); ok('nichts davon kommt später zurück', !/Nordlicht|Trainingsplan/.test(await sag('Was steht auf der Arbeitsliste?'))) }
    ok('keine Fehler', !p.fehler.length, p.fehler)
  },
  async wecker() {
    await neu({ leer: true }); await an(() => __s.LISTEN.erinnerungen.setze({ text: 'Ofen aus', faellig: Date.now() + 2500, art: 'erinnerung' })); await sag('Starte eine Simulation'); await pause(4200); const a = await er(); ok('er klingelt', /Ofen aus/.test(a) || await an(() => /Ofen aus/.test(document.body.textContent)), a);
    await sag('Stopp', 500); await an(() => __s.TROCKEN.ende()); await pause(200); ok('und ist wirklich erledigt', !(await liste('erinnerungen')).length, await liste('erinnerungen')); ok('keine Fehler', !p.fehler.length, p.fehler)
  }
};
/* dieselben Sätze in der nachgebauten App: kein einziger schreibender Aufruf */
async function geraet(art) {
  await neu({ huelle: art }, { freigaben: { kalender: 'immer', mail: 'immer', nachricht: 'immer', anruf: 'immer', programme: 'immer', musik: 'immer' } }); await pause(600); await an(() => { huelleRufe.length = 0 }); const S = [];
  for (const s of ['Simuliere, dass du mich morgen um 18 Uhr an Squash erinnerst', 'Trag morgen um 15 Uhr Zahnarzt in den Kalender ein, aber nur als Simulation', 'Schreib eine Mail an erika@beispiel.test, dass ich komme, nur zum Test', 'Ruf Papa an, aber nur als Simulation', 'Stell testweise einen Wecker auf 6 Uhr', 'Öffne den Ordner Bilder, nur als Test', 'Lösch alle Erinnerungen, aber nicht wirklich löschen']) { const a = await sag(s, 1100); S.push([s, a]); if (await an(() => !!__s.dialog)) S.push(['Ja', await sag('Ja', 800)]) }
  const R = await rufe(), boese = R.filter(n => SCHREIBT.test(n) && !/\.(?:liste|stand|lesen)$/.test(n)); ok(art + ': kein schreibender Aufruf am Gerät', !boese.length, { boese, S }); ok(art + ': nichts ging in ein anderes Fenster', !p.fort.length, p.fort); ok(art + ': jede Antwort sagt Simulation', S.every(([, a]) => /^In der Simulation: /.test(a)), S.filter(([, a]) => !/^In der Simulation: /.test(a)));
  await sag('Wie spät ist es'); ok(art + ': nach dem einen Satz ist sie vorbei', await an(() => !__s.TROCKEN.an)); await an(() => { huelleRufe.length = 0 }); const a = await sag('Erinnere mich morgen um 9 Uhr an Brot', 1800); ok(art + ': danach gilt es wieder echt', !/Simulation/.test(a) && (await liste('erinnerungen')).some(v => /brot/i.test(v.t) && !v.s) && !(await liste('erinnerungen')).some(v => /squash/i.test(v.t)), { a, L: await liste('erinnerungen') });
  ok(art + ': und wird dem Gerät gemeldet', (await rufe()).includes('mitteilung.planen'), await rufe()); ok('keine Fehler', !p.fehler.length, p.fehler)
}
(async () => { await new Promise(r => server.listen(0, r)); b = await chromium.launch(); try { await T[teil]() } catch (e) { ok('läuft durch', false, e.message) } console.log(`${teil}: ${gut} richtig, ${schlecht} falsch`); await b.close(); server.close(); process.exit(schlecht ? 1 : 0) })();
