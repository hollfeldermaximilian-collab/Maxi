/* Fortlaufendes Diktat in ein fremdes Textfeld, an einem nachgestellten Rechner mit erfundenen Fenstern. Kein echtes Mikrofon, kein echter Tastendruck.
   node diktat.js <satz tippen loeschen warten sperren ende browser> [-v]   vorher: python3 ../bau.py --pruefe */
process.env.TZ = 'Europe/Berlin';
const { chromium } = require('playwright');
const teile = process.argv.slice(2).filter(a => !/^-/.test(a)), laut = process.argv.includes('-v'), seite = 'file://' + __dirname + '/seite.html';
let gut = 0, schlecht = 0, b, c, p;
const ok = (n, w, info = '') => { w ? gut++ : schlecht++; if (!w || laut) console.log(`${w ? 'ok' : 'XX'} ${n}${info === '' ? '' : '\n      ' + String(typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 700)}`) };
const pause = ms => new Promise(r => setTimeout(r, ms)), warte = (f, a, ms = 7000) => p.waitForFunction(f, a, { timeout: ms, polling: 20 }).then(() => true, () => false), werte = (f, a) => p.evaluate(f, a);

/* Läuft in der Seite. Das Feld verhält sich wie ein echtes: getippt wird an der Schreibmarke, zurückgenommen nur, was davorsteht. */
const app = opt => {
  const ruhe = ms => new Promise(r => setTimeout(r, ms)), kopie = v => JSON.parse(JSON.stringify(v ?? null)), nein = (code, satz) => { throw Error(`${code}|${satz}`) };
  self.rufe = []; self.appRufe = n => rufe.filter(r => r[0] === n).map(r => r[1]); self.ereignis = (n, d) => self.__ionEreignis?.(n, kopie(d));
  self.mac = { sitzung: '', zahl: 0, offen: 0, zugleich: 0, programm: 'Notizblatt', gesperrt: '', text: '', rolle: 'Textfeld', geheim: false, feld: true, einzeilig: false, liest: true, pausiert: 0, halbNach: 0, eingriff: 0, ...opt.mac }; self.recht = { bedienung: true, bildschirm: true, ...opt.recht };
  const gilt = s => { if (!mac.sitzung || s !== mac.sitzung) nein('abgebrochen', 'Die Übernahme ist beendet.') };
  const T = {
    'steuern.stand': () => ({ ...recht, laeuft: !!mac.sitzung, ...(recht.bedienung ? {} : { fehlt: 'Bedienen darf ich andere Programme erst, wenn du es erlaubst.' }) }),
    'steuern.sehen': async a => { if (mac.sitzung) mac.zugleich++; mac.sitzung = 's' + ++mac.zahl; await ruhe(2); return { sitzung: mac.sitzung, blick: mac.zahl, programm: mac.programm, ...(mac.gesperrt ? { gesperrt: mac.gesperrt } : { titel: 'Beispiel', elemente: [{ nr: 1, rolle: 'Knopf', name: 'Senden' }, { nr: 2, rolle: mac.geheim ? 'Kennwortfeld' : mac.rolle, name: 'Text', wert: mac.geheim ? '' : mac.text, fokus: mac.feld, ...(mac.geheim ? { geheim: true } : {}) }] }) } },
    'steuern.tu': async a => {
      gilt(a.sitzung); if (mac.pausiert-- > 0) nein('pausiert', 'Du bist dran.'); if (!mac.feld) nein('nicht_da', 'Hier ist kein Textfeld aktiv.'); if (mac.geheim) nein('nicht_erlaubt', 'Kennwörter tippst du selbst.');
      if (a.zurueck) { if (!mac.liest) nein('nicht_da', 'Ich sehe hier nicht, was vor der Schreibmarke steht. Deshalb lösche ich nichts.'); if (!mac.text.endsWith(a.zurueck)) nein('nicht_da', 'Vor der Schreibmarke steht inzwischen etwas anderes. Deshalb lösche ich nichts.'); mac.text = mac.text.slice(0, -a.zurueck.length) }
      const t = mac.einzeilig ? a.text.replace(/\n+/g, ' ') : a.text; if (mac.halbNach && t.length > mac.halbNach) { const h = t.slice(0, mac.halbNach); mac.halbNach = 0; mac.text += h; mac.pausiert = 2; return { stand: 'halb', getippt: h } }
      await ruhe(self.traege || 2); mac.text += t; return { stand: 'getan', getippt: t, programm: mac.programm, ...(mac.liest && t ? { steht: true } : {}) }
    },
    'steuern.ende': () => { mac.sitzung = ''; return {} }, 'fenster.arbeit': a => { mac.leiste = a.an }, 'ohr.auf': () => { mac.ohr = true; setTimeout(() => ereignis('ohr.stand', { offen: true }), 5) }, 'ohr.zu': () => { mac.ohr = false }, 'ohr.modus': () => { }, 'zwischenablage.schreiben': a => { self.kopiert = a.text; return {} },
    'verstand.stand': () => ({ art: 'schluessel', name: 'Claude', bereit: true, hinweis: '' }), 'verstand.senden': a => { (self.gefragt ??= []).push(JSON.stringify(a)); if (self.gefragt.length > 20) self.gefragt.shift(); return { art: 'schluessel', schleife: 'seite', name: 'Claude' } }, 'verstand.halt': () => { }, 'ablage.alles': () => ({ listen: {} }), 'ablage.lies': () => [], 'ablage.setze': ({ id }) => ({ id }), 'ablage.loesche': ({ id }) => ({ id })
  };
  if (!opt.browser) self.__ionHuelle = { art: opt.art || 'mac', kann: Object.keys(T), tu: async (name, args) => { rufe.push([name, kopie(args)]); await ruhe(1); if (!T[name]) nein('nicht_da', `${name} fehlt`); return kopie(await T[name](kopie(args) || {})) } };
  delete self.SpeechRecognition; for (const k of ['webkitSpeechRecognition', 'SpeechRecognition']) try { Object.defineProperty(self, k, { value: undefined, configurable: true }) } catch { }
  localStorage.setItem('ion.eingerichtet', '1'); if (!localStorage.getItem('ion.einst')) localStorage.setItem('ion.einst', JSON.stringify({ ueberich: 1, duzen: true, anrede: '', anredestand: 3 })); localStorage.setItem('ion.freigabe.steuern', '1')
};
async function neu(opt = {}) {
  await c?.close(); c = await b.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', viewport: { width: 1180, height: 780 } }); p = await c.newPage(); p.on('pageerror', e => ok('Seitenfehler', false, e.stack.split('\n').slice(0, 4).join(' | '))); await c.route(/^https?:/, x => x.abort()); await p.addInitScript(app, opt); await p.goto(seite); await pause(600)
}
const er = () => werte(() => [...document.querySelectorAll('.er')].at(-1)?.textContent || ''), text = () => werte(() => mac.text), setz = o => werte(o => void Object.assign(mac, o), o), laeuft = () => werte(() => __ion.sieh('DIKTIER').laeuft), leiste = () => werte(() => document.querySelector('#werk')?.innerText || '');
const sag = async t => { await werte(t => void __ion.frage(t), t); await pause(80); await warte(() => document.body.dataset.z !== 'denkt'); await pause(60); return er() };
/* so kommt Gesprochenes an: aus dem Gehör, nicht über das Schreibfeld */
const sprich = async (...s) => { for (const t of s) await werte(t => void __ion.sieh('gehoert')(t), t); await leer() }, leer = () => warte(() => { const s = __ion.sieh('DIKTIER').stand; return !s || !s.dran && !s.warten.length });
const los = async (o = {}) => { await neu(o); let t = await sag('Diktat starten'); if (/\?$/.test(t)) t = await sag('Ja'); return t };

const T = {
  /* gesprochene Zeichen, Großschreibung, was Wort bleibt */
  async satz() {
    await neu(); const z = t => werte(t => __ion.sieh('DIKTIER').zeichen(t).t, t);
    for (const [a, soll] of [['Hallo Mia Komma', 'Hallo Mia,'], ['wie geht es dir Fragezeichen', 'wie geht es dir?'], ['Das war es Punkt neuer Absatz viele Grüße', 'Das war es.\n\nViele Grüße'], ['erste Zeile neue Zeile zweite Zeile', 'erste Zeile\nZweite Zeile'], ['Einkauf Doppelpunkt Milch Komma Brot', 'Einkauf: Milch, Brot'], ['Das ist ein wichtiger Punkt', 'Das ist ein wichtiger.'], ['Wir sind an dem Punkt', 'Wir sind an dem Punkt'], ['auf den Punkt gebracht', 'auf den Punkt gebracht'], ['Das steht unter Punkt drei', 'Das steht unter Punkt drei'], ['drei Komma fünf Prozent', 'drei, fünf Prozent'], ['er kam Klammer auf endlich Klammer zu nach Hause', 'er kam (endlich) nach Hause'], ['er sagte Zitat Anfang bis bald Zitat Ende', 'er sagte „bis bald“'], ['Fertig Punkt.', 'Fertig.'], ['Achtung Ausrufezeichen.', 'Achtung!'], ['ohne Zeichen bleibt alles', 'ohne Zeichen bleibt alles'], ['Pünktchen und Kommata', 'Pünktchen und Kommata']]) { const i = await z(a); ok(`„${a}“`, i === soll, i) }
  },
  async tippen() {
    let t = await los(); ok('sagt, wohin er tippt und wie es endet', /Notizblatt/.test(t) && /Diktat beenden/.test(t), t); ok('läuft, Ohr offen, Leiste an', await laeuft() && await warte(() => mac.ohr) && await werte(() => mac.leiste), await werte(() => mac));
    await sprich('Hallo Mia Komma', 'ich komme morgen etwas später Punkt', 'ist das in Ordnung Fragezeichen'); ok('drei Abschnitte, richtig gesetzt', await text() === 'Hallo Mia, ich komme morgen etwas später. Ist das in Ordnung?', await text());
    ok('in der Mitte steht das Getippte, nicht das gesprochene „Komma“', await werte(() => !/Komma|Fragezeichen/.test(document.querySelector('#log')?.innerText || '')), await werte(() => document.querySelector('#log')?.innerText)); await sprich('neuer Absatz', 'bis dann Punkt'); ok('neuer Absatz ohne Leerzeichen davor', await text() === 'Hallo Mia, ich komme morgen etwas später. Ist das in Ordnung?\n\nBis dann.', await text());
    const u = await werte(() => [appRufe('steuern.sehen'), mac.zugleich, mac.sitzung]); ok('eine Übernahme nach der anderen, danach frei, kein Foto', !u[1] && !u[2] && u[0].every(a => a.neu && a.bild === false), u);
    ok('Befehle werden getippt, nicht ausgeführt', (await sprich('Wie spät ist es'), /Wie spät ist es/.test(await text()) && await laeuft()), await text());
    t = (await sprich('Diktat beenden'), await warte(() => !__ion.sieh('DIKTIER').laeuft), await pause(150), await er()); ok('Ende mit Zahl der Wörter', /^17 Wörter stehen in Notizblatt\.$/.test(t), t); ok('danach ist alles aus', !await werte(() => document.body.dataset.modus || mac.leiste || __ion.sieh('mitschrift')), await werte(() => [document.body.dataset.modus, mac.leiste]));
    ok('Claude bekommt vom Diktat nichts zu sehen', !await werte(() => (self.gefragt || []).some(t => /Mia|Notizblatt|diktat/i.test(t))), await werte(() => self.gefragt || '')); t = await werte(() => __ion.protokollListe(9).map(z => z.text + ' ' + z.stand)); ok('steht im Protokoll', t.some(z => /Diktat in Notizblatt: 17 Wörter erledigt/.test(z)), t);
    await los({ mac: { text: 'Liebe Mia,' } }); await sprich('ich schreibe dir aus dem Zug'); ok('schließt an vorhandenen Text an', await text() === 'Liebe Mia, ich schreibe dir aus dem Zug.', await text()); await sprich('Und es regnet heute leider sehr'); ok('ohne gesprochene Zeichen kommt der Punkt von selbst', await text() === 'Liebe Mia, ich schreibe dir aus dem Zug. Und es regnet heute leider sehr.', await text());
    await los({ art: 'windows' }); await sprich('Guten Morgen'); ok('PC: dasselbe', await text() === 'Guten Morgen', await text()); await sag('auch getippt kommt an'); await leer(); ok('Getipptes im Schreibfeld gehört zum Diktat', /Guten Morgen auch getippt/.test(await text()), await text())
  },
  async loeschen() {
    await los(); await sprich('Erster Satz Punkt', 'zweiter Satz Punkt', 'Lösch das'); ok('letzter Abschnitt weg', await text() === 'Erster Satz.', await text()); await sprich('Dritter Satz Punkt', 'Lösch das letzte Wort'); ok('letztes Wort weg', await text() === 'Erster Satz. Dritter', await text()); await sprich('Abschnitt Punkt'); ok('danach geht es passend weiter', await text() === 'Erster Satz. Dritter Abschnitt.', await text());
    await sprich('Korrektur: vierter Abschnitt Punkt'); ok('„Korrektur“ ersetzt den letzten Abschnitt', await text() === 'Erster Satz. Dritter vierter Abschnitt.', await text());
    await setz({ text: await text() + ' Von Hand.' }); await sprich('Lösch den letzten Satz'); ok('steht anderes davor, wird nichts gelöscht', /Von Hand\.$/.test(await text()) && /lösche ich nichts/.test(await leiste()) && await laeuft(), [await text(), await leiste()]); const vor = await text(); await sprich('Ersetze das durch etwas anderes hier'); ok('und auch nichts ersetzt', await text() === vor, await text());
    await los({ mac: { liest: false } }); await sprich('Nur ein Satz Punkt', 'Lösch das'); ok('liest das Programm nicht mit, bleibt alles stehen', await text() === 'Nur ein Satz.', await text()); const t = (await sprich('Diktat beenden'), await pause(300), await er()); ok('und das Ende sagt es offen', /getippt\. Nachlesen konnte ich es dort nicht/.test(t), t);
    await los(); await sprich('Lösch das'); ok('nichts da: bleibt ruhig', await text() === '' && await laeuft())
  },
  async warten() {
    await los(); await sprich('Eins Punkt'); await setz({ programm: 'Plauderei' }); await werte(() => __ion.sieh('gehoert')('zwei Punkt')); await pause(900); ok('anderes Programm vorn: nichts landet dort', await text() === 'Eins.' && /Ich warte, bis Notizblatt/.test(await leiste()), [await text(), await leiste()]); await setz({ programm: 'Notizblatt' }); await leer(); ok('wieder vorn: es kommt nach', await text() === 'Eins. Zwei.', await text());
    await setz({ pausiert: 2 }); await sprich('drei Punkt'); ok('greift der Nutzer ein, wartet es und schreibt dann', await text() === 'Eins. Zwei. Drei.', await text()); await setz({ halbNach: 6 }); await sprich('vier und fünf Punkt'); ok('mitten im Wort unterbrochen: nichts doppelt, nichts fehlt', await text() === 'Eins. Zwei. Drei. Vier und fünf.', await text());
    await setz({ feld: false }); await werte(() => __ion.sieh('gehoert')('sechs Punkt')); await pause(500); ok('kein Textfeld aktiv: sagt es', /Textfeld/.test(await leiste()), await leiste()); await setz({ feld: true }); await leer(); ok('Feld wieder da: weiter', /Sechs\.$/.test(await text()), await text());
    await setz({ programm: 'Plauderei' }); await werte(() => { __ion.sieh('gehoert')('sieben Punkt'); __ion.sieh('gehoert')('Diktat beenden') }); await warte(() => !__ion.sieh('DIKTIER').laeuft, null, 9000); await pause(200); let t = await er(); ok('Ende, während etwas wartet: der Rest geht nicht verloren', /Ein Stück fehlt noch/.test(t) && !/Sieben/.test(await text()), t); await p.locator('text=Rest kopieren').first().click(); await pause(100); ok('und lässt sich kopieren', /sieben\./i.test(await werte(() => self.kopiert || '')), await werte(() => self.kopiert))
  },
  async sperren() {
    let t = await los({ mac: { geheim: true } }); ok('Kennwortfeld: beginnt gar nicht', /Kennwortfeld/.test(t) && !await laeuft(), t); t = await los({ mac: { gesperrt: 'An den Schlüsselbund gehe ich nicht.' } }); ok('gesperrtes Programm: sagt, warum', /Schlüsselbund/.test(t) && !await laeuft(), t); t = await los({ mac: { feld: false } }); ok('kein Feld: sagt, was zu tun ist', /kein Textfeld aktiv/.test(t) && !await laeuft(), t); await neu({ recht: { bedienung: false } }); t = await sag('Diktat starten'); ok('ohne Erlaubnis: nennt sie', /erlaub/i.test(t) && !await laeuft(), t); ok('und tippt nichts', !(await werte(() => appRufe('steuern.tu'))).length);
    await los(); await sprich('Meine Kontonummer ist DE89 3704 0044 0532 0130 00'); ok('Kontonummer wird nicht getippt', await text() === '' && /tippe ich nicht/.test(await leiste()), [await text(), await leiste()]); ok('im Protokoll ohne die Nummer', (await werte(() => __ion.protokollListe(9).map(z => z.text))).every(z => !/3704/.test(z))); await setz({ geheim: true }); await werte(() => __ion.sieh('gehoert')('geheim')); await pause(400); ok('wechselt das Feld zum Kennwort, wartet es', await text() === '' && /Kennwortfeld/.test(await leiste()), await leiste());
    await los({ mac: { einzeilig: true } }); await sprich('Hallo Punkt neue Zeile wie geht es Fragezeichen'); ok('einzeiliges Feld: kein Umbruch, sagt es', await text() === 'Hallo. Wie geht es?', [await text(), await leiste()])
  },
  async ende() {
    for (const s of ['Diktat beenden', 'Diktat stopp', 'Beende das Diktat', 'Fertig diktiert', 'So, Diktat Ende', 'Hör auf mitzuschreiben', 'Stopp']) { await los(); await sprich('Text Punkt', s); await warte(() => !__ion.sieh('DIKTIER').laeuft); ok(`endet auf „${s}“`, !await laeuft() && await text() === 'Text.', await text()) }
    await los(); await sprich('Viele Grüße Komma Diktat beenden'); await warte(() => !__ion.sieh('DIKTIER').laeuft); ok('Ende am Satzende: der Satz steht noch da', await text() === 'Viele Grüße,' && !await laeuft(), await text());
    await los(); await sprich('Text Punkt'); await werte(() => ereignis('steuern.halt', { grund: 'esc' })); ok('Escape beendet', await warte(() => !__ion.sieh('DIKTIER').laeuft)); await los(); await sprich('Text Punkt'); await werte(() => document.querySelector('#kstopp').click()); ok('Stopp in der Leiste beendet', await warte(() => !__ion.sieh('DIKTIER').laeuft));
    for (const s of ['Ich diktiere', 'Lass mich hier diktieren', 'Schreib mit, was ich diktiere', 'Tipp alles, was ich sage', 'Diktat', 'Starte ein Diktat', 'Leo, ich möchte hier was diktieren', 'Tipp mit']) { await neu(); let t = await sag(s); if (/\?$/.test(t)) t = await sag('Ja'); ok(`beginnt auf „${s}“`, await laeuft(), t) }
    await neu(); await sag('Mitschrift starten'); ok('Mitschrift bleibt Mitschrift', !await laeuft()); await neu(); await sag('Tipp da rein: Diktat starten'); ok('einmaliges Eintippen bleibt', !await laeuft() && await text() === 'Diktat starten', await text())
  },
  async browser() { await neu({ browser: true }); const t = await sag('Tipp alles, was ich sage'); ok('im Browser: sagt, dass es die App braucht', !await laeuft() && /App/.test(t), t); const u = await sag('Diktat starten'); ok('„Diktat“ bleibt dort die Mitschrift', !await laeuft() && !/Feld/.test(u), u) }
};
(async () => {
  b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const t of teile.length ? teile : Object.keys(T)) try { await T[t]() } catch (e) { ok(`${t} abgebrochen`, false, e.stack) }
  await b.close(); console.log(`${gut} in Ordnung, ${schlecht} nicht`); process.exit(schlecht ? 1 : 0)
})();
