/* Die Seite in der eigenen App: nachgestellte native Seite, kein echter Dienst, keine Freigabe des Geräts.
   node nativ.js <Teil> [Bildordner] [-v]   vorher: python3 ../bau.py --pruefe */
/* Teile: gespraech schleife quellen ablage einrichtung immer koppeln ohne */
process.env.TZ = 'Europe/Berlin'; /* wie die Seite, sonst stimmt nach Mitternacht der Tag nicht */
const { chromium, devices } = require('playwright'), fs = require('fs');
const [, , teil = 'gespraech', ordner = ''] = process.argv.filter(a => a !== '-v'), laut = process.argv.includes('-v'), seite = 'file://' + __dirname + '/seite.html';
let gut = 0, schlecht = 0, b, c, p;
const ok = (n, w, info = '') => { w ? gut++ : schlecht++; if (!w || laut) console.log(`${w ? 'ok' : 'XX'} ${n}${info === '' ? '' : '\n      ' + String(typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 600)}`) };
const gleich = (n, a, s) => ok(n, JSON.stringify(a) === JSON.stringify(s), `ist  ${JSON.stringify(a)}\n      soll ${JSON.stringify(s)}`);
const pause = ms => new Promise(r => setTimeout(r, ms)), warte = (f, a, ms = 6000) => p.waitForFunction(f, a, { timeout: ms, polling: 25 }).then(() => true, () => false);
const bild = async n => { if (ordner) { fs.mkdirSync(ordner, { recursive: true }); await p.screenshot({ path: `${ordner}/${n}.png` }) } };

/* Läuft in der Seite: stellt die App nach, samt Modell, Ablage und Freigaben */
const app = opt => {
  const art = opt.art || 'mac', wartet = {}, laeufe = {}, ruhe = ms => new Promise(r => setTimeout(r, ms)), kopie = v => JSON.parse(JSON.stringify(v ?? null));
  self.rufe = []; self.ablage = opt.listen || {}; self.frei = { mikrofon: 'offen', mitteilungen: 'offen', kalender: 'offen', kontakte: 'offen', ...(art === 'iphone' ? { gesundheit: 'offen' } : { bildschirm: 'offen', bedienung: 'offen' }), ...opt.frei };
  self.verstand = opt.verstand || { art: 'claude-code', name: 'Claude über Claude Code', bereit: true, hinweis: '' };
  self.ereignis = (n, d) => self.__ionEreignis?.(n, kopie(d));
  self.appRufe = n => rufe.filter(r => r[0] === n).map(r => r[1]);
  const nein = (code, satz) => { throw Error(`${code}|${satz}`) };
  const lauf = id => {
    let i = -1; const raus = e => { if (!m.ab) ereignis('verstand.strom', { lauf: id, e: [e] }) }, block = (b, ...d) => { i++; raus({ type: 'content_block_start', index: i, content_block: b }); for (const x of d) raus({ type: 'content_block_delta', index: i, delta: x }); raus({ type: 'content_block_stop', index: i }) };
    const m = {
      ab: false, start() { i = -1; raus({ type: 'message_start', message: { model: 'claude-test', content: [] } }) },
      async text(t, zitat) { i++; const n = i; raus({ type: 'content_block_start', index: n, content_block: { type: 'text', text: '' } }); for (const s of t.split(/(?<=\s)/)) { if (m.ab) return; raus({ type: 'content_block_delta', index: n, delta: { type: 'text_delta', text: s } }); await ruhe(self.langsam ?? 3) } if (zitat) raus({ type: 'content_block_delta', index: n, delta: { type: 'citations_delta', citation: { type: 'web_search_result_location', ...zitat } } }); raus({ type: 'content_block_stop', index: n }) },
      denk: s => block({ type: 'thinking', thinking: '', signature: '' }, { type: 'signature_delta', signature: s }),
      ruf: (id, name, roh) => block({ type: 'tool_use', id, name, input: {} }, ...(roh ? roh.match(/[\s\S]{1,7}/g).map(partial_json => ({ type: 'input_json_delta', partial_json })) : [])),
      suche(frage, treffer) { block({ type: 'server_tool_use', id: 's1', name: 'web_search', input: {} }, { type: 'input_json_delta', partial_json: JSON.stringify({ query: frage }) }); block({ type: 'web_search_tool_result', tool_use_id: 's1', content: treffer.map(([url, title]) => ({ type: 'web_search_result', url, title, encrypted_content: 'x' })) }) },
      quellen: l => raus({ type: 'ion_quellen', quellen: l.map(([url, title]) => ({ url, title })) }),
      stop: g => { raus({ type: 'message_delta', delta: { stop_reason: g } }); raus({ type: 'message_stop' }) },
      ende: f => { if (!m.ab) { m.ab = true; self.__ionEreignis('verstand.ende', f ? { lauf: id, fehler: f } : { lauf: id }) } },
      /* Claude Code führt die Schleife selbst und fragt die Seite nach dem Werkzeug */
      dort: (name, eingabe) => new Promise(ja => { const w = 't' + Math.random().toString(36).slice(2); wartet[w] = ja; ereignis('verstand.werkzeug', { lauf: id, id: w, name, eingabe }) })
    }; return m
  };
  self.modell = async (a, m) => { m.start(); await m.text(self.antwort || 'Das ist die Antwort. Sie kommt aus der App.'); m.stop('end_turn'); m.ende() };
  const liste = n => Object.entries(ablage[n] || {}).map(([id, d]) => ({ ...d, id }));
  const T = {
    'verstand.stand': () => verstand,
    'verstand.senden': ({ lauf: id, anfrage }) => { if (!verstand.bereit) nein('nicht_da', verstand.hinweis || 'Kein Verstand.'); const m = laeufe[id] = lauf(id); setTimeout(() => modell(anfrage, m), 2); return { art: verstand.art, schleife: /claude-code|mac/.test(verstand.art) ? 'dort' : 'seite', name: verstand.name } },
    'verstand.antwort': a => { wartet[a.id]?.(a) }, 'verstand.halt': ({ lauf: id }) => { if (laeufe[id]) laeufe[id].ab = true }, 'verstand.vorwaermen': () => { },
    'verstand.einrichten': async ({ art }) => { await ruhe(60); if (self.anmeldenNein) nein('abgebrochen', 'Die Anmeldung wurde nicht abgeschlossen.'); self.verstand = { art, name: 'Claude', bereit: true, hinweis: '' }; setTimeout(() => ereignis('verstand.neu', {}), 0); return { bereit: true } },
    'ablage.alles': () => ({ listen: Object.fromEntries(Object.keys(ablage).map(n => [n, liste(n)])) }), 'ablage.lies': ({ liste: n }) => liste(n),
    'ablage.setze': ({ liste: n, id, daten }) => { (ablage[n] ??= {})[id] = { ...daten, geaendert: Date.now() }; return { id } }, 'ablage.loesche': ({ liste: n, id }) => { delete ablage[n]?.[id]; return { id } },
    'ablage.uebernimm': ({ daten }) => { const w = daten.ion || daten.orion; if (!w) nein('fehler', 'Diese Datei ist keine Sicherung von mir.'); let n = 0; for (const k in w) for (const v of w[k]) { (ablage[k] ??= {})[v.id] = v; n++ } setTimeout(() => Object.keys(w).forEach(k => ereignis('ablage.neu', { liste: k })), 0); return { eintraege: n, listen: Object.keys(w).length } },
    'freigabe.stand': () => frei, 'freigabe.frage': async ({ art }) => { await ruhe(40); return { stand: frei[art] = self.sage?.[art] || 'erlaubt' } }, 'freigabe.oeffne': () => ({}),
    'anmeldung.start': ({ an }) => { if (an != null) self.startAn = an; return { an: self.startAn ??= true } }, 'kurzbefehl.einrichten': () => ({ stand: 'geoeffnet' }), 'adresse.oeffnen': () => ({}),
    'datei.sichern': ({ name }) => self.sichernNein ? nein('abgebrochen', 'Nicht gesichert.') : { pfad: name },
    'kopplung.beginne': () => { setTimeout(() => ereignis('kopplung.neu', { stand: 'sucht' }), 10); return {} }, 'kopplung.bestaetige': ({ ja }) => { if (ja) setTimeout(() => ereignis('kopplung.neu', { stand: 'gekoppelt', name: 'Testgerät' }), 60) },
    ...(art === 'iphone' ? { 'ohr.immer': ({ an }) => { if (an != null) self.ohrImmer = an; return { an: self.ohrImmer ??= true } } } : {}),
    ...opt.mehr
  };
  self.__ionHuelle = { art, kann: [...Object.keys(T), ...(opt.kann || [])], tu: async (name, args) => { rufe.push([name, kopie(args)]); await ruhe(1); if (!T[name]) nein('nicht_da', `${name} fehlt`); return kopie(await T[name](kopie(args))) } };
  delete self.SpeechRecognition; for (const k of ['webkitSpeechRecognition', 'SpeechRecognition']) try { Object.defineProperty(self, k, { value: undefined, configurable: true }) } catch { }
  if (!opt.neu) { localStorage.setItem('ion.eingerichtet', '1') }
};
async function neu(opt = {}, art = {}) {
  await c?.close(); const iphone = opt.art === 'iphone'; c = await b.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', ...(iphone ? { ...devices['iPhone 14'], viewport: { width: 390, height: 844 } } : { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 }), ...art }); p = await c.newPage();
  p.on('pageerror', e => ok('Seitenfehler', false, e.stack.split('\n').slice(0, 4).join(' | '))); p.on('console', m => m.type() === 'error' && !/Failed to load|ERR_FAILED|net::/.test(m.text()) && ok('Konsole', false, m.text()));
  await c.route(/^https?:/, x => x.abort()); await p.addInitScript(app, opt); if (opt.vorher) await p.addInitScript(opt.vorher); await p.goto(seite); await pause(opt.ruhe ?? 700)
}
/* sample unmittelbar rufen; liefert Ergebnis oder Fehler und jeden gezeigten Zwischenstand */
const frag = (eingabe, o = {}) => p.evaluate(async ({ eingabe, o }) => {
  const s = await self.claude.use('sample'), zeigt = []; self.getan = [];
  const tools = (o.tools || []).map(n => ({ name: n, description: n, inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }, execute: async i => { getan.push([n, i]); if (i.text === 'kaputt') throw Error('Das ging schief'); return `${n} hat ${i.text}` } }));
  const ab = new AbortController(); if (o.abNach) setTimeout(() => ab.abort(), o.abNach);
  try { const r = await s(eingabe, { ...o, tools: o.tools && tools, signal: ab.signal, onText: ({ text }) => zeigt.push(text) }); return { ...r, zeigt } } catch (e) { return { code: e.code, satz: e.message, teil: e.text, zeigt } }
}, { eingabe, o });
const setze = f => p.evaluate(`self.modell=${f}`), gesendet = () => p.evaluate(() => appRufe('verstand.senden').map(a => a.anfrage)), waechst = l => l.every((t, i) => !i || t.startsWith(l[i - 1]));
const antwortDa = t => warte(t => document.body.dataset.z !== 'denkt' && [...document.querySelectorAll('.er')].at(-1)?.textContent.includes(t), t);

const T = {
  async gespraech() {
    await neu({ listen: { kontakte: { k1: { name: 'Papa', nummer: '+491715550123', zeit: 1 } } } });
    ok('Leitung steht vor der ersten Frage', await warte(() => appRufe('verstand.vorwaermen').length === 1, null, 3000));
    const warm = await p.evaluate(() => appRufe('verstand.vorwaermen')[0]);
    ok('nur Beständiges vorgewärmt', /^Du bist Ion/.test(warm.stabil) && !/^(?:STAND|MODUS):/m.test(warm.stabil), warm.stabil.slice(-160)); ok('Suchwerkzeug der Seite fehlt, dafür gibt es die eingebaute Websuche', warm.tools.length > 20 && !warm.tools.some(t => t.name === 'im_netz_suchen') && !/im_netz_suchen/.test(warm.stabil), warm.tools.length);
    await p.evaluate(() => { __ion.frage('Erklär mir den Unterschied zwischen Wetter und Klima') }); ok('Antwort kommt an', await antwortDa('Sie kommt aus der App'));
    await p.evaluate(() => { antwort = 'Bitcoin steht gut.'; __ion.frage('Was kostet Bitcoin aktuell') }); ok('Netzfrage kommt an', await antwortDa('Bitcoin steht gut'));
    const [a1, a2] = await gesendet(); ok('Anweisung und Werkzeuge bleiben gleich, damit nichts neu beginnt', a1.stabil === warm.stabil && a2.stabil === warm.stabil && JSON.stringify(a1.tools) === JSON.stringify(warm.tools) && JSON.stringify(a2.tools) === JSON.stringify(warm.tools));
    ok('Websuche ist immer dabei', a1.websuche && a2.websuche && !a1.einzeln); ok('Veränderliches kommt getrennt', /STAND: /.test(a1.wechselnd) && /KONTAKTE: Papa/.test(a1.wechselnd), a1.wechselnd.slice(0, 200));
    gleich('Verlauf geht mit', a2.messages.map(m => [m.role, m.content.slice(0, 22)]), [['user', 'Erklär mir den Untersc'], ['assistant', 'Das ist die Antwort. S'], ['user', 'Was kostet Bitcoin akt']]);
    await setze(`async(a,m)=>{m.start();await m.text('Ich notiere das. ');m.ruf('x','mcp__ion__aufgaben_anlegen','{}');m.stop('tool_use');self.zurueck=await m.dort('aufgaben_anlegen',{aufgaben:[{text:'Zelt lüften'}]});m.start();await m.text('Es steht auf der Liste.');m.stop('end_turn');m.ende()}`);
    await p.evaluate(() => { __ion.frage('Plane bitte, dass ich vor dem Ausflug mein Zelt lüfte und sag mir Bescheid') }); ok('Werkzeug der Seite wird benutzt', await warte(() => self.zurueck)); const z = await p.evaluate(() => [zurueck, __ion.aufgaben.items.map(v => v.text)]); ok('und wirkt', /Zelt lüften/.test(z[1].join()) && z[0].fehler === false, z); ok('Antwort nach dem Werkzeug', await antwortDa('auf der Liste'));
    await setze(`async(a,m)=>{m.start();await m.text('Eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn.');m.stop('end_turn');m.ende()}`); await p.evaluate(() => { langsam = 60; __ion.frage('Zähl mir das bitte einmal langsam vor') }); await warte(() => /drei/.test([...document.querySelectorAll('.er')].at(-1)?.textContent)); await p.evaluate(() => __ion.halt());
    ok('Unterbrechen erreicht den Dienst', await warte(() => appRufe('verstand.halt').length === 1 && appRufe('verstand.halt')[0].lauf === appRufe('verstand.senden').at(-1).lauf));
    await p.evaluate(() => { langsam = 3; verstand = { art: 'claude-code', name: '', bereit: false, hinweis: 'Claude Code ist noch nicht angemeldet.' }; __ion.frage('Und was wäre ein guter Titel für mein Referat') }); ok('Fehlt der Verstand, sagt Ion warum', await antwortDa('noch nicht angemeldet'));
  },
  async schleife() {
    await neu({ verstand: { art: 'schluessel', name: 'Claude', bereit: true, hinweis: '' } }); const F = [{ role: 'user', content: 'Du bist Ion.\nMODUS: Normal.' }, { role: 'user', content: 'Trag ein' }];
    await setze(`async(a,m)=>{const n=a.messages.length;m.start();if(n===1){m.denk('sig1');await m.text('Moment.');m.ruf('t1','eins','{"text":"Milch"}');m.ruf('t2','zwei','{"text":"kaputt"}');m.ruf('t3','eins','{"text":');m.ruf('t4','eins','');m.ruf('t5','gibtsnicht','{}');m.stop('tool_use')}else{await m.text('Fertig.');m.stop('end_turn')}m.ende()}`);
    let r = await frag(F, { tools: ['eins', 'zwei'] }), G = await gesendet(); gleich('Text aus beiden Runden', r.text, 'Moment. Fertig.'); ok('Gezeigter Text wächst nur', waechst(r.zeigt), r.zeigt); gleich('nur Gültiges wird ausgeführt', await p.evaluate(() => getan), [['eins', { text: 'Milch' }], ['zwei', { text: 'kaputt' }]]);
    gleich('Antwort des Modells geht unverändert zurück', G[1].messages[1], { role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: 'sig1' }, { type: 'text', text: 'Moment.' }, { type: 'tool_use', id: 't1', name: 'eins', input: { text: 'Milch' } }, { type: 'tool_use', id: 't2', name: 'zwei', input: { text: 'kaputt' } }, { type: 'tool_use', id: 't3', name: 'eins', input: {} }, { type: 'tool_use', id: 't4', name: 'eins', input: {} }, { type: 'tool_use', id: 't5', name: 'gibtsnicht', input: {} }] });
    gleich('alle Ergebnisse in einer Nachricht', G[1].messages[2], { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'eins hat Milch' }, { type: 'tool_result', tool_use_id: 't2', content: 'Das ging schief', is_error: true }, { type: 'tool_result', tool_use_id: 't3', content: '{"INVALID_JSON":"{\\"text\\":"}', is_error: true }, { type: 'tool_result', tool_use_id: 't4', content: 'Es fehlt: text.', is_error: true }, { type: 'tool_result', tool_use_id: 't5', content: 'Das Werkzeug gibtsnicht gibt es nicht.', is_error: true }] });
    ok('Anweisung und Werkzeuge bleiben im Lauf gleich', G[0].stabil === G[1].stabil && G[0].stabil === 'Du bist Ion.\n' && JSON.stringify(G[0].tools) === JSON.stringify(G[1].tools)); gleich('Werkzeugform', G[0].tools[0], { name: 'eins', description: 'eins', input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } });
    await setze(`async(a,m)=>{const n=(self.p=(self.p||0)+1);m.start();m.suche('Frage '+n,[['https://${'a'}'+n+'.example/','T'+n]]);if(n<3){m.stop('pause_turn')}else{await m.text('Da.');m.stop('end_turn')}m.ende()}`); r = await frag('Such mal', { webSearch: true }); G = (await gesendet()).slice(2); gleich('Pause wird fortgesetzt', [r.text, G.length, G[2].messages.map(m => [m.role, m.content.length])], ['Da.', 3, [['user', 8], ['assistant', 4]]]);
    await setze(`async(a,m)=>{m.start();m.ruf('t1','eins','{"text":"Milch"}');m.stop('tool_use');if(a.messages.length>1){return m.ende({code:'netz',satz:'weg'})}m.ende()}`); r = await frag(F, { tools: ['eins'] }); ok('nach getaner Arbeit endet ein Abriss als Antwort, nicht als neuer Versuch', !r.code && /riss die Verbindung ab/.test(r.text) && (await p.evaluate(() => getan)).length === 1, r);
    await p.evaluate(() => { const n = rufe.length; self.vorher = n; __ion.frage('Plane meinen Ausflug mit Zelt und allem was dazugehört') }); await setze(`async(a,m)=>{m.start();if(a.messages.at(-1).content.at?.(0)?.type==='tool_result')return m.ende({code:'netz',satz:'weg'});m.ruf('t1','aufgaben_anlegen','{"aufgaben":[{"text":"Heringe zählen"}]}');m.stop('tool_use');m.ende()}`); await pause(1200); gleich('auch die Seite tut nichts doppelt', await p.evaluate(() => __ion.aufgaben.items.filter(v => v.text === 'Heringe zählen').length <= 1), true);
    await setze(`async(a,m)=>{m.start();m.ruf('t','eins','{"text":"x"}');m.stop('tool_use');m.ende()}`); r = await frag(F, { tools: ['eins'] }); ok('endloses Rufen endet', !r.code && (await p.evaluate(() => getan)).length <= 13, (await p.evaluate(() => getan)).length);
    for (const [stop, code] of [['refusal', 'refused'], ['end_turn', 'empty_completion']]) { await setze(`async(a,m)=>{m.start();m.stop('${stop}');m.ende()}`); r = await frag('x'); gleich(`${stop} ohne Text`, r.code, code) }
    await setze(`async(a,m)=>{m.start();await m.text('Lang');m.stop('max_tokens');m.ende()}`); r = await frag('x'); ok('abgeschnitten wird gemeldet', r.truncated === true);
    await setze(`async(a,m)=>{m.ende({code:'rate_limited',satz:'Kontingent'})}`); r = await frag('x'); gleich('Kontingent', r.code, 'rate_limited'); await setze(`async(a,m)=>{m.ende({code:'',satz:'Der API-Schlüssel wird nicht angenommen.'})}`); r = await frag('x'); gleich('Fehler ohne Kennung spricht für sich', [r.code, r.satz], [undefined, 'Der API-Schlüssel wird nicht angenommen.'].map(v => v)); 
    await p.evaluate(() => { langsam = 40 }); await setze(`async(a,m)=>{m.start();await m.text('eins zwei drei vier fünf sechs sieben acht');m.stop('end_turn');m.ende()}`); r = await frag('x', { abNach: 130 }); ok('Abbruch', r.code === 'cancelled' && (await p.evaluate(() => appRufe('verstand.halt'))).length >= 1, r);
    r = await p.evaluate(async () => { langsam = 1; const c = document.createElement('canvas'); c.width = 2600; c.height = 1300; const f = await new Promise(r => c.toBlob(r, 'image/png')); const s = await self.claude.use('sample'); await s('Was ist das', { images: [f] }); const a = appRufe('verstand.senden').at(-1).anfrage.messages.at(-1).content, i = await createImageBitmap(await (await fetch(`data:${a[0].source.media_type};base64,${a[0].source.data}`)).blob()); return [a[0].type, a[0].source.media_type, i.width, i.height, a[1]] }); gleich('Bild wird passend gemacht', r, ['image', 'image/jpeg', 2000, 1000, { type: 'text', text: 'Was ist das' }]);
    r = await p.evaluate(async () => { const s = await self.claude.use('sample'); try { await s('Was', { images: [new Blob(['x'], { type: 'image/png' })] }) } catch (e) { return e.code } }); gleich('unlesbares Bild', r, 'image_rejected');
  },
  async quellen() {
    await neu({ ruhe: 500 }); const Q = Array.from({ length: 9 }, (_, i) => [`https://q${i}.example/a`, `Quelle ${i}`]);
    await setze(`async(a,m)=>{m.start();m.ruf('w','WebSearch','{"query":"beste KI"}');m.stop('tool_use');m.quellen(${JSON.stringify(Q)});m.start();await m.text('Vorn liegt Modell A mit 82 Punkten.\\nKnapp dahinter B.\\n\\n**Sources:**\\n- [Eins](https://q0.example/a)\\n- [Zwei](https://q1.example/a)');m.stop('end_turn');m.ende()}`);
    let r = await frag('Beste KI?', { webSearch: true }); gleich('Liste am Ende wird nicht vorgelesen', r.text, 'Vorn liegt Modell A mit 82 Punkten.\nKnapp dahinter B.'); ok('gezeigter Text wächst nur und zeigt nie den Anfang der Liste', waechst(r.zeigt) && !r.zeigt.some(t => /sour|\*\*/i.test(t)), r.zeigt.slice(-4)); gleich('alle Quellen kommen vollständig an', r.sources, Q.map(([url, title]) => ({ url, title })));
    await setze(`async(a,m)=>{m.start();m.suche('x',${JSON.stringify(Q)});await m.text('Es sind vier Grad.',{url:'https://q3.example/a',title:'Quelle 3',cited_text:'…'});await m.text(' Und Regen.');m.stop('end_turn');m.ende()}`); r = await frag('Wetter?', { webSearch: true }); ok('Zitiertes steht vorn, nichts doppelt', r.sources[0].url === 'https://q3.example/a' && r.sources.length === 9, r.sources.map(q => q.url)); gleich('Absätze mit Beleg fügen sich', r.text, 'Es sind vier Grad. Und Regen.');
    await setze(`async(a,m)=>{m.start();await m.text('Die Quelle entspringt im Harz.\\nQuellwasser ist klar.');m.stop('end_turn');m.ende()}`); r = await frag('x'); gleich('ähnliche Wörter bleiben stehen', r.text, 'Die Quelle entspringt im Harz.\nQuellwasser ist klar.');
  },
  async ablage() {
    await neu({ listen: { aufgaben: { a1: { text: 'Milch', projekt: 'Einkauf', zeit: 1, geaendert: 5 } } }, vorher: () => localStorage.setItem('ion.l.fristen', JSON.stringify([{ id: 'f9', art: 'Termin', name: 'Altes', datum: '2027-02-01', zeit: 1 }])) });
    gleich('Listen kommen aus der Ablage', await p.evaluate(() => __ion.aufgaben.items.map(v => v.text)), ['Milch']); ok('Altes aus der Seite zieht einmal um', await warte(() => ablage.fristen?.f9?.name === 'Altes')); gleich('nur ein Abruf für alle Listen', await p.evaluate(() => appRufe('ablage.alles').length), 1);
    await p.evaluate(() => __ion.aufgaben.setze({ id: 'a2', text: 'Butter', projekt: 'Einkauf' })); ok('Schreiben kommt an', await warte(() => ablage.aufgaben.a2?.text === 'Butter')); await p.evaluate(() => __ion.aufgaben.loesche('a1')); ok('Löschen kommt an', await warte(() => !ablage.aufgaben.a1));
    await p.evaluate(() => { ablage.aufgaben.a3 = { text: 'Vom anderen Gerät', zeit: 3 }; ereignis('ablage.neu', { liste: 'aufgaben' }) }); ok('Änderung vom anderen Gerät erscheint', await warte(() => __ion.aufgaben.items.some(v => v.text === 'Vom anderen Gerät'))); ok('Gelöschtes bleibt weg', !await p.evaluate(() => __ion.aufgaben.items.some(v => v.id === 'a1')));
    const s = await p.evaluate(async () => { const d = await self.claude.use('downloads'); await d.save({ filename: 'x.json', data: '{}' }); self.sichernNein = true; const e = await d.save({ filename: 'x', data: '' }).catch(e => e.code); return [appRufe('datei.sichern')[0], e, await self.claude.use('mcp'), await self.claude.use('tts')] }); gleich('Sichern, Absage, fehlende Dienste', s, [{ name: 'x.json', text: '{}' }, 'declined', null, null]);
  },
  async einrichtung() {
    const titel = () => p.textContent('#einr h2'), weiter = async t => { const alt = await titel(); await p.click(`#einr button:has-text("${t}")`); await warte(a => document.querySelector('#einr h2')?.textContent !== a, alt, 3000); await pause(80) };
    const lauf = [];
    await neu({ neu: true, verstand: { art: 'claude-code', name: '', bereit: false, hinweis: '' }, vorher: () => { self.sage = { kontakte: 'abgelehnt' } } }); ok('öffnet sich beim ersten Start', await warte(() => document.querySelector('#einr h2')), await titel()); await pause(600); await bild('einrichtung-mac-1'); ok('sagt, dass er mit dem Mac startet', /starte ich mit dem Mac/.test(await p.textContent('#einr p')) && await p.isChecked('#einr input'));
    await p.uncheck('#einr input'); ok('und lässt sich abschalten', await warte(() => startAn === false)); await weiter('Los geht'); lauf.push(await titel()); await pause(500); await bild('einrichtung-mac-2');
    await p.evaluate(() => { self.anmeldenNein = true }); await p.click('#einr .eins'); ok('abgebrochene Anmeldung bleibt hier und sagt es', await warte(() => /nicht abgeschlossen/.test(document.querySelector('#einr p').textContent)) && await p.isEnabled('#einr .eins')); await p.evaluate(() => { self.anmeldenNein = false }); await weiter('Anmelden'); lauf.push(await titel()); await pause(500); await bild('einrichtung-mac-3');
    await weiter('Erlauben'); lauf.push(await titel()); await weiter('Später'); lauf.push(await titel()); await weiter('Erlauben'); lauf.push(await titel()); await p.click('#einr .eins'); ok('Abgelehntes führt in die Einstellungen', await warte(() => /abgelehnt/.test(document.querySelector('#einr p').textContent)), await p.textContent('#einr p')); await weiter('Später'); lauf.push(await titel());
    gleich('Reihenfolge auf dem Mac', lauf, ['Mit Claude verbinden', 'Zuhören', 'Mitteilungen', 'Kalender und Erinnerungen', 'Kontakte', 'Daten mitnehmen']);
    const wahl = p.waitForEvent('filechooser'); await p.click('#einr .eins'); await (await wahl).setFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('kein json') }); ok('falsche Datei wird erklärt', await warte(() => /keine Sicherung/.test(document.querySelector('#einr p').textContent)));
    const wahl2 = p.waitForEvent('filechooser'); await p.click('#einr .eins'); await (await wahl2).setFiles({ name: 'ion.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ion: { aufgaben: [{ id: 'u1', text: 'Übernommen', zeit: 1 }], kontakte: [{ id: 'u2', name: 'Lena', nummer: '+491715550125', zeit: 1 }] }, einstellungen: { ort: 'Musterstadt', anrede: 'Chef', unbekannt: 1 } })) }); ok('Übernahme meldet, was da ist', await warte(() => /2 Einträge/.test(document.querySelector('#einr p')?.textContent)));
    await p.click('#einr .eins'); ok('schließt am Ende', await warte(() => !document.querySelector('#einr'))); gleich('Daten und Einstellungen sind da', await p.evaluate(() => [__ion.aufgaben.items.map(v => v.text), __ion.E.ort, __ion.E.anrede, 'unbekannt' in __ion.E]), [['Übernommen'], 'Musterstadt', 'Chef', false]); ok('und Ion meldet sich', await warte(() => /Hey Ion/.test([...document.querySelectorAll('.er')].at(-1)?.textContent || '')));
    ok('Verstand gilt ab sofort ohne Neuladen', await p.evaluate(async () => { __ion.frage('Erklär mir bitte kurz die Photosynthese'); return true }) && await antwortDa('aus der App'));
    await neu({ art: 'iphone', neu: true, verstand: { art: 'geraet', name: 'Apple', bereit: true, hinweis: '' }, frei: { mikrofon: 'erlaubt' } }); await warte(() => document.querySelector('#einr h2')); await pause(600); await bild('einrichtung-iphone-1'); const wege = [await titel()]; await weiter('Los geht'); wege.push(await titel()); await pause(400); await bild('einrichtung-iphone-2'); for (let i = 0; i < 7; i++) { await weiter(i === 6 ? 'Nein, danke' : 'Später'); if (await p.$('#einr h2')) wege.push(await titel()); if (i === 3) { await pause(400); await bild('einrichtung-iphone-3') } }
    gleich('Reihenfolge auf dem iPhone, Erlaubtes fehlt', wege, ['Ich bin Ion', 'Mit Claude verbinden', 'Mitteilungen', 'Kalender und Erinnerungen', 'Kontakte', 'Wirklich anrufen und schreiben', 'Gesundheit', 'Daten mitnehmen']); ok('kein Knopf ragt hinaus', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.reload(); await pause(900); ok('kommt nicht noch einmal', !await p.$('#einr'));
  },
  /* iPhone: „Hey Ion“ auch im Hintergrund, erklärt, abschaltbar und mit der Stimme zu ändern */
  async immer() {
    const titel = () => p.textContent('#einr h2');
    await neu({ art: 'iphone', neu: true, verstand: { art: 'schluessel', name: 'Claude', bereit: true, hinweis: '' } }); await warte(() => document.querySelector('#einr h2')); await pause(500);
    for (let i = 0; i < 4 && await titel() !== 'Zuhören'; i++) { await p.click('#einr button:last-of-type'); await pause(350) }
    ok('Einrichtung erklärt das Zuhören im Hintergrund', /gesperrt.*orange Punkt/.test(await p.textContent('#einr p')), await p.textContent('#einr p')); ok('mit Schalter, eingeschaltet', await p.isChecked('#einr input')); await bild('immer-iphone-1');
    await p.uncheck('#einr input'); ok('abwählen wirkt sofort', await warte(() => self.ohrImmer === false)); await p.check('#einr input'); ok('wieder an', await warte(() => self.ohrImmer === true));
    await neu({ art: 'iphone' }); await pause(400); const sagt = async t => { await p.evaluate(t => __ion.frage(t), t); await pause(500) };
    await sagt('Hör nicht mehr im Hintergrund zu'); ok('mit der Stimme aus', await p.evaluate(() => self.ohrImmer === false && !document.getElementById('e-immer').checked)); await sagt('Hör immer zu'); ok('und wieder an', await p.evaluate(() => self.ohrImmer === true && document.getElementById('e-immer').checked));
    ok('Schalter steht in den Einstellungen', await p.evaluate(() => !document.getElementById('immerfeld').hidden && document.getElementById('ruffeld').hidden));
    await neu({}); await pause(300); ok('am Mac gibt es ihn nicht', await p.evaluate(() => document.getElementById('immerfeld').hidden));
  },
  async koppeln() {
    await neu({ art: 'iphone', verstand: { art: '', name: '', bereit: false, hinweis: '' } }); await p.evaluate(() => { ereignis('kopplung.neu', { stand: 'sucht' }) }); ok('öffnet sich, wenn das Gerät danach fragt', await warte(() => /Mit dem Mac verbinden/.test(document.querySelector('#einr h2')?.textContent))); await pause(300);
    await p.evaluate(() => ereignis('kopplung.neu', { stand: 'zahl', zahl: '042917', name: 'Mein Mac' })); ok('zeigt die Zahl groß', await warte(() => document.querySelector('#einr .zahl')?.textContent === '042 917')); await pause(500); await bild('koppeln-iphone'); await p.click('#einr .eins'); ok('bestätigt', await warte(() => appRufe('kopplung.bestaetige').at(-1)?.ja === true)); ok('verbunden', await warte(() => document.querySelector('#einr h2')?.textContent === 'Verbunden')); await p.click('#einr .eins'); ok('schließt', await warte(() => !document.querySelector('#einr')));
    await p.evaluate(() => ereignis('kopplung.neu', { stand: 'zahl', zahl: '111222', name: 'Fremd' })); await warte(() => document.querySelector('#einr .zahl')); await p.click('#einr .leise'); ok('Nein bricht ab', await warte(() => appRufe('kopplung.bestaetige').at(-1)?.ja === false && !document.querySelector('#einr')));
    await p.evaluate(() => ereignis('kopplung.neu', { stand: 'sucht' })); await warte(() => document.querySelector('#einr')); await p.evaluate(() => ereignis('kopplung.neu', { stand: 'gescheitert', satz: 'Kein Mac gefunden.' })); ok('Scheitern wird gesagt', await warte(() => /Kein Mac gefunden/.test(document.querySelector('#einr p')?.textContent)));
  },
  async ohne() {
    await neu({ verstand: { art: '', name: '', bereit: false, hinweis: 'Noch kein Verstand eingerichtet.' } }); await p.evaluate(() => { __ion.frage('Wie viel ist 12 mal 12') }); ok('feste Befehle gehen ohne Verstand', await antwortDa('144')); gleich('nichts wurde gesendet', await p.evaluate(() => appRufe('verstand.senden').length), 0);
    await p.evaluate(() => { verstand = { art: 'schluessel', name: 'Claude', bereit: true, hinweis: '' }; ereignis('verstand.neu', {}) }); await pause(200); await p.evaluate(() => { __ion.frage('Erklär mir bitte kurz die Photosynthese') }); ok('kommt er dazu, denkt Ion sofort mit', await antwortDa('aus der App')); ok('und wärmt vor', await p.evaluate(() => appRufe('verstand.vorwaermen').length === 1));
    await neu({ art: 'iphone', verstand: { art: 'geraet', name: 'Modell auf dem iPhone', bereit: true, hinweis: '' } }); await p.evaluate(() => { __ion.frage('Erklär mir bitte kurz die Photosynthese') }); await antwortDa('aus der App'); const [a] = await gesendet(); ok('das kleine Modell bekommt weder Werkzeuge noch Websuche', a && !a.tools.length && !a.websuche && await p.evaluate(() => document.getElementById('foto').hidden), a && [a.tools.length, a.websuche]);
  }
};
(async () => { b = await chromium.launch(); try { if (!T[teil]) throw Error('Unbekannter Teil ' + teil); await T[teil]() } catch (e) { ok('Ablauf', false, e.stack) } await b.close(); console.log(`${gut} gut, ${schlecht} schlecht`); process.exit(schlecht ? 1 : 0) })();
