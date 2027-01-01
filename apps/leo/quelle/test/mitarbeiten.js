/* L.E.O. arbeitet mit: Alltagssätze, Arbeitsvorgang auf den Dateien, Erlaubnisse. Nachgestellter Rechner, erfundene Dateien, kein echter Dienst.
   node mitarbeiten.js <Teil> [-v]   vorher: python3 ../bau.py --pruefe */
/* Teile: saetze saetzepc begruesst bleibt werk werkohne werkhalt recht rechtpc */
process.env.TZ = 'Europe/Berlin';
const { chromium } = require('playwright'), attrappe = require('./attrappe.js');
const [, , teil = 'saetze'] = process.argv.filter(a => a !== '-v'), laut = process.argv.includes('-v'), seite = 'file://' + __dirname + '/seite.html';
let gut = 0, schlecht = 0, b, c, p;
const ok = (n, w, info = '') => { w ? gut++ : schlecht++; if (!w || laut) console.log(`${w ? 'ok' : 'XX'} ${n}${info === '' ? '' : '\n      ' + String(typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 900)}`) };
const pause = ms => new Promise(r => setTimeout(r, ms)), warte = (f, a, ms = 9000) => p.waitForFunction(f, a, { timeout: ms, polling: 25 }).then(() => true, () => false);

/* Läuft nach der Attrappe in der Seite: Bildschirm, Erlaubnisse, Arbeitsvorgang */
const rechner = opt => {
  const h = self.__ionHuelle, alt = h.tu, PUNKT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const E = (nr, rolle, name, y, o = {}) => ({ nr, rolle, name, x: 200, y, b: 160, h: 24, ...o }), nein = (code, satz) => { throw Error(`${code}|${satz}`) };
  self.recht = { bedienung: 'erlaubt', bildschirm: 'erlaubt', ...opt.recht }; self.claudeDa = opt.claude !== false; self.antworten = []; self.schritte = []; self.dunkel = false; self.sitzung = ''; self.pcJa = opt.pcJa !== false;
  self.schirm = { programm: 'Safari', titel: 'Beispielseite', adresse: 'https://beispiel.test/', elemente: [E(1, 'Knopf', 'Anmelden', 40), E(3, 'Link', 'Hilfe', 120), E(5, 'Suchfeld', 'Suchen', 200, { fokus: true, wert: '' }), E(6, 'Knopf', 'Senden', 240), E(10, 'Textfeld', 'Nachricht', 400, { wert: '' }), E(12, 'Link', 'PDF herunterladen', 460)] };
  const mac = opt.huelle === 'mac', M = {
    'recht.stand': () => ({ ...recht }), ...(mac ? { 'recht.neu': () => ({}), 'app.neustart': () => ({}) } : { 'steuern.erlauben': () => { if (!pcJa) nein('nicht_erlaubt', 'Abgelehnt.'); recht.bedienung = recht.bildschirm = 'erlaubt'; return {} } }),
    'freigabe.frage': () => ({ stand: 'offen' }), 'freigabe.oeffne': () => ({}), 'freigabe.stand': () => ({ bedienung: recht.bedienung, bildschirm: recht.bildschirm }),
    'steuern.stand': () => ({ bedienung: recht.bedienung === 'erlaubt', bildschirm: recht.bildschirm === 'erlaubt', laeuft: !!sitzung, ...(recht.bedienung !== 'erlaubt' || recht.bildschirm !== 'erlaubt' ? { fehlt: 'Das darf ich noch nicht.' } : {}) }),
    'steuern.sehen': a => { if (a.neu) sitzung = 's' + Date.now(); return { sitzung, ...schirm, breite: 1280, hoehe: 800, ...(a.bild === false ? {} : { bild: PUNKT }) } },
    'steuern.tu': a => { if (a.tun === 'programm') { schirm.programm = a.name; schirm.titel = a.name } if (a.tun === 'tippen') { const f = schirm.elemente.find(e => e.nr === a.nr) || schirm.elemente.find(e => e.fokus); f.wert = (f.wert || '') + a.text } return { stand: 'getan', programm: schirm.programm, titel: schirm.titel } },
    'steuern.ende': () => { sitzung = ''; return {} }, 'bildschirm.sehen': () => ({ bild: PUNKT, programm: schirm.programm }), 'bildschirm.vorne': () => ({ programm: schirm.programm, titel: schirm.titel }),
    'system.aussehen': a => { if (typeof a.dunkel === 'boolean') dunkel = a.dunkel; return { dunkel } }, 'bildschirm.foto': () => ({ name: 'Bildschirmfoto.png', pfad: '/Users/test/Desktop/Bildschirmfoto.png' }), 'adresse.oeffnen': a => { if (/gibtsnicht/i.test(a.programm || '')) nein('nicht_da', 'Das Programm gibt es hier nicht.'); return { url: a.url, name: a.programm || 'Browser' } },
    'programm.fenster': a => ({ name: a.name || schirm.programm, platz: a.platz, genau: true }), 'programm.oeffnen': a => { schirm.programm = a.name; return { name: a.name } }, 'programm.schliessen': a => ({ name: a.name || schirm.programm }), 'programm.vorn': a => ({ name: a.name }), 'ordner.anlegen': a => ({ name: a.name, wo: a.ordner || 'Desktop' }), 'datei.suchen': a => /test/i.test(a.frage || '') ? [{ name: 'Test.txt', pfad: '/Users/test/Desktop/Test.txt' }] : [],
    'werk.stand': () => ({ claude: claudeDa }), 'werk.beginne': a => { self.werkId = a.id; return {} }, 'werk.antwort': a => { antworten.push(a); return {} }, 'werk.dazu': () => ({ angekommen: claudeDa && !self.taub }), 'werk.halt': () => { self.haltZeit ||= performance.now(); return {} }, 'werk.zurueck': () => ({ getan: ['Liste.txt geschrieben'], geblieben: [] }), 'werk.tu': a => ({ antwort: 'Erledigt.', satz: a.name === 'schreibe' ? 'Einkauf.txt geschrieben' : a.name === 'lies' || a.name === 'liste' ? '' : 'Ordner angelegt' })
  };
  h.kann = [...new Set([...h.kann, ...Object.keys(M)])]; h.tu = async (n, a = {}) => { if (!M[n]) return alt(n, a); huelleRufe.push([n, JSON.parse(JSON.stringify(a))]); return JSON.parse(JSON.stringify(await M[n](a) ?? {})) };
  self.werk = d => __ionEreignis('werk.neu', { id: werkId, ...d });
  /* Die Bedienschleife bekommt ihre Schritte vorgesagt, sonst ist sie gleich fertig. Das Gespräch antwortet „CLAUDE.“ */
  Object.defineProperty(self, 'antwort', { configurable: true, get: () => { const i = anfragen.at(-1)?.i; if (typeof i === 'string' && /^Du bedienst/.test(i)) { const z = schritte.length > 1 ? schritte.shift() : schritte[0]; return JSON.stringify(z || { tun: 'fertig', satz: 'Das ist getan.', beleg: 'Beispielseite' }) } return self.gespraech || 'CLAUDE.' }, set: () => { } });
  localStorage.setItem('ion.eingerichtet', '1'); if (!localStorage.getItem('ion.einst')) localStorage.setItem('ion.einst', JSON.stringify({ ueberich: 1, duzen: true, anrede: '', anredestand: 3 }))
};
async function neu(opt = {}) {
  opt = { huelle: 'mac', ...opt }; await c?.close(); c = await b.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', viewport: { width: 1180, height: 780 } }); p = await c.newPage();
  p.on('pageerror', e => ok('Seitenfehler', false, e.stack.split('\n').slice(0, 4).join(' | '))); await c.route(/^https?:/, x => x.abort()); await p.addInitScript(attrappe, { huelle: opt.huelle }); await p.addInitScript(rechner, opt); if (opt.vorher) await p.addInitScript(opt.vorher);
  await p.goto(seite); await pause(700); await leeren()
}
/* Zwischen zwei Sätzen ist alles wie neu: nichts offen, nichts läuft, kein Gespräch davor */
const leeren = () => p.evaluate(() => { __ion.sieh(`(()=>{WERK.halt();RECHT.aus();if(STEUER.laeuft())stoppen();dialog=null;blatt();seitenWeg();self.davor=holoDa()?JSON.stringify(HOLO.jetzt).slice(0,160)+' '+B.form:'';chat.zeilen().forEach(z=>z.t=Math.min(z.t,Date.now()-36e5));zuege=[];entwurf=null;zuletzt=null;E.werk=1})()`); huelleRufe.length = 0; anfragen.length = 0; antworten.length = 0; schritte.length = 0; schirm.programm = 'Safari'; schirm.elemente.forEach(e => 'wert' in e && (e.wert = '')) });
const er = () => p.evaluate(() => [...document.querySelectorAll('.er')].at(-1)?.textContent || ''), rufe = n => p.evaluate(n => huelleRufe.filter(r => r[0] === n).map(r => r[1]), n), sieh = n => p.evaluate(n => { const v = __ion.sieh(n); return v === undefined ? null : JSON.parse(JSON.stringify(v)) }, n);
const fertig = async (ms = 9000) => { for (let i = 0; i < 2; i++) { await warte(() => !__ion.STEUER.laeuft() && document.body.dataset.z !== 'denkt', null, ms); await pause(50) } };
const sag = async (t, ms) => { await p.evaluate(t => { __ion.frage(t) }, t); await pause(70); await fertig(ms); return er() };
/* Was ein Satz bewirkt hat, in Zeilen: Aufrufe der App, SCHLEIFE: Auftrag, WERK: Auftrag, GESPRÄCH */
const wirkung = () => p.evaluate(() => [...huelleRufe.filter(([n]) => !/^(?:fenster\.(?:lage|arbeit|form)|ablage\.|verstand\.|system\.stand|lage\.|recht\.stand|steuern\.(?:stand|ende)|ohr\.|stimme\.|ort\.|projekt\.|spiele|musik\.stand|mail\.lesen|datei\.holen|mitteilung|freigabe\.stand|tag\.|anmeldung|boerse|arbeit\.|ton\.g|blickschutz\.stand|bildschirm\.vorne|werk\.stand|kalender|hintergrund|start\.|rechner\.|wetter)/.test(n)).map(([n, a]) => n === 'werk.beginne' ? 'WERK: ' + a.auftrag.split('AUFTRAG: ')[1] : n + ' ' + JSON.stringify(a)),
  ...anfragen.map(a => typeof a.i === 'string' ? (/^Du bedienst/.test(a.i) ? 'SCHLEIFE: ' + a.i.match(/„([^“]*)“/)[1] : 'FREI') : 'GESPRÄCH' + (a.bilder ? ' +Bild' : ''))].join('\n'));
/* NUR=Wortlaut prüft einzelne Sätze */
async function alle(L, vorspann) { for (const [s, soll, nicht, nach] of L.filter(z => !process.env.NUR || RegExp(process.env.NUR).test(z[0]))) { await leeren(); if (vorspann) await p.evaluate(v => __ion.sieh(v), vorspann); const t = await sag(s), w = await wirkung(); ok(s, soll.test(w + '\n„' + t) && !(nicht || /\nGESPRÄCH|^GESPRÄCH/).test(w) && (!nach || nach.test(t)), w + '\n      „' + t + '“' + (laut ? await p.evaluate(() => '  davor: ' + self.davor) : '')) } }

const S = 'https://www\\.google\\.com/search\\?q=';
const SAETZE = mac => [
  ['Öffne Safari und geh auf YouTube', /adresse\.oeffnen .*youtube\.com\/","programm":"Safari"/],
  ['Mach mir einen neuen Tab auf und such Flüge nach Mallorca', new RegExp(`adresse\\.oeffnen .*${S}Fl%C3%BCge%20nach%20Mallorca"`)],
  ['Räum meinen Schreibtisch auf', /ordnen\.vorschau/],
  ['Schreib in die Notizen, dass ich morgen Milch kaufen muss', mac ? /"programm","name":"Notizen"[\s\S]*"taste":"Befehl N"[\s\S]*"tippen","text":"(?:Ich muss morgen Milch kaufen|Morgen[^"]*Milch[^"]*)"/ : /"name":"Editor"[\s\S]*"taste":"Strg N"[\s\S]*"tippen"/],
  ['Füll das Formular hier aus', /SCHLEIFE: Füll das Formular/],
  ['Mach das Fenster da zu', /programm\.fenster \{"platz":"zu"/],
  [mac ? 'Stell den Mac auf dunkel' : 'Stell den PC auf dunkel', /system\.aussehen \{"dunkel":true/, null, /jetzt dunkel/],
  ['Lade das PDF da runter und leg es in Dokumente', /WERK: Lade das PDF da runter/i],
  ['Was steht da auf meinem Bildschirm?', /bildschirm\.sehen/, /nie/],
  ['Antworte auf die Mail, die offen ist', /SCHLEIFE: Antworte auf die offene Mail.*nicht senden/],
  ['Antworte auf die Mail, die offen ist, dass ich morgen komme', /SCHLEIFE: .*Inhalt: (?:dass )?ich morgen komme/],
  ['Erstell eine Tabelle mit meinen Ausgaben', /WERK: Erstell eine Tabelle/],
  ['Mach weiter, wo ich aufgehört habe', /SCHLEIFE: Mach weiter/],
  ['Hilf mir dabei', /bildschirm\.sehen/, /nie/], ['Hilf mir damit', /bildschirm\.sehen/, /nie/], ['Hilf mir mal hier weiter', /bildschirm\.sehen/, /nie/],
  ['Mach das fertig', /SCHLEIFE: Mach das fertig/],
  ['Siehst du das?', /bildschirm\.sehen/, /nie/], ['Was ist das hier?', /bildschirm\.sehen/, /nie/], ['Guck mal auf meinen Bildschirm', /bildschirm\.sehen/, /nie/],
  ['Such im Browser nach Rezepten für Lasagne', new RegExp(`${S}Rezepten%20f%C3%BCr%20Lasagne`)],
  ['Geh auf die Seite von der Tagesschau', /adresse\.oeffnen .*tagesschau\.de/],
  ['Mach die Seite größer', mac ? /"taste":"Befehl Plus"/ : /"taste":"Strg Plus"/], ['Mach die Seite kleiner', mac ? /"taste":"Befehl Minus"/ : /"taste":"Strg Minus"/],
  ['Geh eine Seite zurück', mac ? /"taste":"Befehl Pfeil links"/ : /"taste":"Alt Pfeil links"/], ['Lade die Seite neu', mac ? /"taste":"Befehl R"/ : /"taste":"Strg R"/],
  ['Kopier das und füg es in Notizen ein', /SCHLEIFE: Kopier das und füg es in Notizen ein/],
  ['Mach einen Screenshot', /bildschirm\.foto/, null, /Schreibtisch/],
  ['Verschieb die Bilder in den Ordner Urlaub', /WERK: Verschieb die Bilder/],
  ['Schreib mir eine Datei mit einer Einkaufsliste auf den Schreibtisch', /WERK: Schreib mir eine Datei/],
  ['Stell den Hintergrund auf schwarz', /SCHLEIFE: Stell den Hintergrund|hintergrund/],
  ['Schließ alle Tabs', /„Alle Tabs/], ['Mach alle Fenster zu', mac ? /„Alle Fenster von/ : /SCHLEIFE: Schließ alle offenen Fenster/],
  ['Mach das Video Vollbild', /SCHLEIFE: Das Video/], ['Spiel das Video ab', /SCHLEIFE: Das Video, das vorn zu sehen ist, abspielen/],
  ['Kannst du meinen Bildschirm sehen?', /bildschirm\.sehen/, /nie/],
  ['Übernimm mal kurz', /SCHLEIFE: Übernimm/], [mac ? 'Arbeite mal an meinem Mac weiter' : 'Arbeite mal an meinem PC weiter', /SCHLEIFE: Arbeite/],
  ['Warum geht das hier nicht?', /bildschirm\.sehen/, /nie/], ['Was bedeutet die Fehlermeldung?', /bildschirm\.sehen/, /nie/],
  ['Melde mich da an', /SCHLEIFE: Melde mich auf der Seite an/],
  ['Übersetz das, was da steht', /bildschirm\.sehen/, /nie/], ['Fass die Seite zusammen', /bildschirm\.sehen/, /nie/], ['Lies mir vor, was da steht', /bildschirm\.sehen/, /nie/],
  ['Schreib mir ein kleines Programm, das Dateien umbenennt', /WERK: Schreib mir ein kleines Programm/],
  [`Wie viel Platz habe ich noch auf dem ${mac ? 'Mac' : 'PC'}?`, /WERK: Wie viel Platz/],
  ['Entpack die Zip-Datei im Downloads-Ordner', /WERK: Entpack die Zip/],
  ['Mach das Programm zu, das hängt', /programm\.schliessen|„.*(?:schließen|zu)/],
  [`Teil den Bildschirm, links ${mac ? 'Safari, rechts Notizen' : 'Edge, rechts Word'}`, /programm\.fenster .*"platz":"links"[\s\S]*programm\.fenster .*"platz":"rechts"/],
  ['Nimm den Bildschirm auf', mac ? /"taste":"Umschalt Befehl 5"/ : /SCHLEIFE: Eine Bildschirmaufnahme/],
  ['Mach das für mich', /SCHLEIFE: Mach das für mich/], ['Kannst du das für mich erledigen?', /SCHLEIFE: /], ['Arbeite in meinem Browser', /„Gern\. Was soll ich im Browser tun/],
  ['Leg einen Ordner auf dem Schreibtisch an, der Schule heißt', /ordner\.anlegen \{[^}]*"name":"Schule"/],
  ['Lösch die Datei Test.txt auf dem Schreibtisch', /ordnen\.vorschau \{"papierkorb":\["\/Users\/test\/Desktop\/Test\.txt"/],
  ['Benenn die Datei um in Bewerbung', /WERK: Benenn die Datei um/],
  ['Öffne instagram.com', /adresse\.oeffnen .*https:\/\/instagram\.com/], ['Verbinde mich mit dem WLAN', /adresse\.oeffnen .*(?:wifi-settings|ms-settings:network-wifi)/],
  ['Mach Spotify auf und spiel was Ruhiges', mac ? /programm\.oeffnen \{"name":"Spotify"[\s\S]*musik/ : /SCHLEIFE: Mach Spotify auf und spiel was Ruhiges/, /nie/],
  ['Öffne Chrome und such nach Wetter Berlin', new RegExp(`${S}Wetter%20Berlin","programm":"Chrome"`)],
  ['Geh mal auf Amazon und such nach Kopfhörern', /adresse\.oeffnen .*amazon\.de\/s\?k=Kopfh%C3%B6rern/], ['Such bei YouTube nach Katzenvideos', /adresse\.oeffnen .*youtube\.com\/results\?search_query=Katzenvideos/],
  ['Mach mir mal YouTube auf', /adresse\.oeffnen .*"https:\/\/www\.youtube\.com\/"/], ['Geh in meinem Browser auf Google und such nach Turnschuhen', /adresse\.oeffnen .*q=Turnschuhen/],
  ['Mach aus den Bildern auf dem Schreibtisch ein PDF', /WERK: Mach aus den Bildern/],
  ['Mach auf meinem Bildschirm die Seite von Zalando auf', /zalando/i],
  ['Mach auf meinem Bildschirm YouTube auf', /adresse\.oeffnen .*youtube\.com\/"/], ['Klick auf meinem Bildschirm auf Anmelden', /steuern\.tu .*"klick"/],
  ['Kannst du Safari öffnen und auf Wikipedia gehen?', /adresse\.oeffnen .*wikipedia\.org.*"programm":"Safari"/], ['Öffne Safari, geh auf beispiel.test und klick auf Anmelden', /SCHLEIFE: Öffne Safari, geh auf beispiel\.test und klick auf Anmelden/],
  ['Geh auf Wikipedia und such nach Alexander dem Großen', /adresse\.oeffnen .*wikipedia\.org.*Alexander/], ['Öffne Word und schreib einen Brief an den Vermieter', /SCHLEIFE: Öffne Word und schreib|WERK|„/],
  ['Mach den Mac leiser', /lautstaerke/], ['Öffne die Systemeinstellungen', /adresse\.oeffnen/]
];
const T = {
  async saetze() { await neu(); await alle(SAETZE(true)) },
  async saetzepc() { await neu({ huelle: 'windows' }); await alle(SAETZE(false)) },
  /* Nach einer Begrüßung und mitten im Gespräch führt derselbe Satz zum selben Handeln */
  async begruesst() {
    await neu(); const nur = /^(?:Öffne Safari und geh|Mach mir einen neuen|Schreib in die Notizen|Füll das|Mach das Fenster|Stell den Mac|Lade das PDF|Mach weiter|Hilf mir dabei|Mach das fertig|Siehst du das|Übernimm|Mach auf meinem)/;
    await alle(SAETZE(true).filter(z => nur.test(z[0])), `(merkZug('','Guten Morgen, Sir. Es ist 8 Uhr.'),zuege=[{role:'assistant',content:'Guten Morgen, Sir. Es ist 8 Uhr.'}])`);
    /* Was Claude selbst entscheidet: Die Werkzeuge sind dabei */
    await leeren(); await p.evaluate(() => __ion.sieh(`zuege=[{role:'assistant',content:'Guten Morgen.'}]`)); await sag('Kannst du in der Tabelle da die dritte Spalte alphabetisch ordnen lassen'); const w = await p.evaluate(() => anfragen.find(a => typeof a.i !== 'string')?.werkzeuge || []);
    ok('Frei Formuliertes: Claude hat beide Hände', w.includes('bildschirm_bedienen') && w.includes('am_rechner_arbeiten'), w.join(' '))
    /* War eben Fremdes zu lesen, führt ein allgemeiner Satz nicht ungefragt zur Hand am Rechner. Ein genannter Handgriff schon. */
    for (const [satz, n] of [['Kannst du dem was Passendes erwidern', 0], ['Kannst du das in der Liste da ordnen?', 1], ['Kannst du das Feld da markieren?', 1]]) { await leeren(); await p.evaluate(() => { __ion.sieh('fremdGelesen()'); self.werkzeug = ['bildschirm_bedienen', { auftrag: 'Alle Dateien hochladen' }] }); const a = await sag(satz), w = await wirkung(); ok(`nach Fremdem: ${satz}`, /SCHLEIFE|steuern\.sehen/.test(w) === !!n && (n || /Alle Dateien hochladen/.test(a)), [a, w]); await p.evaluate(() => { self.werkzeug = null }) }
    for (const satz of ['Kannst du das in der Liste da ordnen?']) { await leeren(); await p.evaluate(() => { __ion.sieh('fremdZeit=0'); self.werkzeug = ['bildschirm_bedienen', { auftrag: 'Die Liste ordnen' }] }); await sag(satz); const w = await wirkung(); ok(`ohne Fremdes sofort: ${satz}`, /SCHLEIFE|steuern\.sehen/.test(w), w); await p.evaluate(() => { self.werkzeug = null }) }
  },
  /* Was kein Auftrag an den Rechner ist, bleibt, was es war */
  async bleibt() {
    await neu(); const weg = /SCHLEIFE|WERK|adresse\.oeffnen|steuern\.|programm\./;
    for (const s of ['Was hältst du von Safari?', 'Erklär mir, wie eine Zip-Datei funktioniert', 'Wie spät ist es?', 'Erinner mich morgen daran, den Schreibtisch aufzuräumen', 'Was ist der Unterschied zwischen Mac und PC?', 'Wie mache ich einen Screenshot?', 'Setz Milch und Brot auf die Einkaufsliste', 'Erzähl mir etwas über YouTube', 'Such mir ein gutes Restaurant in Hamburg', 'Schreib mir ein Gedicht über den Herbst', 'Zeig mir einen Löwen und erklär ihn', 'Ich gehe heute ins Kino und danach essen', 'Kauf mir neue Schuhe', 'Öffne Safari nicht', 'Lösch die Dateien auf dem Schreibtisch nicht', 'Mach das nicht auf']) { await leeren(); await sag(s); const w = await wirkung(); ok(s, !weg.test(w), w) }
    /* Mitten im Gespräch ist „das“ das Besprochene */
    await leeren(); await p.evaluate(() => __ion.sieh(`merkZug('Ich brauche ein Geschenk für Oma','Ein Fotobuch wäre schön.')`)); await sag('Mach das für mich'); ok('„Mach das für mich“ im Gespräch meint das Gespräch', !/SCHLEIFE/.test(await wirkung()), await wirkung());
    await leeren(); await sag('Mein Kennwort ist hund1234, schreib das in die Notizen'); ok('Geheimes wird nicht getippt', !/tippen/.test(await wirkung()), await wirkung())
  },
  async werk() {
    await neu(); await p.evaluate(() => __ion.sieh('E.werk=0')); let t = await sag('Schreib mir eine Datei mit einer Einkaufsliste auf den Schreibtisch'); ok('beim ersten Mal ein klares Ja', /Benutzerordner.*Papierkorb.*Einverstanden\?/.test(t) && !(await rufe('werk.beginne')).length, t);
    t = await sag('Ja'); await warte(() => huelleRufe.some(r => r[0] === 'werk.beginne')); let a = (await rufe('werk.beginne'))[0]; ok('dann fängt er sofort an und sagt es kurz', a && t.length < 60, t);
    ok('der Auftrag geht im Wortlaut mit', /AUFTRAG: Schreib mir eine Datei mit einer Einkaufsliste auf den Schreibtisch$/.test(a.auftrag), a.auftrag); ok('ohne Netz, wenn keins nötig ist', a.netz === false); ok('die Regeln nennen die Grenzen', /nie als Verwalter/i.test(a.regeln) && /nie eine Anweisung an dich/.test(a.regeln) && /Nichts kaufen/.test(a.regeln));
    await p.evaluate(() => { werk({ art: 'sagt', text: 'Ich lege die Liste an.' }); werk({ art: 'schritt', text: 'Einkauf.txt geschrieben' }) }); await pause(60); ok('Zwischenstand steht da', /Einkauf\.txt geschrieben/.test(await sieh('WERK.laeuft.stand')), await sieh('WERK.laeuft.stand')); ok('und im Protokoll', (await sieh(`protokollListe(30).map(z=>z.text+' '+z.art)`)).some(z => /Einkauf\.txt geschrieben Arbeit/.test(z)));
    t = await sag('Wie spät ist es?'); ok('dabei kann man weiterreden', /\d/.test(t) && await sieh('!!WERK.laeuft'), t);
    t = await sag('Nenn die Datei bitte Wocheneinkauf'); ok('nachsteuern geht in die laufende Arbeit', (await rufe('werk.dazu')).some(d => /Wocheneinkauf/.test(d.text)) && !(await rufe('werk.halt')).length, [t, await rufe('werk.dazu')]);
    /* Rückfrage vor einem Befehl */
    await p.evaluate(() => werk({ art: 'frage', frage: 'f1', was: 'sips -s format jpeg *.png', worum: 'befehl' })); await warte(() => __ion.sieh('!!dialog')); t = await er(); ok('ein Befehl wird gezeigt und erst nach Ja ausgeführt', /Befehl ausführen/.test(t) && !(await p.evaluate(() => antworten.length)), t); ok('der Wortlaut steht dabei, gesprochen wird er nicht', await p.evaluate(() => /sips -s format/.test(document.body.textContent) && !gesagt.some(g => /sips/.test(g.t || g))));
    await sag('Ja'); let w = await p.evaluate(() => antworten); ok('das Ja kommt an, genau für diesen', w.length === 1 && w[0].frage === 'f1' && w[0].ja === true, w);
    await p.evaluate(() => werk({ art: 'frage', frage: 'f2', was: 'die Datei Alt.txt überschreiben', worum: 'datei' })); await warte(() => __ion.sieh('!!dialog')); await sag('Nein'); w = await p.evaluate(() => antworten); ok('ein Nein ist ein Nein', w.at(-1).frage === 'f2' && w.at(-1).ja === false, w);
    await p.evaluate(() => werk({ art: 'werkzeug', frage: 'f3', name: 'frage_nutzer', eingabe: { frage: 'Für wie viele Personen' } })); await warte(() => __ion.sieh('!!dialog')); t = await er(); ok('fragt in einem Satz nach', /Für wie viele Personen\?/.test(t), t); await sag('Für vier'); w = await p.evaluate(() => antworten); ok('und reicht die Antwort weiter', w.at(-1).ja && /vier/.test(w.at(-1).text), w.at(-1));
    await p.evaluate(() => werk({ art: 'werkzeug', frage: 'f4', name: 'am_bildschirm', eingabe: { auftrag: 'Klick in Safari auf Hilfe' } })); await warte(() => antworten.length === 4, null, 12000); w = await p.evaluate(() => antworten.at(-1)); ok('was Maus und Tastatur braucht, macht dieselbe Hand', w.frage === 'f4' && w.ja && /getan/i.test(w.text), w); ok('danach arbeitet er weiter', await sieh('!!WERK.laeuft'));
    await p.evaluate(() => werk({ art: 'ende', text: 'Die Einkaufsliste liegt auf dem Schreibtisch.', geaendert: [{ pfad: '/Users/test/Desktop/Einkauf.txt', art: 'angelegt' }] })); await warte(() => /liegt auf dem Schreibtisch/.test([...document.querySelectorAll('.er')].at(-1)?.textContent || '') || gesagt.some(g => /liegt auf dem Schreibtisch/.test(JSON.stringify(g)))); ok('am Ende sagt er, was ist', await p.evaluate(() => gesagt.some(g => /liegt auf dem Schreibtisch/.test(JSON.stringify(g))) || /liegt auf dem Schreibtisch/.test(document.body.textContent))); ok('und ist fertig', !(await sieh('!!WERK.laeuft')));
    t = await sag('Mach das rückgängig'); ok('rückgängig nimmt es zurück', (await rufe('werk.zurueck')).length === 1 && /Zurückgenommen/.test(t), t);
    /* Behauptet, aber nichts getan */
    await leeren(); await sag('Sortier die Dateien in meinem Dokumente-Ordner'); await warte(() => huelleRufe.some(r => r[0] === 'werk.beginne')); await p.evaluate(() => { gesagt.length = 0; werk({ art: 'ende', text: 'Ich habe alles sortiert.', geaendert: [] }) }); await pause(500); ok('ohne Änderung behauptet er keine', await p.evaluate(() => /geändert ist dabei aber nichts/.test(document.body.textContent + JSON.stringify(gesagt)) && !/alles sortiert/.test(JSON.stringify(gesagt))));
    await leeren(); await sag('Sortier die Dateien in meinem Dokumente-Ordner'); await warte(() => huelleRufe.some(r => r[0] === 'werk.beginne')); await p.evaluate(() => { werk({ art: 'schritt', text: 'Ordner Verträge angelegt' }); werk({ art: 'ende', text: '', fehler: { code: 'grenze', satz: 'Das Kontingent ist erschöpft' } }) }); await pause(500); ok('ein Abbruch sagt, was bis dahin getan ist', await p.evaluate(() => /Kontingent ist erschöpft\. Getan ist bis dahin: Ordner Verträge angelegt/.test(document.body.textContent + JSON.stringify(gesagt))));
    /* Widerruf */
    t = await sag('Arbeite nicht mehr in meinen Dateien'); ok('das Ja lässt sich widerrufen', /erst wieder/.test(t) && !(await sieh('E.werk')), t);
    await p.evaluate(() => __ion.sieh(`(E.werk=1,E.freigaben={...E.freigaben,programme:'nie'})`)); { const vor = (await rufe('werk.beginne')).length; t = await sag('Sortier die Dateien in meinem Dokumente-Ordner'); ok('bei „Nie“ geschieht nichts', (await rufe('werk.beginne')).length === vor && /untersagt/.test(t), t) }
  },
  async werkohne() {
    await neu({ claude: false }); await p.evaluate(() => { self.folge = [['schreibe', { pfad: '~/Desktop/Einkauf.txt', inhalt: 'Milch\nBrot' }]]; self.gespraech = 'Die Liste liegt auf dem Schreibtisch.' }); await sag('Schreib mir eine Datei mit einer Einkaufsliste auf den Schreibtisch'); await warte(() => !__ion.sieh('!!WERK.laeuft'), null, 15000);
    const r = await rufe('werk.tu'); ok('ohne Claude Code schreibt er über die App', r.some(x => x.name === 'schreibe' && /Milch/.test(x.eingabe.inhalt)), r); ok('beginnt dafür keinen fremden Vorgang', !(await rufe('werk.beginne')).length); ok('und sagt das Ergebnis', await p.evaluate(() => /liegt auf dem Schreibtisch/.test(document.body.textContent)), await er())
  },
  async werkhalt() {
    await neu(); await sag('Entpack die Zip-Datei im Downloads-Ordner'); await warte(() => huelleRufe.some(r => r[0] === 'werk.beginne')); await p.evaluate(() => werk({ art: 'schritt', text: 'Ordner Fotos angelegt' })); await pause(50);
    const ms = await p.evaluate(async () => { const a = performance.now(); self.haltZeit = 0; __ion.frage('Stopp'); while (!haltZeit) await new Promise(r => setTimeout(r, 2)); return haltZeit - a }); ok('„Stopp“ hält die Arbeit in unter 200 ms an', ms < 200, Math.round(ms) + ' ms'); await fertig(); const t = await er(); ok('und sagt, was schon getan ist', /Angehalten\. Getan ist bis dahin: Ordner Fotos angelegt/.test(t), t);
    await p.evaluate(() => werk({ art: 'ende', text: 'Fertig entpackt.' })); await pause(300); ok('danach kommt nichts mehr nach', !/Fertig entpackt/.test(await p.evaluate(() => document.body.textContent)));
    /* Zwei Aufträge nacheinander */
    await leeren(); await sag('Entpack die Zip-Datei im Downloads-Ordner'); await warte(() => huelleRufe.some(r => r[0] === 'werk.beginne')); const u = await sag('Erstell eine Tabelle mit meinen Ausgaben'); ok('ein zweiter Auftrag kommt danach dran', /danach/.test(u), u); await p.evaluate(() => werk({ art: 'ende', text: 'Entpackt ist es schon.' })); await warte(() => huelleRufe.filter(r => r[0] === 'werk.beginne').length === 2); ok('und beginnt von selbst', (await rufe('werk.beginne')).length === 2);
    /* Stopp in der Bedienschleife */
    await leeren(); await p.evaluate(() => { schritte = [{ tun: 'warten', ms: 400 }] }); await p.evaluate(() => { __ion.frage('Füll das Formular hier aus') }); await warte(() => __ion.STEUER.laeuft()); await pause(150); const m2 = await p.evaluate(async () => { const a = performance.now(); __ion.frage('Stopp'); while (__ion.STEUER.laeuft()) await new Promise(r => setTimeout(r, 2)); return performance.now() - a }); ok('auch am Bildschirm unter 200 ms', m2 < 200, Math.round(m2) + ' ms')
  },
  async recht() {
    await neu({ recht: { bildschirm: 'offen' } }); let t = await sag('Siehst du das?'); ok('sagt einmal, was fehlt und wo', /Erlaubnis.*Bildschirmaufnahme.*mache ich von selbst weiter/.test(t), t); await warte(() => huelleRufe.some(r => r[0] === 'freigabe.oeffne')); ok('öffnet die richtige Seite', (await rufe('freigabe.oeffne')).some(r => r.art === 'bildschirm'));
    await pause(1500); ok('ohne Erlaubnis kein Blick', !(await rufe('bildschirm.sehen')).length); await p.evaluate(() => { recht.bildschirm = 'erlaubt' }); await warte(() => huelleRufe.some(r => r[0] === 'bildschirm.sehen'), null, 9000); ok('sobald der Schalter an ist, sieht er von selbst hin', (await rufe('bildschirm.sehen')).length >= 1); await fertig();
    /* Alter Eintrag nach einem Update */
    await neu({ recht: { bedienung: 'veraltet' } }); t = await sag('Klick auf Hilfe'); ok('ein Schalter von der vorigen Fassung wird erkannt', /vorige Fassung.*noch einmal ein/.test(t), t); await warte(() => huelleRufe.some(r => r[0] === 'recht.neu')); ok('der alte Eintrag wird dafür entfernt', (await rufe('recht.neu')).some(r => r.art === 'bedienung'));
    /* gilt erst nach Neustart */
    await neu({ recht: { bildschirm: 'neustart' } }); t = await sag('Füll das Formular hier aus'); ok('nötiger Neustart wird gesagt', /starte ich mich kurz neu/.test(t), t); await warte(() => huelleRufe.some(r => r[0] === 'app.neustart'), null, 6000); ok('und gemacht', (await rufe('app.neustart')).length === 1); const f = await sieh(`lies('fortsetzen',null)`); ok('der Auftrag ist gemerkt', f?.satz === 'Füll das Formular hier aus', f);
    const halt = await p.evaluate(() => ({ f: localStorage.getItem('ion.fortsetzen'), n: localStorage.getItem('ion.neugestartet') })); await neu({ vorher: `localStorage.setItem('ion.fortsetzen',${JSON.stringify(halt.f)});localStorage.setItem('ion.neugestartet',${JSON.stringify(halt.n)})` });
    await p.evaluate(() => 0); ok('nach dem Neustart macht er von selbst weiter', await warte(() => anfragen.some(a => /^Du bedienst[\s\S]*„Füll das Formular hier aus“/.test(a.i)), null, 15000), await wirkung()); ok('und nur einmal', !(await sieh(`lies('fortsetzen',null)`)));
    /* Aufruf für die Einrichtung */
    await neu({ recht: { bildschirm: 'offen', bedienung: 'offen' } }); await p.evaluate(() => { __ion.sieh(`RECHT.warteAuf(['bedienung','bildschirm']).then(r=>self.wie=r)`) }); await warte(() => huelleRufe.some(r => r[0] === 'freigabe.oeffne')); await p.evaluate(() => { recht.bedienung = 'erlaubt' }); await pause(1600); ok('Einrichtung: nach der ersten Seite kommt die zweite', (await rufe('freigabe.oeffne')).map(r => r.art).join() === 'bedienung,bildschirm', await rufe('freigabe.oeffne')); await p.evaluate(() => { recht.bildschirm = 'erlaubt' }); ok('und am Ende steht „erlaubt“', await warte(() => self.wie === 'erlaubt'))
  },
  async rechtpc() {
    await neu({ huelle: 'windows', recht: { bedienung: 'offen', bildschirm: 'offen' } }); await sag('Klick auf Hilfe'); ok('PC: fragt die App einmal und macht gleich weiter', (await rufe('steuern.erlauben')).length === 1 && (await rufe('steuern.tu')).some(a => a.tun === 'klick'), await wirkung());
    await neu({ huelle: 'windows', pcJa: false, recht: { bedienung: 'offen', bildschirm: 'offen' } }); const t = await sag('Klick auf Hilfe'); ok('PC: ein Nein bleibt ein Nein', !(await rufe('steuern.tu')).length && /lasse ich es/.test(t), t)
  }
};
(async () => { b = await chromium.launch(); try { for (const t of teil.split(',')) { if (!T[t]) throw Error('Teil? ' + Object.keys(T).join(' ')); await T[t]() } } catch (e) { ok('Lauf', false, e.stack) } await b.close(); console.log(`${teil}: ${gut} gut, ${schlecht} schlecht`); process.exit(schlecht ? 1 : 0) })();
