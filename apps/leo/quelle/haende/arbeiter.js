/* Hände, Kopf und Körperhaltung: rechnet im Hintergrund auf diesem Gerät, kein Bild verlässt es und keines wird behalten.
   herein   laden {wo,was,lager}        was: beliebig aus 'hand', 'kopf', 'koerper'; holen, prüfen, behalten (lager:false: liegt schon auf dem Gerät)
            bild {bild,zeit,hand,kopf,koerper}  bild: ImageBitmap, zeit in Millisekunden, wachsend
   heraus   stand {da,ganz} · bereit {was} · funde {haende:[{seite,sicher,p,w}],kopf,koerper,zeit,ms} · fehler {text}
            p: 21 Stellen x,y,z in Anteilen des Bildes, w: dieselben in Metern um die Handmitte; kopf: {x,y,b,h,augen,nase} in Anteilen, Mitte des Gesichts
            koerper: {p,w} oder null, 33 Stellen als x,y,z,sichtbar: p in Anteilen des Bildes, w in Metern um die Hüftmitte
   Gebaut wird die Datei von hole.py: Zwischen die Zeichen kommen MediaPipe Tasks Vision und sein Lader (Apache 2.0), ohne deren Meldungen an fremde Server. */
const TUER = self.fetch.bind(self), EIGEN = u => { try { const a = new URL(u, self.location.href); return a.protocol === 'blob:' || a.protocol === 'data:' || a.protocol === self.location.protocol && a.host === self.location.host /* nicht origin: Das ist bei eigenen Schemata wie in der Mac-App null */ } catch { return false } };
/* Nichts verlässt das Gerät: Dieser Arbeiter spricht nur mit seinem eigenen Ordner. */
self.fetch = (u, o) => EIGEN(u?.url || u) && !o?.body ? TUER(u, o) : Promise.reject(new TypeError('gesperrt'));
for (const k of ['XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport']) try { self[k] = undefined } catch { }
/*BIBLIOTHEK*/
const melde = (art, o = {}, t = []) => postMessage({ art, ...o }, t), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const BRAUCHT = { hand: ['werk.wasm', 'hand.wasm'], kopf: ['werk.wasm', 'kopf.wasm'], koerper: ['werk.wasm', 'koerper.wasm'] }, S = {};
let modul = null, reihe = Promise.resolve();

/* jeder Baustein liegt unter seiner Prüfsumme im Lager */
async function holen(wo, was, lager) {
  const inhalt = await fetch(wo + 'inhalt.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw Error('Die Handerkennung fehlt'); return r.json() }), will = new Set(was.flatMap(w => BRAUCHT[w]).filter(n => n !== 'werk.wasm' || !modul)), T = inhalt.teile.filter(t => will.has(t.datei));
  if (T.length < will.size) throw Error('Ein Baustein der Handerkennung fehlt');
  const L = lager && self.caches ? await caches.open('leo-haende').catch(() => null) : null, fach = t => new URL('/leo-haende/' + t.sha256, location.origin === 'null' ? 'https://leo.invalid' : location.origin).href, soll = new Set(inhalt.teile.map(fach));
  for (const q of await L?.keys().catch(() => []) || []) if (!soll.has(q.url)) await L.delete(q).catch(() => { });
  const ganz = T.reduce((a, t) => a + t.bytes, 0), B = {}; let da = 0;
  await Promise.all(T.map(async t => {
    let b = await L?.match(fach(t)).then(r => r?.arrayBuffer()).catch(() => null);
    if (b?.byteLength === t.bytes) { da += t.bytes; melde('stand', { da, ganz }) }
    else {
      const r = await fetch(wo + t.datei); if (!r.ok) throw Error('Ein Baustein der Handerkennung fehlt');
      const l = r.body.getReader(), z = new Uint8Array(t.bytes); let n = 0;
      for (; ;) { const { done, value } = await l.read(); if (done) break; if (n + value.length > z.length) throw Error('Ein Baustein der Handerkennung ist beschädigt'); z.set(value, n); n += value.length; da += value.length; melde('stand', { da, ganz }) }
      if (n !== t.bytes || self.crypto?.subtle && hex(await crypto.subtle.digest('SHA-256', z)) !== t.sha256) throw Error('Ein Baustein der Handerkennung ist beschädigt');
      b = z.buffer; await L?.put(fach(t), new Response(z)).catch(() => { })
    }
    B[t.datei] = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
  }));
  return B
}
async function laden({ wo, was, lager }) {
  const neu = was.filter(w => !S[w]); if (!neu.length) return melde('bereit', { was });
  const B = await holen(wo, neu, lager !== false); if (B['werk.wasm']) modul = await WebAssembly.compile(B['werk.wasm']);
  /* Der Prozessor rechnet, nicht der Grafikchip: Der gehört dem Schwarm. */
  const mit = async (K, o) => { self.ModuleFactory = LADER; self.Module = { instantiateWasm: (i, ok) => { WebAssembly.instantiate(modul, i).then(x => ok(x, modul), e => melde('fehler', { text: String(e?.message || e) })); return {} } }; return K.createFromOptions({ wasmLoaderPath: '', wasmBinaryPath: 'werk.wasm' }, { runningMode: 'VIDEO', ...o }) };
  for (const w of neu) S[w] = w === 'hand' ? await mit(HandLandmarker, { baseOptions: { modelAssetBuffer: B['hand.wasm'], delegate: 'CPU' }, numHands: 2, minHandDetectionConfidence: .5, minHandPresenceConfidence: .5, minTrackingConfidence: .5 }) : w === 'koerper' ? await mit(PoseLandmarker, { baseOptions: { modelAssetBuffer: B['koerper.wasm'], delegate: 'CPU' }, numPoses: 1, minPoseDetectionConfidence: .5, minPosePresenceConfidence: .5, minTrackingConfidence: .5 }) : await mit(FaceDetector, { baseOptions: { modelAssetBuffer: B['kopf.wasm'], delegate: 'CPU' }, minDetectionConfidence: .5 });
  melde('bereit', { was })
}
let uhr = 0;
function bild({ bild, zeit, hand, kopf, koerper }) {
  const t0 = performance.now(), t = uhr = Math.max(uhr + 1, Math.round(zeit)), aus = { haende: [], kopf: null, koerper: null, zeit }, q = v => +v.toFixed(4);
  try {
    if (hand && S.hand) { const r = S.hand.detectForVideo(bild, t); r.landmarks.forEach((L, i) => { const h = (r.handedness || r.handednesses)[i]?.[0], W = r.worldLandmarks?.[i]; aus.haende.push({ seite: h?.categoryName === 'Left' ? 'links' : 'rechts', sicher: q(h?.score || 0), p: L.flatMap(v => [q(v.x), q(v.y), q(v.z)]), w: W ? W.flatMap(v => [q(v.x), q(v.y), q(v.z)]) : null }) }) }
    if (kopf && S.kopf) { const L = S.kopf.detectForVideo(bild, t).detections.map(d => ({ b: d.boundingBox, k: d.keypoints || [], s: d.categories?.[0]?.score || 0 })).sort((a, b) => b.b.width - a.b.width), f = L[0]; if (f) aus.kopf = { x: q((f.b.originX + f.b.width / 2) / bild.width), y: q((f.b.originY + f.b.height / 2) / bild.height), b: q(f.b.width / bild.width), h: q(f.b.height / bild.height), sicher: q(f.s), augen: f.k.slice(0, 2).map(p => [q(p.x), q(p.y)]), nase: f.k[2] ? [q(f.k[2].x), q(f.k[2].y)] : null } }
    if (koerper && S.koerper) { const r = S.koerper.detectForVideo(bild, t), eben = L => L.flatMap(v => [q(v.x), q(v.y), q(v.z), q(v.visibility ?? 1)]); if (r.landmarks[0]) aus.koerper = { p: eben(r.landmarks[0]), w: eben(r.worldLandmarks[0]) } }
  } finally { bild.close?.() }
  aus.ms = q(performance.now() - t0); melde('funde', aus)
}
self.onmessage = ({ data: m }) => { reihe = reihe.then(() => m.art === 'laden' ? laden(m) : m.art === 'bild' ? bild(m) : null).catch(e => { m.bild?.close?.(); melde('fehler', { bei: m.art, text: String(e?.message || e).slice(0, 200) }) }) };
