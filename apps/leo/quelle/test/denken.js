/* Denkweise: was ans Modell geht und was eine feste Regel sofort erledigt, mehrere Bitten in einem Satz, Folgefragen, Regeln für eine Antwort, zweiter Weg nach einem Werkzeugfehler, Tempo.
   NODE_PATH=$(npm root -g) node test/denken.js [Teil …]
   Teile: rat bitten folge wahl mitregel werkzeug wissen wetter tempo */
process.env.TZ = 'Europe/Berlin';
const { chromium } = require('playwright'), attrappe = require('./attrappe.js'), teile = process.argv.slice(2);
let b, c, p, gut = 0, schlecht = 0; const ok = (n, x, m = '') => { x ? gut++ : schlecht++; console.log((x ? 'ok ' : 'XX ') + n); if (!x && m) console.log('      ' + String(m).slice(0, 700)) }, pause = ms => p.waitForTimeout(ms), an = (f, a) => p.evaluate(f, a);
async function warte(f, a, ms = 7000) { for (const t = Date.now(); Date.now() - t < ms; await pause(50)) if (await an(f, a)) return true; return false }
async function neu(opt = {}) {
  await c?.close(); c = await b.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', viewport: { width: 1280, height: 800 } }); p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', e => ok('Seitenfehler', false, e.stack.split('\n').slice(0, 4).join(' | ')));
  const seite = 'https://ion.test/'; await c.route(/^https?:/, x => x.request().url() === seite ? x.fulfill({ path: __dirname + '/seite.html', contentType: 'text/html; charset=utf-8' }) : x.abort()); await p.addInitScript(attrappe, opt); await p.goto(seite); await pause(900)
}
const sag = async (t, ms = 9000) => { await an(t => { self.__fertig = false; self.__n = anfragen.length; __ion.sieh('getippt=true'); Promise.resolve(__ion.frage(t)).then(() => self.__fertig = true) }, t); await warte(() => self.__fertig, 0, ms); await pause(60); return an(() => document.querySelector('.er')?.textContent || '') };
/* die letzte Anfrage ans Modell: was der Nutzer sagt, samt Zusatzregel, und wie viele Aufrufe es waren */
const letzte = () => an(() => { const A = anfragen.slice(self.__n), a = A.filter(a => Array.isArray(a.i) ? /^Du bist L\.E\.O\./.test(a.i[0]?.content) : /^Du bist L\.E\.O\./.test(String(a.i))).at(-1); return { n: A.length, t: a ? Array.isArray(a.i) ? a.i.at(-1).content : String(a.i) : null, kopf: a && Array.isArray(a.i) ? a.i[0].content : '', stufe: a?.stufe, suche: !!a?.suche } });
/* Was sagt die feste Regel zu diesem Satz? null: er geht ans Modell. Davor stand ein Ratschlag ohne Frage am Ende. */
const regel = (s, davor = 'Lavendel hält sie fern, gegen die Brut helfen Schlupfwespen.') => an(([s, d]) => __ion.sieh(`(async(s,d)=>{dialog=null;spaeter=null;thema=null;zuletzt=null;offenerRest='';satzJetzt=s;zuege.length=0;if(d)zuege.push({role:'user',content:'Was hilft gegen Motten im Schrank?'},{role:'assistant',content:d});letzteAntwort=d||'';let r=bord(versprecher(s));if(r?.then)r=await r;return{r:r==null?null:typeof r==='object'?r.text??'':String(r),offen:offenerRest,art:befehlDazu?.art||''}})`)(s, d), [s, davor]);
const T = {
  /* Wer erzählt und dann fragt, will einen Rat und keinen Eintrag */
  async rat() {
    await neu({ echt: 1 }); const vorher = await an(() => [__ion.sieh('aufgaben').items.length, __ion.sieh('fristen').items.length].join());
    for (const s of ['Ich muss noch meine Steuererklärung machen, wie fange ich am besten an?', 'Ich muss bis Freitag eine Präsentation halten und habe noch nichts.', 'Ich muss morgen früh raus und kann nicht einschlafen.', 'Ich muss ständig an früher denken.', 'Ich muss mal mit dir reden.', 'Ich habe am Freitag ein Vorstellungsgespräch, was soll ich anziehen?', 'ich habe am freitag ein vorstellungsgespräch was soll ich anziehen', 'Ich habe morgen drei Termine, den Einkauf und den Sport, wie mache ich das am besten?', 'Ich treffe morgen um 15 Uhr einen Kunden, wie bereite ich mich vor?', 'Am Samstag habe ich Gäste um 19 Uhr, was koche ich?']) { const r = await regel(s); ok('Rat statt Eintrag: ' + s, r.r === null, JSON.stringify(r)) }
    ok('dabei ist nichts eingetragen worden', vorher === await an(() => [__ion.sieh('aufgaben').items.length, __ion.sieh('fristen').items.length].join()));
    for (const [s, x] of [['Ich muss noch die Steuer machen', /notieren|erinnern/], ['Ich muss morgen um sechs raus', /Wecker|sechs|6 Uhr/], ['Ich habe am Freitag um 10 Uhr Zahnarzt', /Freitag/]]) { const r = await regel(s); ok('weiter sofort: ' + s, x.test(r.r || ''), JSON.stringify(r)) }
    for (const s of ['Kannst du für mich einkaufen?', 'Kauf mir ein Zugticket nach Köln', 'Buch mir einen Tisch für morgen Abend', 'Worüber haben wir gerade geredet?', 'Was habe ich gerade gefragt?', 'Teile 84 Euro auf drei Leute auf, einer zahlt doppelt', 'Zeig mir was Schönes.', 'Kennst du noch was Ähnliches?']) { const r = await regel(s); ok('keine stumpfe Antwort: ' + s, r.r === null, JSON.stringify(r)) }
    for (const [s, x] of [['Kauf Milch', /Milch/], ['Kauf mir noch Butter', /^Butter/], ['Teile 84 Euro auf drei Leute auf', /28/], ['Hilf mir', /Worum geht es/]]) { const r = await regel(s); ok('weiter sofort: ' + s, x.test(r.r || ''), JSON.stringify(r)) }
    ok('Vorstellen in richtigem Deutsch', await an(() => { const k = __ion.sieh('FUEHRUNG').ART.portraet.kopf; for (let i = 0; i < 12; i++) if (/sieh Ihnen|sieh Sie/.test(k())) return false; return true }))
  },
  /* mehrere Bitten: jede für sich, nichts landet in der falschen */
  async bitten() {
    await neu({ echt: 1 }); const t = s => an(s => __ion.sieh('teilBitten')(s), s);
    for (const [s, soll] of [
      ['Erinnere mich morgen um acht an den Müll und sag mir, wie das Wetter wird', 2], ['Schreib Lena eine Mail, dass ich später komme, und trag mir Freitag um 18 Uhr Klettern ein', 2], ['Mach das Licht im Wohnzimmer aus, spiel was Ruhiges und weck mich um sieben', 3],
      ['Stell den Wecker auf sechs und sag mir, was morgen ansteht', 2], ['Trag morgen um 14 Uhr Friseur ein, erinnere mich eine Stunde vorher und setz Shampoo auf die Liste', 3],
      /* hier gehört das Zweite zum Ersten */['Schreib Lena, dass ich komme und sag ihr, sie soll Brot mitbringen', 1], ['Setz Brot und Milch auf die Einkaufsliste', 1], ['Erinnere mich an Zahnarzt und Friseur', 1], ['Trag dich bitte ein', 1]]) { const r = await t(s); ok(`${soll} ${soll > 1 ? 'Bitten' : 'Bitte'}: ${s}`, r.length === soll, JSON.stringify(r)) }
    let r = await regel('Stell den Wecker auf sechs und sag mir, was morgen ansteht'); ok('der Wecker sofort, das andere danach', /6 Uhr/.test(r.r || '') && /was morgen ansteht/.test(r.offen), JSON.stringify(r));
    r = await regel('Notiere, dass der Schlüssel bei Lena liegt, und sag mir, wann ich morgen los muss'); ok('Notiz ohne den zweiten Wunsch', /wann ich morgen/.test(r.offen) && !await an(() => JSON.stringify([__ion.gedaechtnis?.items, __ion.sieh('gedaechtnis').items]).includes('los muss')), JSON.stringify(r));
    r = await regel('Öffne Excel und trag die Zahlen von gestern ein'); ok('Auftrag statt Dateiname', !/keine Datei/.test(r.r || ''), JSON.stringify(r));
    ok('„die Zahlen von gestern“ ist kein altes Gespräch', await an(() => !__ion.sieh('MERKEN').braucht('Öffne Excel und trag die Zahlen von gestern ein') && __ion.sieh('MERKEN').braucht('Was haben wir gestern besprochen?')));
    for (const s of ['Ich muss morgen zum Zahnarzt, erinnere mich bitte um acht', 'Ich muss morgen zum Zahnarzt, erinnere mich bitte um acht daran']) { r = await regel(s); ok('Woran und wann bleiben zusammen: ' + s, r.r === null, JSON.stringify(r)) }
    r = await an(() => teilBitten('Ruf Papa an und sag ihm, dass ich später komme, und erinnere mich um acht an die Wäsche')); ok('der Anruf endet vor der Erinnerung', r.length === 3 && /^erinnere mich um acht/.test(r[2]), JSON.stringify(r));
    r = await regel('Öffne den Kalender und trag Donnerstag um 17 Uhr Schwimmen ein'); ok('ein Termin mit Tag geht sofort', /Schwimmen.* steht für Donnerstag/.test(r.r || ''), JSON.stringify(r));
    r = await regel('Schreib Milch und Brot auf die Einkaufsliste und erinnere mich um 17 Uhr daran'); ok('„daran“ löst das Modell auf, die Liste steht schon', /Einkaufsliste/.test(r.r || '') && /17 Uhr daran/.test(r.offen), JSON.stringify(r));
    r = await regel('Schreib Lena eine Mail, dass ich später komme, und trag mir Freitag um 18 Uhr Klettern ein'); ok('erst Erledigtes, die Frage zuletzt', /^„Klettern“ steht für Freitag um 18 Uhr\. .*komme später/.test(r.r || ''), JSON.stringify(r));
    await an(() => __ion.sieh('(dialog=null)')); await an(() => self.antwort = 'Morgen stehen Zahnarzt und Friseur an.'); const a = await sag('Stell den Wecker auf sieben und sag mir, was morgen ansteht'), l = await letzte(); ok('beides steht in einer Antwort', /7 Uhr/.test(a) && /Zahnarzt/.test(a), a); ok('das Modell weiß, was schon erledigt ist', /Schon erledigt und gesagt/.test(l.t || '') && /Offen ist nur noch: sag mir/.test(l.t || '') && l.n === 1, JSON.stringify(l).slice(0, 400))
  },
  /* kurze Sätze meinen das Letzte */
  async folge() {
    await neu({ echt: 1 }); const vor = await an(() => String(__ion.E.laenge)), lang = 'Lavendel hält Motten fern, gegen die Brut helfen Schlupfwespen, und Wolle gehört einmal im Jahr gewaschen.';
    for (const s of ['Kürzer', 'Kürzer bitte', 'Ausführlicher', 'Mach das kürzer', 'Einfacher bitte', 'Geht das genauer?']) { const r = await regel(s, lang); ok('die letzte Antwort neu: ' + s, r.r === null && r.art === 'fassung', JSON.stringify(r)) }
    ok('die Länge bleibt, wie sie war', vor === await an(() => String(__ion.E.laenge)));
    for (const [s, w] of [['Antworte kürzer', 'kurz'], ['Antworte ab jetzt ausführlicher', 'lang'], ['Fass dich kurz', 'kurz']]) { await an(() => __ion.E.laenge = 'mittel'); const r = await regel(s, lang), e = await an(() => __ion.E.laenge); ok('auf Dauer nur mit Ansage: ' + s, r.r !== null && e === w, e + JSON.stringify(r)) } await an(v => { if (v === 'undefined') delete __ion.E.laenge; else __ion.E.laenge = v }, vor);
    for (const s of ['Mach das', 'Ja mach', 'Mach mal', 'Ja bitte']) { const r = await regel(s, 'Wenn Sie möchten, trage ich das Waschen für Samstag ein.'); ok('Angebot angenommen: ' + s, r.r === null, JSON.stringify(r)) }
    for (const s of ['Ja', 'Okay', 'Danke']) { const r = await regel(s); ok('bloße Zustimmung kostet keinen Aufruf: ' + s, r.r !== null, JSON.stringify(r)) }
    await an(() => self.antwort = 'Lavendel hält Motten fern, und gegen die Brut helfen Schlupfwespen aus dem Gartenhandel. Wollsachen waschen Sie vorher.'); await sag('Was hilft gegen Motten im Kleiderschrank?'); await an(() => self.antwort = 'Lavendel und Schlupfwespen.'); await sag('Kürzer'); const l = await letzte(); ok('die Regel reist mit, der Satz bleibt', /Deine Antwort war[\s\S]*Schlupfwespen[\s\S]*Er möchte sie jetzt kürzer/.test(l.t || '') && l.n === 1, JSON.stringify(l).slice(0, 300))
  },
  async wahl() {
    await neu({ echt: 1 }); for (const s of ['Butter oder Margarine?', 'Hund oder Katze?', 'Bus oder Bahn?']) { const r = await regel(s); ok('begründet statt ausgelost: ' + s, r.r === null, JSON.stringify(r)) }
    for (const s of ['Entscheide zwischen Pizza und Pasta', 'Wirf eine Münze']) { const r = await regel(s); ok('ausdrücklich gelost: ' + s, !!r.r, JSON.stringify(r)) }
    await neu({ echt: 1, ohneClaude: 1 }); await an(() => __ion.sieh('(sample=null)')); ok('ohne Modell entscheidet weiter das Los', /Bus|Bahn/.test((await regel('Bus oder Bahn?')).r || ''))
  },
  /* Was nur für mehrere Wünsche, Entscheidungen und Vorhaben gilt, geht auch nur dort mit */
  async mitregel() {
    await neu({ echt: 1, stufen: 1 }); const art = t => an(t => __ion.sieh('WUNSCH').dazu(t)?.art || '', t);
    for (const [s, x] of [['Such mir die Rechnung von der Werkstatt raus und schick sie meinem Steuerberater', 'mehrere'], ['Öffne Excel und trag die Zahlen von gestern ein', 'mehrere'], ['Wie spät ist es in Tokio? Und wie ist dort das Wetter?', 'mehrere'],
      ['Soll ich heute joggen gehen?', 'wahl'], ['Butter oder Margarine?', 'wahl'], ['Welche Farbe würdest du nehmen?', 'wahl'], ['Was soll ich meiner Schwester schenken?', 'wahl'],
      ['Ich muss bis Freitag eine Präsentation halten und habe noch nichts', 'vorhaben'], ['Wie bereite ich mich auf die Klausur vor?', 'vorhaben'], ['Was mache ich heute zuerst?', 'vorhaben'],
      ['Warum ist der Himmel blau?', ''], ['Wie hoch ist der Eiffelturm?', ''], ['Mir ist schlecht', ''], ['Erzähl mir etwas über Wale', ''], ['Was ist der Unterschied zwischen Affe und Mensch?', ''], ['Und morgen?', '']]) { const a = await art(s); ok(`${x || 'ohne Zusatz'}: ${s}`, a === x, a) }
    await an(() => self.antwort = 'Ja, am besten vor dem Regen.'); await sag('Soll ich heute joggen gehen?'); let l = await letzte(); ok('Entscheidung: ein Aufruf, gewöhnliche Stufe', l.n === 1 && !l.stufe && /was du empfiehlst/.test(l.t || ''), JSON.stringify(l).slice(0, 300));
    await an(() => self.antwort = 'Etwa zehn Minuten.'); await sag('Wie lange kocht ein hartes Ei?'); l = await letzte(); ok('einfache Frage: ein Aufruf ohne Zusatz', l.n === 1 && !/Für diese eine Antwort/.test(l.t || '') && !l.suche, JSON.stringify(l).slice(0, 300));
    for (const s of ['Kürzer', 'Kürzer bitte', 'Ausführlicher', 'Butter oder Margarine?', 'Zeig mir was Schönes.', 'Kennst du noch was Ähnliches?']) ok('kein Hologramm aus einer bloßen Nachfrage: ' + s, await an(s => !__ion.sieh('sacheVon')(s)?.bauen, s)); ok('eine Sache bleibt eine Sache', await an(() => __ion.sieh('sacheVon')('Zeig mir einen Wal')?.bauen === 'wal'));
    ok('viel auf dem Spiel geht vor', await an(() => __ion.sieh('WAGNIS').test('Soll ich meinen Job kündigen?')))
  },
  /* ein Werkzeug scheitert: einmal anders, dann ehrlich; nach außen nie von selbst zweimal */
  async werkzeug() {
    await neu({ echt: 1 }); const r = await an(() => __ion.sieh(`(async()=>{const L={nr,offen:0,getan:[],danach:[]},kaputt=(name,wie)=>hand({name,execute:async()=>{throw wie||Error('Die Datei war nicht zu finden')}},L),wie=async(w,i={})=>{try{await w.execute(i,{});return'lief'}catch(e){return e.message}};const d=kaputt('dateien'),m=kaputt('email_schreiben'),x=kaputt('befehl_ausfuehren'),ab=Object.assign(Error('weg'),{name:'AbortError'});
      return{eins:await wie(d),zwei:await wie(d),mail:await wie(m),ruf:await wie(x,{befehl:'ruf Papa an'}),ab:await wie(kaputt('dateien',ab)),offen:L.offen}})`)());
    ok('beim ersten Mal: Grund und zweiter Weg', /^Die Datei war nicht zu finden\. Versuch es einmal anders/.test(r.eins), r.eins); ok('beim zweiten Mal: aufhören und sagen', /Hör damit auf/.test(r.zwei), r.zwei); ok('Mail: nicht von selbst wiederholen', /Nicht von selbst wiederholen/.test(r.mail), r.mail); ok('Anruf als Befehl: ebenso', /Nicht von selbst wiederholen/.test(r.ruf), r.ruf); ok('ein Abbruch bleibt ein Abbruch', r.ab === 'weg', r.ab); ok('nichts bleibt hängen', r.offen === 0);
    for (const s of ['Such mir die Rechnung von der Werkstatt raus und schick sie meinem Steuerberater.', 'Speicher die Adresse vom Restaurant an der Ecke']) { await an(() => self.antwort = 'Mache ich.'); await sag(s); const l = await letzte(); ok('mit Werkzeugen statt bloßer Suche: ' + s, !l.suche, JSON.stringify(l).slice(0, 300)) }
  },
  /* Vergleiche ordnen ihr Ergebnis nach Bekanntem ein, ohne es in die Suche zu tragen */
  async wissen() {
    await neu({ echt: 1 }); await an(() => { const g = __ion.sieh('gedaechtnis'); g.items.push({ id: 'a', text: 'Ich mag leise Geräte.', ich: 'mag', zeit: Date.now() }, { id: 'b', text: 'Ich habe Asthma.', ich: 'gesundheit', zeit: Date.now() }, { id: 'c', text: 'Vielleicht mag er Blau.', ich: 'mag', sicher: false, zeit: Date.now() }) });
    let t = await an(() => __ion.sieh('bestenRegel')()); ok('Vorliebe zum Einordnen dabei', /ÜBER DEN NUTZER, nur zum Einordnen[^\n]*leise Geräte/.test(t) && /nie in der Suchanfrage/.test(t), t.slice(-400)); ok('Gesundheit und Vermutetes bleiben draußen', !/Asthma|Blau/.test(t), t.slice(-400)); await an(() => __ion.E.merken = false); t = await an(() => __ion.sieh('bestenRegel')()); ok('Merken aus: nichts davon', !/ÜBER DEN NUTZER/.test(t));
    t = await an(() => __ion.sieh('regeln')()); ok('keine Lücke im Satz über die Modelle', !/, ,|so, \.|undefined/.test(t), t.match(/Herstellerangaben[^.]*\./)?.[0])
  },
  /* „Brauche ich eine Jacke?“ bekommt ein Ja oder Nein, „Habe ich Zeit?“ auch */
  async wetter() {
    await neu({ echt: 1 }); const w = (t, grad, max, regen = 10) => an(([t, grad, max, regen]) => __ion.sieh(`((t,g,m,r)=>wetterAntwort(t,{ort:'Bremen',jetzt:{grad:g,gefuehlt:g,lage:'bewölkt'},tage:[{tag:iso(jetzt()),min:m-5,max:m,lage:'bewölkt',regen:r}]},null))`)(t, grad, max, regen), [t, grad, max, regen]);
    let a = await w('brauche ich eine jacke', 4, 6); ok('kalt: ja', /^Ja, eine warme: 4 Grad, bewölkt\.$/.test(a), a); a = await w('brauche ich heute eine jacke', 24, 27); ok('warm: nein', /^Nein, ohne geht es: 24 Grad/.test(a), a); a = await w('brauche ich eine jacke', 15, 17, 70); ok('mittel und nass: leicht, mit Schirm', /^Eine leichte Jacke genügt: .*Schirm/.test(a), a); a = await w('wie ist das wetter', 4, 6); ok('die gewöhnliche Frage bleibt, wie sie war', !/^(?:Ja|Nein)/.test(a) && /4 Grad/.test(a), a);
    a = (await regel('Habe ich am Freitag Zeit?')).r || ''; ok('Geburtstag belegt den Tag nicht', /^Ja, /.test(a), a); a = (await regel('Habe ich morgen Zeit?')).r || ''; ok('mit Terminen: nicht ganz, und welche', /^Nicht ganz: .*Zahnarzt/.test(a), a)
  },
  async tempo() {
    await neu({ stufen: 1 }); await an(() => { __ion.E.name = 'Alex' }); /* neue Mitteilungen stehen mal da und mal nicht, sie gehören nicht zur Anweisung */const R = (await an(() => __ion.sieh('regeln')())).replace(/\nNEUE MITTEILUNGEN[^\n]*/, ''); console.log(`      Anweisung: ${R.length} Zeichen`); ok('der Auftragstext ist nicht länger geworden', R.length < 8900, R.length);
    for (const [n, x] of [['Folgefragen', /„und morgen\?“ fragt dasselbe/], ['still planen', /planst du still/], ['mehrere Wünsche', /Erledige jeden Wunsch im Satz/], ['falsche Annahmen', /Stimmt eine Annahme nicht/], ['höchstens ein Hinweis', /höchstens ein nützlicher Hinweis/], ['zweiter Weg', /versuch es einmal anders, nach außen nie/]]) ok('Anweisung: ' + n, x.test(R));
    await an(() => self.antwort = 'Etwa zehn Minuten.'); for (const s of ['Wie lange kocht ein hartes Ei?', 'Mir ist langweilig', 'Und für zwei Personen?']) { await sag(s); const l = await letzte(); ok('ein Aufruf: ' + s, l.n === 1, l.n) }
  }
};
(async () => {
  b = await chromium.launch(); for (const t of teile.length ? teile : Object.keys(T)) { console.log('— ' + t); try { await T[t]() } catch (e) { ok(t + ' läuft durch', false, e.stack) } } await b.close(); console.log(`denken: ${gut} richtig, ${schlecht} falsch`); process.exit(schlecht ? 1 : 0)
})();
