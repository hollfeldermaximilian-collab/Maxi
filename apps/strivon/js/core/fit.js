// FIT-Dateien lesen (Garmin, Wahoo, Coros, Suunto, Zwift, Polar …) – ohne Bibliothek, ohne Netz.
// Ausgewertet werden nur die Nachrichten, die STRIVON braucht: file_id (0), session (18), lap (19), record (20).
// Ungültige Werte (Platzhalter der FIT-Spezifikation) werden als null gelesen, nie geschätzt.

const FIT_EPOCH_S = 631065600; // 1989-12-31T00:00:00Z in Unix-Sekunden
const SEMI = 180 / 2 ** 31;

// Basistypen: Größe, Leser, Platzhalter für „ungültig“
const BASE = {
  0x00: [1, 'u8', 0xff], 0x01: [1, 'i8', 0x7f], 0x02: [1, 'u8', 0xff], 0x83: [2, 'i16', 0x7fff], 0x84: [2, 'u16', 0xffff],
  0x85: [4, 'i32', 0x7fffffff], 0x86: [4, 'u32', 0xffffffff], 0x07: [1, 'str', null], 0x88: [4, 'f32', null], 0x89: [8, 'f64', null],
  0x0a: [1, 'u8', 0x00], 0x8b: [2, 'u16', 0x0000], 0x8c: [4, 'u32', 0x00000000], 0x0d: [1, 'u8', 0xff],
  0x8e: [8, 'i64', null], 0x8f: [8, 'u64', null], 0x90: [8, 'u64', null]
};

// FIT „sport“ → STRIVON-Sportart (run/bike/walk/hike/swim/row/strength/hiit/yoga/other)
export function fitSport(sport, sub) {
  if (sport === 10 && sub === 20) return 'strength'; // training / strength_training
  if (sub === 43) return 'yoga';
  if (sport === 10 && (sub === 19 || sub === 26)) return 'yoga'; // flexibility_training, pilates
  if (sport === 62) return 'hiit';
  if (sport === 1) return 'run';
  if (sport === 2 || sport === 21) return 'bike'; // cycling, e_biking
  if (sport === 5) return 'swim';
  if (sport === 11) return 'walk';
  if (sport === 17 || sport === 16) return 'hike'; // hiking, mountaineering
  if (sport === 15) return 'row';
  if (sport === 4 && sub === 14) return 'row'; // fitness_equipment / indoor_rowing
  if (sport === 4 && sub === 6) return 'bike'; // indoor_cycling
  if (sport === 4 && sub === 1) return 'run'; // treadmill
  if (sport === 10) return 'strength';
  return 'other';
}

/**
 * FIT-Datei dekodieren.
 * @param {Uint8Array|ArrayBuffer} input
 * @returns {{fileType:number|null, sessions:object[], laps:object[], records:object[]}}
 */
export function decodeFit(input) {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (buf.length < 12) throw new Error('Keine FIT-Datei (zu kurz).');
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out = { fileType: null, sessions: [], laps: [], records: [] };
  let pos = 0;
  while (pos + 12 <= buf.length) { // mehrere FIT-Dateien hintereinander („chained“) sind erlaubt
    const hsize = buf[pos];
    if ((hsize !== 12 && hsize !== 14) || pos + hsize > buf.length) {
      if (pos === 0) throw new Error('Keine FIT-Datei (Dateikopf fehlt).');
      break;
    }
    if (String.fromCharCode(buf[pos + 8], buf[pos + 9], buf[pos + 10], buf[pos + 11]) !== '.FIT') {
      if (pos === 0) throw new Error('Keine FIT-Datei (Kennung „.FIT“ fehlt).');
      break;
    }
    const dataSize = dv.getUint32(pos + 4, true);
    const end = Math.min(buf.length, pos + hsize + dataSize);
    readRecords(buf, dv, pos + hsize, end, out);
    pos = end + 2; // CRC am Ende
  }
  return out;
}

function readValue(dv, o, type, size, little) {
  const b = BASE[type] || [1, 'u8', null];
  const n = b[0];
  if (b[1] === 'str') {
    let s = '';
    for (let i = 0; i < size; i++) { const c = dv.getUint8(o + i); if (!c) break; s += String.fromCharCode(c); }
    return s || null;
  }
  if (size < n) return null;
  let v;
  switch (b[1]) {
    case 'u8': v = dv.getUint8(o); break;
    case 'i8': v = dv.getInt8(o); break;
    case 'u16': v = dv.getUint16(o, little); break;
    case 'i16': v = dv.getInt16(o, little); break;
    case 'u32': v = dv.getUint32(o, little); break;
    case 'i32': v = dv.getInt32(o, little); break;
    case 'f32': v = dv.getFloat32(o, little); return Number.isFinite(v) ? v : null;
    case 'f64': v = dv.getFloat64(o, little); return Number.isFinite(v) ? v : null;
    case 'u64': case 'i64': {
      const lo = dv.getUint32(o + (little ? 0 : 4), little), hi = dv.getUint32(o + (little ? 4 : 0), little);
      if (lo === 0xffffffff && hi === 0xffffffff) return null;
      return hi * 2 ** 32 + lo;
    }
    default: v = dv.getUint8(o);
  }
  return v === b[2] ? null : v;
}

function readRecords(buf, dv, start, end, out) {
  const defs = new Map();
  let p = start, lastTs = null;
  while (p < end) {
    const h = buf[p++];
    if (h & 0x80) { // komprimierter Zeitstempel-Kopf
      const local = (h >> 5) & 0x03, off = h & 0x1f;
      const def = defs.get(local);
      if (!def) throw new Error('FIT-Datei beschädigt (Daten ohne Definition).');
      if (lastTs != null) {
        let ts = (lastTs & ~0x1f) + off;
        if (off < (lastTs & 0x1f)) ts += 0x20;
        lastTs = ts;
      }
      p = readData(buf, dv, p, def, out, lastTs, v => { lastTs = v; });
      continue;
    }
    const local = h & 0x0f;
    if (h & 0x40) { // Definitionsnachricht
      const little = buf[p + 1] === 0;
      const global = little ? dv.getUint16(p + 2, true) : dv.getUint16(p + 2, false);
      const nf = buf[p + 4];
      p += 5;
      const fields = [];
      for (let i = 0; i < nf; i++, p += 3) fields.push({ num: buf[p], size: buf[p + 1], type: buf[p + 2] });
      let devSize = 0;
      if (h & 0x20) { const nd = buf[p++]; for (let i = 0; i < nd; i++, p += 3) devSize += buf[p + 1]; }
      defs.set(local, { global, little, fields, devSize, size: fields.reduce((s, f) => s + f.size, 0) + devSize });
      if (p > end) throw new Error('FIT-Datei beschädigt (Definition abgeschnitten).');
    } else {
      const def = defs.get(local);
      if (!def) throw new Error('FIT-Datei beschädigt (Daten ohne Definition).');
      p = readData(buf, dv, p, def, out, null, v => { lastTs = v; });
    }
  }
}

function readData(buf, dv, p, def, out, compressedTs, setTs) {
  if (p + def.size > buf.length) return buf.length;
  const g = def.global;
  if (g !== 0 && g !== 18 && g !== 19 && g !== 20) {
    // Zeitstempel trotzdem merken (für komprimierte Köpfe)
    let o = p;
    for (const f of def.fields) { if (f.num === 253) { const v = readValue(dv, o, f.type, f.size, def.little); if (v != null) setTs(v); } o += f.size; }
    return p + def.size;
  }
  const m = {};
  let o = p;
  for (const f of def.fields) { m[f.num] = readValue(dv, o, f.type, f.size, def.little); o += f.size; }
  if (m[253] != null) setTs(m[253]);
  const ts = m[253] ?? compressedTs;
  const t = v => (v == null ? null : (v + FIT_EPOCH_S) * 1000);
  if (g === 0) { if (out.fileType == null && m[0] != null) out.fileType = m[0]; }
  else if (g === 20) {
    const lat = m[0], lon = m[1];
    const alt = m[78] != null ? m[78] / 5 - 500 : m[2] != null ? m[2] / 5 - 500 : null;
    const speed = m[73] != null ? m[73] / 1000 : m[6] != null ? m[6] / 1000 : null;
    out.records.push({
      t: t(ts), lat: lat == null ? null : lat * SEMI, lon: lon == null ? null : lon * SEMI,
      ele: alt, hr: m[3] ?? null, dist: m[5] != null ? m[5] / 100 : null, speed, cad: m[4] ?? null, power: m[7] ?? null
    });
  } else {
    const rec = {
      start: t(m[2]), end: t(ts), elapsed_sec: m[7] != null ? m[7] / 1000 : null, timer_sec: m[8] != null ? m[8] / 1000 : null,
      distance_m: m[9] != null ? m[9] / 100 : null, avg_hr: m[16] ?? null, max_hr: m[17] ?? null, kcal: m[11] ?? null
    };
    if (g === 18) {
      Object.assign(rec, { sport: m[5] ?? null, sub_sport: m[6] ?? null, ascent_m: m[22] ?? null, descent_m: m[23] ?? null,
        avg_speed: m[124] != null ? m[124] / 1000 : m[14] != null ? m[14] / 1000 : null });
      out.sessions.push(rec);
    } else { rec.avg_hr = m[15] ?? null; rec.max_hr = m[16] ?? null; out.laps.push(rec); } // Runde: Pulsfelder 15/16
  }
  return p + def.size;
}

/**
 * Aus einer dekodierten FIT-Datei Aktivitäten im STRIVON-Format machen (eine je Session).
 * Punkte: {lat, lon, ele, t, hr}; Indoor-Einheiten ohne GPS haben points = [].
 */
export function fitActivities(fit) {
  if (fit.fileType != null && fit.fileType !== 4) return []; // nur Aktivitätsdateien (keine Kurse, Einstellungen, Tageswerte)
  const recs = fit.records.filter(r => r.t != null);
  const sessions = fit.sessions.length ? fit.sessions : recs.length ? [{ start: recs[0].t, end: recs[recs.length - 1].t, sport: null, sub_sport: null }] : [];
  return sessions.map(s => {
    const from = s.start ?? recs[0]?.t, to = s.end ?? (s.start != null && s.elapsed_sec != null ? s.start + s.elapsed_sec * 1000 : recs[recs.length - 1]?.t);
    const inSession = recs.filter(r => (from == null || r.t >= from) && (to == null || r.t <= to));
    const points = inSession.filter(r => r.lat != null && r.lon != null && Math.abs(r.lat) <= 90 && Math.abs(r.lon) <= 180)
      .map(r => ({ lat: r.lat, lon: r.lon, ele: r.ele, t: r.t, hr: r.hr }));
    const hrs = inSession.map(r => r.hr).filter(x => x > 0);
    const lastDist = [...inSession].reverse().find(r => r.dist != null)?.dist ?? null;
    const laps = fit.laps.filter(l => l.start != null && (from == null || l.start >= from - 1000) && (to == null || l.start <= to))
      .map((l, i) => ({ n: i + 1, sec: l.timer_sec ?? l.elapsed_sec, m: l.distance_m }));
    return {
      sport: fitSport(s.sport, s.sub_sport),
      start: from != null ? new Date(from).toISOString() : null,
      duration_sec: s.timer_sec != null ? Math.round(s.timer_sec) : s.elapsed_sec != null ? Math.round(s.elapsed_sec) : from != null && to != null ? Math.round((to - from) / 1000) : null,
      elapsed_sec: s.elapsed_sec != null ? Math.round(s.elapsed_sec) : null,
      distance_m: s.distance_m != null ? Math.round(s.distance_m) : lastDist != null ? Math.round(lastDist) : null,
      avg_hr: s.avg_hr ?? (hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null),
      max_hr: s.max_hr ?? (hrs.length ? Math.max(...hrs) : null),
      kcal: s.kcal ?? null, elev_gain_m: s.ascent_m ?? null, elev_loss_m: s.descent_m ?? null,
      laps: laps.length > 1 ? laps : [], points
    };
  }).filter(a => a.start && (a.duration_sec || a.distance_m));
}
