// Datei-Import im Hintergrund (Web Worker): Apple-Health-Export, Strava-Archiv, Garmin-Archiv,
// einzelne FIT/GPX/TCX-Dateien (auch .gz). Läuft als Modul-Worker; ohne Worker-Unterstützung
// ruft views/imports.js runJob() direkt auf (dann mit Pausen, damit die Oberfläche nicht einfriert).
//
// Nachrichten an den Worker:  {id, cmd:'scan', files:[File]}  ·  {id, cmd:'tracks', files:[File], items:[{key, ref, max}]}
// Antworten:  {id, type:'progress', p, label}  ·  {id, type:'track', key, points, stats}  ·  {id, type:'result', result}  ·  {id, type:'error', message}

import { listZip, entryStream, entryBytes, isZip, isGzip, gunzip } from '../core/zip.js';
import { createHealthParser } from '../core/applehealth.js';
import { decodeFit, fitActivities } from '../core/fit.js';
import { parseTrack, trackStats } from '../core/gpx.js';
import { hash } from '../core/util.js';

const MAX_INNER_ZIP = 400 * 1024 * 1024; // verschachtelte Archive (Garmin) höchstens so groß in den Speicher
const TRACK_EXT = /\.(fit|gpx|tcx)(\.gz)?$/i;

// ------------------------------------------------------------------ Hilfen
async function sha16(s) {
  try {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
  } catch { return hash(s).toString(16).padStart(8, '0') + hash(`${s}#`).toString(16).padStart(8, '0'); }
}
const r5 = v => Math.round(v * 1e5) / 1e5, r1 = v => Math.round(v * 10) / 10;

/** Punkte auf höchstens max reduzieren, als kompakte Arrays [lat, lon, ele, t, hr] (Format von endurance.js). */
export function compactPoints(points, max = 1500) {
  if (!points?.length) return [];
  const step = Math.max(1, Math.ceil(points.length / max));
  const out = [];
  const one = p => [r5(p.lat), r5(p.lon), p.ele == null ? null : r1(p.ele), p.t ?? null, p.hr ?? null];
  for (let i = 0; i < points.length; i += step) out.push(one(points[i]));
  if (points.length > 1 && (points.length - 1) % step) out.push(one(points[points.length - 1]));
  return out;
}

function statsOf(points, base = {}) {
  if (!points?.length || points.length < 2) return { ...base };
  const st = trackStats(points);
  return {
    moving_sec: st.moving_sec ? Math.round(st.moving_sec) : base.moving_sec ?? null,
    elev_gain_m: base.elev_gain_m ?? (st.elev_gain_m != null ? Math.round(st.elev_gain_m) : null),
    elev_loss_m: base.elev_loss_m ?? (st.elev_loss_m != null ? Math.round(st.elev_loss_m) : null),
    avg_hr: base.avg_hr ?? st.avg_hr, max_hr: base.max_hr ?? st.max_hr,
    splits: st.splits.map(s => ({ km: s.km, sec: Math.round(s.sec) })), gps_jumps: st.gps_jumps, gaps: st.gaps,
    ...(base.kcal ? { kcal: base.kcal } : {}), ...(base.laps?.length ? { laps: base.laps } : {})
  };
}
const clean = o => { for (const k of Object.keys(o)) if (o[k] == null || (Array.isArray(o[k]) && !o[k].length)) delete o[k]; return o; };

/** Track-Datei (Bytes) lesen → Aktivitäten mit Punkten. kind: fit|gpx|tcx */
function readTrackBytes(bytes, kind) {
  if (kind === 'fit') return fitActivities(decodeFit(bytes)).map(a => ({ ...a, format: 'FIT' }));
  const text = new TextDecoder('utf-8').decode(bytes);
  const p = parseTrack(text);
  const st = p.points.length ? trackStats(p.points) : null;
  if (!st?.start_time) return [];
  return [{ sport: p.sport || 'other', start: st.start_time, duration_sec: st.duration_sec ? Math.round(st.duration_sec) : null,
    distance_m: Math.round(st.distance_m), points: p.points, title: p.name || null, format: p.format,
    elev_gain_m: st.elev_gain_m != null ? Math.round(st.elev_gain_m) : null }];
}
function kindOf(name) { const m = TRACK_EXT.exec(name || ''); return m ? { kind: m[1].toLowerCase(), gz: !!m[2] } : null; }

// ------------------------------------------------------------------ Strava-CSV
export function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.length > 1 || r[0]);
}
const MONTHS = { jan: 0, feb: 1, mar: 2, mär: 2, maer: 2, apr: 3, may: 4, mai: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, okt: 9, nov: 10, dec: 11, dez: 11 };
/** Datumsformate im Strava-Export (UTC): "Jan 1, 2024, 7:00:00 AM", "1 Jan 2024, 07:00:00", "01.01.2024, 07:00:00". */
export function stravaDate(s) {
  s = String(s || '').trim();
  let m = /^([A-Za-zä]{3,4})\.? (\d{1,2}), (\d{4}),? (\d{1,2}):(\d{2}):(\d{2})\s*(AM|PM)?$/i.exec(s);
  if (m) { let h = +m[4]; if (m[7]) { h %= 12; if (/pm/i.test(m[7])) h += 12; } const mo = MONTHS[m[1].toLowerCase().slice(0, 3)] ?? MONTHS[m[1].toLowerCase()]; if (mo == null) return null; return Date.UTC(+m[3], mo, +m[2], h, +m[5], +m[6]); }
  m = /^(\d{1,2}) ([A-Za-zä]{3,4})\.? (\d{4}),? (\d{1,2}):(\d{2}):(\d{2})$/.exec(s);
  if (m) { const mo = MONTHS[m[2].toLowerCase().slice(0, 3)] ?? MONTHS[m[2].toLowerCase()]; if (mo == null) return null; return Date.UTC(+m[3], mo, +m[1], +m[4], +m[5], +m[6]); }
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{4}),? (\d{1,2}):(\d{2}):(\d{2})$/.exec(s);
  if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +m[6]);
  m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return null;
}
export function stravaSport(t) {
  const s = String(t || '').toLowerCase().replace(/\s/g, '');
  if (/hike|wander/.test(s)) return 'hike'; // vor „run“: „Wanderung“ enthält „run“
  if (/run|lauf/.test(s)) return 'run';
  if (/ride|bike|cycl|radfahrt|rad/.test(s)) return 'bike';
  if (/walk|spazier|gehen/.test(s)) return 'walk';
  if (/swim|schwimm/.test(s)) return 'swim';
  if (/row|ruder|kayak|canoe|paddl/.test(s)) return 'row';
  if (/weight|kraft|crossfit/.test(s)) return 'strength';
  if (/hiit|highintensity/.test(s)) return 'hiit';
  if (/yoga|pilates/.test(s)) return 'yoga';
  return 'other';
}
const num = v => { if (v == null || v === '') return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };

// ------------------------------------------------------------------ Auftrag ausführen
/**
 * @param {{cmd:string, files:File[], items?:object[]}} msg
 * @param {(m:object)=>void} post
 * @param {{yieldFn?:()=>Promise<void>, cancelled?:()=>boolean}} opt
 */
export async function runJob(msg, post, opt = {}) {
  const yieldFn = opt.yieldFn || null;
  let lastYield = Date.now();
  const breathe = async () => {
    if (opt.cancelled?.()) throw new Error('abgebrochen');
    if (yieldFn && Date.now() - lastYield > 25) { await yieldFn(); lastYield = Date.now(); }
  };
  if (msg.cmd === 'tracks') return runTracks(msg, post, breathe);
  const files = msg.files || [];
  const total = files.reduce((s, f) => s + (f.size || 0), 0) || 1;
  let done = 0, lastPost = 0;
  const progress = (extra, label) => {
    const now = Date.now();
    if (now - lastPost < 120 && extra !== 0) return;
    lastPost = now;
    post({ type: 'progress', p: Math.min(0.99, (done + extra) / total), label });
  };
  const result = { activities: [], days: {}, notes: [], sources: {}, range: null, health: null };
  const seen = new Set();
  const buckets = new Map(); // Startzeit in 2-Minuten-Fächern: dieselbe Einheit aus zwei Dateien nur einmal
  const dupTime = ms => { const b = Math.floor(ms / 120000); for (const k of [b - 1, b, b + 1]) if ((buckets.get(k) || []).some(x => Math.abs(x - ms) <= 120000)) return true; return false; };
  const addAct = async (a, source, ref, fileIdx) => {
    if (!a.start) return;
    const ms = typeof a.start === 'number' ? a.start : Date.parse(a.start);
    if (!Number.isFinite(ms)) return;
    const startIso = new Date(ms).toISOString();
    const key = a.key || `${source === 'Apple Health' ? 'hk' : source === 'Strava-Export' ? 'strava' : 'trk'}-${await sha16(`${startIso}|${a.sport}`)}`;
    if (seen.has(key) || dupTime(ms)) { result.dupes = (result.dupes || 0) + 1; return; }
    seen.add(key);
    const bk = Math.floor(ms / 120000); buckets.set(bk, [...(buckets.get(bk) || []), ms]);
    const pts = a.points || null;
    const stats = clean(statsOf(pts, { avg_hr: a.avg_hr ?? a.stats?.avg_hr, max_hr: a.max_hr ?? a.stats?.max_hr, kcal: a.kcal ?? a.stats?.kcal,
      elev_gain_m: a.elev_gain_m ?? a.stats?.elev_gain_m, elev_loss_m: a.elev_loss_m, laps: a.laps }));
    result.activities.push(clean({
      key, sport: a.sport || 'other', title: a.title || a.art || null, start: startIso, day: a.day || null,
      duration_sec: a.duration_sec ?? null, distance_m: a.distance_m ?? null, stats, source,
      track: (pts && pts.length > 1) || ref?.path ? clean({ file: fileIdx, path: ref?.path ?? null, outer: ref?.outer ?? null, kind: ref?.kind, gz: !!ref?.gz }) : null,
      device: a.source || null
    }));
    result.sources[source] = (result.sources[source] || 0) + 1;
  };

  for (let fi = 0; fi < files.length; fi++) {
    const file = files[fi], name = file.name || 'Datei';
    try {
      if (await isZip(file)) {
        const entries = await listZip(file);
        const xml = entries.find(e => /(^|\/)export\.xml$/i.test(e.name));
        if (xml) await scanHealth(file, xml, fi);
        else if (entries.some(e => /(^|\/)activities\.csv$/i.test(e.name))) await scanStrava(file, entries, fi);
        else await scanTrackZip(file, entries, fi, 0);
      } else if (/\.xml$/i.test(name) || await looksLikeHealthXml(file)) {
        await scanHealth(file, null, fi);
      } else if (/\.csv$/i.test(name)) {
        await scanStravaCsv(await file.text(), null, [], fi);
      } else {
        let k = kindOf(name);
        let bytes = new Uint8Array(await file.arrayBuffer());
        if (await isGzip(file)) { bytes = await gunzip(bytes); k = kindOf(name.replace(/\.gz$/i, '')) || k; }
        if (!k) k = sniffKind(bytes);
        if (!k) { result.notes.push(`${name}: Format nicht erkannt (erwartet: Apple-Health-Export, .fit, .gpx, .tcx, Strava- oder Garmin-Archiv).`); }
        else for (const a of readTrackBytes(bytes, k.kind)) await addAct({ ...a, title: a.title || name.replace(/\.(fit|gpx|tcx)(\.gz)?$/i, '') }, `${k.kind.toUpperCase()}-Import`, { path: null, kind: k.kind, gz: !!k.gz }, fi);
      }
    } catch (e) {
      if (e?.message === 'abgebrochen') throw e;
      result.notes.push(`${name}: ${e?.message || e}`);
    }
    done += file.size || 0;
    progress(0, `${name} gelesen`);
  }
  result.activities.sort((a, b) => a.start.localeCompare(b.start));
  const days = Object.keys(result.days).sort();
  const actDays = result.activities.map(a => (a.day || a.start.slice(0, 10)));
  const all = [...days, ...actDays].sort();
  result.range = all.length ? { from: all[0], to: all[all.length - 1] } : null;
  post({ type: 'result', result });
  return result;

  // ---------------- Apple Health
  async function looksLikeHealthXml(f) {
    const head = await f.slice(0, 4096).text();
    return /<HealthData\b|<!DOCTYPE HealthData/.test(head);
  }
  async function scanHealth(file, entry, fi) {
    const parser = createHealthParser();
    const size = entry ? entry.compSize : file.size;
    let read = 0;
    const stream = entry ? await entryStream(file, entry, n => { read += n; }) : file.stream().pipeThrough(new TransformStream({ transform(c, ctl) { read += c.byteLength; ctl.enqueue(c); } }));
    const reader = stream.pipeThrough(new TextDecoderStream('utf-8')).getReader();
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      parser.feed(value);
      progress(Math.min(size, read) * (file.size / (size || 1)), 'Apple-Health-Export wird gelesen …');
      await breathe();
    }
    const r = parser.end();
    if (!r.records && !r.workouts.length) throw new Error('Keine Apple-Health-Daten gefunden (ist es die Datei export.xml bzw. export.zip?).');
    for (const [d, v] of Object.entries(r.days)) result.days[d] = { ...(result.days[d] || {}), ...v };
    for (const w of r.workouts) {
      await addAct({ ...w, start: w.start, title: w.art, day: w.day }, 'Apple Health', w.route && entry ? { path: w.route, kind: 'gpx' } : null, fi);
      await breathe();
    }
    result.health = { records: r.records, workouts: r.workouts.length, days: Object.keys(r.days).length, exportDate: r.exportDate, routes: entry ? r.workouts.filter(w => w.route).length : 0 };
    if (!entry && r.workouts.some(w => w.route)) result.notes.push('Strecken (GPS) liegen nur in export.zip – mit der ZIP-Datei werden sie mit übernommen.');
  }

  // ---------------- Strava-Archiv
  async function scanStrava(file, entries, fi) {
    const csvE = entries.find(e => /(^|\/)activities\.csv$/i.test(e.name));
    const text = new TextDecoder('utf-8').decode(await entryBytes(file, csvE));
    await scanStravaCsv(text, file, entries, fi);
  }
  async function scanStravaCsv(text, file, entries, fi) {
    const rows = parseCSV(text);
    if (rows.length < 2) throw new Error('activities.csv ist leer.');
    const head = rows[0].map(h => h.trim());
    const idx = (name, nth = 0) => { let n = -1; for (let i = 0; i < head.length; i++) if (head[i] === name && ++n === nth) return i; return -1; };
    const col = { id: idx('Activity ID'), date: idx('Activity Date'), name: idx('Activity Name'), type: idx('Activity Type'), elapsed: idx('Elapsed Time'),
      moving: idx('Moving Time'), distKm: idx('Distance'), distM: idx('Distance', 1), file: idx('Filename'), gain: idx('Elevation Gain'),
      avgHr: idx('Average Heart Rate'), maxHr: idx('Max Heart Rate'), kcal: idx('Calories') };
    if (col.id < 0 || col.date < 0) throw new Error('activities.csv: Spalten „Activity ID“/„Activity Date“ fehlen.');
    const byName = new Map(entries.map(e => [e.name.replace(/^.*?activities\//, 'activities/'), e]));
    let i = 0;
    for (const r of rows.slice(1)) {
      i++;
      const id = r[col.id]?.trim(); if (!id) continue;
      const fname = col.file >= 0 ? (r[col.file] || '').trim() : '';
      const entry = fname && file ? byName.get(fname) || entries.find(e => e.name.endsWith(fname)) : null;
      let fromFile = null;
      if (entry && kindOf(entry.name)) {
        try {
          const k = kindOf(entry.name);
          let bytes = await entryBytes(file, entry);
          if (k.gz) bytes = await gunzip(bytes);
          fromFile = readTrackBytes(bytes, k.kind)[0] || null;
          if (fromFile) fromFile.ref = { path: entry.name, kind: k.kind, gz: k.gz };
        } catch { fromFile = null; }
      }
      const startMs = fromFile?.start ? Date.parse(fromFile.start) : stravaDate(r[col.date]);
      if (startMs == null) { result.notes.push(`Strava-Aktivität ${id}: Datum unlesbar, übersprungen.`); continue; }
      const distM = col.distM >= 0 ? num(r[col.distM]) : null, distKm = col.distKm >= 0 ? num(r[col.distKm]) : null;
      const a = {
        key: `strava-${id}`, sport: stravaSport(r[col.type]), title: (r[col.name] || '').trim() || null, start: startMs,
        duration_sec: num(r[col.moving]) || num(r[col.elapsed]) || fromFile?.duration_sec || null,
        distance_m: distM != null ? Math.round(distM) : distKm != null ? Math.round(distKm * 1000) : fromFile?.distance_m ?? null,
        avg_hr: num(r[col.avgHr]) ? Math.round(num(r[col.avgHr])) : fromFile?.avg_hr ?? null, max_hr: num(r[col.maxHr]) ? Math.round(num(r[col.maxHr])) : fromFile?.max_hr ?? null,
        kcal: num(r[col.kcal]) ? Math.round(num(r[col.kcal])) : null, elev_gain_m: num(r[col.gain]) != null ? Math.round(num(r[col.gain])) : fromFile?.elev_gain_m ?? null,
        points: fromFile?.points || null, laps: fromFile?.laps
      };
      await addAct(a, 'Strava-Export', fromFile?.ref || null, fi);
      if (file) progress((i / rows.length) * (file.size || 0), `Strava: ${i} von ${rows.length - 1} Aktivitäten`);
      await breathe();
    }
  }

  // ---------------- Archiv mit FIT/GPX/TCX (Garmin, Wahoo …), auch verschachtelt
  async function scanTrackZip(blob, entries, fi, depth, outer = null) {
    const tracks = entries.filter(e => !e.dir && kindOf(e.name));
    const inner = depth === 0 ? entries.filter(e => !e.dir && /\.zip$/i.test(e.name)) : [];
    if (!tracks.length && !inner.length) throw new Error('Im Archiv sind keine FIT-, GPX- oder TCX-Dateien.');
    const zipSize = blob.size || 1;
    let n = 0;
    for (const e of tracks) {
      n++;
      try {
        const k = kindOf(e.name);
        let bytes = await entryBytes(blob, e);
        if (k.gz) bytes = await gunzip(bytes);
        const acts = readTrackBytes(bytes, k.kind);
        const src = /garmin|DI_CONNECT/i.test(`${outer || ''}/${e.name}`) ? 'Garmin-Export' : `${k.kind.toUpperCase()}-Import`;
        for (const a of acts) await addAct({ ...a, title: a.title || null }, src, { path: e.name, outer, kind: k.kind, gz: k.gz }, fi);
      } catch { /* einzelne kaputte Datei überspringen */ }
      if (depth === 0) progress((e.offset / zipSize) * (files[fi]?.size || 0), `Archiv: ${n} von ${tracks.length} Dateien`);
      await breathe();
    }
    for (const e of inner) {
      if (e.compSize > MAX_INNER_ZIP) { result.notes.push(`${e.name}: Teilarchiv größer als 400 MB – bitte entpacken und die FIT-Dateien einzeln wählen.`); continue; }
      try {
        const b = new Blob([await entryBytes(blob, e)]);
        await scanTrackZip(b, await listZip(b), fi, depth + 1, e.name);
      } catch (err) { if (err?.message === 'abgebrochen') throw err; result.notes.push(`${e.name}: ${err?.message || err}`); }
    }
  }
}

function sniffKind(bytes) {
  if (bytes.length > 12 && bytes[8] === 0x2e && bytes[9] === 0x46 && bytes[10] === 0x49 && bytes[11] === 0x54) return { kind: 'fit', gz: false };
  const head = new TextDecoder().decode(bytes.subarray(0, 2048));
  if (/<gpx[\s>]/i.test(head)) return { kind: 'gpx', gz: false };
  if (/<TrainingCenterDatabase/i.test(head)) return { kind: 'tcx', gz: false };
  return null;
}

/** Strecken (GPS-Punkte) für ausgewählte Aktivitäten nachladen. */
async function runTracks(msg, post, breathe) {
  const files = msg.files || [], items = msg.items || [];
  const zips = new Map();
  let i = 0;
  for (const it of items) {
    i++;
    const { file: fi, path, outer, kind, gz } = it.ref || {};
    try {
      if (!files[fi]) throw new Error('Datei fehlt');
      // Archiv (ggf. verschachtelt) einmal öffnen und merken
      const open = async () => {
        const id = `${fi}|${outer || ''}`;
        if (zips.has(id)) return zips.get(id);
        let blob = files[fi];
        if (outer) {
          const top = await open.top();
          const e = top.find(x => x.name === outer);
          if (!e) throw new Error('Teilarchiv fehlt');
          blob = new Blob([await entryBytes(files[fi], e)]);
        }
        const z = { blob, entries: await listZip(blob) };
        zips.set(id, z);
        return z;
      };
      open.top = async () => { const id = `${fi}|`; if (!zips.has(id)) zips.set(id, { blob: files[fi], entries: await listZip(files[fi]) }); return zips.get(id).entries; };
      let bytes;
      if (path) {
        const z = await open();
        const e = z.entries.find(x => x.name === path || x.name.endsWith(`/${path}`));
        if (!e) throw new Error('Strecke nicht im Archiv');
        bytes = await entryBytes(z.blob, e);
      } else bytes = new Uint8Array(await files[fi].arrayBuffer());
      if (gz || (bytes[0] === 0x1f && bytes[1] === 0x8b)) bytes = await gunzip(bytes);
      const acts = readTrackBytes(bytes, kind || sniffKind(bytes)?.kind || 'gpx');
      const want = it.start ? Date.parse(it.start) : null;
      const a = acts.find(x => want == null || Math.abs(Date.parse(x.start) - want) < 6 * 3600000) || acts[0];
      const pts = a?.points || [];
      post({ type: 'track', key: it.key, points: compactPoints(pts, it.max || 1500), stats: pts.length > 1 ? clean(statsOf(pts)) : null });
    } catch (e) {
      if (e?.message === 'abgebrochen') throw e;
      post({ type: 'track', key: it.key, points: null, error: String(e?.message || e) });
    }
    post({ type: 'progress', p: i / items.length, label: `Strecken: ${i} von ${items.length}` });
    await breathe();
  }
  post({ type: 'result', result: { tracks: items.length } });
}

// ------------------------------------------------------------------ Worker-Einstieg
if (typeof self !== 'undefined' && typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async e => {
    const { id } = e.data || {};
    try { await runJob(e.data, m => self.postMessage({ id, ...m })); }
    catch (err) { self.postMessage({ id, type: 'error', message: String(err?.message || err) }); }
  };
}
