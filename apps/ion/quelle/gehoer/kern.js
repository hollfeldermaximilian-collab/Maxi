/* Verstehen auf diesem Gerät: aus Ton wird deutscher Text, ohne dass ein Laut es verlässt.
   Modell: Kroko-ASR (Zipformer, Banafo; laut Projektseite CC-BY-SA, Version und Wortlaut noch nicht nachgelesen). Rechenwerk: ONNX Runtime Web. Lizenzen: apps/ion/LIZENZEN.md

   Merkmale wie bei Kaldi: 25 ms Fenster alle 10 ms, 80 Mel-Bänder. Der Kodierer nimmt je Lauf BLOCK Rahmen voraus und behält seinen Zustand;
   ein Blick voraus rechnet mit Stille am Ende weiter, ohne den Zustand zu verändern. So steht der Text schon da, bevor ein Block voll ist. */
const HZ = 16000, FENSTER = 400, SCHRITT = 160, N = 512, BAENDER = 80;

/* ---------- Merkmale ---------- */
const fenster = Float64Array.from({ length: FENSTER }, (_, i) => Math.pow(0.5 - 0.5 * Math.cos(2 * Math.PI * i / (FENSTER - 1)), 0.85));
const kehr = Uint16Array.from({ length: N }, (_, i) => { let r = 0; for (let b = 1, k = N >> 1; b < N; b <<= 1, k >>= 1)if (i & b) r |= k; return r });
const kos = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos(2 * Math.PI * i / N)), sin = Float64Array.from({ length: N / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / N));
const filter = (() => {
  const mel = f => 1127 * Math.log(1 + f / 700), u = mel(20), o = mel(HZ / 2 - 400), d = (o - u) / (BAENDER + 1);
  return Array.from({ length: BAENDER }, (_, b) => { const l = u + b * d, m = l + d, r = m + d, g = []; let ab = -1; for (let i = 0; i < N / 2; i++) { const x = mel(i * HZ / N); if (x > l && x < r) { if (ab < 0) ab = i; g.push(x <= m ? (x - l) / (m - l) : (r - x) / (r - m)) } } return [ab, Float64Array.from(g)] });
})();
const re = new Float64Array(N), im = new Float64Array(N), roh = new Float64Array(FENSTER);
function rahmen(ziel, ab) {
  let m = 0; for (let i = 0; i < FENSTER; i++)m += roh[i]; m /= FENSTER; for (let i = 0; i < FENSTER; i++)roh[i] -= m;
  for (let i = FENSTER - 1; i > 0; i--)roh[i] -= 0.97 * roh[i - 1]; roh[0] -= 0.97 * roh[0];
  for (let i = 0; i < N; i++) { const k = kehr[i]; re[i] = k < FENSTER ? roh[k] * fenster[k] : 0; im[i] = 0 }
  for (let h = 1, s = N >> 1; h < N; h <<= 1, s >>= 1)for (let a = 0; a < N; a += h * 2)for (let j = 0, w = 0; j < h; j++, w += s) { const p = a + j, q = p + h, x = re[q] * kos[w] - im[q] * sin[w], y = re[q] * sin[w] + im[q] * kos[w]; re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y }
  for (let b = 0; b < BAENDER; b++) { const [f, g] = filter[b]; let e = 0; for (let i = 0; i < g.length; i++) { const k = f + i; e += g[i] * (re[k] * re[k] + im[k] * im[k]) } ziel[ab + b] = Math.log(Math.max(e, 1.1920929e-7)) }
}

/* ---------- Erkennung ---------- */
export async function erkenner(ort, { kodierer, dekodierer, verbinder, zeichen }) {
  const kopf = zeichen.split('\n').filter(Boolean).map(z => z.slice(0, z.lastIndexOf(' '))), f32 = (d, f) => new ort.Tensor('float32', d, f);
  const auf = b => ort.InferenceSession.create(b, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  const K = await auf(kodierer), D = await auf(dekodierer), V = await auf(verbinder);
  /* Größe der Zustände: aus den Angaben des Modells, N steht für eins */
  const form = Object.fromEntries((K.inputMetadata || []).map(m => [m.name, m.shape.map(x => typeof x === 'number' ? x : 1)])), T = form.x[1], BLOCK = T - 13, ein = K.inputNames.filter(n => n !== 'x');
  const leer = () => Object.fromEntries(ein.map(n => { const f = form[n], g = f.reduce((a, b) => a * b, 1); return [n, n === 'processed_lens' ? new ort.Tensor('int64', new BigInt64Array(g), f) : f32(new Float32Array(g), f)] }));
  const dek = async t => (await D.run({ y: new ort.Tensor('int64', BigInt64Array.from(t.slice(-2), BigInt), [1, 2]) })).decoder_out.data, anfang = await dek([-1, 0]);
  const vorher = new Map(), vor = async m => { const s = m.length > 1 ? m[m.length - 2] + ' ' + m[m.length - 1] : m.length ? '0 ' + m[0] : ''; if (!s) return anfang; let v = vorher.get(s); if (!v) { if (vorher.size > 3000) vorher.clear(); vorher.set(s, v = await dek([-1, 0, ...m])) } return v };
  /* Wortliste: Buchstabenbaum. Wer einem Wort folgt, bekommt je Buchstabe etwas gutgeschrieben und gibt es zurück, wenn er davon abkommt. */
  let baum = new Map(); const laut = kopf.map(k => k.replace(/▁/g, ' ').toLowerCase());
  function woerter(l) { baum = new Map(); for (const [w, g] of l) { let k = baum; const s = ' ' + w.toLowerCase(); for (let i = 0; i < s.length; i++) { let n = k.get(s[i]); if (!n) k.set(s[i], n = new Map()); n.g = Math.max(n.g || 0, g); k = n } k.ende = true } }
  function folge(s, t) {
    let { ort: k, soll } = s, plus = 0; const lauf = ab => { let q = ab, p = 0; for (const c of t) { q = q.get(c); if (!q) return null; p += q.g } return [q, p] };
    let r = k !== baum && lauf(k); if (!r) { plus -= soll; soll = 0; r = lauf(baum) } if (!r) return { ort: baum, soll: 0, plus };
    plus += r[1]; soll += r[1]; return r[0].ende ? { ort: r[0].size ? r[0] : baum, soll: 0, plus } : { ort: r[0], soll, plus };
  }
  /* ein Block: Rahmen hinein, die besten Lesarten heraus */
  const BREIT = 4;
  async function block(x, z) {
    const r = await K.run({ x: f32(x, [1, T, BAENDER]), ...z.zustand }), e = r.encoder_out, l = e.dims[1], b = e.dims[2], zustand = {}; for (const n of ein) zustand[n] = r['new_' + n];
    let H = z.lesarten;
    for (let i = 0; i < l; i++) {
      const n = H.length, ee = new Float32Array(n * b), dd = new Float32Array(n * b); for (let k = 0; k < n; k++) { ee.set(e.data.subarray(i * b, i * b + b), k * b); dd.set(await vor(H[k].m), k * b) }
      const g = (await V.run({ encoder_out: f32(ee, [n, b]), decoder_out: f32(dd, [n, b]) })).logit, v = g.dims[1], q = g.data, neu = new Map();
      const nimm = (s, m, p, w, k) => { const a = neu.get(s); if (a) { const h = Math.max(a.p, p); a.p = h + Math.log1p(Math.exp(Math.min(a.p, p) - h)) } else neu.set(s, { s, m, p, w, k }) };
      for (let k = 0; k < n; k++) {
        const h = H[k], o = k * v; let max = -1e9, s = 0; for (let c = 0; c < v; c++)if (q[o + c] > max) max = q[o + c]; for (let c = 0; c < v; c++)s += Math.exp(q[o + c] - max); const nn = max + Math.log(s);
        nimm(h.s, h.m, h.p + q[o] - nn, h.w, h.k); for (let c = 1; c < v; c++) { const p = q[o + c] - nn; if (c === 2 || p < -7) continue; const f = folge(h.k, laut[c]); nimm(h.s + ',' + c, [...h.m, c], h.p + p + f.plus, [...h.w, p], f) }
      }
      H = [...neu.values()].sort((a, b) => b.p - a.p).slice(0, BREIT);
    }
    const top = H[0].p; for (const h of H) h.p -= top; return { zustand, lesarten: H };
  }
  const frisch = () => ({ zustand: leer(), lesarten: [{ s: '', m: [], p: 0, w: [], k: { ort: baum, soll: 0 } }] });
  const beste = z => z.lesarten.reduce((a, b) => b.p - b.k.soll > a.p - a.k.soll ? b : a);
  /* Ein Satz: Ton kommt in beliebigen Stücken, der Text wächst */
  function satz() {
    let z = frisch(), ton = new Float32Array(HZ * 4), n = 0, weg = 0, fertig = 0, M = new Float32Array(BAENDER * 512), da = 0, vorab = null;
    /* Rahmen t beginnt bei t·160−120 (Mitte im Schritt); vor dem Anfang wird gespiegelt */
    const hol = (t, ende) => { const a = t * SCHRITT + SCHRITT / 2 - FENSTER / 2; for (let i = 0; i < FENSTER; i++) { let k = a + i; if (k < 0) k = -k - 1; k -= weg; roh[i] = k < n ? ton[Math.max(0, k)] : 0 } };
    const bis = () => Math.max(0, Math.floor((weg + n - (FENSTER / 2 + SCHRITT / 2)) / SCHRITT) + 1);
    function merkmale() { for (const e = bis(); da < e; da++) { const p = (da - fertig) * BAENDER; if (p + BAENDER > M.length) { const m = new Float32Array(M.length * 2); m.set(M); M = m } hol(da); rahmen(M, p) } }
    const text = m => m.map(i => kopf[i]).join('').replace(/▁/g, ' ').trim();
    return {
      gib(a) {
        const hin = Math.max(0, da * SCHRITT - FENSTER) - weg; if (hin > HZ * 2) { ton.copyWithin(0, hin, n); n -= hin; weg += hin }
        if (n + a.length > ton.length) { const g = new Float32Array((n + a.length) * 2); g.set(ton.subarray(0, n)); ton = g } ton.set(a, n); n += a.length; vorab = null; merkmale();
      },
      /* rechnet volle Blöcke; ende: auch den Rest, dann ist der Satz abgeschlossen */
      async rechne(ende) {
        if (ende) { const s = new Float32Array(Math.round(HZ * .4)); this.gib(s) }
        while (da - fertig >= T) { z = await block(M.slice(0, T * BAENDER), z); M.copyWithin(0, BLOCK * BAENDER, (da - fertig) * BAENDER); fertig += BLOCK }
        const v = ende || !vorab ? await voraus() : vorab; if (ende) z = v; const h = beste(v); return { text: text(h.m), sicher: h.w.length ? Math.exp(h.w.reduce((a, b) => a + b) / h.w.length) : 0 };
      }
    };
    async function voraus() { const r = da - fertig; if (r < 14) return z; const x = new Float32Array(T * BAENDER).fill(Math.log(1.1920929e-7)); x.set(M.subarray(0, Math.min(r, T) * BAENDER)); return vorab = await block(x, z) }
  }
  return { satz, woerter, warm: async () => { const s = satz(); s.gib(new Float32Array(HZ)); await s.rechne(true) } };
}
