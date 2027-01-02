/* Tonfaden: reicht das Mikrofon in Paketen von 20 ms an den Arbeiter weiter. Nichts wird abgelegt. */
registerProcessor('ion-ohr', class extends AudioWorkletProcessor {
  constructor() { super(); this.p = new Float32Array(Math.round(sampleRate * .02)); this.n = 0; this.ziel = null; this.port.onmessage = ({ data: d }) => { if (d.ziel) this.ziel = d.ziel; if (d.ende) this.aus = true } }
  process([ein]) {
    if (this.aus) return false; const x = ein[0], k = x ? x.length : 128;
    for (let i = 0; i < k; i++) { this.p[this.n++] = x ? x[i] : 0; if (this.n === this.p.length) { const p = this.p; this.p = new Float32Array(p.length); this.n = 0; this.ziel?.postMessage(p, [p.buffer]) } }
    return true;
  }
});
