/* Leos eigene Stimme: rechnet im Hintergrund auf diesem Gerät. Kein Wort verlässt den Rechner.
   Modell: Supertonic 3 von Supertone, umgebaut durch bau.py. Rechenwerk: ONNX Runtime Web. Lizenzen: apps/leo/LIZENZEN.md

   herein   laden {wo,port?}                       Dateien holen, prüfen, behalten, Modelle öffnen
            sprich {id,text,lang,stil,tempo,hoehe,hz}   der Reihe nach rechnen, je knapper die Zeit, desto weniger Schritte
                                                       ‹Wörter› in diesen Klammern werden englisch gesprochen, auch mitten im deutschen Satz
            vorrat {texte,lang,stil,tempo,hoehe,hz}     kurze Sätze in Ruhe vorrechnen
            weg                                    alles Offene vergessen
            miss                                   das eigene Tempo noch einmal messen
   heraus   stand {da,ganz} · bereit {fest,je} · ton {id,ton,hz,pausen,rechen,schritte,fest,je} · hat {text} · fehler {id?,text}
            fest + je × Dauer: So viele Sekunden braucht dieses Gerät gerade für ein Stück, wenn es eilt

   Ein zweiter Arbeiter („neben“) nimmt auf Wunsch die Hälfte der Arbeit ab: Jeder Schritt braucht eine Rechnung mit
   und eine ohne Vorgabe, die laufen dann gleichzeitig. */
import * as ort from './ort.js';

const HZ = 44100, BLOCK = 3072, TIEF = 144;
const melde = (art, o = {}, t = []) => postMessage({ art, ...o }, t);
/* kurz Luft holen, damit neue Nachrichten ankommen */
const luft = (() => { const k = new MessageChannel(), w = []; k.port1.onmessage = () => w.shift()?.(); return () => new Promise(g => { w.push(g); k.port2.postMessage(0) }) })();

/* ---------- Laden ---------- */
let inhalt, teile, bild, dauer, textwerk, tonwerk, tafel, stile, leer, neben = null;
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');

/* Jeder Teil liegt unter seiner Prüfsumme im Lager: Ändert sich einer, werden die übrigen nicht noch einmal geladen */
const fach = t => new URL('/ion-stimme/' + t.sha256, location.origin === 'null' ? 'https://ion.invalid' : location.origin).href;
async function lager() {
  try { const c = await caches.open('ion-stimme'), soll = new Set(inhalt.teile.map(fach)); for (const q of await c.keys()) if (!soll.has(q.url)) await c.delete(q); return c }
  catch { return null }
}

async function holeTeil(wo, t, c, fort) {
  const alt = await c?.match(fach(t)).catch(() => null);
  if (alt) { const b = await alt.blob(); if (b.size === t.bytes) { fort(t.bytes); return b } }
  const r = await fetch(new URL(t.datei, wo)); if (!r.ok) throw Error(`${t.datei}: ${r.status}`);
  const l = r.body.getReader(), s = []; let n = 0;
  for (; ;) { const { done, value } = await l.read(); if (done) break; s.push(value); n += value.length; fort(value.length) }
  const b = new Blob(s);
  if (n !== t.bytes || hex(await crypto.subtle.digest('SHA-256', await b.arrayBuffer())) !== t.sha256) throw Error(`${t.datei}: Prüfsumme stimmt nicht`);
  try { await c?.put(fach(t), new Response(b)) } catch { melde('eng') }
  return b;
}
/* ein Stück aus den Teilen schneiden und entpacken */
async function stueck(n) {
  const s = inhalt.stuecke[n], l = []; let ab = s.ab, rest = s.bytes;
  teile.forEach((b, i) => { const d = inhalt.teile[i].daten; if (ab < d && rest > 0) { const m = Math.min(rest, d - ab), v = b.size - d + ab; l.push(b.slice(v, v + m)); rest -= m; ab = 0 } else ab -= d });
  const r = await new Response(new Blob(l).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
  if (r.byteLength !== s.roh) throw Error(n + ': unvollständig');
  return r;
}
const oeffne = async n => ort.InferenceSession.create(new Uint8Array(await stueck(n)), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
async function rechenwerk() {
  ort.env.logLevel = 'error'; Object.assign(ort.env.wasm, { numThreads: 1, proxy: false, wasmBinary: await stueck('wasm') });
  const f = new Float32Array(await stueck('leer')), n = 50 * 256;
  leer = { schl: f.slice(0, n), schl0: f.slice(n, 2 * n), wert0: f.slice(2 * n, 3 * n), text0: f.slice(3 * n) };
}

async function laden({ wo, port }) {
  let r; try { r = await fetch(new URL('inhalt.json', wo), { cache: 'no-cache' }) } catch { }
  if (r?.ok) inhalt = await r.json();
  else throw Error('nicht da');
  const c = await lager(); let da = 0, zuletzt = 0;
  const fort = n => { da += n; const j = performance.now(); if (j - zuletzt > 120 || da >= inhalt.bytes) { zuletzt = j; melde('stand', { da, ganz: inhalt.bytes }) } };
  teile = []; for (let i = 0; i < inhalt.teile.length; i += 2) teile.push(...await Promise.all(inhalt.teile.slice(i, i + 2).map(t => holeTeil(wo, t, c, fort))));
  if (port) nebenAn(port);
  await rechenwerk();
  dauer = await oeffne('dauer'); textwerk = await oeffne('text'); bild = await oeffne('bild'); tonwerk = await oeffne('ton');
  tafel = new Int32Array(await stueck('zeichen'));
  const s = new Float32Array(await stueck('stile')), n = 50 * 256 + 8 * 16;
  stile = inhalt.stimmen.map((v, i) => ({ klang: s.slice(i * n, i * n + 50 * 256), takt: s.slice(i * n + 50 * 256, (i + 1) * n) }));
  teile = null;
  await miss();
}
/* Dreimal still sprechen (warmlaufen, kurz, lang): Danach weiß der Arbeiter, wie lange er wofür braucht */
async function miss() {
  laeuft = true;
  try {
    const m = []; for (const text of ['Es ist alles bereit.', 'Es ist alles bereit.', 'Guten Abend. Es ist alles bereit, und morgen steht nichts Dringendes an.']) m.push(await rechne({ text, lang: 'de', stil: 0, tempo: 1, hoehe: 1, hz: HZ, probe: true }));
    const [, k, l] = m; for (const n of ['voll', 'halb', 'ton']) { const je = Math.max(0, (l.zeiten[n] - k.zeiten[n]) / (l.dauer - k.dauer)); uhr[n] = [Math.max(0, k.zeiten[n] - je * k.dauer), je] }
    uhr.text = (k.zeiten.text + l.zeiten.text) / 2; last = 1; melde('bereit', zeiten());
  } finally { laeuft = false }
}

/* ---------- Der zweite Arbeiter ---------- */
function nebenAn(port) {
  const w = new Map(); let nr = 0;
  port.onmessage = ({ data: d }) => { if (d.bereit) neben = { frag: (x, t, z) => new Promise((g, b) => { w.set(++nr, [g, b]); port.postMessage({ nr, x, t, z }) }) }; else if (d.fehler) { neben = null; for (const [, b] of w.values()) b(Error(d.fehler)); w.clear() } else { w.get(d.nr)?.[0](d.v); w.delete(d.nr) } };
  port.postMessage({ inhalt, teile });
}
function helfen(port) {
  let k = Promise.resolve();
  port.onmessage = ({ data: d }) => k = k.then(async () => {
    try {
      if (d.inhalt) { inhalt = d.inhalt; teile = d.teile; await rechenwerk(); bild = await oeffne('bild'); teile = null; port.postMessage({ bereit: true }); return }
      const v = await richtung(d.x, d.t, null, null, d.z); port.postMessage({ nr: d.nr, v }, [v.buffer]);
    } catch (e) { port.postMessage({ fehler: String(e?.message || e) }) }
  });
}

/* ---------- Die Rechnung ---------- */
const T = (d, f) => new ort.Tensor('float32', d, f), einsen = new Map();
const eins = n => { let e = einsen.get(n); if (!e) { if (einsen.size > 60) einsen.clear(); einsen.set(n, e = new Float32Array(n).fill(1)) } return e };
/* dieselbe Zufallsfolge wie im Bauskript: gleicher Satz, gleiche Betonung */
function rauschen(n, saat) {
  let a = saat >>> 0; const z = () => { a = a + 0x6D2B79F5 | 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296 };
  const o = new Float32Array(n + 1); for (let i = 0; i < n; i += 2) { const r = Math.sqrt(-2 * Math.log(1 - z())), w = 2 * Math.PI * z(); o[i] = r * Math.cos(w); o[i + 1] = r * Math.sin(w) } return o.subarray(0, n);
}
const saatVon = t => { let h = 2166136261; for (let i = 0; i < t.length; i++)h = Math.imul(h ^ t.charCodeAt(i), 16777619); return h >>> 0 };
const TAUSCH = { '–': '-', '‑': '-', '—': '-', '_': ' ', '“': '"', '”': '"', '„': '"', '‘': "'", '’': "'", '´': "'", '`': "'", '[': ' ', ']': ' ', '|': ' ', '/': ' ', '#': ' ', '→': ' ', '←': ' ' };
function zeichen(t, lang) {
  t = t.normalize('NFKD').replace(/[–‑—_“”„‘’´`[\]|/#→←]/g, c => TAUSCH[c]).replace(/[\u2600-\u27bf♥☆♡©\\]|[\ud800-\udfff]/g, '').replace(/ ([,.!?;:'])/g, '$1').replace(/\s+/g, ' ').trim();
  if (!/[.!?;:,'")\]}…]›?$/.test(t)) t += '.';
  /* fremd: welche Zeichen in einer anderen Sprache klingen sollen, ‹so› englisch, ‹it:so› italienisch. Alle Fassungen sind gleich lang, nur das Sprachkürzel ist ein anderes. */
  const orte = new Map(); let z = '', von = -1, spr = 'en'; t = t.replace(/‹(?!\p{Ll}{2}:)/gu, '‹en:'); for (let k = 0; k < t.length; k++) { const c = t[k]; if (c === '‹') { spr = t.slice(k + 1, k + 3); von = spr === lang || lang.length !== 2 ? -1 : z.length; k += 3 } else if (c === '›') { for (let i = von; von >= 0 && i < z.length; i++) { if (!orte.has(spr)) orte.set(spr, []); orte.get(spr).push(i + lang.length + 2) } von = -1 } else z += c }
  const ids = l => { const u = `<${l}>${z}</${l}>`; return BigInt64Array.from({ length: u.length }, (_, i) => BigInt(tafel[u.charCodeAt(i)] || 0)) };
  return { ids: ids(lang), fremd: [...orte].map(([l, stellen]) => ({ ids: ids(l), stellen })) };
}
/* Gleiches Tempo über alle Stücke: Der Taktgeber des Modells streut je Satz um acht Prozent, mal gehetzt, mal gedehnt. Aus Buchstaben und
   Kommas folgt, wie lange ein deutscher Satz dieser Stimmen im Mittel dauert; davon weicht er danach nur noch um drei ab. */
function takt(d, t, lang) {
  if (lang !== 'de') return d; const w = t.normalize('NFC').replace(/‹(?:\p{Ll}{2}:)?|›/gu, ''), soll = .786 + .0656 * (w.match(/[\p{L}\p{N}]/gu) || []).length + .134 * (w.match(/[,;:]\s/g) || []).length;
  return d * Math.max(.88, Math.min(1.15, (soll / d) ** .6));
}
/* eine Richtung des Schätzers; ohne Text und Klang ist es die Rechnung ohne Vorgabe */
async function richtung(x, t, text, klang, z) {
  const l = x.length / TIEF; let tx = text; if (!tx) { tx = new Float32Array(256 * z); for (let c = 0; c < 256; c++)tx.fill(leer.text0[c], c * z, (c + 1) * z) }
  const r = await bild.run({ x: T(x, [1, TIEF, l]), t: T(Float32Array.of(t), [1]), text: T(tx, [1, 256, z]), schl: T(klang ? leer.schl : leer.schl0, [1, 50, 256]), wert: T(klang || leer.wert0, [1, 50, 256]), xm: T(eins(l), [1, 1, l]), tm: T(eins(z), [1, 1, z]) });
  return r.v.data;
}
/* Zeitmodell: jeder Arbeitsgang kostet einen festen Teil und einen je Sekunde Ton (Millisekunden, aus miss()). „last“: wie viel langsamer es gerade geht */
const uhr = { voll: [0, 0], halb: [0, 0], ton: [0, 0], text: 0 }; let last = 1;
const plan = n => inhalt.rechnen[n], gang = (n, s) => uhr[n][0] + uhr[n][1] * s;
const kosten = (p, s) => last * (uhr.text + p.fuehrung.length * gang('voll', s) + (p.schritte - p.fuehrung.length) * gang('halb', s) + gang('ton', s));
const zeiten = () => { const p = plan('schnell'), fest = kosten(p, 0) / 1e3; return { fest, je: kosten(p, 1) / 1e3 - fest } };

/* „bis“: So lange reicht der Ton, der schon unterwegs ist. Bleibt genug Zeit, wird feiner gerechnet.
   Zu Beginn darf das Feine 150 ms kosten; grob wird es nur, wenn sonst mitten in der Antwort länger als eine halbe Sekunde Stille wäre. */
let runde = 0, bis = 0; const abbruch = Symbol('weg');
async function rechne(j) {
  const r = runde, v0 = inhalt.stimmen[j.stil] || inhalt.stimmen[0], st = stile[j.stil] || stile[0], hoehe = j.hoehe * (v0.hoehe || 1), start = performance.now(), z1 = { voll: 0, halb: 0, ton: 0, text: 0 }, noch = () => { if (!j.probe && (r !== runde || j.vor && schlange.length)) throw abbruch };
  const { text: gelesen, luft: ruhen } = satzzeichen(j.text, j.tempo), { ids, fremd } = zeichen(gelesen, j.lang), z = ids.length, it = new ort.Tensor('int64', ids, [1, z]), tm = T(eins(z), [1, 1, z]);
  /* Kurze Sätze bekommen bis zu drei Zehntelsekunden mehr Raum: In „Das hier ist …“ verschluckt sich die Stimme sonst, verstanden wurde „dass sie es“ */
  const d = takt((await dauer.run({ text_ids: it, style_dp: T(st.takt, [1, 8, 16]), text_mask: tm })).duration.data[0], gelesen, j.lang) + ruhen.reduce((n, l) => n + Math.min(.2, l[1]), 0), s = Math.max(.1, (d + .3 * Math.max(0, Math.min(1, (3.2 - d) / 1.2))) / j.tempo * hoehe);
  const lies = async t => (await textwerk.run({ text_ids: t, style_ttl: T(st.klang, [1, 50, 256]), text_mask: tm })).text_emb.data, text = await lies(it);
  /* fremde Wörter: derselbe Satz noch einmal in ihrer Sprache gelesen, übernommen werden nur ihre Stellen. So bleibt die Satzmelodie deutsch und ungeteilt. */
  for (const f of fremd) { const e = await lies(new ort.Tensor('int64', f.ids, [1, z])); for (let c = 0; c < 256; c++) for (const i of f.stellen) text[c * z + i] = e[c * z + i] }
  z1.text = performance.now() - start;
  const n = Math.floor(s * HZ), l = Math.ceil(n / BLOCK), frei = bis - performance.now(), p = plan(j.plan || (j.probe ? 'schnell' : j.vor || kosten(plan('gut'), s) < Math.max(frei * .8, kosten(plan('schnell'), s) + 150) ? 'gut' : frei > -200 && kosten(plan('schnell'), s) > frei + 500 ? 'eilig' : 'schnell')), g = new Set(p.fuehrung);
  const x = Float32Array.from(rauschen(TIEF * l, j.saat ?? inhalt.saaten?.[j.text] ?? saatVon(j.text))), punkt = i => { const u = i / p.schritte; return u + p.kurve * (Math.cos(Math.PI / 2 * u) - 1 + u) };
  for (let i = 0; i < p.schritte; i++) {
    await luft(); noch(); const u = performance.now(), t = punkt(i), h = punkt(i + 1) - t, mit = g.has(i); let a, b = null;
    if (mit && neben) { const w = neben.frag(x, t, z).catch(() => null); a = await richtung(x, t, text, st.klang, z); b = await w || await richtung(x, t, null, null, z) }
    else { a = await richtung(x, t, text, st.klang, z); if (mit) b = await richtung(x, t, null, null, z) }
    const k = p.kraft - 1; if (b) for (let q = 0; q < x.length; q++)x[q] += h * (a[q] + k * (a[q] - b[q])); else for (let q = 0; q < x.length; q++)x[q] += h * a[q];
    z1[mit ? 'voll' : 'halb'] += (performance.now() - u) / (mit ? p.fuehrung.length : p.schritte - p.fuehrung.length);
  }
  await luft(); noch(); const v = performance.now(), roh = (await tonwerk.run({ latent: T(x, [1, TIEF, l]) })).wav_tts.data.subarray(0, n); z1.ton = performance.now() - v;
  if (!Number.isFinite(roh[n >> 1])) throw Error('Rechenfehler');
  const rechen = performance.now() - start; if (!j.probe) last = last * .6 + .4 * Math.min(5, Math.max(.3, rechen * last / kosten(p, s)));
  const fertig = schliff(roh, hoehe, j.hz, v0.waerme);
  return { ...dehne(fertig.ton, j.hz, fertig.pausen, ruhen, buchstaben(j.text)), hz: fertig.hz, rechen: Math.round(rechen), schritte: p.schritte, ...(j.probe && { zeiten: z1, dauer: s }) };
}

/* ---------- Schliff: Stille ab, Lautstärke angleichen, auf die Abtastrate des Geräts bringen ---------- */
let sinc = null; const NULLEN = 12, FEIN = 256;
/* sanfter Regler: hebt oder senkt alles unter (tief) oder über (hoch) einer Frequenz um einige Dezibel */
function regler(x, hz, f, db, hoch) {
  const A = 10 ** (db / 40), w = 2 * Math.PI * f / hz, c = Math.cos(w), q = 2 * Math.sqrt(A) * Math.sin(w) * Math.SQRT1_2, v = hoch ? -1 : 1, p = A + 1, m = A - 1;
  const n = p + v * m * c + q, b0 = A * (p - v * m * c + q) / n, b1 = v * 2 * A * (m - v * p * c) / n, b2 = A * (p - v * m * c - q) / n, a1 = -v * 2 * (m + v * p * c) / n, a2 = (p + v * m * c - q) / n;
  for (let i = 0, s = 0, u = 0; i < x.length; i++) { const e = x[i], y = b0 * e + s; s = b1 * e - a1 * y + u; u = b2 * e - a2 * y; x[i] = y }
}
function schliff(roh, hoehe, hz, waerme) {
  if (waerme) { roh = roh.slice(); regler(roh, HZ, 250, waerme[0], false); regler(roh, HZ, 4500, waerme[1], true) }
  const f = 220, m = Math.floor(roh.length / f), e = new Float32Array(m); let max = 0;
  for (let i = 0; i < m; i++) { let q = 0; for (let k = i * f; k < (i + 1) * f; k++)q += roh[k] * roh[k]; e[i] = Math.sqrt(q / f); if (e[i] > max) max = e[i] }
  let q = 0, c = 0; for (const v of e) if (v > max * .12) { q += v * v; c++ }
  const rms = Math.sqrt(q / Math.max(1, c)); let spitze = 0; for (const v of roh) { const a = Math.abs(v); if (a > spitze) spitze = a }
  const g = Math.min(Math.max(.6, Math.min(3, (.19 / (rms || 1)) ** .75)), .93 / (spitze || 1)), still = .0042 / g;
  let a = 0, b = m - 1; while (a < b && e[a] < still) a++; while (b > a && e[b] < still) b--;
  a = Math.max(0, a - 6) * f; b = Math.min(roh.length, (b + 14) * f);
  const schritt = HZ * hoehe / hz, aus = new Float32Array(Math.max(1, Math.floor((b - a) / schritt)));
  if (Math.abs(schritt - 1) < 1e-6) aus.set(roh.subarray(a, a + aus.length)); else {
    if (!sinc) { sinc = new Float32Array(NULLEN * FEIN + 2); for (let i = 0; i < sinc.length; i++) { const x = i / FEIN; sinc[i] = x >= NULLEN ? 0 : (x ? Math.sin(Math.PI * x) / (Math.PI * x) : 1) * (.5 + .5 * Math.cos(Math.PI * x / NULLEN)) } }
    const eng = Math.min(1, 1 / schritt) * .97, weit = Math.ceil(NULLEN / eng);
    for (let i = 0; i < aus.length; i++) { const o = a + i * schritt, u = Math.floor(o); let y = 0; for (let k = Math.max(0, u - weit + 1), bis = Math.min(roh.length - 1, u + weit); k <= bis; k++) { const w = Math.abs(o - k) * eng * FEIN, v = w | 0; if (v < NULLEN * FEIN) y += roh[k] * (sinc[v] + (sinc[v + 1] - sinc[v]) * (w - v)) } aus[i] = y * eng }
  }
  const blende = Math.min(aus.length >> 1, hz * .006 | 0); for (let i = 0; i < aus.length; i++)aus[i] *= g; for (let i = 0; i < blende; i++) { aus[i] *= i / blende; aus[aus.length - 1 - i] *= i / blende }
  /* Atempausen im Satz: daran richtet sich der Untertitel aus */
  const pausen = [], zeit = i => (i * f - a) / HZ / hoehe; for (let i = Math.ceil(a / f) + 20, v = -1, ende = Math.floor(b / f) - 20; i < ende; i++) { if (e[i] < still) { if (v < 0) v = i } else if (v >= 0) { if (i - v >= 14) pausen.push([zeit(v), zeit(i)]); v = -1 } }
  return { ton: aus, hz, pausen };
}

/* Satzzeichen sollen zu hören sein. Das Modell liest über ein Komma meist hinweg, über ein Semikolon nicht: gemessen eine Pause an jedem zweiten Komma gegen
   eine an jedem. Also bekommt es Semikolons zu lesen und je Zeichen etwas mehr Zeit; dehne() bringt die Pause danach auf ihr Maß.
   Ein einzelnes Wort zwischen zwei Zeichen, eine Anrede oder ein Glied einer Aufzählung, behält sein Komma und eine kurze Pause.
   Heraus: der Text für das Modell und zu jedem Zeichen [Buchstaben davor, Sekunden Pause] */
const RUHIG = 1.12, NEBEN = /^(?:dass|ob|weil|wenn|wie|was|wo|wer|als|denn|der|die|das|dem|den|deren|dessen|welche[rnms]?|damit|sodass|obwohl|bevor|nachdem|während)(?![\p{L}])/iu;
const buchstaben = t => (t.replace(/‹(?:\p{Ll}{2}:)?/gu, '').match(/[\p{L}\p{N}]/gu) || []).length;
function satzzeichen(t, tempo = RUHIG) {
  const mass = Math.max(.8, Math.min(1.3, Math.sqrt(RUHIG / tempo))), luft = [], buch = i => buchstaben(t.slice(0, i));
  const text = t.replace(/([.!?…]+|[,;:])([›"“”)\]]*)\s+(?=\S)|\s[–—-]\s+(?=\S)/gu, (a, z, zu, i) => {
    const nach = t.slice(i + a.length), k = z ? z.at(-1) : '–'; if (/[.…]/.test(k) && /^[‹„"“(]?\p{Ll}/u.test(nach) || k === '.' && /(?<!\p{L})(?:\p{L}|Dr|St|Nr|Prof)$/u.test(t.slice(0, i))) return a;
    const wort = /^[‹„"“(]?[^\s,;.:!?]+›?[,;.:!?]/u.test(nach) || k === ',' && !/\s/.test(t.slice(0, i).split(/[.!?…:;]\s/).at(-1).split(', ').at(-1).trim()) && /,/.test(t.slice(0, i).split(/[.!?…:;]\s/).at(-1));
    const s = /[.!]/.test(k) ? .46 : k === '…' ? .5 : k === '?' ? .52 : k === ':' ? .32 : k === ',' ? wort ? .12 : NEBEN.test(nach.replace(/^[‹„"“(]/, '')) ? .17 : .22 : .26;
    luft.push([buch(i), s * mass]); return k === ',' && !wort ? ';' + (zu || '') + ' ' : a;
  });
  return { text, luft };
}
/* Welche Stille gehört zu welchem Zeichen? Verglichen wird, wie viel bis dahin gesprochen ist, mit dem Anteil der Buchstaben davor; die Reihenfolge bleibt.
   Findet sich zu einem Zeichen keine Stille, bleibt die Stelle, wie sie ist: Eine Pause mitten im Wort klänge schlimmer als keine. */
function zuordnen(pausen, luft, laenge, buchstaben) {
  let still = 0; const ort = pausen.map(([a, b]) => { const o = a - still; still += b - a; return o }), rede = Math.max(.1, laenge - still), P = pausen.length, L = luft.length;
  const W = Array.from({ length: P + 1 }, () => new Float64Array(L + 1).fill(1e9)), H = Array.from({ length: P + 1 }, () => new Uint8Array(L + 1)); W[0][0] = 0;
  for (let i = 0; i <= P; i++) for (let k = 0; k <= L; k++) {
    if (i && W[i - 1][k] + .1 + (pausen[i - 1][1] - pausen[i - 1][0]) < W[i][k]) { W[i][k] = W[i - 1][k] + .1 + pausen[i - 1][1] - pausen[i - 1][0]; H[i][k] = 1 }
    if (k && W[i][k - 1] + .55 < W[i][k]) { W[i][k] = W[i][k - 1] + .55; H[i][k] = 2 }
    if (i && k) { const w = W[i - 1][k - 1] + Math.abs(ort[i - 1] - luft[k - 1][0] / buchstaben * rede); if (w < W[i][k]) { W[i][k] = w; H[i][k] = 3 } }
  }
  const m = new Map(); for (let i = P, k = L; i || k;) { const h = H[i][k]; if (h === 3) m.set(--i, --k); else if (h === 1) i--; else k-- } return m;
}
function dehne(ton, hz, pausen, luft, buchstaben) {
  if (!luft.length || !pausen.length) return { ton, pausen };
  const mehr = new Map(); for (const [i, k] of zuordnen(pausen, luft, ton.length / hz, buchstaben)) { const fehlt = Math.round((luft[k][1] - (pausen[i][1] - pausen[i][0])) * hz); if (fehlt > 0) mehr.set(i, fehlt) }
  let n = 0; for (const v of mehr.values()) n += v; if (!n) return { ton, pausen };
  const aus = new Float32Array(ton.length + n), neu = [], weich = Math.round(hz * .008); let von = 0, dazu = 0;
  pausen.forEach(([a, b], i) => {
    const v = mehr.get(i); if (!v) { neu.push([a + dazu / hz, b + dazu / hz]); return }
    const m = Math.min(ton.length, Math.round((a + b) / 2 * hz)); aus.set(ton.subarray(von, m), von + dazu);
    for (let k = 0; k < weich; k++) { if (m - 1 - k >= von) aus[m - 1 - k + dazu] *= k / weich }
    neu.push([a + dazu / hz, b + (dazu + v) / hz]); dazu += v; von = m;
  });
  aus.set(ton.subarray(von), von + dazu); return { ton: aus, pausen: neu };
}

/* ---------- Reihenfolge ---------- */
const schlange = [], spaeter = [], vorrat = new Map(); let laeuft = false;
const name = j => [j.stil, j.tempo.toFixed(2), j.hoehe.toFixed(3), j.hz, j.lang, j.text].join('|');
const liefere = (j, e) => { const ton = e.ton.slice(), n = performance.now(); bis = Math.max(bis, n) + ton.length / e.hz * 1e3; melde('ton', { ...e, id: j.id, ton, ...zeiten() }, [ton.buffer]) };
async function laufe() {
  if (laeuft) return; laeuft = true;
  try {
    for (let j; j = schlange.shift() || spaeter.shift();) {
      const n = name(j), da = vorrat.get(n); if (j.vor && da) continue; if (da) { liefere(j, { ...da, rechen: 0 }); continue }
      try { const e = await rechne(j); if (j.vor || j.text.length < 28) { if (vorrat.size > 160) vorrat.delete(vorrat.keys().next().value); vorrat.set(n, e) } j.vor ? melde('hat', { text: j.text }) : liefere(j, e) }
      catch (e) { if (e === abbruch) { if (j.vor) spaeter.unshift(j) } else if (!j.vor) melde('fehler', { id: j.id, text: String(e?.message || e) }) }
      await luft();
    }
  } finally { laeuft = false }
  melde('ruhe');
}
onmessage = async ({ data: d }) => {
  if (d.art === 'laden') { try { await laden(d) } catch (e) { melde('fehler', { text: String(e?.message || e) }) } }
  else if (d.art === 'neben') helfen(d.port);
  else if (d.art === 'sprich') { schlange.push(d); laufe() }
  else if (d.art === 'vorrat') { spaeter.length = 0; spaeter.push(...d.texte.map(text => ({ ...d, text, vor: true }))); laufe() }
  else if (d.art === 'weg') { runde++; bis = 0; schlange.length = 0 }
  else if (d.art === 'miss') { if (!laeuft) { try { await miss() } catch { } laufe() } }
};
