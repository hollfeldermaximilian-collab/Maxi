// Kleiner ZIP-Leser ohne Bibliothek (Apple-Health-Export, Strava-/Garmin-Archive).
// Liest nur das Inhaltsverzeichnis am Dateiende und danach einzelne Einträge als Stream –
// die Datei wird nie ganz in den Speicher geladen. Unterstützt „gespeichert“ (0) und „deflate“ (8),
// ZIP64 (Exporte über 4 GB) und Einträge mit nachgestelltem Datendeskriptor.
// Läuft im Browser (auch im Web Worker) und in Node ≥ 18 (Blob, DecompressionStream).

const SIG_EOCD = 0x06054b50, SIG_EOCD64 = 0x06064b50, SIG_LOC64 = 0x07064b50, SIG_CEN = 0x02014b50, SIG_LOC = 0x04034b50;

async function bytes(blob, from, to) { return new Uint8Array(await blob.slice(from, to).arrayBuffer()); }
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u64 = (b, o) => u32(b, o) + u32(b, o + 4) * 2 ** 32;

/** Erkennt eine ZIP-Datei an den ersten Bytes. */
export async function isZip(blob) {
  if (!blob || blob.size < 22) return false;
  const b = await bytes(blob, 0, 4);
  return u32(b, 0) === SIG_LOC || u32(b, 0) === SIG_EOCD;
}

/** Erkennt gzip (.gz) an den ersten Bytes. */
export async function isGzip(blob) {
  if (!blob || blob.size < 10) return false;
  const b = await bytes(blob, 0, 2);
  return b[0] === 0x1f && b[1] === 0x8b;
}

/**
 * Inhaltsverzeichnis lesen.
 * @returns {Promise<Array<{name:string, method:number, compSize:number, size:number, offset:number, dir:boolean}>>}
 */
export async function listZip(blob) {
  const size = blob.size;
  if (size < 22) throw new Error('Keine ZIP-Datei (zu klein).');
  const tailLen = Math.min(size, 22 + 65535 + 20);
  const tail = await bytes(blob, size - tailLen, size);
  let e = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (u32(tail, i) === SIG_EOCD) { e = i; break; }
  if (e < 0) throw new Error('Keine ZIP-Datei oder Archiv beschädigt (Inhaltsverzeichnis fehlt).');
  let count = u16(tail, e + 10), cdSize = u32(tail, e + 12), cdOff = u32(tail, e + 16);
  // ZIP64: Locator steht direkt vor dem EOCD-Eintrag
  if ((count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) && e >= 20 && u32(tail, e - 20) === SIG_LOC64) {
    const off64 = u64(tail, e - 20 + 8);
    const r = await bytes(blob, off64, off64 + 56);
    if (u32(r, 0) !== SIG_EOCD64) throw new Error('ZIP64-Verzeichnis beschädigt.');
    count = u64(r, 32); cdSize = u64(r, 40); cdOff = u64(r, 48);
  }
  if (cdOff + cdSize > size) throw new Error('Archiv unvollständig (Download abgebrochen?).');
  const cd = await bytes(blob, cdOff, cdOff + cdSize);
  const dec = new TextDecoder('utf-8');
  const out = [];
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.length; n++) {
    if (u32(cd, p) !== SIG_CEN) throw new Error('ZIP-Verzeichnis beschädigt.');
    const method = u16(cd, p + 10);
    let compSize = u32(cd, p + 20), usize = u32(cd, p + 24);
    const nameLen = u16(cd, p + 28), extraLen = u16(cd, p + 30), commentLen = u16(cd, p + 32);
    let offset = u32(cd, p + 42);
    const name = dec.decode(cd.subarray(p + 46, p + 46 + nameLen));
    // ZIP64-Zusatzfeld (0x0001): enthält nur die Werte, die im Kopf 0xFFFFFFFF sind – in fester Reihenfolge
    let x = p + 46 + nameLen;
    const xEnd = x + extraLen;
    while (x + 4 <= xEnd) {
      const id = u16(cd, x), len = u16(cd, x + 2);
      if (id === 0x0001) {
        let q = x + 4;
        if (usize === 0xffffffff) { usize = u64(cd, q); q += 8; }
        if (compSize === 0xffffffff) { compSize = u64(cd, q); q += 8; }
        if (offset === 0xffffffff) { offset = u64(cd, q); q += 8; }
      }
      x += 4 + len;
    }
    out.push({ name, method, compSize, size: usize, offset, dir: name.endsWith('/') });
    p = xEnd + commentLen;
  }
  return out;
}

/** Beginn der Nutzdaten eines Eintrags (lokaler Kopf kann andere Zusatzfelder haben als das Verzeichnis). */
async function dataStart(blob, entry) {
  const h = await bytes(blob, entry.offset, entry.offset + 30);
  if (u32(h, 0) !== SIG_LOC) throw new Error(`Eintrag „${entry.name}“ beschädigt.`);
  return entry.offset + 30 + u16(h, 26) + u16(h, 28);
}

/**
 * Eintrag als Stream entpackter Bytes. onBytes(n) meldet gelesene (komprimierte) Bytes für Fortschrittsanzeigen.
 * @returns {Promise<ReadableStream<Uint8Array>>}
 */
export async function entryStream(blob, entry, onBytes = null) {
  if (entry.method !== 0 && entry.method !== 8) throw new Error(`Packverfahren ${entry.method} wird nicht unterstützt.`);
  const start = await dataStart(blob, entry);
  let raw = blob.slice(start, start + entry.compSize).stream();
  if (onBytes) {
    raw = raw.pipeThrough(new TransformStream({ transform(chunk, ctl) { onBytes(chunk.byteLength); ctl.enqueue(chunk); } }));
  }
  if (entry.method === 0) return raw;
  if (typeof DecompressionStream === 'undefined') throw new Error('Dieser Browser kann ZIP-Dateien nicht entpacken (DecompressionStream fehlt).');
  return raw.pipeThrough(new DecompressionStream('deflate-raw'));
}

async function collect(stream) {
  const parts = []; let n = 0;
  const r = stream.getReader();
  for (;;) { const { value, done } = await r.read(); if (done) break; parts.push(value); n += value.byteLength; }
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.byteLength; }
  return out;
}

/** Eintrag vollständig als Bytes (nur für kleine Einträge gedacht, z. B. GPX-Routen, FIT-Dateien). */
export async function entryBytes(blob, entry) { return collect(await entryStream(blob, entry)); }

/** Eintrag vollständig als Text (UTF-8). */
export async function entryText(blob, entry) { return new TextDecoder('utf-8').decode(await entryBytes(blob, entry)); }

/** gzip-Daten (Blob oder Bytes) entpacken. */
export async function gunzip(data) {
  if (typeof DecompressionStream === 'undefined') throw new Error('Dieser Browser kann .gz-Dateien nicht entpacken.');
  const blob = data instanceof Blob ? data : new Blob([data]);
  return collect(blob.stream().pipeThrough(new DecompressionStream('gzip')));
}
