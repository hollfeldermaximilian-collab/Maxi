// GPX/TCX-Import (Kap. 20, 23, 39): validiert Größe, Zeiten, Koordinaten; berechnet Distanz, Splits,
// Höhenmeter; Privatzonen für geteilte Vorschauen. Keine erfundenen Punkte bei Lücken.

const R = 6371008.8;
const rad = d => d * Math.PI / 180;
export const MAX_FILE_BYTES = 15 * 1024 * 1024;

export function haversine(a, b) {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function attr(tag, name) { const m = tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`)); return m ? m[1] : null; }
function inner(block, name) { const m = block.match(new RegExp(`<(?:\\w+:)?${name}[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`)); return m ? m[1].trim() : null; }

export function parseTrack(text) {
  if (typeof text !== 'string' || !text.length) throw new Error('Leere Datei.');
  if (text.length > MAX_FILE_BYTES) throw new Error('Datei ist größer als 15 MB.');
  const isGpx = /<gpx[\s>]/i.test(text), isTcx = /<TrainingCenterDatabase/i.test(text);
  if (!isGpx && !isTcx) throw new Error('Kein GPX- oder TCX-Format erkannt.');
  const pts = [];
  let name = null, sport = null;
  if (isGpx) {
    name = inner(text.replace(/<trkpt[\s\S]*$/, ''), 'name');
    const type = inner(text, 'type'); if (type) sport = type.toLowerCase();
    const re = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>|<trkpt\b([^>]*)\/>/g;
    let m;
    while ((m = re.exec(text))) {
      const tag = m[1] || m[3] || '', body = m[2] || '';
      const lat = Number(attr(tag, 'lat')), lon = Number(attr(tag, 'lon'));
      const ele = inner(body, 'ele'), time = inner(body, 'time'), hr = inner(body, 'hr');
      pts.push({ lat, lon, ele: ele == null ? null : Number(ele), t: time ? Date.parse(time) : null, hr: hr == null ? null : Number(hr) });
    }
  } else {
    const sm = text.match(/<Activity[^>]*Sport\s*=\s*["']([^"']+)["']/); if (sm) sport = sm[1].toLowerCase();
    const re = /<Trackpoint>([\s\S]*?)<\/Trackpoint>/g;
    let m;
    while ((m = re.exec(text))) {
      const b = m[1];
      const lat = inner(b, 'LatitudeDegrees'), lon = inner(b, 'LongitudeDegrees');
      const hrb = b.match(/<HeartRateBpm>[\s\S]*?<Value>([\d.]+)<\/Value>/);
      pts.push({ lat: lat == null ? NaN : Number(lat), lon: lon == null ? NaN : Number(lon), ele: inner(b, 'AltitudeMeters') == null ? null : Number(inner(b, 'AltitudeMeters')), t: inner(b, 'Time') ? Date.parse(inner(b, 'Time')) : null, hr: hrb ? Number(hrb[1]) : null, dist: inner(b, 'DistanceMeters') == null ? null : Number(inner(b, 'DistanceMeters')) });
    }
  }
  const valid = pts.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180);
  const dropped = pts.length - valid.length;
  if (!valid.length && !pts.length) throw new Error('Keine Trackpunkte gefunden.');
  // Zeitliche Plausibilität: nicht rückwärts, nicht in der Zukunft
  const now = Date.now() + 86400000;
  let badTime = 0;
  for (let i = 1; i < valid.length; i++) if (valid[i].t != null && valid[i - 1].t != null && valid[i].t < valid[i - 1].t) { valid[i].t = null; badTime++; }
  for (const p of valid) if (p.t != null && (p.t > now || p.t < Date.UTC(1990, 0, 1))) { p.t = null; badTime++; }
  return { name, sport: normalizeSport(sport), points: valid, indoor: !valid.length, dropped, badTime, format: isGpx ? 'GPX' : 'TCX' };
}

export function normalizeSport(s) {
  if (!s) return null;
  if (/run|lauf/.test(s)) return 'run';
  if (/bik|cycl|rad/.test(s)) return 'bike';
  if (/swim|schwimm/.test(s)) return 'swim';
  if (/walk|geh|hik|wander/.test(s)) return 'walk';
  return 'other';
}

/** Kennzahlen: Distanz, Dauer, Bewegungszeit, Höhenmeter (Schwelle gegen Rauschen), km-Splits, GPS-Sprünge. */
export function trackStats(points, { moveThresholdMps = 0.5, jumpMps = 60 } = {}) {
  let dist = 0, moving = 0, gain = 0, loss = 0, jumps = 0, gaps = 0;
  const splits = [];
  let splitStart = points[0]?.t ?? null, nextSplit = 1000, lastEle = points[0]?.ele ?? null;
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    let d = haversine(a, b);
    const dt = a.t != null && b.t != null ? (b.t - a.t) / 1000 : null;
    if (dt != null && dt > 0 && d / dt > jumpMps) { jumps++; d = 0; } // GPS-Sprung nicht werten
    if (dt != null && dt > 120) gaps++;
    dist += d; cum.push(dist);
    if (dt != null && dt > 0 && dt < 120 && d / dt > moveThresholdMps) moving += dt;
    if (b.ele != null) {
      if (lastEle == null) lastEle = b.ele;
      const de = b.ele - lastEle;
      if (Math.abs(de) >= 3) { if (de > 0) gain += de; else loss -= de; lastEle = b.ele; }
    }
    while (dist >= nextSplit && b.t != null && splitStart != null) {
      splits.push({ km: nextSplit / 1000, sec: (b.t - splitStart) / 1000 });
      splitStart = b.t; nextSplit += 1000;
    }
  }
  const t0 = points.find(p => p.t != null)?.t, t1 = [...points].reverse().find(p => p.t != null)?.t;
  const duration = t0 != null && t1 != null ? (t1 - t0) / 1000 : null;
  const hrs = points.map(p => p.hr).filter(x => x > 0);
  return {
    distance_m: dist, duration_sec: duration, moving_sec: moving || null, elev_gain_m: points.some(p => p.ele != null) ? gain : null,
    elev_loss_m: points.some(p => p.ele != null) ? loss : null, splits, gps_jumps: jumps, gaps,
    avg_hr: hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null,
    max_hr: hrs.length ? Math.max(...hrs) : null, start_time: t0 ? new Date(t0).toISOString() : null, cum
  };
}

/** Privatzone: Punkte im Radius um Start/Ende (und definierte Zonen) für geteilte Vorschau entfernen. */
export function applyPrivacy(points, { radius = 200, zones = [] } = {}) {
  if (!points.length) return [];
  const start = points[0], end = points[points.length - 1];
  const hidden = p => haversine(p, start) < radius || haversine(p, end) < radius || zones.some(z => haversine(p, z) < (z.r || radius));
  return points.filter(p => !hidden(p));
}

/** Route als SVG-Pfad (equirektangulär projiziert, ausreichend für Aktivitätsmaßstab). */
export function routePath(points, w = 300, h = 200, pad = 10) {
  if (points.length < 2) return '';
  const lat0 = rad(points.reduce((a, p) => a + p.lat, 0) / points.length);
  const xy = points.map(p => [p.lon * Math.cos(lat0), -p.lat]);
  const xs = xy.map(p => p[0]), ys = xy.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const s = Math.min((w - 2 * pad) / ((maxX - minX) || 1e-9), (h - 2 * pad) / ((maxY - minY) || 1e-9));
  const ox = (w - (maxX - minX) * s) / 2, oy = (h - (maxY - minY) * s) / 2;
  const step = Math.max(1, Math.floor(points.length / 800));
  let d = '';
  for (let i = 0; i < xy.length; i += step) {
    const x = (xy[i][0] - minX) * s + ox, y = (xy[i][1] - minY) * s + oy;
    d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return d;
}

/** Export einer Route als GPX (nur eigene Daten). */
export function toGPX(name, points) {
  const esc = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
  const pts = points.map(p => `<trkpt lat="${p.lat}" lon="${p.lon}">${p.ele != null ? `<ele>${p.ele}</ele>` : ''}${p.t != null ? `<time>${new Date(p.t).toISOString()}</time>` : ''}</trkpt>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="STRIVON" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(name)}</name><trkseg>${pts}</trkseg></trk></gpx>`;
}
