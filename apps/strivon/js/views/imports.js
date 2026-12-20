// Daten aus Dateien übernehmen (ohne Einrichtung, ohne Server): Apple-Health-Export, Garmin, Strava,
// Wahoo, Coros, Zwift, Polar, Suunto (.fit/.gpx/.tcx, auch als ZIP oder .gz).
// Gelesen wird im Hintergrund (js/workers/health-import.js), damit die App bei großen Dateien flüssig bleibt.
// Ehrlich: Es wird nur übernommen, was in den Dateien steht. Von Hand eingetragene Werte bleiben stehen.
import { icon, esc, toast } from '../ui.js';
import { store } from '../store.js';
import { prefs, SPORTS, grantXP } from '../app.js';
import { localDate, addDays } from '../core/util.js';
import { fmtNum, fmtDist, fmtDuration } from '../core/units.js';
import { pageHead, delegate } from './common.js';
import { loadingBar } from '../loader.js';

const TRACK_KEEP = 25;       // GPS-Strecken für so viele (neueste) Trainings übernehmen – Speicherplatz
const TRACK_POINTS_BULK = 800, TRACK_POINTS_FEW = 1500;
const DUP_MS = 120000;
const LABEL = { run: 'Laufen', bike: 'Radfahren', walk: 'Gehen', hike: 'Wandern', swim: 'Schwimmen', row: 'Rudern', strength: 'Krafttraining', hiit: 'HIIT', yoga: 'Yoga/Mobility', other: 'Sonstiges' };
const sportName = k => LABEL[k] || SPORTS[k]?.name || 'Training';
const METRIC = {
  steps: { name: 'Schritte', fmt: v => fmtNum(v, 0) },
  sleep_min: { name: 'Schlaf', fmt: v => fmtDuration(v * 60) },
  rhr: { name: 'Ruhepuls', fmt: v => `${v} bpm` },
  hrv: { name: 'HRV (SDNN)', fmt: v => `${v} ms` },
  weight: { name: 'Gewicht', fmt: v => `${fmtNum(v, 1)} kg` },
  body_fat_pct: { name: 'Körperfett', fmt: v => `${fmtNum(v, 1)} %` },
  vo2max: { name: 'VO2max', fmt: v => fmtNum(v, 1) }
};

// ------------------------------------------------------------------ Hintergrund-Auftrag
/** Startet einen Auftrag im Web Worker; ohne Worker im Hauptthread mit Pausen. → {done: Promise, cancel()} */
function job(msg, onMsg) {
  let cancelled = false, w = null, settled = false;
  const done = new Promise((resolve, reject) => {
    const handle = m => {
      if (m.type === 'result') { settled = true; resolve(m.result); }
      else if (m.type === 'error') { settled = true; reject(new Error(m.message)); }
      else onMsg(m);
    };
    const fallback = async () => {
      try {
        const mod = await import('../workers/health-import.js');
        await mod.runJob(msg, handle, { yieldFn: () => new Promise(r => setTimeout(r, 0)), cancelled: () => cancelled });
      } catch (e) { if (!settled) reject(e); }
    };
    let started = false;
    try { w = new Worker(new URL('../workers/health-import.js', import.meta.url), { type: 'module' }); } catch { w = null; }
    if (!w) { fallback(); return; }
    w.onmessage = e => { started = true; handle(e.data); if (settled) w.terminate(); };
    w.onerror = e => { // Modul-Worker nicht ladbar (alter Browser, gesperrt) → ohne Worker weiter
      e.preventDefault?.();
      if (!started && !cancelled) { w.terminate(); w = null; fallback(); } else if (!settled) { settled = true; reject(new Error('Hintergrundverarbeitung abgebrochen.')); }
    };
    w.postMessage({ id: 1, ...msg });
  });
  return { done, cancel() { cancelled = true; if (w) w.terminate(); } };
}

// ------------------------------------------------------------------ Dubletten und Zusammenführen
function existingStarts() {
  const arr = store.all('activities').map(a => Date.parse(a.start)).filter(Number.isFinite).sort((a, b) => a - b);
  return ms => { // binäre Suche: gibt es schon eine Einheit innerhalb von ±2 min?
    let lo = 0, hi = arr.length - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (Math.abs(arr[m] - ms) <= DUP_MS) return true; if (arr[m] < ms) lo = m + 1; else hi = m - 1; }
    return false;
  };
}
const actDay = a => a.day || localDate(new Date(a.start));

/** Tageswerte zusammenführen: von Hand eingetragene (abweichende, nicht importierte) Werte bleiben stehen. */
export function mergeDay(cur, vals, quelle, now = new Date().toISOString()) {
  const last = { ...(cur?.import?.werte || {}) };
  const taken = {}, kept = [];
  for (const [k, v] of Object.entries(vals)) {
    const have = cur?.[k];
    if (have != null && have !== '' && have !== v && last[k] !== have) { kept.push(k); continue; }
    if (have === v) continue;
    taken[k] = v;
  }
  if (!Object.keys(taken).length) return { doc: null, taken: [], kept };
  Object.assign(last, taken);
  return {
    doc: { ...(cur || {}), ...taken, import: { quelle, felder: Object.keys(last).sort(), werte: last, am: now }, source: cur?.source || quelle },
    taken: Object.keys(taken), kept
  };
}

// ------------------------------------------------------------------ Ansicht
const HOWTO = [
  ['heart', 'Apple Health (iPhone, Apple Watch)', 'Health-App öffnen → oben rechts dein Profilbild → ganz unten „Alle Gesundheitsdaten exportieren“ → „Exportieren“ → „In Dateien sichern“. Hier dann <b>export.zip</b> wählen. Enthält auch alles, was Garmin, Oura, Withings & Co. in Apple Health schreiben. Das Exportieren dauert auf dem iPhone ein paar Minuten.'],
  ['route', 'Garmin Connect', 'Einzelne Aktivität: in Garmin Connect (Web) Aktivität öffnen → Zahnrad → „Original exportieren“ (.zip mit .fit) oder „Nach GPX exportieren“. Alles auf einmal: Garmin-Konto → Datenverwaltung → „Daten exportieren“ – die ZIP-Datei aus der E-Mail hier wählen.'],
  ['run', 'Strava', 'Einzelne Aktivität: Aktivität öffnen → „…“ → „Original exportieren“ oder „GPX exportieren“. Alles: Einstellungen → Mein Konto → „Konto herunterladen oder löschen“ → „Archiv anfordern“; die ZIP-Datei aus der E-Mail hier wählen.'],
  ['bike', 'Wahoo, Coros, Zwift, Polar, Suunto', 'In der jeweiligen App die Aktivität als .fit (oder .gpx/.tcx) teilen bzw. exportieren und hier wählen – mehrere Dateien auf einmal gehen auch.']
];
const BACK = { r: 'health', label: 'Gesundheit' };

// Zustand auf Modulebene: Lesen und Übernehmen laufen weiter, auch wenn die Seite neu gezeichnet wird
// oder man zwischendurch woanders in der App ist.
const st = { phase: 'pick', files: [], scan: null, sel: null, job: null, out: null, el: null, bar: null };
const fmtD = d => new Date(`${d}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: '2-digit' });
const emitData = () => { store.emit('activities'); store.emit('metrics'); }; // gezielt, nicht '*' (das würde die Seite neu aufbauen)

function draw() {
  if (!st.el) return;
  if (st.phase === 'pick') drawPick();
  else if (st.phase === 'scan') drawBusy();
  else if (st.phase === 'preview') drawPreview();
  else if (st.phase === 'import') drawBusy();
  else drawDone();
}

function drawPick() {
  const el = st.el;
  el.innerHTML = `${pageHead('Daten importieren', 'Apple Health, Garmin, Strava, Wahoo & mehr – ohne Einrichtung', '', BACK)}
    <div class="card imp-drop" id="imp-drop">
      <span class="thumb">${icon('upload')}</span>
      <div class="grow"><h3>Datei wählen</h3><p class="small muted">export.zip aus Apple Health, Strava- oder Garmin-Archiv, .fit, .gpx, .tcx (auch mehrere)</p></div>
      <label class="btn primary">${icon('upload')}Auswählen<input type="file" id="imp-f" multiple hidden></label>
    </div>
    <p class="small muted" style="margin:10px 2px 16px">Die Dateien werden nur auf diesem Gerät gelesen. Du siehst vorher, was gefunden wurde, und entscheidest, was übernommen wird – danach liegt es wie deine anderen Daten in deinem Konto. Von Hand eingetragene Werte werden nie überschrieben.</p>
    <h2 style="margin:0 0 8px">So bekommst du die Datei</h2>
    <div class="stack">${HOWTO.map(([ic, t, d]) => `<details class="card imp-how"><summary><span class="thumb">${icon(ic)}</span><b>${t}</b>${icon('down', 'class="imp-chev"')}</summary><p class="small" style="margin-top:8px">${d}</p></details>`).join('')}</div>
    <p class="tiny" style="margin-top:12px">Direkt verbinden (ohne Datei) geht mit Strava & Co. nur über deren Schnittstellen – siehe <a href="#verbindungen">Verbundene Apps</a>. Live mit dem Handy aufzeichnen: <a href="#aufzeichnen/run">Lauf aufzeichnen</a>.</p>`;
  const inp = el.querySelector('#imp-f');
  inp.onchange = () => { const fs = [...inp.files]; inp.value = ''; if (fs.length) startScan(fs); };
  const drop = el.querySelector('#imp-drop');
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); const fs = [...(e.dataTransfer?.files || [])]; if (fs.length) startScan(fs); });
}

function drawBusy() {
  const el = st.el;
  el.innerHTML = `${pageHead('Daten importieren', esc(st.files.map(f => f.name).join(', ').slice(0, 120)), '', BACK)}
    <div class="card"><div id="imp-bar"></div>
    <p class="small muted" style="margin-top:8px">${st.phase === 'scan' ? 'Große Exporte (Apple Health) brauchen etwas Zeit. Du kannst die App dabei weiter benutzen – das Lesen läuft im Hintergrund weiter, solange STRIVON offen ist.' : 'Gleich fertig – STRIVON bitte offen lassen.'}</p>
    <button class="btn ghost small" data-act="cancel" style="margin-top:10px">${icon('x')}Abbrechen</button></div>`;
  const slot = el.querySelector('#imp-bar');
  if (st.bar) st.bar.mount(slot); else st.bar = loadingBar(slot, { label: st.phase === 'scan' ? 'Dateien werden gelesen …' : 'Daten werden übernommen …', creep: false });
}

async function startScan(files) {
  const big = files.reduce((s, f) => s + f.size, 0);
  st.files = files; st.phase = 'scan'; st.bar = null; draw();
  st.bar.set(0.01, big > 50e6 ? `${fmtNum(big / 1e6, 0)} MB werden gelesen …` : 'Dateien werden gelesen …');
  const j = st.job = job({ cmd: 'scan', files }, m => { if (m.type === 'progress' && st.job === j) st.bar?.set(0.02 + 0.96 * m.p, m.label); });
  let r;
  try { r = await j.done; } catch (e) {
    if (st.job !== j) return; // abgebrochen
    st.job = null;
    st.bar?.fail(`Lesen fehlgeschlagen: ${e.message}`, { retry: () => { st.phase = 'pick'; st.bar = null; draw(); }, retryLabel: 'Andere Datei wählen' });
    if (!st.el) toast(`Import: Lesen fehlgeschlagen – ${e.message}`, { type: 'err', ms: 7000 });
    return;
  }
  if (st.job !== j) return;
  st.job = null; st.scan = r;
  if (st.el && st.bar) await st.bar.done();
  st.bar = null;
  if (!r.activities.length && !Object.keys(r.days).length) {
    st.phase = 'pick'; draw();
    toast(r.notes[0] || 'In den Dateien wurden keine Trainings oder Tageswerte gefunden.', { type: 'err', ms: 7000 });
    return;
  }
  st.sel = { from: r.range?.from || localDate(), to: r.range?.to || localDate(), acts: true, keys: Object.fromEntries(Object.keys(METRIC).map(k => [k, k !== 'weight' || prefs().showWeight !== false])) };
  st.phase = 'preview';
  if (st.el) draw(); else toast('Import: Dateien gelesen – unter Gesundheit › Daten importieren auswählen und übernehmen.', { action: { label: 'Öffnen', run: () => { location.hash = 'datenimport'; } } });
}

/** Auswahl anwenden: was würde übernommen? */
function plan() {
  const r = st.scan, s = st.sel;
  const inRange = d => d >= s.from && d <= s.to;
  const dup = existingStarts();
  const ids = new Set(store.all('activities').map(a => a.id));
  const acts = s.acts ? r.activities.filter(a => inRange(actDay(a))) : [];
  const fresh = acts.filter(a => !ids.has(a.key) && !dup(Date.parse(a.start)));
  const counts = Object.fromEntries(Object.keys(METRIC).map(k => [k, 0])), same = { ...counts };
  const days = [];
  for (const [d, v] of Object.entries(r.days)) {
    if (!inRange(d)) continue;
    const vals = {};
    for (const [k, x] of Object.entries(v)) if (s.keys[k]) vals[k] = x;
    if (!Object.keys(vals).length) continue;
    const m = mergeDay(store.get('metrics', d), vals, '', ''); // nur Tage, an denen sich wirklich etwas ändert
    for (const k of Object.keys(vals)) if (m.taken.includes(k)) counts[k]++; else same[k]++;
    if (m.doc) days.push([d, vals]);
  }
  return { acts, fresh, dupCount: acts.length - fresh.length, days, counts, same };
}

function drawPreview() {
  const el = st.el, r = st.scan, s = st.sel, p = plan();
  const all = Object.fromEntries(Object.keys(METRIC).map(k => [k, Object.values(r.days).filter(v => v[k] != null).length]));
  const bySport = {};
  for (const a of p.fresh) bySport[a.sport] = (bySport[a.sport] || 0) + 1;
  const total = p.fresh.length + p.days.length;
  const withTrack = p.fresh.filter(a => a.track).length;
  const today = localDate(), to = r.range?.to || today;
  el.innerHTML = `${pageHead('Gefunden', esc(Object.entries(r.sources).map(([k, n]) => `${n} × ${k}`).join(' · ') || st.files.map(f => f.name).join(', ')), '', BACK)}
    <div class="grid4"><div class="tile metric"><b>${r.activities.length}</b><span>Trainings</span></div><div class="tile metric"><b>${Object.keys(r.days).length}</b><span>Tage mit Werten</span></div>
      <div class="tile metric"><b class="imp-range">${r.range ? `${fmtD(r.range.from)} – ${fmtD(r.range.to)}` : '–'}</b><span>Zeitraum</span></div></div>
    <div class="card" style="margin-top:12px"><h3>Zeitraum übernehmen</h3>
      <div class="chips" style="margin-top:8px">${[['Letzte 30 Tage', addDays(today, -29)], ['Letzte 12 Monate', addDays(today, -364)], ['Alles', r.range?.from || today]].map(([l, f]) => `<button class="chip" data-act="range" data-from="${f}" aria-pressed="${s.from === f && s.to === to}">${l}</button>`).join('')}</div>
      <div class="grid2" style="margin-top:10px"><label class="field"><span>Von</span><input class="input" type="date" id="imp-from" value="${s.from}"></label><label class="field"><span>Bis</span><input class="input" type="date" id="imp-to" value="${s.to}"></label></div></div>
    <div class="card" style="margin-top:12px"><h3>Was übernehmen?</h3><div class="list" style="margin-top:4px">
      <label class="li static"><span class="grow"><span class="ttl">Trainings</span><br><span class="sub">${p.fresh.length} neu${p.dupCount ? ` · ${p.dupCount} schon vorhanden (werden übersprungen)` : ''}${Object.keys(bySport).length ? ` · ${Object.entries(bySport).map(([k, n]) => `${n} ${sportName(k)}`).join(', ')}` : ''}</span></span><span class="switch" style="min-height:0"><input type="checkbox" data-cat="acts" ${s.acts ? 'checked' : ''} ${r.activities.length ? '' : 'disabled'}></span></label>
      ${Object.entries(METRIC).filter(([k]) => all[k]).map(([k, m]) => `<label class="li static"><span class="grow"><span class="ttl">${m.name}</span><br><span class="sub">${p.counts[k]} Tage neu${p.same[k] ? ` · ${p.same[k]} schon vorhanden oder von Hand eingetragen` : ''}${k === 'hrv' ? ' · Apple misst SDNN (nicht RMSSD) – Verlauf vergleichen, nicht mit anderen Uhren mischen' : ''}${k === 'weight' && prefs().showWeight === false ? ' · Gewichtsanzeige ist ausgeschaltet' : ''}</span></span><span class="switch" style="min-height:0"><input type="checkbox" data-cat="${k}" ${s.keys[k] ? 'checked' : ''}></span></label>`).join('')}
    </div></div>
    ${withTrack ? `<p class="small muted" style="margin-top:10px">${icon('route', 'width="14" height="14"')} GPS-Strecke wird für die ${Math.min(TRACK_KEEP, withTrack)} neuesten Trainings übernommen${withTrack > TRACK_KEEP ? ` (von ${withTrack}; Speicherplatz)` : ''}. Distanz, Zeit, Puls, Höhenmeter und km-Splits gibt es für alle.</p>` : ''}
    ${r.notes.length ? `<div class="stack" style="margin-top:10px">${r.notes.slice(0, 6).map(n => `<p class="note warn">${esc(n)}</p>`).join('')}${r.notes.length > 6 ? `<p class="tiny">… und ${r.notes.length - 6} weitere Hinweise.</p>` : ''}</div>` : ''}
    ${p.fresh.length ? `<h3 style="margin:16px 0 6px">Trainings (neueste zuerst)</h3><div class="list">${p.fresh.slice(-8).reverse().map(a => `<div class="li static"><span class="thumb">${icon(SPORTS[a.sport]?.icon || 'route')}</span><span class="grow"><span class="ttl">${esc(a.title || sportName(a.sport))}</span><br><span class="sub">${new Date(a.start).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })} · ${[a.distance_m ? fmtDist(a.distance_m, prefs().dist) : null, a.duration_sec ? fmtDuration(a.duration_sec) : null].filter(Boolean).join(' · ') || '–'} · ${esc(a.source)}</span></span>${a.track ? icon('route', 'class="muted" width="16" height="16"') : ''}</div>`).join('')}</div>${p.fresh.length > 8 ? `<p class="tiny">… und ${p.fresh.length - 8} weitere.</p>` : ''}` : ''}
    <div class="row imp-actions"><button class="btn ghost" data-act="again">${icon('left')}Andere Datei</button><button class="btn primary" data-act="go" ${total ? '' : 'disabled'}>${icon('check')}${total ? `${p.fresh.length ? `${p.fresh.length} Trainings` : ''}${p.fresh.length && p.days.length ? ' + ' : ''}${p.days.length ? `${p.days.length} Tage` : ''} übernehmen` : 'Nichts Neues'}</button></div>`;
  const upd = () => { const f = el.querySelector('#imp-from').value, t = el.querySelector('#imp-to').value; if (f && t && f <= t) { s.from = f; s.to = t; drawPreview(); } };
  el.querySelector('#imp-from').onchange = upd; el.querySelector('#imp-to').onchange = upd;
  el.querySelectorAll('[data-cat]').forEach(c => { c.onchange = () => { if (c.dataset.cat === 'acts') s.acts = c.checked; else s.keys[c.dataset.cat] = c.checked; drawPreview(); }; });
}

async function runImport() {
  const p = plan();
  st.phase = 'import'; st.bar = null; draw();
  const run = st.run = {};
  const alive = () => st.run === run;
  const quelle = Object.keys(st.scan.sources)[0] || 'Datei-Import';
  // 1) GPS-Strecken der neuesten Trainings nachladen
  const tracked = p.fresh.filter(a => a.track && a.track.file >= 0).slice(-TRACK_KEEP);
  const tracks = new Map();
  if (tracked.length) {
    const max = tracked.length <= 3 ? TRACK_POINTS_FEW : TRACK_POINTS_BULK;
    st.bar?.set(0.02, 'GPS-Strecken werden gelesen …');
    const j = st.job = job({ cmd: 'tracks', files: st.files, items: tracked.map(a => ({ key: a.key, ref: a.track, start: a.start, max })) }, m => {
      if (m.type === 'track' && m.points?.length > 1) tracks.set(m.key, m);
      else if (m.type === 'progress' && alive()) st.bar?.set(0.02 + 0.33 * m.p, m.label);
    });
    try { await j.done; } catch (e) { if (!alive()) return; toast(`Strecken konnten nicht gelesen werden: ${e.message}`, { type: 'err' }); }
    if (st.job === j) st.job = null;
    if (!alive()) return;
  }
  // 2) Speichern – in kurzen Zeitscheiben, damit die Oberfläche flüssig bleibt
  const radius = prefs().privacyRadius ?? 200;
  const weekAgo = addDays(localDate(), -7);
  const docs = [];
  for (const a of p.fresh) {
    const t = tracks.get(a.key);
    docs.push(['activities', {
      id: a.key, sport: a.sport, title: a.title || sportName(a.sport), date: actDay(a), start: a.start,
      duration_sec: a.duration_sec ?? null, distance_m: a.distance_m ?? null, rpe: null, notes: '', source: a.source,
      ...(a.device ? { device: a.device } : {}),
      stats: { ...(t?.stats || {}), ...(a.stats || {}) }, // Werte der Quelle (Uhr) haben Vorrang vor der Nachrechnung
      ...(t ? { points: t.points, privacy: { radius } } : {})
    }]);
  }
  let kept = 0, metricDays = 0;
  const now = new Date().toISOString();
  for (const [d, vals] of p.days) {
    const m = mergeDay(store.get('metrics', d), vals, quelle, now);
    kept += m.kept.length;
    if (m.doc) { docs.push(['metrics', { ...m.doc, id: d, date: d }]); metricDays++; }
  }
  let xp = 0, slice = performance.now();
  for (let i = 0; i < docs.length; i++) {
    if (!alive()) { emitData(); return; }
    const [c, doc] = docs[i];
    store.put(c, doc, { silent: true });
    if (c === 'activities' && doc.date >= weekAgo) xp += grantXP(`activity:${doc.id}`, 'activity_logged') || 0;
    if (performance.now() - slice > 30) {
      st.bar?.set(0.35 + 0.63 * (i + 1) / docs.length, `Importiert: ${i + 1} von ${docs.length}`);
      await new Promise(r => setTimeout(r, 0));
      slice = performance.now();
    }
  }
  emitData();
  if (st.el && st.bar) await st.bar.done();
  st.bar = null; st.run = null;
  st.out = { acts: p.fresh.length, days: metricDays, dupes: p.dupCount, kept, tracks: tracks.size, xp };
  st.phase = 'done';
  if (st.el) draw(); else toast(`Import fertig: ${st.out.acts} Trainings, ${st.out.days} Tage übernommen.`, { type: 'ok' });
}

function drawDone() {
  const o = st.out;
  st.el.innerHTML = `${pageHead('Import abgeschlossen', '', '', BACK)}
    <div class="card"><div class="row nowrap"><span class="thumb">${icon('check')}</span><div><h3>${o.acts} Trainings und ${o.days} Tage mit Werten übernommen</h3>
      <p class="small muted">${[o.tracks ? `${o.tracks} mit GPS-Strecke` : null, o.dupes ? `${o.dupes} Trainings waren schon da` : null, o.kept ? `${o.kept} von Hand eingetragene Werte behalten` : null, o.xp ? `+${o.xp} XP für Trainings der letzten 7 Tage` : null].filter(Boolean).join(' · ') || 'Alles ist gespeichert.'}</p></div></div></div>
    <div class="row" style="margin-top:12px"><a class="btn primary" href="#endurance">${icon('run')}Zu den Trainings</a><a class="btn" href="#health">${icon('heart')}Zu Gesundheit</a><button class="btn ghost" data-act="again">${icon('upload')}Weitere Dateien</button></div>`;
}

function reset() { st.job?.cancel(); st.job = null; st.run = null; st.phase = 'pick'; st.scan = null; st.sel = null; st.files = []; st.out = null; st.bar = null; }

export function dataImportView(el) {
  st.el = el;
  draw(); // läuft gerade etwas, hängt drawBusy() den vorhandenen Balken in die neue Seite um
  const off = delegate(el, {
    range: b => { st.sel.from = b.dataset.from; st.sel.to = st.scan.range?.to || localDate(); drawPreview(); },
    go: () => runImport(),
    again: () => { reset(); draw(); },
    cancel: () => {
      const was = st.phase;
      st.job?.cancel(); st.job = null; st.run = null; st.bar = null;
      st.phase = was === 'import' ? 'preview' : 'pick';
      if (was === 'import') { emitData(); toast('Abgebrochen – bereits übernommene Einträge bleiben gespeichert.'); }
      draw();
    }
  });
  return () => {
    off();
    if (st.el !== el) return;
    st.el = null;
    // Neu zeichnen (Sync) behält alles; wer die Seite verlässt, kommt nach einem fertigen Import wieder zur Dateiauswahl.
    if (st.phase === 'done' && !/^#?datenimport\b/.test(location.hash)) reset();
  };
}
