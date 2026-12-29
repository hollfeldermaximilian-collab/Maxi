/* Ions Gehör: rechnet im Hintergrund auf diesem Gerät. Kein Laut verlässt den Rechner, nichts wird abgelegt.
   herein   laden {wo}                    Dateien holen, prüfen, behalten, Modelle öffnen
            auf {nr,rate,quelle}          ein Mikrofon anschließen: Pakete von 20 ms kommen über den Port
            zu                            Schluss; fertig {} gibt vorher noch den angefangenen Satz heraus
            woerter {liste}               [[Wort,Gewicht],…]: Namen, die es sonst verschreibt
   heraus   stand {da,ganz} · bereit {tempo} · text {nr,text,fertig,sicher} · pegel {wert} · aus {nr} · fehler {text}
   In Stille wird nicht gerechnet. Spricht jemand, wächst der Text etwa viermal je Sekunde; nach einer kurzen Pause ist der Satz fertig. */
import * as ort from './ort.js';
import { erkenner } from './kern.js';

const melde = (art, o = {}) => postMessage({ art, ...o }), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
let E = null, liste = [], inhalt, teile;

/* ---------- Laden ---------- wie bei der Stimme: Jeder Teil liegt unter seiner Prüfsumme im Lager */
const fach = t => new URL('/ion-gehoer/' + t.sha256, location.origin === 'null' ? 'https://ion.invalid' : location.origin).href;
async function lager() { try { const c = await caches.open('ion-gehoer'), soll = new Set(inhalt.teile.map(fach)); for (const q of await c.keys()) if (!soll.has(q.url)) await c.delete(q); return c } catch { return null } }
async function holeTeil(wo, t, c, fort) {
  const alt = await c?.match(fach(t)).catch(() => null); if (alt) { const b = await alt.blob(); if (b.size === t.bytes) { fort(t.bytes); return b } }
  const r = await fetch(new URL(t.datei, wo)); if (!r.ok) throw Error(`${t.datei}: ${r.status}`); const l = r.body.getReader(), s = []; let n = 0;
  for (; ;) { const { done, value } = await l.read(); if (done) break; s.push(value); n += value.length; fort(value.length) }
  const b = new Blob(s); if (n !== t.bytes || hex(await crypto.subtle.digest('SHA-256', await b.arrayBuffer())) !== t.sha256) throw Error(`${t.datei}: Prüfsumme stimmt nicht`);
  try { await c?.put(fach(t), new Response(b)) } catch { } return b;
}
async function stueck(n) {
  const s = inhalt.stuecke[n], l = []; let ab = s.ab, rest = s.bytes;
  teile.forEach((b, i) => { const d = inhalt.teile[i].daten; if (ab < d && rest > 0) { const m = Math.min(rest, d - ab), v = b.size - d + ab; l.push(b.slice(v, v + m)); rest -= m; ab = 0 } else ab -= d });
  const r = await new Response(new Blob(l).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer(); if (r.byteLength !== s.roh) throw Error(n + ': unvollständig'); return new Uint8Array(r);
}
async function laden({ wo }) {
  const r = await fetch(new URL('inhalt.json', wo), { cache: 'no-cache' }); if (!r.ok) throw Error('nicht da'); inhalt = await r.json();
  const c = await lager(); let da = 0, zuletzt = 0; const fort = n => { da += n; const j = performance.now(); if (j - zuletzt > 120 || da >= inhalt.bytes) { zuletzt = j; melde('stand', { da, ganz: inhalt.bytes }) } };
  teile = []; for (let i = 0; i < inhalt.teile.length; i += 2) teile.push(...await Promise.all(inhalt.teile.slice(i, i + 2).map(t => holeTeil(wo, t, c, fort))));
  ort.env.logLevel = 'error'; Object.assign(ort.env.wasm, { numThreads: 1, proxy: false, wasmBinary: await stueck('wasm') });
  const e = await erkenner(ort, { kodierer: await stueck('kodierer'), dekodierer: await stueck('dekodierer'), verbinder: await stueck('verbinder'), zeichen: new TextDecoder().decode(await stueck('zeichen')) }); teile = null;
  await e.warm(); const s = performance.now(); await e.warm(); await e.warm(); e.woerter(liste); E = e; melde('bereit', { tempo: (performance.now() - s) / 2 }); arbeite();
}

/* ---------- Auf 16 kHz bringen ---------- gefensterte Sinc-Funktion in 64 Zwischenstellungen */
function wandler(rate) {
  const schritt = rate / 16000, N = Math.ceil(8 * Math.max(1, schritt)), g = Math.min(1, 16000 / rate) * .92, F = []; let rest = new Float32Array(2 * N), ort = 0;
  for (let p = 0; p < 64; p++) { const z = new Float32Array(2 * N); let s = 0; for (let i = 0; i < 2 * N; i++) { const t = i - N + 1 - p / 64, a = Math.PI * t * g; s += z[i] = Math.abs(t) < N ? (Math.abs(a) < 1e-6 ? 1 : Math.sin(a) / a) * (.5 + .5 * Math.cos(Math.PI * t / N)) : 0 } for (let i = 0; i < 2 * N; i++)z[i] /= s; F.push(z) }
  return x => { const y = new Float32Array(rest.length + x.length), o = []; y.set(rest); y.set(x, rest.length); while (Math.floor(ort) + 2 * N <= y.length) { const i = Math.floor(ort), z = F[Math.floor((ort - i) * 64)]; let s = 0; for (let k = 0; k < 2 * N; k++)s += y[i + k] * z[k]; o.push(s); ort += schritt } const ab = Math.min(y.length, Math.floor(ort)); rest = y.slice(ab); ort -= ab; return Float32Array.from(o) };
}

/* ---------- Zuhören ---------- Stücke von 20 ms. Der Grund ist der leiseste Wert der letzten drei Sekunden, lauter als das Dreifache heißt: Da spricht jemand. */
const STUECK = 320, VOR = 20, STILLE = 26, LANG = 900;
let m = null;
function auf({ nr, rate, quelle }) {
  zu(); const j = m = { nr, port: quelle, wandle: wandler(rate), rest: new Float32Array(0), vorrat: [], neu: [], satz: null, still: 0, laut: 0, seit: 0, gemeldet: '', fenster: [], tief: 1, grund: .002, ende: false, z: 0 };
  quelle.onmessage = ({ data: x }) => { if (m === j) { ton(j, j.wandle(x)); arbeite() } };
}
function zu() { if (m) { m.port.onmessage = null; m.port.close(); m = null } }
function ton(j, x) {
  const y = new Float32Array(j.rest.length + x.length); y.set(j.rest); y.set(x, j.rest.length); let i = 0;
  for (; i + STUECK <= y.length; i += STUECK) {
    const s = y.slice(i, i + STUECK); let e = 0, v = s[0]; for (const q of s) { const d = q - .7 * v; e += d * d; v = q } e = Math.sqrt(e / STUECK);
    j.tief = Math.min(j.tief, e); if (++j.z % 25 === 0) { j.fenster.push(j.tief); j.tief = 1; if (j.fenster.length > 6) j.fenster.shift(); j.grund = Math.max(4e-4, Math.min(...j.fenster)) }
    if (j.z % 4 === 0) melde('pegel', { wert: Math.min(1, e * 9) });
    const da = e > Math.max(.0012, j.grund * (j.offen ? 2.2 : 3)); j.laut = da ? j.laut + 1 : Math.max(0, j.laut - .5); j.still = da ? 0 : j.still + 1;
    if (!j.offen) { j.vorrat.push(s); if (j.vorrat.length > VOR) j.vorrat.shift(); if (j.laut >= 3) { j.offen = true; j.seit = 0; j.neu.push({ an: true }, ...j.vorrat); j.vorrat = [] } }
    else { j.neu.push(s); j.seit++; if (j.still >= STILLE || j.seit > LANG && j.still >= 8 || j.seit > LANG * 1.5) { j.offen = false; j.laut = 0; j.neu.push({ ende: true }) } }
  }
  j.rest = y.slice(i);
}
let laeuft = false;
async function arbeite() {
  if (laeuft || !E) return; laeuft = true;
  try {
    for (let j = m; j && j === m; j = m) {
      if (!j.neu.length) { if (j.ende) { const n = j.nr; if (j.offen) { j.offen = false; j.neu.push({ ende: true }); continue } zu(); melde('aus', { nr: n }) } break }
      /* erst alles einsammeln, was schon da ist, dann einmal rechnen */
      let ende = false, dazu = 0; while (j.neu.length) { const s = j.neu.shift(); if (s.an) { j.satz = E.satz(); j.gemeldet = ''; j.offenSeit = 0 } else if (s.ende) { ende = true; break } else if (j.satz) { j.satz.gib(s); dazu++ } }
      if (!j.satz) continue; j.offenSeit = (j.offenSeit || 0) + dazu; if (!ende && j.offenSeit < 11) break; j.offenSeit = 0;
      const r = await j.satz.rechne(ende); if (m !== j) continue; if (r.text !== j.gemeldet || ende && r.text) { j.gemeldet = r.text; melde('text', { nr: j.nr, text: r.text, fertig: ende, sicher: r.sicher }) } if (ende) j.satz = null;
    }
  } catch (e) { melde('fehler', { text: String(e?.message || e) }) } finally { laeuft = false }
  if (m?.neu.some(s => s.ende) || m?.ende && m.neu.length) arbeite();
}
onmessage = ({ data: d }) => {
  if (d.art === 'laden') laden(d).catch(e => melde('fehler', { text: String(e?.message || e) }));
  else if (d.art === 'auf') { auf(d); arbeite() } else if (d.art === 'zu') zu();
  else if (d.art === 'fertig') { if (m) { m.ende = true; if (!E) { const n = m.nr; zu(); melde('aus', { nr: n }) } else arbeite() } }
  else if (d.art === 'woerter') { liste = d.liste; E?.woerter(liste) }
};
