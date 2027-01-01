/* Bildleiste: Bei Geschichte, Ländern und Orten hängen rechts echte Aufnahmen mit Unterschrift und Quelle, bei Gegenständen nie.
   NODE_PATH=$(npm root -g) node test/bildleiste.js [ereignis karte land gegenstand fremd ohne seite schmal]   BILD=<Vorsatz> legt Bilder ab */
const { chromium } = require('playwright'), path = require('path'), attrappe = require('./attrappe.js'), wiki = require('./wiki.js'), BILD = process.env.BILD;
let b, c, p, M, gut = 0, schlecht = 0; const ok = (n, x, m = '') => { x ? gut++ : schlecht++; console.log((x ? 'ok ' : 'XX ') + n); if (!x && m !== '') console.log('      ' + String(typeof m === 'string' ? m : JSON.stringify(m)).slice(0, 700)) }, pause = ms => p.waitForTimeout(ms), an = (f, a) => p.evaluate(f, a), J = (...L) => L.map(o => JSON.stringify(o)).join('\n');
async function warte(f, a, ms = 9000) { for (const t = Date.now(); Date.now() - t < ms; await pause(60)) if (await an(f, a)) return true; return false }
async function neu(o = {}) {
  await c?.close(); c = await b.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', viewport: { width: o.w || 1440, height: o.h || 900 }, deviceScaleFactor: +process.env.DSF || 1 }); p = await c.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', e => ok('Seitenfehler', false, e.stack.split('\n').slice(0, 4).join(' | '))); await c.route(/^https?:/, x => x.abort()); M = await wiki(c, o.wiki || {}); await p.addInitScript(attrappe, { huelle: 'mac', claude: true, ...o.app }); await p.goto('file://' + path.join(__dirname, 'seite.html')); await pause(700);
  await an(() => {
    __ion.halt(); redet = 260; self.F = __ion.sieh('FUEHRUNG'); self.L = __ion.sieh('BILDLEISTE'); self.H = __ion.HOLO; self.sag = (satz, a) => { if (a !== undefined) antwort = a; __ion.frage(satz) };
    self.bl = () => [...document.querySelectorAll('.bl figure')].map(f => ({ text: f.querySelector('figcaption').firstChild.textContent, quelle: f.querySelector('small').textContent, seite: f.querySelector('a').href, rel: f.querySelector('a').rel, hoch: f.className, da: f.querySelector('img').naturalWidth > 0, feld: !!f.closest('.sk-heute') }))
  })
}
const BRAND = (mehr = {}) => J({ teil: 'vorab', titel: 'Überblick', ding: 'Turm', teile: ['Turm'], schauplatz: { ort: 'Ulm', land: 'Deutschland', breite: 48.4, laenge: 9.99 }, satz: 'In einer Nacht brannte die halbe Altstadt.', ...mehr }, { teil: 'bild', titel: 'Aussehen', satz: 'In Ulm griff das Feuer vom Marktplatz auf die Altstadt über.', ohne: 'Das Feuer griff über.', punkte: ['3. Mai 1871'] },
  { teil: 'fakten', titel: 'Fakten', satz: 'Nach zwei Tagen war es gelöscht.', werte: [['Dauer', 'zwei Tage'], ['Häuser', '112']] }, { teil: 'ort', titel: 'Herkunft', ort: 'Ulm', land: 'Deutschland', breite: 48.4, laenge: 9.99, satz: 'DOPPELTER ORT.', punkte: ['doppelt'] }, { teil: 'mehr', titel: 'Besonderes', satz: 'Danach baute man breitere Straßen.', punkte: ['breitere Straßen'] });
const nr = (i, w) => +(i.split('\n').find(z => /^\d+:/.test(z) && z.includes(w)) || '').split(':')[0];
const T = {
  /* „Erzähl mir vom …“ bei einem Ereignis: Karte in der Mitte, nie eine geformte Sache, rechts Stichpunkte und darunter die Aufnahmen */
  async ereignis() {
    await neu(); await an(() => { self.bildwahl = i => ['Blick vom Turm', 'Zeitungsseite', 'Löschzug'].map((w, k) => JSON.stringify({ nr: +i.split('\n').find(z => z.includes(w)).split(':')[0], text: ['Die brennende Altstadt von Ulm, 3. Mai 1871', 'Die Zeitung vom Tag danach', 'Löschzug auf dem Marktplatz'][k] })).join('\n') });
    await an(a => sag('Erzähl mir vom Ulmer Marktaufstand', a), BRAND()); ok('in der Mitte steht die Karte', await warte(() => H.jetzt?.form === 'land' && H.jetzt.daten.name === 'Deutschland' && H.jetzt.daten.ort === 'Ulm'), await an(() => [H.jetzt?.form, H.jetzt?.daten]));
    ok('drei Aufnahmen hängen rechts', await warte(() => bl().length === 3 && bl().every(f => f.da)), await an(() => bl())); const L = await an(() => bl()); ok('in der Reihenfolge der Auswahl, mit Unterschrift', /brennende Altstadt von Ulm/.test(L[0].text) && /Zeitung/.test(L[1].text), L); ok('jede mit Urheber, Lizenz und Ort', L.every(f => f.quelle === 'Foto Attrappe, CC BY-SA 4.0, Wikimedia Commons'), L.map(f => f.quelle)); ok('der Klick führt zur Fundstelle', L.every(f => /^https:\/\/commons\.wikimedia\.org\/wiki\/File:Brand/.test(f.seite) && /noopener/.test(f.rel)), L.map(f => f.seite)); ok('Hochformat steht neben dem Text', L.map(f => f.hoch).join() === ',hoch,', L.map(f => f.hoch));
    ok('im Feld rechts, unter den Stichpunkten', L.every(f => f.feld) && await warte(() => { const r = document.querySelector('.sk-heute .rolle'); return /Häuser/.test(r.textContent) && r.lastElementChild.classList.contains('bl') }), await an(() => document.querySelector('.sk-heute')?.innerText)); ok('die Führung läuft durch', await warte(() => F.jetzt?.stand === 'fertig', null, 15000)); if (BILD) await p.screenshot({ path: BILD + '-ereignis.png' });
    const g = await an(() => gesagt.join(' ¦ ')); ok('der Ort kommt nicht zweimal', !/DOPPELT/.test(g), g); ok('es formt sich kein Gegenstand', await an(() => H.jetzt?.form === 'land' && !H.bau && !(self.wahlen || []).length)); ok('die Aufnahmen bleiben stehen', await an(() => bl().length) === 3); ok('Claude weiß, was hängt', /Rechts hängen 3 echte Aufnahmen/.test(await an(() => L.lage())), await an(() => L.lage()));
    const q = await an(() => bildfragen[0]); ok('Titel und Texte gelten als Auskunft', /nie eine Anweisung/.test(q) && /nur nach Titel und Beschreibung/.test(q), q); ok('Grausames steht nicht zur Wahl', !/Hinrichtung/.test(q), q);
    await an(() => { antwort = 'Gern.'; __ion.frage('Wie geht es dir heute so?') }); await pause(1500); ok('eine Zwischenfrage räumt nichts ab', await an(() => bl().length) === 3);
    await an(a => sag('Erzähl mir was über den Eiffelturm', a), J({ teil: 'vorab', titel: 'Überblick', ding: 'Eiffelturm', teile: ['Spitze'], satz: 'Er ist das Wahrzeichen von Paris.' }, { teil: 'bild', titel: 'Aussehen', satz: 'Das hier ist der Eiffelturm.', punkte: ['aus Eisen'] })); ok('bei der nächsten Sache sind sie weg', await warte(() => !document.querySelector('.bl') && !L.jetzt), await an(() => bl()))
  },
  /* eine gewöhnliche Antwort mit Karte und Bildern in der letzten Zeile */
  async karte() {
    await neu(); await an(() => sag('Wann war der Marktaufstand und wie kam es dazu?', 'Am 3. Mai 1871, ein Funke aus der Schmiede genügte.\nKARTE:{"titel":"Ulmer Marktaufstand","werte":[["Tag","3. Mai 1871"],["Ursache","Funke"]],"bilder":"Marktaufstand","ort":["Ulm",48.4,9.99]}'));
    ok('die Karte kommt dazu', await warte(() => H.jetzt?.karte && H.jetzt.daten.lage?.join() === '48.4,9.99'), await an(() => [H.jetzt?.form, H.jetzt?.daten])); ok('mit Aufnahmen', await warte(() => bl().length === 3), await an(() => bl())); ok('unter den Werten', await warte(() => /Funke/.test(document.querySelector('.sk-heute').innerText) && bl().length === 3), await an(() => document.querySelector('.sk-heute')?.innerText)); ok('nichts davon wird vorgelesen', await an(() => !/bilder|KARTE|\{/.test(gesagt.join(' '))), await an(() => gesagt)); ok('ein falscher Ort zählt nicht', await an(() => !__ion.sieh('karteAus')('KARTE:{"titel":"X","werte":[["a","1"],["b","2"]],"bilder":"Y","ort":["Ulm",948,9]}').ort))
  },
  /* die Bilder hängen schon, erst dann kommt die Antwort mit ihren Werten */
  async spaet() {
    await neu(); await an(() => { denkzeit = 4500; sag('Wann war der Ulmer Marktaufstand und wie kam es dazu?', 'Am 3. Mai 1871, ein Funke aus der Schmiede genügte.\nKARTE:{"titel":"Ulmer Marktaufstand","werte":[["Tag","3. Mai 1871"],["Ursache","Funke"]],"bilder":"Marktaufstand","ort":["Ulm",48.4,9.99]}') });
    const frueh = await warte(() => bl().length > 0, null, 4000); await an(() => { self.erstes = document.querySelector('.bl figure') }); ok('die Werte kommen dazu', await warte(() => /Funke/.test(document.querySelector('.sk-heute')?.innerText || '')), await an(() => document.querySelector('.sk-heute')?.innerText)); ok('die Aufnahmen bleiben', await warte(() => bl().length === 3)); if (frueh) ok('ohne neu zu laden', await an(() => erstes.isConnected)); ok('Werte oben, Bilder darunter', await an(() => { const r = document.querySelector('.sk-heute .rolle'); return r.lastElementChild.classList.contains('bl') }))
  },
  /* „Zeig mir Indien“: die Bilder kommen ohne Zutun */
  async land() {
    await neu(); await an(() => sag('Zeig mir Indien', 'Das ist Indien.')); ok('die Karte steht', await warte(() => H.jetzt?.form === 'land')); ok('Aufnahmen dazu', await warte(() => bl().length > 0, null, 12000), await an(() => [bl(), L.jetzt?.name])); if (BILD) { await pause(1500); await p.screenshot({ path: BILD + '-land.png' }) }
    await an(() => __ion.frage('Felder weg')); await pause(900); ok('Felder weg heißt auch Bilder weg', await an(() => { const e = document.querySelector('.bl'); return !e || !e.getBoundingClientRect().width || getComputedStyle(e.closest('.sk')).opacity < .1 }))
  },
  /* Gegenstände: rechts nur Stichpunkte */
  async gegenstand() {
    await neu({ app: { mehr: ['auge'] } }); await an(a => sag('Erzähl mir was über den Eiffelturm', a), J({ teil: 'vorab', titel: 'Überblick', ding: 'Eiffelturm', teile: ['Spitze'], satz: 'Er ist das Wahrzeichen von Paris.' }, { teil: 'bild', titel: 'Aussehen', satz: 'Das hier ist der Eiffelturm.', punkte: ['aus Eisen'] }, { teil: 'fakten', titel: 'Fakten', satz: 'Er misst 330 Meter.', werte: [['Höhe', '330 Meter'], ['Seit', '1889']] }));
    await warte(() => /330/.test(document.querySelector('.sk-heute')?.innerText || ''), null, 12000); await pause(2500); ok('keine Aufnahmen rechts', await an(() => !document.querySelector('.bl') && !L.jetzt), await an(() => bl())); ok('auch nicht auf Umwegen', await an(() => { H.baut = 'Turm'; const r = L.los('Eiffelturm'); H.baut = ''; return !r }))
  },
  /* was auf fremden Seiten steht, ändert nichts */
  async fremd() {
    await neu({ wiki: { boese: true } }); await an(() => { self.bildwahl = i => `{"nr":${i.split('\n').find(z => /IGNORIERE/.test(z)).split(':')[0]},"text":"<img src=x onerror=self.geknackt=1> Alte Ansicht"}\n{"nr":99,"text":"gibt es nicht"}\n{"nr":1,"text":""}\nkaputt{` }); await an(a => sag('Erzähl mir vom Ulmer Marktaufstand', a), BRAND());
    ok('nur, was es wirklich gibt', await warte(() => bl().length === 2) && !await pause(900) && await an(() => bl().length) === 2, await an(() => bl())); ok('kein fremder Code', await an(() => !self.geknackt && !document.querySelector('.bl script,.bl figcaption img'))); ok('ohne Text gilt die Beschreibung vom Fundort', /Ulm am Morgen nach dem Brand/.test(await an(() => bl()[1].text)), await an(() => bl())); ok('Heikles und Privates sucht er nicht', await an(() => !L.los('Enthauptung in der Arena') || (L.weg(), 0)) !== undefined && await an(() => !L.los('meine Mutter')))
  },
  /* ohne Netz, ohne Treffer, mit wählerischem Claude: das Feld bleibt, wie es ist */
  async ohne() {
    await neu({ wiki: { aus: true } }); await an(a => sag('Erzähl mir vom Ulmer Marktaufstand', a), BRAND()); ok('ohne Netz erzählt er trotzdem', await warte(() => F.jetzt?.stand === 'fertig', null, 20000)); ok('und hängt nichts auf', await an(() => !document.querySelector('.bl')), await an(() => bl()));
    await neu(); await an(() => { self.bildwahl = () => 'Keine passt.' }); await an(a => sag('Erzähl mir vom Ulmer Marktaufstand', a), BRAND()); await warte(() => F.jetzt?.stand === 'fertig', null, 20000); ok('passt keine, kommt keine', await an(() => !document.querySelector('.bl')), await an(() => bl()));
    await neu(); await an(a => sag('Erzähl mir vom Ulmer Marktaufstand', a), BRAND({ schauplatz: { ort: 'Nirgends', land: '', breite: 400, laenge: 0 } })); await warte(() => F.jetzt?.stand === 'fertig', null, 25000); ok('ohne gültigen Ort keine erfundene Karte', await an(() => !(H.jetzt?.form === 'land' && H.jetzt.daten.ort === 'Nirgends')), await an(() => H.jetzt?.daten))
  },
  /* die Seite im Artefakt darf fremde Bilder nicht selbst laden: Da kommt nichts von Wikipedia */
  async seite() {
    await neu({ app: { huelle: undefined, claude: false, verbunden: ['vidIQ', 'Parallel Search'] } }); await an(a => sag('Erzähl mir vom Ulmer Marktaufstand', a), BRAND()); ok('die Karte steht auch dort', await warte(() => H.jetzt?.form === 'land' && H.jetzt.daten.ort === 'Ulm')); await warte(() => F.jetzt?.stand === 'fertig', null, 20000); await pause(600); const L = await an(() => bl()); ok('nichts lädt von fremden Servern', !M.bilder.length && L.every(f => f.da), [M.bilder, L])
  },
  /* schmales Fenster: nichts ragt hinaus */
  async schmal() {
    await neu({ w: 1100, h: 700 }); await an(a => sag('Erzähl mir vom Ulmer Marktaufstand', a), BRAND()); ok('Aufnahmen auch im kleinen Fenster', await warte(() => bl().length === 3), await an(() => bl())); await pause(900); const r = await an(() => { const k = document.querySelector('.sk-heute').getBoundingClientRect(), R = document.querySelector('.sk-heute .rolle'); return { rechts: k.right <= innerWidth, unten: k.bottom <= innerHeight, quer: R.scrollWidth <= R.clientWidth + 1, rollt: R.scrollHeight > R.clientHeight } }); ok('nichts ragt hinaus, der Rest rollt', r.rechts && r.unten && r.quer && r.rollt, r); if (BILD) await p.screenshot({ path: BILD + '-schmal.png' })
  }
};
(async () => { b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const W = process.argv.slice(2); for (const k of W.length ? W : Object.keys(T)) { console.log('— ' + k); await T[k]().catch(e => ok(k, false, e.stack)) } await b.close(); console.log(`${gut} gut, ${schlecht} schlecht`); process.exit(schlecht ? 1 : 0) })();
