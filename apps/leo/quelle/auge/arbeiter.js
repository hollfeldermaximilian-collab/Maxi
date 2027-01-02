/* Auge: rechnet im Hintergrund auf diesem Gerät, kein Bild verlässt es. Aus einem beliebigen Bild wird eine Gestalt für den Schwarm.
   herein   laden {wo,jeder,lager,eng,holen}  Bausteine holen, prüfen, behalten (nicht bei lager:false, dort liegen sie schon auf dem Gerät); eng: mit wenig Speicher auskommen; holen: nur ins Lager legen, dann heraus „geholt“;
                                jeder: auch ein nachgeahmter Grafikchip ist recht (nur zum Prüfen)
            bild {id,bild,n,kasten}    bild: Blob oder ImageBitmap, n: Zahl der Punkte, kasten: wo die Sache sitzt [links,oben,rechts,unten], Anteile 0 bis 1
            wie (bei bild): 'szene' nimmt das ganze Bild als Ansicht mit Tiefe, 'flach' löst Gezeichnetes und Zeichen vom einfarbigen Grund
            netz {id,teile,n}          volles 3D: Dreiecksnetz abtasten
            halt {id}                  dieses Ergebnis wird nicht mehr gebraucht
            streng (bei bild): Wird es nicht sauber, kommt keine Gestalt, sondern unsauber {id,guete}
   heraus   stand {da,ganz} · geholt · bereit {womit} · schritt {id,was} · gestalt {id,g,mass,sorte,guete,schnitt,zeit} · fehler {id?,text} */
import * as ort from './ort.js';
/*GESTALT*/
const melde = (art, o = {}, t = []) => postMessage({ art, ...o }, t), weg = new Set();
let teile = null, womit = '', S = {}, reihe = Promise.resolve(), wechsle = null;

/* ---------- Laden: jeder Baustein liegt unter seiner Prüfsumme im Lager ---------- */
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
/* Zwei Sätze Netze: die großen für den Grafikchip, die kleinen (acht Bit, halber Speicher) für den Prozessor. eng, für Handys: immer die kleinen, jedes erst geöffnet, wenn es gebraucht wird, und nie zwei Dateien zugleich im Speicher. Sonst wirft das Gerät die Seite hinaus. */
let offen = null;
async function laden({ wo, jeder, lager = true, eng, holen }) {
  const inhalt = await fetch(wo + 'inhalt.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw Error('Das Auge fehlt'); return r.json() }), T = Object.fromEntries(inhalt.teile.map(t => [t.datei, t]));
  const L = lager && self.caches ? await caches.open('leo-auge').catch(() => null) : null, fach = t => new URL('/leo-auge/' + t.sha256, location.origin === 'null' ? 'https://leo.invalid' : location.origin).href, soll = new Set(inhalt.teile.map(fach));
  for (const q of await L?.keys().catch(() => []) || []) if (!soll.has(q.url)) await L.delete(q).catch(() => { });
  let da = 0, ganz = 0; const mit = new Set, hier = new Map, dazu = N => { for (const n of N) if (!mit.has(n)) { mit.add(n); ganz += T[n].bytes } }, stand = z => { da += z; melde('stand', { da, ganz }) };
  const gib = async n => {
    const t = T[n], neu = !hier.has(n); if (hier.get(n)) return hier.get(n); let b = await L?.match(fach(t)).then(r => r?.arrayBuffer()).catch(() => null), fest = !!L;
    if (b?.byteLength === t.bytes) { if (neu) stand(t.bytes) }
    else {
      const r = await fetch(wo + t.datei); if (!r.ok) throw Error('Ein Baustein des Auges fehlt');
      const l = r.body.getReader(), z = new Uint8Array(t.bytes); let n = 0;
      for (; ;) { const { done, value } = await l.read(); if (done) break; if (n + value.length > z.length) throw Error('Ein Baustein des Auges ist beschädigt'); z.set(value, n); n += value.length; if (neu) stand(value.length) }
      if (n !== t.bytes || self.crypto?.subtle && hex(await crypto.subtle.digest('SHA-256', z)) !== t.sha256) throw Error('Ein Baustein des Auges ist beschädigt');
      b = z.buffer; await L?.put(fach(t), new Response(z)).catch(() => { fest = false })
    }
    hier.set(n, fest || !lager ? null : b); return b
  }, aus = async n => new Uint8Array(await new Response(new Blob([await gib(n)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const GROSS = ['frei.wasm', 'tiefe.wasm'], KLEIN = ['frei-klein.wasm', 'tiefe-klein.wasm'];
  let chip = null; if (!eng) { try { chip = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }) } catch { } if (!jeder && (chip?.info?.isFallbackAdapter || chip?.isFallbackAdapter)) chip = null }
  const N = ['ort.wasm', ...chip ? GROSS : KLEIN]; dazu(N); if (eng) for (const n of N) await gib(n); else await Promise.all(N.map(gib)); if (holen) { melde('geholt'); return }
  ort.env.wasm.wasmBinary = await aus('ort.wasm'); ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) >> 1)) : 1; ort.env.logLevel = 'error';
  const auf = async (n, p) => ort.InferenceSession.create(await aus(n), { executionProviders: p, graphOptimizationLevel: 'all', ...eng ? { enableCpuMemArena: false, enableMemPattern: false } : {} });
  const prozessor = async () => {
    for (const n in S) await S[n].release().catch(() => { }); S = {}; dazu(KLEIN); womit = 'wasm';
    offen = async n => { if (S[n]) return S[n]; return S[n] = await auf(n + '-klein.wasm', ['wasm']) }; await offen('frei'); if (!eng) await offen('tiefe')
  };
  wechsle = async () => { console.warn('Auge: Der Grafikchip verrechnet sich, ab jetzt rechnet der Prozessor.'); await prozessor(); melde('bereit', { womit }) };
  try { if (!chip) throw 0; for (const n of ['frei', 'tiefe']) S[n] = await auf(n + '.wasm', ['webgpu', 'wasm']); offen = async n => S[n]; womit = 'webgpu'; await probe() }
  catch (e) { if (chip) console.warn('Auge ohne Grafikchip: ' + (e.message || e)); await prozessor() }
  teile = 1; melde('bereit', { womit })
}
/* ein leerer Durchgang: Der erste ist immer der langsamste und zeigt, ob der Chip richtig rechnet */
async function probe() {
  const n = leinwand(320, 320), x = n[1]; x.fillStyle = '#3b6ea5'; x.fillRect(0, 0, 320, 320); x.fillStyle = '#e8b23a'; x.beginPath(); x.arc(160, 160, 80, 0, 7); x.fill();
  await rechne('frei', n[0], 320, 320, 1); const t = performance.now(), a = await rechne('frei', n[0], 320, 320, 1), dauer = performance.now() - t, m = (a.max + a.min) / 2, b = await rechne('tiefe', n[0], 518, 518);
  if (!(a.v[160 * 320 + 160] > m && a.v[9 * 320 + 9] < m && b.max > b.min)) throw Error('falsches Ergebnis'); if (dauer > 2500) throw Error('zu langsam')
}

/* ---------- Rechnen ---------- */
const leinwand = (w, h) => { const c = new OffscreenCanvas(w, h); return [c, c.getContext('2d', { willReadFrequently: true })] };
const M = [.485, .456, .406], A = [.229, .224, .225];
async function rechne(netz, bild, w, h, spitze) {
  const [, x] = leinwand(w, h); x.imageSmoothingQuality = 'high'; x.drawImage(bild, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data, n = w * h, t = new Float32Array(3 * n); let m = 255;
  if (spitze) { m = 1; for (let i = 0; i < d.length; i++) if (i % 4 < 3 && d[i] > m) m = d[i] }
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) t[c * n + i] = (d[i * 4 + c] / m - M[c]) / A[c];
  const s = await offen(netz), r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, h, w]) }), v = r[s.outputNames[0]].data; let min = 1 / 0, max = -1 / 0;
  for (const u of v) { if (!isFinite(u)) throw Error(UNSINN); if (u < min) min = u; if (u > max) max = u } return { v, w, h, min, max }
}
/* Mancher Grafikchip besteht die Probe und liefert bei anderen Bildmaßen trotzdem stellenweise keine Zahlen. Dann übernimmt ab hier der Prozessor, und dieses Bild kommt gleich noch einmal dran. */
const UNSINN = 'Die Bilderkennung hat sich verrechnet', sicher = async f => { try { return await f() } catch (e) { if (e.message !== UNSINN || womit !== 'webgpu') throw e; await wechsle(); return f() } };
/* Werte weich auf eine andere Größe bringen */
function dehnen({ v, w, h }, W, H) { const o = new Float32Array(W * H); for (let y = 0; y < H; y++) { const q = Math.min(h - 1.001, Math.max(0, (y + .5) * h / H - .5)), b = q | 0, g = q - b; for (let x = 0; x < W; x++) { const p = Math.min(w - 1.001, Math.max(0, (x + .5) * w / W - .5)), a = p | 0, f = p - a, k = b * w + a; o[y * W + x] = (v[k] * (1 - f) + v[k + 1] * f) * (1 - g) + (v[k + w] * (1 - f) + v[k + w + 1] * f) * g } } return o }
const tiefenmass = (w, h) => { const l = womit === 'webgpu' ? 518 : 322, s = l / Math.max(w, h), r = v => Math.max(14, Math.round(v * s / 14) * 14); return [r(w), r(h)] };
const tiefe = bild => sicher(async () => { const [w, h] = tiefenmass(bild.width, bild.height); return dehnen(await rechne('tiefe', bild, w, h), bild.width, bild.height) });

/* Den groben Umriss an die echten Kanten des Bildes legen (geführter Filter über die drei Farben): Streben, Ohren und Räder werden scharf statt rundgelutscht */
function anlegen(g, D, w, h, r, eps = 4e-4) {
  const n = w * h, neu = () => new Float32Array(n), zeile = new Float64Array(Math.max(w, h) + 1);
  const mittel = q => { const a = neu(), o = neu(); for (let y = 0; y < h; y++) { const k = y * w; for (let x = 0; x < w; x++) zeile[x + 1] = zeile[x] + q[k + x]; for (let x = 0; x < w; x++) { const l = x > r ? x - r : 0, e = x + r < w ? x + r + 1 : w; a[k + x] = (zeile[e] - zeile[l]) / (e - l) } } for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) zeile[y + 1] = zeile[y] + a[y * w + x]; for (let y = 0; y < h; y++) { const l = y > r ? y - r : 0, e = y + r < h ? y + r + 1 : h; o[y * w + x] = (zeile[e] - zeile[l]) / (e - l) } } return o };
  const I = [0, 1, 2].map(c => { const o = neu(); for (let i = 0; i < n; i++) o[i] = D[i * 4 + c] / 255; return o }), mal = (a, b) => { const o = neu(); for (let i = 0; i < n; i++) o[i] = a[i] * b[i]; return o };
  const m = I.map(mittel), mp = mittel(g), ip = I.map(c => mittel(mal(c, g))), P = [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]].map(([a, b]) => mittel(mal(I[a], I[b]))), A = [neu(), neu(), neu()], B = neu();
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [m[0][i], m[1][i], m[2][i]], a = P[0][i] - x * x + eps, b = P[1][i] - x * y, c = P[2][i] - x * z, d = P[3][i] - y * y + eps, e = P[4][i] - y * z, f = P[5][i] - z * z + eps, u = ip[0][i] - x * mp[i], v = ip[1][i] - y * mp[i], q = ip[2][i] - z * mp[i];
    const k = d * f - e * e, l = c * e - b * f, o = b * e - c * d, t = 1 / (a * k + b * l + c * o); A[0][i] = (k * u + l * v + o * q) * t; A[1][i] = (l * u + (a * f - c * c) * v + (b * c - a * e) * q) * t; A[2][i] = (o * u + (b * c - a * e) * v + (a * d - b * b) * q) * t; B[i] = mp[i] - A[0][i] * x - A[1][i] * y - A[2][i] * z
  }
  const a = A.map(mittel), b = mittel(B), o = neu(); for (let i = 0; i < n; i++) o[i] = Math.min(1, Math.max(0, a[0][i] * I[0][i] + a[1][i] * I[1][i] + a[2][i] * I[2][i] + b[i])); return o
}
/* Wo das Netz zögert, entscheidet die Tiefe mit: Vom sicheren Gegenstand und vom sicheren Grund aus wandern zwei Fronten los. Sprünge in Tiefe und Farbe bremsen sie, wer zuerst ankommt, bekommt den Punkt. So behalten Säulen ihre Füße, und ein zweites Ding weiter hinten fällt weg. */
function mitTiefe(g, d, D, w, h) {
  const n = w * h, G = Math.max(w, h), neu = () => new Float32Array(n), zeile = new Float64Array(G + 1);
  const mittel = (q, r) => { const a = neu(), o = neu(); for (let y = 0; y < h; y++) { const k = y * w; for (let x = 0; x < w; x++) zeile[x + 1] = zeile[x] + q[k + x]; for (let x = 0; x < w; x++) { const l = Math.max(0, x - r), e = Math.min(w, x + r + 1); a[k + x] = (zeile[e] - zeile[l]) / (e - l) } } for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) zeile[y + 1] = zeile[y] + a[y * w + x]; for (let y = 0; y < h; y++) { const l = Math.max(0, y - r), e = Math.min(h, y + r + 1); o[y * w + x] = (zeile[e] - zeile[l]) / (e - l) } } return o };
  let min = 1 / 0, max = -1 / 0; for (const v of d) { if (v < min) min = v; if (v > max) max = v } const t = d.map(v => (v - min) / (max - min || 1)), K = [0, 1, 2].map(c => { const o = neu(); for (let i = 0; i < n; i++) o[i] = D[i * 4 + c] / 255; return mittel(o, 1) });
  const innen = mittel(g.map(v => v > .8 ? 1 : 0), 1), S = innen.map(v => v > .99 ? 1 : 0), R = Math.round(G * .12), dicht = mittel(S, R), nah = mittel(S.map((v, i) => v * t[i]), R), rest = mittel(g.map(v => v > .03 ? 1 : 0), Math.max(2, Math.round(G * .012)));
  const A = neu().fill(1e6), B = neu().fill(1e6); for (let i = 0; i < n; i++) { const da = dicht[i] > 1e-4, f = da ? nah[i] / dicht[i] - t[i] : 0; if (S[i] && f < .224) A[i] = 0; if (rest[i] < 1e-6 || da && f > .14 && g[i] < .75) B[i] = 0 }
  const lauf = F => { for (let r = 0; r < 4; r++) { const v = r & 1 ? -1 : 1, U = [-v, -v * w - v, -v * w, -v * w + v], X = [-v, -v, 0, v], Y = [0, -v, -v, -v]; for (let yy = 0; yy < h; yy++) { const y = v > 0 ? yy : h - 1 - yy; for (let xx = 0; xx < w; xx++) { const x = v > 0 ? xx : w - 1 - xx, i = y * w + x; let b = F[i]; for (let k = 0; k < 4; k++) { const a = x + X[k], c = y + Y[k]; if (a < 0 || c < 0 || a >= w || c >= h) continue; const j = i + U[k]; if (F[j] >= b) continue; const p = K[0][i] - K[0][j], q = K[1][i] - K[1][j], s = K[2][i] - K[2][j], m = F[j] + (k & 1 ? .005657 : .004) + Math.sqrt(p * p + q * q + s * s) + 14 * Math.abs(t[i] - t[j]); if (m < b) b = m } F[i] = b } } } return F };
  lauf(A); lauf(B); return g.map((v, i) => Math.min(1, .72 * B[i] / (A[i] + B[i] + 1e-6) + .4 * v))
}
/* Freistellen. Bilder mit durchsichtigem Grund gelten schon als freigestellt. Ergibt sich kein klarer Gegenstand, etwa bei einer Landschaft, zählt alles, was nicht weit hinten liegt.
   guete sagt, wie sauber es wurde: weich (wie breit der unentschiedene Saum ist, in Punkten), rand (wie viel der Sache am Bildrand abgeschnitten ist), stuecke, klein (Punkte der längsten Seite im Original), mangel (Satz oder leer), zweifel (lieber noch einmal hinsehen) */
async function freistellen(quelle, kasten, wie) {
  const b = quelle instanceof Blob ? await createImageBitmap(quelle, { imageOrientation: 'from-image' }) : quelle; let X = 0, Y = 0, W = b.width, H = b.height, seiten = [1, 1, 1, 1];
  if (kasten?.length === 4 && kasten.every(isFinite)) {
    const [l, o, r, u] = kasten.map(v => Math.min(1, Math.max(0, v))), m = .07 * Math.max((r - l) * W, (u - o) * H), x0 = Math.max(0, l * W - m), y0 = Math.max(0, o * H - m), x1 = Math.min(W, r * W + m), y1 = Math.min(H, u * H + m);
    if (x1 - x0 > 60 && y1 - y0 > 60) { seiten = [x0 < 2, y0 < 2, x1 > W - 2, y1 > H - 2].map(Number); X = x0; Y = y0; W = x1 - x0; H = y1 - y0 }
  }
  /* Kleine Vorlagen werden vergrößert, sonst sieht man ihre Bildzeilen im Schwarm */ const s = Math.min(2.6, 720 / Math.max(W, H)), w = Math.max(8, Math.round(W * s)), h = Math.max(8, Math.round(H * s)), [c, x] = leinwand(w, h);
  x.imageSmoothingQuality = 'high'; x.drawImage(b, X, Y, W, H, 0, 0, w, h); b.close?.(); const D = x.getImageData(0, 0, w, h), n = w * h; let leer = 0, sorte = 'gegenstand', d = null, weich = 0, stuecke = 1; for (let i = 3; i < D.data.length; i += 4) if (D.data[i] < 128) leer++;
  if (leer < n * .02 && wie === 'flach') { const g = vomBlatt(D.data, w, h); stuecke = 1; for (let i = 0; i < n; i++) D.data[i * 4 + 3] = 255 * g[i] }
  else if (leer < n * .02) {
    const m = wie === 'szene' ? { max: 0, min: 0, v: new Float32Array(4), w: 2, h: 2 } : await sicher(() => rechne('frei', c, 320, 320, 1)); let g = dehnen(m, w, h); const k = m.max - m.min || 1; let da = 0, halb = 0; for (let i = 0; i < n; i++) { const v = g[i] = Math.min(1, Math.max(0, (g[i] - m.min) / k)); if (v > .5) da++; if (v > .2 && v < .8) halb++ }
    if (m.max < .3 || da < n * .02) { sorte = 'szene'; d = await tiefe(c); g = himmel(d, D.data, w, h); /* Fetzen vom Himmel fallen weg */ haupt(g, w, h, 12) }
    else { let um = 0; for (let y = 1; y < h - 1; y++) for (let q = 1; q < w - 1; q++) { const i = y * w + q; if (g[i] > .5 && (g[i - 1] <= .5 || g[i + 1] <= .5 || g[i - w] <= .5 || g[i + w] <= .5)) um++ } weich = halb / (um || 1) * 720 / Math.max(w, h); if (weich > 3 && weich <= 12) try { g = mitTiefe(g, await tiefe(c), D.data, w, h) } catch { /* dann gilt, was das Netz sah */ } g = anlegen(g, D.data, w, h, Math.max(2, Math.round(Math.max(w, h) / 100))); stuecke = haupt(g, w, h); /* der Saum wird schmal, Schleier fallen weg */ for (let i = 0; i < n; i++) { const v = Math.min(1, Math.max(0, (g[i] - .38) / .3)); g[i] = v * v * (3 - 2 * v) } }
    for (let i = 0; i < n; i++) D.data[i * 4 + 3] = 255 * g[i]
  }
  let x0 = w, y0 = h, x1 = -1, y1 = -1; const an = [0, 0, 0, 0]; for (let y = 0; y < h; y++) for (let q = 0; q < w; q++) if (D.data[(y * w + q) * 4 + 3] > 127) { if (q < x0) x0 = q; if (q > x1) x1 = q; if (y < y0) y0 = y; if (y > y1) y1 = y; if (q < 2) an[0]++; if (y < 2) an[1]++; if (q > w - 3) an[2]++; if (y > h - 3) an[3]++ }
  if (x1 - x0 < 6 || y1 - y0 < 6) throw Error('Auf dem Bild ist kein Gegenstand zu erkennen');
  const breit = x1 - x0 + 1, hoch = y1 - y0 + 1, rand = Math.max(...an.map((v, i) => v / 2 / (i % 2 ? breit : hoch) * (seiten[i] ? 1 : .6))), klein = Math.round(Math.max(breit, hoch) / s), rund = v => Math.round(v * 1e3) / 1e3,
    mangel = sorte === 'szene' ? 'es steht nicht frei' : klein < 150 ? 'es ist zu klein im Bild' : rand > .3 ? 'es ist angeschnitten' : weich > 12 ? 'der Umriss ist unklar' : stuecke > 4 ? 'es zerfällt in Teile' : '', zweifel = weich > 6 || rand > .12 || stuecke > 2;
  x0 = Math.max(0, x0 - 4); y0 = Math.max(0, y0 - 4); x1 = Math.min(w - 1, x1 + 4); y1 = Math.min(h - 1, y1 + 4); x.putImageData(D, 0, 0); const B = x.getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1), fern = d && new Float32Array(B.width * B.height); if (d) for (let y = 0; y < B.height; y++) fern.set(d.subarray((y + y0) * w + x0, (y + y0) * w + x0 + B.width), y * B.width); return { bild: B, fern, sorte, guete: { weich: rund(weich), rand: rund(rand), stuecke, klein, mangel, zweifel } }
}
/* Ganze Ansichten ohne ihren Himmel: Die Tiefe kennt ihn als unendlich fern, die Farbkanten des Bildes legen den Umriss fest. Berge am Horizont bleiben stehen. Am Bildrand schätzt das Netz zu nah, dort zählt nur, was wirklich vorn liegt. */
function himmel(d, D, w, h) {
  const n = w * h, g = new Float32Array(n), R = Math.max(w, h) * .035 | 0; let e = 1e-6; for (const v of d) if (v > e) e = v;
  for (let i = 0; i < n; i++) { const x = i % w, y = i / w | 0, am = x < R || y < R || x >= w - R; g[i] = Math.min(1, Math.max(0, (d[i] / e - (am ? .06 : .012)) / (am ? .06 : .02))) }
  const f = anlegen(g, D, w, h, Math.max(3, Math.round(Math.max(w, h) / 45)), 1e-4); for (let i = 0; i < n; i++) { const v = Math.min(1, Math.max(0, (f[i] - .4) / .25)); f[i] = v * v * (3 - 2 * v) } return f
}
/* Papier oder einfarbiger Grund: Der Ton des Blattes wird stückweise geschätzt, damit Schatten nicht stören. Was vom Rand her erreichbar ist, ohne einen Strich zu queren, ist Grund; ausgemalte und umrandete Flächen bleiben ganz. */
function vomBlatt(D, w, h) {
  const n = w * h, R = 12, P = new Float32Array(R * R * 3), hell = i => D[i * 4] * .3 + D[i * 4 + 1] * .59 + D[i * 4 + 2] * .11, rand = []; for (let x = 0; x < w; x += 3) rand.push(x, (h - 1) * w + x); for (let y = 0; y < h; y += 3) rand.push(y * w, y * w + w - 1);
  rand.sort((a, b) => hell(a) - hell(b)); const mitte = rand[rand.length >> 1], ton = [0, 1, 2].map(c => D[mitte * 4 + c]), fern = (i, t) => Math.max(Math.abs(D[i * 4] - t[0]), Math.abs(D[i * 4 + 1] - t[1]), Math.abs(D[i * 4 + 2] - t[2]));
  for (let v = 0; v < R; v++) for (let u = 0; u < R; u++) { const l = []; for (let y = v * h / R | 0; y < (v + 1) * h / R; y += 2) for (let x = u * w / R | 0; x < (u + 1) * w / R; x += 2) { const i = y * w + x; if (fern(i, ton) < 70) l.push(i) } l.sort((a, b) => hell(a) - hell(b)); const i = l.length > 20 ? l[l.length * .6 | 0] : mitte; for (let c = 0; c < 3; c++) P[(v * R + u) * 3 + c] = D[i * 4 + c] }
  const strich = new Uint8Array(n), t = [0, 0, 0]; for (let y = 0; y < h; y++) { const q = Math.min(R - 1.001, Math.max(0, (y + .5) * R / h - .5)), b = q | 0, g = q - b; for (let x = 0; x < w; x++) { const p = Math.min(R - 1.001, Math.max(0, (x + .5) * R / w - .5)), a = p | 0, f = p - a, k = (b * R + a) * 3; for (let c = 0; c < 3; c++) t[c] = (P[k + c] * (1 - f) + P[k + 3 + c] * f) * (1 - g) + (P[k + R * 3 + c] * (1 - f) + P[k + R * 3 + 3 + c] * f) * g; strich[y * w + x] = fern(y * w + x, t) > 34 ? 1 : 0 } }
  /* kleine Lücken im Strich gelten als geschlossen */ const dick = new Uint8Array(n), r = Math.max(1, Math.round(Math.max(w, h) / 240)); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (strich[y * w + x]) for (let v = Math.max(0, y - r); v <= Math.min(h - 1, y + r); v++) for (let u = Math.max(0, x - r); u <= Math.min(w - 1, x + r); u++) dick[v * w + u] = 1;
  const aussen = new Uint8Array(n), Q = new Int32Array(n); let a = 0, e = 0; const rein = i => { if (!aussen[i] && !dick[i]) { aussen[i] = 1; Q[e++] = i } }; for (let x = 0; x < w; x++) { rein(x); rein((h - 1) * w + x) } for (let y = 0; y < h; y++) { rein(y * w); rein(y * w + w - 1) }
  while (a < e) { const i = Q[a++], x = i % w; if (x) rein(i - 1); if (x < w - 1) rein(i + 1); if (i >= w) rein(i - w); if (i < n - w) rein(i + w) }
  /* die Verdickung wieder abziehen */ let F = aussen; for (let z = 0; z < r; z++) { const N = F.slice(); for (let i = 0; i < n; i++) if (!F[i] && !strich[i]) { const x = i % w; if (x && F[i - 1] || x < w - 1 && F[i + 1] || i >= w && F[i - w] || i < n - w && F[i + w]) N[i] = 1 } F = N }
  const g = new Float32Array(n); for (let i = 0; i < n; i++) g[i] = F[i] ? 0 : 1; haupt(g, w, h, 60); return g
}
/* lose Reste neben dem Gegenstand fallen weg: Es bleibt, was mindestens ein Achtel so groß ist wie das größte Stück */
function haupt(g, w, h, teil = 8) { const n = w * h, F = new Int32Array(n), K = [0], Q = new Int32Array(n); for (let i = 0; i < n; i++) { if (g[i] < .5 || F[i]) continue; const f = K.length; let a = 0, e = 0; Q[e++] = i; F[i] = f; while (a < e) { const j = Q[a++], x = j % w; for (const k of [x ? j - 1 : -1, x < w - 1 ? j + 1 : -1, j - w, j + w]) if (k >= 0 && k < n && !F[k] && g[k] >= .5) { F[k] = f; Q[e++] = k } } K.push(e) } const m = Math.max(...K) / teil; for (let i = 0; i < n; i++) if (F[i] && K[F[i]] < m) g[i] = 0; return K.filter(v => v && v >= m).length }

async function ausBild({ id, bild, n, kasten, streng, wie }) {
  const t0 = performance.now(), { bild: B, fern, sorte, guete } = await freistellen(bild, kasten, wie), t1 = performance.now(); if (weg.has(id)) return; melde('schritt', { id, was: 'frei', guete });
  if (streng && guete.mangel) { melde('unsauber', { id, guete }); return }
  /* grauer Grund: So verwirrt das alte Umfeld die Tiefe nicht */
  const [r, x] = leinwand(B.width, B.height), [c, y] = leinwand(B.width, B.height); x.putImageData(B, 0, 0); y.fillStyle = '#808080'; y.fillRect(0, 0, c.width, c.height); y.drawImage(r, 0, 0);
  let d; try { if (wie === 'flach') throw 0; d = fern || await tiefe(c); const q = []; for (let i = 0; i < d.length; i += 3) if (B.data[i * 4 + 3] > 200) q.push(d[i]); q.sort((a, b) => a - b); const a = q[q.length * .005 | 0], e = q[q.length * .995 | 0]; if (!(e > a)) throw 0; d = d.map(v => Math.min(1, Math.max(0, (v - a) / (e - a)))) } catch { d = GESTALT.woelben(B) }
  const t2 = performance.now(); if (weg.has(id)) return; melde('schritt', { id, was: 'tiefe' });
  /* Türme und Häuser stehen gerade: Was die Kamera von unten nach oben an Schräge hineinrechnet, kommt wieder heraus. Schmales wird nicht tiefer als breit. */
  if (sorte !== 'szene') { const w = B.width, h = B.height; let z = 0, y1 = 0, d1 = 0, yy = 0, yd = 0; for (let i = 0; i < d.length; i += 2) if (B.data[i * 4 + 3] > 200) { const y = (i / w | 0) / h; z++; y1 += y; d1 += d[i]; yy += y * y; yd += y * d[i] } const s = (yd - y1 * d1 / z) / (yy - y1 * y1 / z || 1), m = y1 / z; for (let i = 0; i < d.length; i++) d[i] -= .9 * s * ((i / w | 0) / h - m) }
  const g = GESTALT.ausBild(B, d, n, { tief: sorte === 'szene' ? .7 : wie === 'flach' ? .22 : Math.min(.55, .9 * Math.min(B.width, B.height) / Math.max(B.width, B.height)) }), mass = GESTALT.rahmen(g.orte).mass;
  /* der Ausschnitt auf Schwarz, damit Claude das Ergebnis beurteilen kann */
  const [v, z] = leinwand(...[B.width, B.height].map(q => Math.max(1, Math.round(q * Math.min(1, 512 / Math.max(B.width, B.height)))))); z.fillStyle = '#000'; z.fillRect(0, 0, v.width, v.height); z.drawImage(r, 0, 0, v.width, v.height);
  melde('gestalt', { id, g, mass, sorte, guete, schnitt: await v.convertToBlob({ type: 'image/jpeg', quality: .85 }), zeit: [t1 - t0, t2 - t1, performance.now() - t2].map(Math.round) }, [g.orte.buffer, g.farben.buffer, g.normalen.buffer, g.hell.buffer])
}

onmessage = ({ data: d }) => {
  if (d.art === 'halt') { weg.add(d.id); return }
  if (d.art === 'laden') { laden(d).catch(e => melde('fehler', { text: e.message || String(e) })); return }
  const f = d.art === 'bild' ? ausBild : ({ id, teile, n }) => { const g = GESTALT.ausNetz(teile, n); melde('gestalt', { id, g, mass: GESTALT.rahmen(g.orte).mass, sorte: 'netz', guete: { mangel: '' }, zeit: [] }, [g.orte.buffer, g.farben.buffer, g.normalen.buffer]) };
  reihe = reihe.then(() => weg.has(d.id) ? 0 : f(d)).catch(e => melde('fehler', { id: d.id, text: e.message || String(e) })).then(() => weg.delete(d.id))
};
