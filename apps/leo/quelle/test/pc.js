/* Teile: worte wege kalender post */
/* Die Seite in der PC-App: dieselbe Seite, andere Hülle. Was sie anbieten darf, steht im Quelltext der App (nativ/Windows). Alle Angaben erfunden, kein echter Dienst.
   node pc.js <worte|wege|kalender|post> [-v]   BILD=<Vorsatz> legt Bilder ab. */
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
    ok('App bietet nichts, was Windows nicht hergibt', !KANN.some(k => /^(?:kontakte|kurzbefehl)\.|^kalender\.(?:eintragen|aendern|loeschen)$|^nachricht\.lesen$|^telefon\.auflegen$/.test(k)) && KANN.length > 50, KANN.length); await neu();
    /* Was die Seite beim Hinsehen, Suchen und Anhalten braucht, liest die App wirklich. Der Mac hat dieselben Felder. */
    for (const [art, o, l] of [['PC', 'Windows/App', [['Bildschirm.cs', /bildschirm\.sehen/, /a\["titel"\]/, /auswahl/], ['Programme.cs', /programm\.vorn/, /a\["titel"\]/], ['Dateidienst.cs', /datei\.suchen/, /Zeitspanne/], ['Werkdienst.cs', /werk\.pause/, /a\["an"\]/], ['Steuerdienst.cs', /a\["ganz"\]/, /a\["fenster"\]/], ['Zeigedienst.cs', /a\["ganz"\]/]]], ['Mac', 'Mac', [['Bildschirm.swift', /bildschirm\.sehen/, /feld\("titel"\)/, /auswahl/], ['Bediendienst.swift', /programm\.vorn/, /feld\("titel"\)/], ['Programmdienst.swift', /datei\.suchen/, /Zeitspanne/], ['Werkdienst.swift', /werk\.pause/, /a\["an"\]/], ['Steuerdienst.swift', /a\["ganz"\]/, /feld\("fenster"\)/], ['Zeigedienst.swift', /a\["ganz"\]/]]]]) { const f = l.filter(([d, ...m]) => { const q = fs.readFileSync(pfad.join(W, '..', o, d), 'utf8'); return !m.every(r => r.test(q)) }).map(v => v[0]); ok(`${art}: Fenster nach Titel, Datei nach Zeit, Ausschnitt und Pause sind in der App`, !f.length, f) }
    ok('Hülle ist da', await an(() => document.body.dataset.huelle === 'windows'));
    for (const blatt of ['Verbindungen', 'Freigaben', 'Einstellungen']) {
      await an(b => __ion.blatt(b), blatt); await pause(500); const t = await an(() => document.body.innerText), f = t.split('\n').filter(z => FREMD.test(z) && !/nur in der Mac-App/i.test(z));
      ok(`${blatt}: keine Worte vom Mac`, t.length > 200 && !f.length, f); if (BILD) await p.screenshot({ path: `${BILD}${blatt.toLowerCase()}.png` })
    }
    const v = await an(() => __ion.verbindungsListe()), von = id => v.find(e => e.id === id);
    ok('Kalender lässt sich verbinden, nur lesen', von('kalender')?.stand === 'anmelden' && /Nur lesen/.test(von('kalender').text) && von('kalender').knopf?.text === 'Verbinden', von('kalender')); ok('Kontakte: ehrlich, dass es nicht geht', von('kontakte')?.stand === 'fehlt' && /auf dem PC nicht/i.test(von('kontakte').text), v.slice(0, 6)); ok('Postfach lässt sich verbinden', von('mail')?.stand === 'anmelden' && von('mail').knopf?.text === 'Verbinden' && /Gmail/.test(von('mail').text), von('mail')); ok('WhatsApp ja, SMS nicht genannt', von('nachrichten')?.name === 'WhatsApp' && von('nachrichten').stand === 'app');
    const w = await an(() => JSON.stringify(__ion.werkzeuge().map(w => [w.name, w.description, w.inputSchema]))); ok('Werkzeuge ohne FaceTime, SMS und Kurzbefehl', !/facetime|"sms"|oder SMS|"kurzbefehl"|Kurzbefehl starten/.test(w) && /programm_schliessen/.test(w), w.match(/.{60}(?:facetime|"sms"|oder SMS|"kurzbefehl"|Kurzbefehl starten).{20}/)?.[0]);
    const a = await sag('Schalte mich stumm'); ok('Stumm ohne Worte vom Mac', a.length > 10 && !FREMD.test(a), a); ok('keine Fehler', !p.fehler.length, p.fehler)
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
  },
  /* Der Kalender über seine private Adresse: nur lesen, die Adresse sieht die Seite nie. */
  async kalender() {
    await neu(); const rufe = n => an(n => huelleRufe.filter(r => r[0] === n).map(r => r[1]), n), chat = () => an(() => document.body.innerText);
    ok('ohne Kalender wird keiner gelesen', !(await rufe('kalender.lesen')).length && (await rufe('kalender.stand')).length === 1);
    let a = await sag('Welche Kalender liest du?'); ok('noch keiner, mit dem Satz dafür', /Noch keiner.*Verbinde meinen Kalender/.test(a), a); a = await sag('Trenne meinen Kalender'); ok('nichts zu trennen', /kein Kalender verbunden/.test(a), a);
    await an(() => { huelleFehler['kalender.verbinden'] = 'abgebrochen|Abgebrochen.' }); a = await sag('Verbinde meinen Kalender'); ok('Fenster angekündigt, ohne nach der Adresse zu fragen', /private Adresse/.test(a) && !/\?/.test(a), a); ok('Abbruch bleibt ein Abbruch', await warte(() => /bleibt es, wie es ist/.test(document.body.innerText))); ok('und nichts gilt als verbunden', !(await an(() => __ion.verbindungsListe())).find(v => v.id === 'kalender' && v.stand === 'app'));
    await an(() => { huelleFehler['kalender.verbinden'] = 'nicht_erlaubt|Der Kalender lehnt diese Adresse ab. Vielleicht wurde sie zurückgesetzt, dann brauche ich die neue.' }); await sag('Mein Google Kalender verbinden'); ok('Ablehnung in Worten der App', await warte(() => /lehnt diese Adresse ab/.test(document.body.innerText)));
    await an(() => { huelleFehler = {}; termine.length = 0; const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(15, 0, 0, 0); termine.push({ id: 'k1@1', titel: 'Zahnarzt Beispiel', d, ende: new Date(+d + 36e5), ort: 'Musterweg 1' }) });
    await sag('Verbinde meinen Google Kalender'); ok('erst nach dem Lesen heißt es verbunden, mit echter Zahl', await warte(() => /„Privat“ ist verbunden\. In den nächsten sieben Tagen steht dort ein Termin\./.test(document.body.innerText)), await chat()); ok('an die App geht keine Adresse', (await rufe('kalender.verbinden')).every(x => !Object.keys(x || {}).length));
    a = await sag('Was steht morgen an?'); ok('Termin aus dem verbundenen Kalender', /Zahnarzt Beispiel/.test(a) && /15/.test(a), a);
    for (const [s, w] of [['Lösche den Zahnarzt Beispiel', 'Löschen'], ['Verschiebe Zahnarzt Beispiel auf übermorgen um 16 Uhr', 'Verschieben']]) { a = await sag(s); ok(`„${s}“: sagt gleich, dass es nur dort geht`, /darf ich nur lesen/.test(a) && a.includes(w) && !/\?/.test(a), a) } ok('nichts an die App geschickt', !(await an(() => huelleRufe.some(r => /^kalender\.(?:aendern|loeschen|eintragen)$/.test(r[0])))));
    a = await sag('Trag morgen um 18 Uhr Schwimmen ein'); ok('eigener Termin steht bei L.E.O., nicht angeblich im Kalender', /Schwimmen/.test(a) && !/verbundenen Kalender/.test(a) && !(await rufe('kalender.eintragen')).length, a);
    await an(() => { kalNeu = 'Arbeit' }); await sag('Noch einen Kalender verbinden'); await warte(() => /„Arbeit“ ist verbunden/.test(document.body.innerText)); a = await sag('Welche Kalender sind verbunden?'); ok('beide genannt', /Privat und Arbeit/.test(a), a);
    await an(() => __ion.blatt('Verbindungen')); await pause(400); ok('Blatt nennt beide und „Nur lesen“', /2 Kalender/.test(await chat()) && /Privat und Arbeit\. Nur lesen\./.test(await chat())); if (BILD) await p.screenshot({ path: `${BILD}kalender.png` });
    await an(() => { kalPc[1].fehlt = true; __ionEreignis('kalender.stand', { kalender: kalPc }) }); ok('verstummter Kalender wird gemeldet', await warte(() => /„Arbeit“ kann ich gerade nicht lesen/.test(document.body.innerText)));
    a = await sag('Trenne den Kalender Arbeit'); ok('fragt vor dem Trennen', /„Arbeit“ trennen\?/.test(a), a); a = await sag('Ja'); ok('getrennt', /„Arbeit“ ist getrennt/.test(a) && (await rufe('kalender.trennen')).at(-1)?.name === 'Arbeit', a);
    await sag('Trenne meinen Kalender'); await sag('Ja'); a = await sag('Was steht morgen an?'); ok('nach dem Trennen sind seine Termine weg', !/Zahnarzt/.test(a) && /Schwimmen/.test(a), a); ok('keine Fehler', !p.fehler.length, p.fehler)
  },
  /* Das Postfach: Zugang nur im Fenster der App, danach dieselben Wege wie auf dem Mac. */
  async post() {
    await neu(); const rufe = n => an(n => huelleRufe.filter(r => r[0] === n).map(r => r[1]), n), alles = () => an(() => document.body.innerText); let a;
    a = await sag('Habe ich neue Mails?'); ok('ohne Postfach: sagt, wie es geht, und fragt nirgends an', /Verbinde mein Postfach/.test(a) && !(await rufe('mail.lesen')).length, a);
    a = await sag('Welches Postfach ist verbunden?'); ok('noch keines', /Noch keines/.test(a), a); a = await sag('Trenne mein Postfach'); ok('nichts zu trennen', /kein Postfach verbunden/.test(a), a);
    a = await sag('Verbinde Outlook'); ok('Outlook: ehrlich, mit Ausweg', /Bei Outlook geht nur der Kalender/.test(a) && !(await rufe('mail.verbinden')).length, a);
    await an(() => { huelleFehler['mail.verbinden'] = 'abgebrochen|Abgebrochen.' }); a = await sag('Verbinde mein Postfach'); ok('Fenster angekündigt, Kennwort nicht im Gespräch', /nur dort ein/.test(a), a); ok('Abbruch lässt alles, wie es ist', await warte(() => /dann bleibt es, wie es ist/.test(document.body.innerText)));
    await an(() => { huelleFehler['mail.verbinden'] = 'nicht_erlaubt|Google lehnt die Anmeldung ab. Es braucht ein App-Passwort, nicht das gewöhnliche Kennwort.' }); await sag('Mein Gmail-Konto einrichten'); ok('Grund genannt und zweiter Versuch angeboten', await warte(() => /App-Passwort, nicht das gewöhnliche Kennwort\. Noch einmal versuchen\?/.test(document.body.innerText)));
    ok('bis dahin wird nichts gelesen', !(await rufe('mail.lesen')).length); await an(() => { huelleFehler = {} }); await sag('Ja'); ok('erst nach der Anmeldung heißt es verbunden, mit echter Zahl', await warte(() => /Das Postfach alex@beispiel\.example ist verbunden\. (?:Eine ungelesene Mail wartet|\d+ ungelesene Mails warten)/.test(document.body.innerText)), await an(() => gesagt.slice(-4)));
    ok('die Seite schickt keinen Zugang mit', (await rufe('mail.verbinden')).every(e => !Object.keys(e || {}).length), await rufe('mail.verbinden'));
    a = await sag('Habe ich neue Mails?'); ok('Mails da', /neue Mail/.test(a) && (await rufe('mail.lesen')).length > 1, a); a = await sag('Lies die erste vor'); ok('erste wird vorgelesen', /^Von .+Betreff/.test(a), a);
    a = await sag('Schreib eine Mail an eva@beispiel.example: Ich komme morgen später'); ok('liest vor und fragt', /Soll ich senden\?/.test(a) && !(await rufe('mail.senden')).length, a); a = await sag('Ja'); let r = await rufe('mail.senden'); ok('nach dem Ja genau einmal gesendet', r.length === 1 && r[0].an === 'eva@beispiel.example' && /später/.test(r[0].text) && /Gesendet/.test(a), [a, r]);
    await sag('Schreib eine Mail an eva@beispiel.example: Bis Sonntag'); a = await sag('Leg sie als Entwurf ab'); ok('Entwurf liegt im Postfach', /in deinem Postfach unter „Entwürfe“/.test(a) && (await rufe('mail.entwurf')).length === 1 && (await rufe('mail.senden')).length === 1, a);
    await an(() => __ion.blatt('Verbindungen')); await pause(400); ok('Blatt nennt die Adresse', /alex@beispiel\.example\. Lesen, Entwürfe ablegen und nach deinem Ja senden/.test(await alles())); if (BILD) await p.screenshot({ path: `${BILD}post.png` });
    a = await sag('Verbinde mein GMX Konto'); ok('ein zweites erst nach dem Trennen', /ist schon verbunden/.test(a), a); a = await sag('Trenne mein Postfach'); ok('fragt vor dem Trennen', /trennen\?/.test(a), a); a = await sag('Ja'); ok('getrennt', /Zugang ist gelöscht/.test(a) && (await rufe('mail.trennen')).length === 1, a);
    const n = (await rufe('mail.lesen')).length; a = await sag('Habe ich neue Mails?'); ok('danach wird nichts mehr gelesen', /Verbinde mein Postfach/.test(a) && (await rufe('mail.lesen')).length === n, a);
    for (const s of ['Verbinde meine Mails', 'Kannst du mein privates Postfach anbinden', 'Verbinde dich mit meinem Gmail', 'Richte mein E-Mail-Konto ein', 'Verbinde web.de']) { const v = (await rufe('mail.verbinden')).length; await an(() => { huelleFehler['mail.verbinden'] = 'abgebrochen|x' }); await sag(s); await pause(200); ok(`„${s}“`, (await rufe('mail.verbinden')).length === v + 1) }
    for (const s of ['Trenne den Müll', 'Verbinde meinen Kalender', 'Verbinde Spotify']) { const v = (await rufe('mail.verbinden')).length + (await rufe('mail.trennen')).length; await sag(s); ok(`„${s}“ meint nicht das Postfach`, (await rufe('mail.verbinden')).length + (await rufe('mail.trennen')).length === v) }
    ok('keine Fehler', !p.fehler.length, p.fehler)
  }
};
if (teil === '--teile') { console.log(Object.keys(T).join('\n')); process.exit(0) }
(async () => { b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); try { await T[teil]() } catch (e) { ok('Ablauf', false, e.stack) } await b.close(); console.log(`${gut} gut, ${schlecht} schlecht`); process.exit(schlecht ? 1 : 0) })();
