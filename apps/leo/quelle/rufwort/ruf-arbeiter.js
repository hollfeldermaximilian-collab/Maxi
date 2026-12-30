/* „Hey Ion“ im Browser. Dieselbe Datei läuft zweimal: im Tonfaden (nimmt das Mikrofon entgegen, hält die letzten Sekunden bereit)
   und als Arbeiter (rechnet mit ruf.wasm). Nichts davon verlässt das Gerät, nichts wird abgelegt. */
if (typeof registerProcessor === 'function') registerProcessor('ion-ruf', class extends AudioWorkletProcessor {
  constructor() {
    super(); this.ring = new Float32Array(Math.ceil(sampleRate * 6)); this.w = 0; this.r = -1; this.paket = new Float32Array(Math.round(sampleRate * .02)); this.n = 0; this.ziel = null; this.leise = 1e-3; this.aus = false;
    this.port.onmessage = ({ data: d }) => {
      if (d.ziel) this.ziel = d.ziel;
      if (d.nach >= 0) this.r = this.anfang(this.w - Math.round(Math.min(4, d.nach) * sampleRate));
      if (d.zu) this.r = -1;
      if (d.ende) this.aus = true;
    };
  }
  /* Von wo an nachliefern? Der Ruf wurde bei m gemeldet. Am besten ab der Pause vor „Hey“, damit kein Rest des Satzes davor in den Text gerät, sonst 1,3 s davor. */
  anfang(m) {
    const L = this.ring.length, b = Math.round(sampleRate / 100), von = Math.max(0, m - Math.round(1.7 * sampleRate), this.w - L + b); let still = 0, r = Math.max(von, m - Math.round(1.3 * sampleRate));
    for (let a = von; a + b <= m - .75 * sampleRate; a += b) { let s = 0; for (let i = 0; i < b; i++) { const v = this.ring[(a + i) % L]; s += v * v; } if (Math.sqrt(s / b) < Math.max(3e-4, this.leise * 2.2)) { if (++still >= 6) r = a + b - 6 * b; } else still = 0; }
    return Math.max(0, r);
  }
  process([ein], [aus]) {
    if (this.aus) return false;
    const x = ein[0], k = x ? x.length : 128, L = this.ring.length; let e = 0;
    for (let i = 0; i < k; i++) { const v = x ? x[i] : 0; this.ring[(this.w + i) % L] = v; e += v * v; }
    this.w += k; e = Math.sqrt(e / k); this.leise += (e < this.leise ? .05 : .0004) * (Math.max(e, 1e-5) - this.leise);
    if (x) for (let i = 0; i < k; i++) { this.paket[this.n++] = x[i]; if (this.n === this.paket.length) { const p = this.paket; this.paket = new Float32Array(p.length); this.n = 0; this.ziel?.postMessage(p, [p.buffer]); } }
    const y = aus[0]; if (!y || this.r < 0) return true;
    for (let i = 0; i < k; i++) y[i] = this.ring[(this.r + i) % L];
    this.r += k;
    /* Rückstand in Sprechpausen aufholen: eine stille Strecke wird übersprungen, kein Wort */
    while (this.w - this.r > k) { let s = 0; for (let i = 0; i < k; i++) { const v = this.ring[(this.r + i) % L]; s += v * v; } if (Math.sqrt(s / k) > this.leise * 2.2) break; this.r += k; }
    return true;
  }
});
else {
  let e, h, ein, f, bereit = false, pause = false, stufe2 = false, warten = 0, sperre = 0, laut = 0, voll = 0, takt = 0, rest, schritt = 0, ort = 0, filter, N = 0;
  const lade = async ({ wasm, rate, stufe }) => {
    const m = await WebAssembly.compile(wasm), g = new Uint8Array(WebAssembly.Module.customSections(m, 'ion.ruf')[0] || 0); e = (await WebAssembly.instantiate(m, {})).exports;      /* die Gewichte stecken in ruf.wasm */
    h = (e.__heap_base.value + 15) & ~15; ein = h + e.ruf_platz() + 16;
    const noetig = ein + Math.max(g.length, 1280 * 4) + 64, da = e.memory.buffer.byteLength; if (noetig > da) e.memory.grow(Math.ceil((noetig - da) / 65536));
    new Uint8Array(e.memory.buffer).set(g, ein); if (!e.ruf_laden(h, ein, g.length)) throw Error('Gewichte beschädigt'); stufe2 = !!stufe; f = new Float32Array(e.memory.buffer, ein, 1280);
    /* Umrechnung auf 16 kHz: gefensterte Sinc-Funktion in 64 Zwischenstellungen */
    schritt = rate / 16000; N = Math.ceil(8 * Math.max(1, schritt)); filter = []; const g0 = Math.min(1, 16000 / rate) * .92;
    for (let p = 0; p < 64; p++) { const z = new Float32Array(2 * N); let s = 0; for (let i = 0; i < 2 * N; i++) { const t = i - N + 1 - p / 64, a = Math.PI * t * g0; s += z[i] = Math.abs(t) < N ? (Math.abs(a) < 1e-6 ? 1 : Math.sin(a) / a) * (.5 + .5 * Math.cos(Math.PI * t / N)) : 0; } for (let i = 0; i < 2 * N; i++) z[i] /= s; filter.push(z); }
    rest = new Float32Array(2 * N); bereit = true; postMessage({ bereit: true, schwelle: e.ruf_schwelle(h) });
  };
  /* Zweite Stufe: Liest danach jemand im Text nach, darf hier auch ein leiser Verdacht gemeldet werden, fünf Takte nach dem Wort, damit er noch sicher werden kann.
     Gemessen: ab 0,04 fielen 30 von 30 Proberufen auf, bei fremder Rede rund zehnmal je Stunde. */
  const VERDACHT = .04, verdacht = ja => { const w = e.ruf_wert(h); laut = e.ruf_pegel(h) > .01 ? 12 : Math.max(0, laut - 1); if (sperre) sperre--; if (ja) { warten = 0; sperre = 15; return false } if (stufe2 && !warten && !sperre && laut && w > VERDACHT) warten = 5; if (!warten || --warten) return false; sperre = 15; return true };
  const ton = x => {
    if (!bereit) return; const y = new Float32Array(rest.length + x.length); y.set(rest); y.set(x, rest.length);
    while (Math.floor(ort) + 2 * N <= y.length) {
      const i = Math.floor(ort), z = filter[Math.floor((ort - i) * 64)]; let s = 0; for (let k = 0; k < 2 * N; k++) s += y[i + k] * z[k]; f[voll++] = s; ort += schritt;
      if (voll === 1280) { voll = 0; const ja = e.ruf_ton(h, ein, 1280); if (++takt % 2 === 0) postMessage({ pegel: e.ruf_pegel(h) }); const v = verdacht(ja); if ((ja || v) && !pause) postMessage({ ruf: e.ruf_wert(h), sicher: ja === 1 }); }
    }
    const ab = Math.min(y.length, Math.floor(ort)); rest = y.slice(ab); ort -= ab;
  };
  self.onmessage = ({ data: d }) => {
    if (d.wasm) lade(d).catch(x => postMessage({ fehler: String(x.message || x) }));
    if (d.quelle) d.quelle.onmessage = m => ton(m.data);
    if ('stufe' in d) stufe2 = !!d.stufe;
    if ('pause' in d) { if (pause && !d.pause && bereit) { e.ruf_leeren(h); voll = warten = 0; } pause = d.pause; }
  };
}
