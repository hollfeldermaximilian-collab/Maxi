/* Auge: rechnet im Hintergrund auf diesem Gerät, kein Bild verlässt es. Aus einem beliebigen Bild wird eine Gestalt für den Schwarm.
   herein   laden {wo}                 Bausteine holen, prüfen, behalten
            bild {id,bild,n}           bild: Blob oder ImageBitmap, n: Zahl der Punkte
            netz {id,teile,n}          volles 3D: Dreiecksnetz abtasten
            halt {id}                  dieses Ergebnis wird nicht mehr gebraucht
   heraus   stand {da,ganz} · bereit {womit} · schritt {id,was} · gestalt {id,g,mass,art,zeit} · fehler {id?,text} */
import * as ort from './ort.js';
/*GESTALT*/
const melde = (art, o = {}, t = []) => postMessage({ art, ...o }, t), weg = new Set();
let teile = null, womit = '', S = {}, reihe = Promise.resolve();

/* ---------- Laden: jeder Baustein liegt unter seiner Prüfsumme im Lager ---------- */
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function laden(wo) {
  const inhalt = await fetch(wo + 'inhalt.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw Error('Das Auge fehlt'); return r.json() });
  const L = await caches.open('leo-auge').catch(() => null), fach = t => new URL('/leo-auge/' + t.sha256, location.origin === 'null' ? 'https://leo.invalid' : location.origin).href, soll = new Set(inhalt.teile.map(fach));
  for (const q of await L?.keys().catch(() => []) || []) if (!soll.has(q.url)) await L.delete(q).catch(() => { });
  let da = 0; const B = {};
  await Promise.all(inhalt.teile.map(async t => {
    let b = await L?.match(fach(t)).then(r => r?.arrayBuffer()).catch(() => null);
    if (b?.byteLength === t.bytes) { da += t.bytes; melde('stand', { da, ganz: inhalt.bytes }) }
    else {
      const r = await fetch(wo + t.datei); if (!r.ok) throw Error('Ein Baustein des Auges fehlt');
      const l = r.body.getReader(), z = new Uint8Array(t.bytes); let n = 0;
      for (; ;) { const { done, value } = await l.read(); if (done) break; if (n + value.length > z.length) throw Error('Ein Baustein des Auges ist beschädigt'); z.set(value, n); n += value.length; da += value.length; melde('stand', { da, ganz: inhalt.bytes }) }
      if (n !== t.bytes || self.crypto?.subtle && hex(await crypto.subtle.digest('SHA-256', z)) !== t.sha256) throw Error('Ein Baustein des Auges ist beschädigt');
      b = z.buffer; await L?.put(fach(t), new Response(z)).catch(() => { })
    }
    B[t.datei] = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
  }));
  ort.env.wasm.wasmBinary = B['ort.wasm']; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) >> 1)) : 1; ort.env.logLevel = 'error';
  let chip = null; try { chip = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }) } catch { }
  if (chip?.info?.isFallbackAdapter || chip?.isFallbackAdapter) chip = null;
  const auf = async p => { const s = {}; for (const n of ['frei', 'tiefe']) s[n] = await ort.InferenceSession.create(B[n + '.wasm'], { executionProviders: p, graphOptimizationLevel: 'all' }); return s };
  try { if (!chip) throw 0; S = await auf(['webgpu', 'wasm']); womit = 'webgpu'; await probe() } catch (e) { if (chip) console.warn('Auge ohne Grafikchip: ' + (e.message || e)); S = await auf(['wasm']); womit = 'wasm' }
  teile = 1; melde('bereit', { womit })
}
/* ein leerer Durchgang: Der erste ist immer der langsamste und zeigt, ob der Chip richtig rechnet */
async function probe() { const n = leinwand(64, 64); n[1].fillStyle = '#fff'; n[1].fillRect(16, 16, 32, 32); const a = await rechne('frei', n[0], 320, 320, 1); if (!(a.max > a.min)) throw Error('falsches Ergebnis'); await rechne('tiefe', n[0], 252, 252) }

/* ---------- Rechnen ---------- */
const leinwand = (w, h) => { const c = new OffscreenCanvas(w, h); return [c, c.getContext('2d', { willReadFrequently: true })] };
const M = [.485, .456, .406], A = [.229, .224, .225];
async function rechne(netz, bild, w, h, spitze) {
  const [, x] = leinwand(w, h); x.imageSmoothingQuality = 'high'; x.drawImage(bild, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data, n = w * h, t = new Float32Array(3 * n); let m = 255;
  if (spitze) { m = 1; for (let i = 0; i < d.length; i++) if (i % 4 < 3 && d[i] > m) m = d[i] }
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) t[c * n + i] = (d[i * 4 + c] / m - M[c]) / A[c];
  const s = S[netz], r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, h, w]) }), v = r[s.outputNames[0]].data; let min = 1 / 0, max = -1 / 0;
  for (const u of v) { if (u < min) min = u; if (u > max) max = u } return { v, w, h, min, max }
}
/* Werte weich auf eine andere Größe bringen */
function dehnen({ v, w, h }, W, H) { const o = new Float32Array(W * H); for (let y = 0; y < H; y++) { const q = Math.min(h - 1.001, Math.max(0, (y + .5) * h / H - .5)), b = q | 0, g = q - b; for (let x = 0; x < W; x++) { const p = Math.min(w - 1.001, Math.max(0, (x + .5) * w / W - .5)), a = p | 0, f = p - a, k = b * w + a; o[y * W + x] = (v[k] * (1 - f) + v[k + 1] * f) * (1 - g) + (v[k + w] * (1 - f) + v[k + w + 1] * f) * g } } return o }
const tiefenmass = (w, h) => { const l = womit === 'webgpu' ? 518 : 322, s = l / Math.max(w, h), r = v => Math.max(14, Math.round(v * s / 14) * 14); return [r(w), r(h)] };
async function tiefe(bild) { const [w, h] = tiefenmass(bild.width, bild.height); return dehnen(await rechne('tiefe', bild, w, h), bild.width, bild.height) }

/* Freistellen. Bilder mit durchsichtigem Grund gelten schon als freigestellt. Ergibt sich kein klarer Gegenstand, etwa bei einer Landschaft, zählt alles, was nicht weit hinten liegt. */
async function freistellen(quelle) {
  const b = quelle instanceof Blob ? await createImageBitmap(quelle, { imageOrientation: 'from-image' }) : quelle, s = Math.min(1, 640 / Math.max(b.width, b.height)), w = Math.max(8, Math.round(b.width * s)), h = Math.max(8, Math.round(b.height * s)), [c, x] = leinwand(w, h);
  x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, w, h); b.close?.(); const D = x.getImageData(0, 0, w, h), n = w * h; let leer = 0, art = 'gegenstand', d = null; for (let i = 3; i < D.data.length; i += 4) if (D.data[i] < 128) leer++;
  if (leer < n * .02) {
    const m = await rechne('frei', c, 320, 320, 1), g = dehnen(m, w, h), k = m.max - m.min || 1; let da = 0; for (let i = 0; i < n; i++) { g[i] = Math.min(1, Math.max(0, (g[i] - m.min) / k)); if (g[i] > .5) da++ }
    if (m.max < .3 || da < n * .02) { art = 'szene'; d = await tiefe(c); let a = 1 / 0, e = -1 / 0; for (const v of d) { if (v < a) a = v; if (v > e) e = v } for (let i = 0; i < n; i++) g[i] = (d[i] - a) / (e - a || 1) > .08 ? 1 : 0 }
    else haupt(g, w, h);
    for (let i = 0; i < n; i++) D.data[i * 4 + 3] = 255 * g[i]
  }
  let x0 = w, y0 = h, x1 = -1, y1 = -1; for (let y = 0; y < h; y++) for (let q = 0; q < w; q++) if (D.data[(y * w + q) * 4 + 3] > 127) { if (q < x0) x0 = q; if (q > x1) x1 = q; if (y < y0) y0 = y; if (y > y1) y1 = y }
  if (x1 - x0 < 6 || y1 - y0 < 6) throw Error('Auf dem Bild ist kein Gegenstand zu erkennen'); x0 = Math.max(0, x0 - 4); y0 = Math.max(0, y0 - 4); x1 = Math.min(w - 1, x1 + 4); y1 = Math.min(h - 1, y1 + 4); x.putImageData(D, 0, 0); return { bild: x.getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1), art }
}
/* lose Reste neben dem Gegenstand fallen weg: Es bleibt, was mindestens ein Achtel so groß ist wie das größte Stück */
function haupt(g, w, h) { const n = w * h, F = new Int32Array(n), K = [0], Q = new Int32Array(n); for (let i = 0; i < n; i++) { if (g[i] < .5 || F[i]) continue; const f = K.length; let a = 0, e = 0; Q[e++] = i; F[i] = f; while (a < e) { const j = Q[a++], x = j % w; for (const k of [x ? j - 1 : -1, x < w - 1 ? j + 1 : -1, j - w, j + w]) if (k >= 0 && k < n && !F[k] && g[k] >= .5) { F[k] = f; Q[e++] = k } } K.push(e) } const m = Math.max(...K) / 8; for (let i = 0; i < n; i++) if (F[i] && K[F[i]] < m) g[i] = 0 }

async function ausBild({ id, bild, n }) {
  const t0 = performance.now(), { bild: B, art } = await freistellen(bild), t1 = performance.now(); if (weg.has(id)) return; melde('schritt', { id, was: 'frei' });
  /* grauer Grund: So verwirrt das alte Umfeld die Tiefe nicht */
  const [r, x] = leinwand(B.width, B.height), [c, y] = leinwand(B.width, B.height); x.putImageData(B, 0, 0); y.fillStyle = '#808080'; y.fillRect(0, 0, c.width, c.height); y.drawImage(r, 0, 0);
  let d; try { d = await tiefe(c); const q = []; for (let i = 0; i < d.length; i += 3) if (B.data[i * 4 + 3] > 200) q.push(d[i]); q.sort((a, b) => a - b); const a = q[q.length * .005 | 0], e = q[q.length * .995 | 0]; if (!(e > a)) throw 0; d = d.map(v => Math.min(1, Math.max(0, (v - a) / (e - a)))) } catch { d = GESTALT.woelben(B) }
  const t2 = performance.now(); if (weg.has(id)) return; melde('schritt', { id, was: 'tiefe' });
  /* flache Dinge (Bilder, Schilder) nicht aufblasen */
  const g = GESTALT.ausBild(B, d, n, { tief: art === 'szene' ? .7 : .55 }), mass = GESTALT.rahmen(g.orte).mass;
  melde('gestalt', { id, g, mass, art, zeit: [t1 - t0, t2 - t1, performance.now() - t2].map(Math.round) }, [g.orte.buffer, g.farben.buffer, g.normalen.buffer])
}

onmessage = ({ data: d }) => {
  if (d.art === 'halt') { weg.add(d.id); return }
  if (d.art === 'laden') { laden(d.wo).catch(e => melde('fehler', { text: e.message || String(e) })); return }
  const f = d.art === 'bild' ? ausBild : ({ id, teile, n }) => { const g = GESTALT.ausNetz(teile, n); melde('gestalt', { id, g, mass: GESTALT.rahmen(g.orte).mass, art: 'netz', zeit: [] }, [g.orte.buffer, g.farben.buffer, g.normalen.buffer]) };
  reihe = reihe.then(() => weg.has(d.id) ? 0 : f(d)).catch(e => melde('fehler', { id: d.id, text: e.message || String(e) })).then(() => weg.delete(d.id))
};
