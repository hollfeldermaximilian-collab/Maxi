/* Fließt die Stimme? Der echte Abspielteil (js/12-stimme.js) läuft hier mit gestellter Uhr: kein Browser, kein Ton, kein Warten.
   Rechenzeit und ankommender Text sind vorgegeben, so ist das Ergebnis immer gleich, egal wie beschäftigt der Rechner ist.
   node stimmfluss.js [-v]          prüft
   node stimmfluss.js tafel [Datei] zeigt die Lage für viele Geräte, auf Wunsch mit einer anderen Fassung von 12-stimme.js */
const fs = require('fs'), vm = require('vm'), pfad = require('path'), JS = pfad.join(__dirname, '../js/');
const zwei = fs.readFileSync(JS + '11-zweisprachig.js', 'utf8');

/* Alles, was der Abspielteil von der Seite braucht, mit gestellter Uhr */
function buehne(datei = JS + '12-stimme.js') {
  let zeit = 0, nr = 0; const plan = [], an = (f, ms, oft) => { const id = ++nr; plan.push({ id, t: zeit + Math.max(0, ms || 0), f, oft }); return id }, ab = id => { const i = plan.findIndex(p => p.id === id); if (i >= 0) plan.splice(i, 1) };
  const nichts = () => { }, teil = () => ({ gain: { value: 1, cancelScheduledValues: nichts, setValueAtTime: nichts, linearRampToValueAtTime: nichts, setTargetAtTime: nichts }, connect(z) { return z }, disconnect: nichts });
  const ac = { state: 'running', sampleRate: 48000, baseLatency: 0, outputLatency: 0, get currentTime() { return zeit / 1e3 }, resume: async () => { }, createGain: teil, createAnalyser: () => ({ ...teil(), getFloatTimeDomainData: nichts }), createBuffer: (c, n, hz) => ({ length: n, hz, copyToChannel: nichts }), createBufferSource() { return { ...teil(), start(w) { this.w = w }, stop: nichts } }, destination: {} };
  const c = { console, ac, klemm: (v, a, b) => Math.max(a, Math.min(b, v)), tonAuf: () => ac, performance: { now: () => zeit }, setTimeout: (f, ms) => an(f, ms), setInterval: (f, ms) => an(f, ms, ms), clearTimeout: ab, clearInterval: ab, addEventListener: nichts, navigator: { userActivation: { hasBeenActive: true } }, document: { baseURI: 'https://ion.invalid/', addEventListener: nichts }, requestAnimationFrame: f => an(() => f(zeit), 16),
    IOS: false, MOBIL: false, ANDROID: false, E: { tempo: 1, tiefe: .75, vorlesen: true, lautheit: 1, stimme: 'ion:1' }, B: { z: 'ruhe' }, huelle: null, frei: false, nr: 1, stoss: 0, LESBAR: /[\p{L}\p{N}]/u, lies: (k, v) => v, leg: nichts, beimStart: nichts, kannHuelle: () => false, TONWEG: { frei: true, darf: () => Promise.resolve(true) }, sauber: t => t, setz: nichts, gruss: () => 'Guten Morgen', anrede: () => ', Sir', sagNummer: t => t, reihum: (n, l) => l[0], IONSTIMMEN: ['Leo', 'Leo, tiefer', 'Leo, wärmer'], $: () => null, zeigSysteme: nichts, HAKEN: { nurText: () => false, laut: () => 1 }, BRUECKE: { sonst: ['Einen Moment.'], netz: ['Ich sehe nach.'] } };
  c.self = c.globalThis = c; vm.createContext(c);
  const quelle = fs.readFileSync(datei, 'utf8');
  vm.runInContext(`{${zwei}\n${quelle}\nself.k={kehle,mund,kehlePause,kehleTeile,KEHLRUF,lautschrift,sprechbar,mundHalt,mundWeiter,get rede(){return rede}}}`, c);
  const lauf = async bis => { for (; ;) { for (let i = 0; i < 4; i++) await null; plan.sort((a, b) => a.t - b.t || a.id - b.id); const p = plan[0]; if (!p || p.t > bis || c.fertig?.()) return; plan.shift(); zeit = Math.max(zeit, p.t); if (p.oft) plan.push({ ...p, t: zeit + p.oft }); p.f() } };
  return { c, k: c.k, an, lauf, jetzt: () => zeit };
}

/* g: fest, je (so viel meldet das Gerät), mal (so viel langsamer ist es wirklich) · text · strom: Zeichen je Sekunde (0 = alles sofort), stoss: Zeichen je Lieferung
   Heraus: Sekunden bis zum ersten Ton und jede Stille zwischen zwei Stücken */
async function spiele(g, text, { datei, strom = 0, stoss = 24, haken = 0, welle = 0 } = {}) {
  const b = buehne(datei), { k, c, an } = b; Object.assign(k.kehle, { stand: 'bereit', fest: g.fest, je: g.je, inhalt: { teile: [] } }); for (const t of g.hat || []) k.kehle.hat.add(t);
  const schlange = []; let dran = false, last = 1, zahl = 0; const auftraege = [];
  const rechne = () => { if (dran || !schlange.length) return; dran = true; const d = schlange.shift(), s = Math.max(.45, .12 + d.text.length * .067 / d.tempo), mal = (g.mal || 1) * (welle && ++zahl % 3 === 0 ? welle : 1), soll = g.fest + g.je * (s + .5);
    an(() => { dran = false; last = last * .6 + .4 * Math.min(5, mal); k.KEHLRUF.ton({ id: d.id, ton: { length: Math.round(s * 1e3) }, hz: 1e3, pausen: [], fest: g.fest * last, je: g.je * last }); rechne() }, soll * mal * 1e3) };
  k.kehle.w = { postMessage(d) { if (d.art === 'sprich') { auftraege.push(d.text); schlange.push(d); rechne() } }, terminate() { } };
  const u = { e: {}, setz() { }, alles() { }, bis() { }, fertig() { } }, m = k.mund(1, u); let r = k.rede;
  if (!strom) m.ende(text); else { let i = 0; const weiter = () => { i = Math.min(text.length, i + stoss); if (i < text.length) { m.setz(text.slice(0, i)); an(weiter, stoss / strom * 1e3 + (haken && i < text.length / 2 && i + stoss >= text.length / 2 ? haken : 0)) } else m.ende(text) }; weiter() }
  c.fertig = () => r.fertig; await b.lauf(3e5);
  const st = (r.st || []).filter(s => s.an != null), l = []; for (let i = 1; i < st.length; i++) { const v = st[i - 1], e = v.roh.trim(); l.push({ still: st[i].an - v.an - v.dauer, satz: /[.!?…:]["“”)]*$/.test(e), nach: e.slice(-14), soll: k.kehlePause(v) }) }
  return { erster: st[0]?.an ?? -1, l, st: st.map(s => s.roh.trim()), auftraege, fertig: r.fertig, stockt: r.stockt || 0, ende: st.length ? st.at(-1).an + st.at(-1).dauer : 0, alle: st.length === (r.st || []).length };
}
const TEXTE = [
  'Davon rate ich ab, Sir. Falls Sie darauf bestehen: das schwierigste Thema zuerst, solange Sie noch ansprechbar sind.',
  'Ja. Das geht. Morgen um halb zehn ist noch nichts eingetragen, danach kommt der Zahnarzt. Soll ich den Termin festhalten?',
  'Der Kompressor verdichtet das Kältemittel, dabei wird es heiß. Hinten gibt es die Wärme ab. Dann entspannt es sich: Es wird eiskalt und nimmt innen neue Wärme auf. So bleibt es im Kühlschrank kalt, und an der Rückwand wird es warm.',
  'Indien liegt in Südasien, die Hauptstadt ist Neu-Delhi, und dort leben rund eins Komma vier Milliarden Menschen. Die größte Stadt ist Mumbai. Gesprochen werden vor allem Hindi und Englisch, dazu viele Sprachen in den einzelnen Bundesstaaten.'
];
/* Faktor: Rechenzeit geteilt durch Sprechzeit, bei einem Stück von drei Sekunden */
const geraet = f => ({ fest: .05, je: (3 * f - .05) / 3.5 });
const mitte = l => { const s = [...l].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0 };

async function tafel(datei) {
  console.log('Faktor  Text     erster Ton (Mitte/längster)   Stille zwischen Sätzen (Mitte/längste)   mitten im Satz (längste)   Stücke');
  for (const [name, o] of [['sofort', {}], ['strömt', { strom: 60 }], ['stockt', { strom: 60, haken: 1500 }]]) for (const f of [.25, .5, .8, .9, 1, 1.15, 1.3]) {
    const R = []; for (const t of TEXTE) R.push(await spiele(geraet(f), t, { datei, ...o }));
    const e = R.map(r => r.erster), s = R.flatMap(r => r.l.filter(v => v.satz).map(v => v.still)), m = R.flatMap(r => r.l.filter(v => !v.satz).map(v => v.still));
    console.log(`${f.toFixed(2).padEnd(7)} ${name.padEnd(8)} ${mitte(e).toFixed(2)} / ${Math.max(...e).toFixed(2)} s`.padEnd(47) + `${mitte(s).toFixed(2)} / ${Math.max(0, ...s).toFixed(2)} s`.padEnd(42) + `${Math.max(0, ...m).toFixed(2)} s`.padEnd(27) + R.map(r => r.st.length).join(' '))
  }
}
module.exports = { spiele, buehne, geraet, TEXTE };

async function pruefe() {
  let gut = 0, schlecht = 0; const alles = process.argv.includes('-v'), ok = (n, w, info = '') => { w ? gut++ : schlecht++; if (!w || alles) console.log(`${w ? 'ok' : 'XX'} ${n}${info !== '' ? '\n      ' + String(typeof info === 'object' ? JSON.stringify(info) : info).slice(0, 700) : ''}`) };
  const RUHE = (e, n) => /[.!?]/.test(e) ? .34 + .2 * Math.sqrt(Math.min(1, n / 90)) + (e === '?' ? .05 : 0) : e === ':' ? .3 : .18, LANG = RUHE('?', 90) - .1 + .16 + .02, satz = R => Math.max(0, ...R.flatMap(r => r.l.filter(v => v.satz).map(v => v.still))), im = R => Math.max(0, ...R.flatMap(r => r.l.filter(v => !v.satz).map(v => v.still))), alleTexte = async (g, o) => { const R = []; for (const t of TEXTE) R.push(await spiele(g, t, o)); return R };
  /* Lückenlos auf einem gebremsten Rechner, ob der Text ganz da ist oder noch ankommt. Die Obergrenzen für den ersten Ton sind die Werte der früheren Fassung und ein Zehntel mehr, weil L.E.O. seit dem 31.12. langsamer spricht. */
  for (const [name, o, grenze] of [['Text ist da', {}, { .8: 3.4, .9: 5, 1: 4.3, 1.15: 6.6, 1.3: 9.1 }], ['Text strömt', { strom: 60 }, { .8: 3.3, .9: 4.1, 1: 4.7, 1.15: 7, 1.3: 9.5 }]]) for (const f of [.8, .9, 1, 1.15, 1.3]) {
    const R = await alleTexte(geraet(f), o), e = Math.max(...R.map(r => r.erster)), was = { satz: satz(R).toFixed(2), im: im(R).toFixed(2), erster: R.map(r => r.erster.toFixed(2)).join(' ') };
    ok(`Faktor ${f}, ${name}: keine Lücke, weder im Satz noch dazwischen`, satz(R) <= LANG && im(R) <= .2 && R.every(r => !r.stockt), was); ok(`Faktor ${f}, ${name}: der Beginn wartet nicht länger als früher`, e <= grenze[f] * 1.1, was); ok(`Faktor ${f}, ${name}: alles kommt, in der richtigen Reihenfolge`, R.every((r, i) => r.fertig && r.alle && r.st.join(' ') === TEXTE[i]), R.map(r => r.st))
  }
  /* Flotte Geräte: sofort, und jede Pause genau nach dem Satzzeichen */
  for (const f of [.12, .25]) { const R = await alleTexte(geraet(f), {}); ok(`Faktor ${f}: beginnt, sobald das erste Stück gerechnet ist`, R.every(r => r.erster < f * 7 + .1) && Math.max(...R.map(r => r.erster)) < 1.2, R.map(r => r.erster.toFixed(2))); ok(`Faktor ${f}: jede Pause passt zum Satzzeichen`, R.every(r => r.l.every(v => Math.abs(v.still - v.soll) < .03)), R.map(r => r.l)) }
  /* Mittlere Geräte: Früher begann der erste Teilsatz und hing dann mitten im Satz fast eine Sekunde */
  for (const f of [.35, .5, .65]) { const R = await alleTexte(geraet(f), { strom: 60 }); ok(`Faktor ${f}, Text strömt: kein Loch im Satz`, im(R) <= .2 && satz(R) <= LANG, { im: im(R), satz: satz(R) }) }
  { const t = 'Der Weg zum Bahnhof ist heute länger als sonst, weil die Brücke über den Fluss gesperrt ist und der Bus einen Umweg fährt.', r = await spiele(geraet(.5), t, { strom: 60, haken: 2500 }); ok('stockt der Text mitten im ersten Satz, wartet Leo, statt den halben Satz hinzustellen', im([r]) <= .26 && r.erster > 2.5, { erster: r.erster, l: r.l }) }
  /* Kommt der Text spät, ist das kein Grund, die Stimme zu wechseln */
  for (const f of [.2, .3, .5]) { const R = await alleTexte(geraet(f), { strom: 60, haken: 2500 }); ok(`Faktor ${f}: wartet Leo auf den Text, gilt das nicht als Stocken der Stimme`, R.every(r => !r.stockt), R.map(r => r.stockt)) }
  { const r = await spiele({ ...geraet(.35), mal: 4 }, TEXTE[2]); ok('ist die Rechnung selbst zu langsam, gilt es', r.stockt > 0 || r.st.length > 2 && r.ende > 20, [r.stockt, r.ende]) }
  /* Stückelung: ganze Sätze. Ein kurzer Satz wird mit dem nächsten zusammen gerechnet, geteilt wird höchstens der erste, und nur am Satzzeichen. */
  { const R = await alleTexte(geraet(.12), {}), Z = R.flatMap(r => r.st); ok('auf flotten Geräten bleibt jeder Satz ganz', Z.every(t => /[.!?:]$/.test(t)), Z); ok('kurze Sätze hängen zusammen', R[1].st[0] === 'Ja. Das geht.', R[1].st); const L = (await alleTexte(geraet(1.3), {})).flatMap(r => r.st); ok('auf langsamen trennt nur ein Satzzeichen', L.every(t => /[.!?:,]$/.test(t)), L); ok('kein Stück ist ein Bröckchen aus der Satzmitte', L.every(t => /^(?:Ja|Das geht)\.$/.test(t) || t.length >= 16), L) }
  { const b = buehne(); Object.assign(b.k.kehle, { fest: .1, je: 1.2 }); const t = 'Der Techniker prüft heute die alte Heizung im Keller und danach schaut er sich noch die Lüftung im Obergeschoss an.', l = b.k.kehleTeile(t, 0, 'de').map(([a, e]) => t.slice(a, e)); ok('„und danach“ bleibt zusammen', l.length > 1 && l.join('') === t && l.every(x => !/\b(?:und|aber|oder)\s*$/.test(x)), l) }
  for (const strom of [0, 60]) { const r = await spiele(geraet(1.2), 'Das Wetter ist heute wirklich schön, Sir, aber am späten Nachmittag ziehen dichte Wolken auf, und dann regnet es.', { strom }); ok('die Anrede bleibt am Satzteil davor' + (strom ? ', auch wenn der Text strömt' : ''), r.st.length > 1 && r.st.every(t => !/^Sir/.test(t)), r.st) }
  { const b = buehne(), p = t => b.k.kehlePause({ roh: t }); ok('ohne Satzzeichen greifen die Ränder ineinander', p('ein Stück ohne Zeichen ') === -.055); ok('an der Naht gilt dasselbe Maß wie im Stück, die stillen Ränder zählen mit', [['ein Komma, ', .18], ['Ende. ', RUHE('.', 4)], ['Ende?“ ', RUHE('?', 4)], ['Kurz gesagt: ', .3], ['Absatz.\n', .64], ['Kurz. Und dann kommt ein deutlich längerer Satz. ', RUHE('.', 35)]].every(([x, soll]) => Math.abs(p(x) + .1 - soll) < 1e-9), ['ein Komma, ', 'Ende. ', 'Ende?“ ', 'Absatz.\n'].map(p)); ok('nach einem langen Satz ist es länger still als nach einem kurzen', p('Das Wetter in Hamburg bleibt heute den ganzen Tag über bewölkt und kühl. ') > p('Guten Tag. ') + .08); b.c.E.tempo = 1.5; ok('auch bei hohem Tempo bleibt die Pause hörbar', Math.abs(p('Ende. ') + .1 - RUHE('.', 4) * Math.sqrt(1 / 1.5)) < .001 && p('ein Komma, ') > .04, p('Ende. ')) }
  /* Satzzeichen innerhalb eines Stücks: Ein Komma liest das Modell als „;,“, einen Doppelpunkt als „:.“, jede Pause kommt auf ihr Maß, der Ton davor und danach bleibt unverändert */
  { const q = fs.readFileSync(pfad.join(__dirname, '../stimme/arbeiter.js'), 'utf8'), von = q.indexOf('const RUHIG'), bis = q.indexOf('/* ---------- Reihenfolge'), { satzzeichen, zuordnen, atme } = new Function(q.slice(von, bis) + ';return{satzzeichen,zuordnen,atme}')(), hz = 1000, ton = Float32Array.from({ length: 3000 }, (_, i) => i >= 900 && i < 1050 || i >= 2000 && i < 2100 ? 0 : 1), nah = (a, b) => Math.abs(a - b) < .006;
    const z = t => satzzeichen(t), L = t => z(t).luft.map(l => +l[1].toFixed(2));
    ok('Punkt, Frage, Doppelpunkt und Komma haben je ihre Pause', JSON.stringify(L('Ja. Geht das? Gut: Morgen kommt er, und dann reden wir.')) === '[0.37,0.45,0.3,0.18]', L('Ja. Geht das? Gut: Morgen kommt er, und dann reden wir.'));
    ok('Komma und Doppelpunkt sind nicht zu überlesen', z('Morgen kommt er, und dann reden wir.').text === 'Morgen kommt er;, und dann reden wir.' && z('Kurz gesagt: Es lohnt sich.').text === 'Kurz gesagt:. Es lohnt sich.', z('Morgen kommt er, und dann reden wir.').text);
    ok('vor der Anrede ist fast keine Pause', JSON.stringify(L('Guten Tag, Sürr. Es ist acht Uhr.')) === '[0.04,0.41]' && z('Guten Tag, Sürr.').text === 'Guten Tag, Sürr.', L('Guten Tag, Sürr. Es ist acht Uhr.'));
    ok('eine Aufzählung bleibt eine Aufzählung', JSON.stringify(L('Auf der Liste stehen Brot, Milch, Eier und Käse.')) === '[0.12,0.12]', z('Auf der Liste stehen Brot, Milch, Eier und Käse.'));
    ok('eine Zahl mit Komma ist keine Pause', !L('Das sind 3,5 Prozent.').length && !L('Nur ein Satz.').length && z('Das sind 3,5 Prozent.').text === 'Das sind 3,5 Prozent.');
    ok('ein Punkt, nach dem es klein weitergeht, ist kein Satzende', !L('Das ist z. B. heute so.').length, L('Das ist z. B. heute so.'));
    ok('schneller gesprochen bleiben die Pausen hörbar', satzzeichen('Ja, das geht heute. Gut.', 1.6).luft.every(l => l[1] > .09) && satzzeichen('Morgen kommt er, und dann reden wir. Gut.', 1.6).luft[0][1] > .14, satzzeichen('Morgen kommt er, und dann reden wir. Gut.', 1.6).luft);
    const m = zuordnen([[.5, .57], [1.5, 1.9], [2.6, 2.67]], [[15, .33]], 3.4, 32); ok('die Pause gehört zum Zeichen und nicht zum Knacken eines Mitlauts', m.size === 1 && m.get(1) === 0, [...m]);
    const s = (x, luft, alle = 30) => { const e = atme(x, hz, luft, alle); return { ...e, lang: e.ton.length / hz, voll: e.ton.reduce((a, v) => a + (v === 1), 0) } };
    { const e = s(ton, [[10, .6]]); ok('eine zu kurze Pause am Satzzeichen kommt auf ihr Maß, Stille ohne Zeichen schrumpft auf einen Verschlusslaut, der Ton bleibt', nah(e.lang, 2.75 + .6 * .85 + .07) && e.voll === 2750 && e.pausen.length === 2 && nah(e.pausen[0][1] - e.pausen[0][0], .51) && nah(e.pausen[1][1] - e.pausen[1][0], .07), [e.lang, e.voll, e.pausen]) }
    { const lang = Float32Array.from({ length: 3000 }, (_, i) => i >= 900 && i < 1800 ? 0 : 1), e = s(lang, [[13, .4]]); ok('eine zu lange Pause wird kürzer', nah(e.lang, 2.1 + .4 * 1.15) && e.voll === 2100, [e.lang, e.voll]) }
    { const fast = Float32Array.from({ length: 2030 }, (_, i) => i >= 1000 && i < 1030 ? .01 : 1), voll = new Float32Array(2000).fill(1), a = s(fast, [[10, .5]], 20), b = s(fast, [[10, .18]], 20), d = atme(voll, hz, [[10, .5]], 20); ok('ein Satzende ohne Stille bekommt seine Pause an der leisesten Stelle, ein Komma nicht, und mitten im lauten Ton geschieht nichts', nah(a.lang, 2.525) && a.voll >= 1990 && nah(b.lang, 2.03) && d.ton === voll, [a.lang, a.voll, b.lang, d.ton.length]) } }
  /* „Sir“ ist ein deutsch gesprochenes „Sürr“, überall im Satz */
  { const b = buehne(), l = (t, s = 'de', w = true) => b.k.lautschrift(b.k.sprechbar(t), s, w); for (const [t, soll] of [['Guten Morgen, Sir.', 'Guten Morgen, Sürr.'], ['Sehr wohl, Sir.', 'Sehr wohl, Sürr.'], ['Sir, der Timer läuft.', 'Sürr, der ‹Timer› läuft.'], ['Das Wetter ist schön, Sir, aber es bleibt kalt.', 'Das Wetter ist schön, Sürr, aber es bleibt kalt.'], ['Sir?', 'Sürr?']]) { ok('Aussprache: ' + t, l(t) === soll, l(t)); ok('in der App: ' + t, l(t, 'de', false) === soll.replace(/[‹›]/g, ''), l(t, 'de', false)) }
    for (const [t, soll, app = soll] of [['Es gibt Spaghetti Bolognese.', 'Es gibt Spagetti Bolonjehse.'], ['Zwei Smoothies und drei Brownies.', 'Zwei Smusies und drei Braunis.'], ['Ihre Chancen stehen gut.', 'Ihre Schangsen stehen gut.'], ['Ein Croissant und Gnocchi.', 'Ein ‹fr:Croissant› und Njokki.', 'Ein Kruassong und Njokki.'], ['Heute im Homeoffice.', 'Heute im ‹Home Office›.', 'Heute im Hohm-Offis.'], ['Die Tournee und Don Quichotte bleiben.', 'Die Tournee und Don Quichotte bleiben.']]) { ok('Aussprache: ' + t, l(t) === soll, l(t)); ok('in der App: ' + t, l(t, 'de', false) === app, l(t, 'de', false)) }
    ok('im englischen Satz bleibt es englisch', l('Good morning, Sir.', 'en') === 'Good morning, Sir.'); ok('Sirup und Sirene bleiben, wie sie sind', l('Sirup und Sirene.') === 'Sirup und Sirene.', l('Sirup und Sirene.')) }
  /* Solange die Stimme knapp rechnet, zeichnet die Bühne seltener */
  { const zaehle = async f => { const b = buehne(); Object.assign(b.k.kehle, { stand: 'bereit', ...geraet(f), inhalt: { teile: [] }, w: { postMessage() { }, terminate() { } } }); b.k.mund(1, { e: {}, setz() { }, alles() { }, bis() { }, fertig() { } }).ende('Ein Satz, der gerade gerechnet wird.'); let n = 0; b.c.fertig = () => b.jetzt() > 1900; const lauf = () => { n++; b.c.requestAnimationFrame(lauf) }; lauf(); await b.lauf(2000); return n }, a = await zaehle(.2), c = await zaehle(.8); ok('ein flottes Gerät zeichnet jedes Bild, ein knappes jedes dritte', a > 100 && c < a * .4 && c > a * .25, [a, c]) }
  console.log(`stimmfluss: ${gut} richtig, ${schlecht} falsch`); process.exit(schlecht ? 1 : 0)
}
if (require.main === module) process.argv[2] === 'tafel' ? tafel(process.argv[3]) : pruefe();
