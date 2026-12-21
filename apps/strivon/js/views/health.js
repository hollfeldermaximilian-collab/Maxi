// Gesundheit & Erholung (Kap. 29, 30, 31, 32): Tageswerte, Trends mit Lücken, optionaler Recovery-Score,
// Belastungstrend, Körpergewicht (ausblendbar), private Fortschrittsfotos nur auf diesem Gerät.
import { icon, esc, openSheet, toast, confirmDialog, lineChart, shrinkImage } from '../ui.js';
import { store } from '../store.js';
import { app, prefs, doneSessions, activities, mod } from '../app.js';
import { localDate, addDays, parseNum, round, mean, parseLocalDate, uid } from '../core/util.js';
import { fmtNum, fmtDuration } from '../core/units.js';
import { recoveryScore, loadTrend, RECOVERY_INPUTS, RECOVERY_VERSION, MIN_BASELINE_DAYS } from '../core/recovery.js';
import { sessionSummary } from '../core/stats.js';
import { pageHead, delegate } from './common.js';
import { bodyCard, bodySheet, weightSeries } from './bodysheet.js';
import { cycleStatus } from './insights.js';
import { cap, native } from '../platform.js';
import { groupRow, bindGroups } from './groups.js';

const METRICS = {
  sleep_min: { name: 'Schlaf', unit: 'h', fmt: v => fmtNum(v / 60, 1), conv: v => v / 60 },
  rhr: { name: 'Ruhepuls', unit: 'bpm', fmt: v => fmtNum(v, 0) },
  hrv: { name: 'HRV', unit: 'ms', fmt: v => fmtNum(v, 0) },
  readiness: { name: 'Bereitschaft', unit: '1–5', fmt: v => fmtNum(v, 0) },
  weight: { name: 'Gewicht', unit: 'kg', fmt: v => fmtNum(v, 1) },
  steps: { name: 'Schritte', unit: '', fmt: v => fmtNum(v, 0) },
  sleep_q: { name: 'Schlafqualität', unit: '1–5', fmt: v => fmtNum(v, 0) },
  body_fat_pct: { name: 'Körperfett', unit: '%', fmt: v => fmtNum(v, 1) },
  muscle_kg: { name: 'Muskelmasse', unit: 'kg', fmt: v => fmtNum(v, 1) },
  waist_cm: { name: 'Taille', unit: 'cm', fmt: v => fmtNum(v, 1) },
  active_kcal: { name: 'Aktive Energie', unit: 'kcal', fmt: v => fmtNum(v, 0) },
  vo2max: { name: 'VO₂max', unit: 'ml/kg/min', fmt: v => fmtNum(v, 1) },
  distance_km: { name: 'Gehstrecke', unit: 'km', fmt: v => fmtNum(v, 1) }
};
const DEC1 = new Set(['weight', 'sleep_min', 'body_fat_pct', 'muscle_kg', 'waist_cm', 'vo2max', 'distance_km']);
const metricsMap = () => Object.fromEntries(store.all('metrics').map(m => [m.date || m.id, m]));

// ------------------------------------------------------------------ Tageswerte erfassen
export function metricsSheet(date = localDate()) {
  const m = store.get('metrics', date) || {};
  const p = prefs();
  const sh = openSheet(`<form class="stack" id="mf">
    <label class="field"><span>Datum</span><input class="input" type="date" name="date" max="${localDate()}" value="${esc(date)}"></label>
    <div class="field"><span>Schlafdauer letzte Nacht</span><div class="row nowrap"><input class="input" name="sh" inputmode="numeric" placeholder="h" value="${m.sleep_min != null ? Math.floor(m.sleep_min / 60) : ''}" aria-label="Schlaf Stunden"><input class="input" name="sm" inputmode="numeric" placeholder="min" value="${m.sleep_min != null ? m.sleep_min % 60 : ''}" aria-label="Schlaf Minuten"></div></div>
    <div class="field"><span>Schlafqualität (subjektiv)</span><div class="seg" role="radiogroup">${[1, 2, 3, 4, 5].map(v => `<button type="button" data-k="sleep_q" data-v="${v}" aria-pressed="${m.sleep_q === v}">${v}</button>`).join('')}</div></div>
    <div class="field"><span>Wie bereit fühlst du dich?</span><div class="seg" role="radiogroup">${[1, 2, 3, 4, 5].map(v => `<button type="button" data-k="readiness" data-v="${v}" aria-pressed="${m.readiness === v}">${v}</button>`).join('')}</div></div>
    <div class="grid2"><label class="field"><span>Ruhepuls (bpm, morgens)</span><input class="input" name="rhr" inputmode="numeric" value="${m.rhr ?? ''}"></label>
      <label class="field"><span>HRV (ms, z. B. RMSSD deiner Uhr)</span><input class="input" name="hrv" inputmode="numeric" value="${m.hrv ?? ''}"></label></div>
    <div class="grid2">${p.showWeight ? `<label class="field"><span>Körpergewicht (kg)</span><input class="input" name="weight" inputmode="decimal" value="${m.weight != null ? fmtNum(m.weight, 1) : ''}"></label>` : ''}
      <label class="field"><span>Schritte</span><input class="input" name="steps" inputmode="numeric" value="${m.steps ?? ''}"></label></div>
    <label class="field"><span>Notiz (optional)</span><input class="input" name="note" maxlength="300" value="${esc(m.note || '')}"></label>
    <p class="tiny">Alle Felder optional. Leere Felder bleiben Lücken. Quelle wird als „manuell“ gespeichert.</p>
    <button class="btn primary">${icon('check')}Speichern</button></form>`, { title: 'Tageswerte' });
  const picked = { sleep_q: m.sleep_q ?? null, readiness: m.readiness ?? null };
  sh.el.addEventListener('click', e => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    const k = b.dataset.k, v = Number(b.dataset.v);
    picked[k] = picked[k] === v ? null : v;
    sh.el.querySelectorAll(`[data-k=${k}]`).forEach(x => x.setAttribute('aria-pressed', Number(x.dataset.v) === picked[k]));
  });
  sh.el.querySelector('#mf').onsubmit = e => {
    e.preventDefault(); const fd = new FormData(e.target);
    const d = String(fd.get('date')); if (!d || d > localDate()) { toast('Datum prüfen.', { type: 'err' }); return; }
    const n = k => { const v = parseNum(fd.get(k)); return v == null ? null : v; };
    const sh_ = n('sh'), sm = n('sm');
    const sleep = sh_ == null && sm == null ? null : (sh_ || 0) * 60 + (sm || 0);
    const vals = { sleep_min: sleep, rhr: n('rhr'), hrv: n('hrv'), weight: p.showWeight ? n('weight') : (store.get('metrics', d)?.weight ?? null), steps: n('steps'), ...picked };
    const lim = { sleep_min: [0, 24 * 60], rhr: [25, 150], hrv: [5, 300], weight: [25, 400], steps: [0, 150000] };
    for (const [k, [lo, hi]] of Object.entries(lim)) if (vals[k] != null && (vals[k] < lo || vals[k] > hi)) { toast(`${METRICS[k].name}: Wert außerhalb ${lo}–${hi} – bitte prüfen.`, { type: 'err' }); return; }
    const cur = store.get('metrics', d) || { id: d, date: d };
    store.put('metrics', { ...cur, ...vals, note: String(fd.get('note')).trim(), source: 'manuell' });
    sh.close(); toast('Gespeichert.', { type: 'ok' });
  };
}

// ------------------------------------------------------------------ Fortschrittsfotos
// Mit Konto: verschlüsselt im Konto (Sammlung „photos“, ein JPEG ≤ 1 MB je Dokument) und auf jedem Gerät sichtbar.
// IndexedDB dient als schneller Zwischenspeicher. Ohne Konto/Verbindung bleiben neue Fotos vorerst nur auf dem Gerät
// und werden beim nächsten Öffnen mit Verbindung nachgeladen.
const IDB = { db: null };
function idb() {
  if (IDB.db) return Promise.resolve(IDB.db);
  return new Promise((res, rej) => {
    try {
      const r = indexedDB.open('athvx-photos', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' });
      r.onsuccess = () => { IDB.db = r.result; res(r.result); };
      r.onerror = () => rej(r.error);
    } catch (e) { rej(e); }
  });
}
async function idbAll() { const db = await idb(); return new Promise((res, rej) => { const q = db.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => res(q.result.sort((a, b) => b.date.localeCompare(a.date))); q.onerror = () => rej(q.error); }); }
async function idbPut(x) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction('photos', 'readwrite'); t.objectStore('photos').put(x); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
async function idbDel(id) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction('photos', 'readwrite'); t.objectStore('photos').delete(id); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
export async function wipePhotos() { try { const all = await idbAll(); for (const p of all) await idbDel(p.id); return all.length; } catch { return 0; } }

const photoCol = () => (cap.db && cap.uid ? `data/users/${cap.uid}/lists/photos` : null);
function blobToB64(blob) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(blob); }); }
async function b64ToBlob(b64, mime = 'image/jpeg') { return (await fetch(`data:${mime};base64,${b64}`)).blob(); }
async function photoUp(p) {
  const col = photoCol(); if (!col) return false;
  const data = await blobToB64(p.blob);
  if (data.length > 1_000_000) return false;
  await cap.db.doc(`${col}/${p.id}`).set({ id: p.id, date: p.date, mime: p.blob.type || 'image/jpeg', data, updated_at: new Date().toISOString() });
  await idbPut({ ...p, synced: true });
  return true;
}
/** Konto ↔ Gerät abgleichen: fehlende Fotos laden, nur lokal vorhandene hochladen, anderswo gelöschte entfernen. */
async function syncPhotos() {
  const col = photoCol(); if (!col) return { cloud: false };
  const snap = await Promise.race([cap.db.collection(col).get(), new Promise((_, rej) => setTimeout(() => rej(new Error('Zeitüberschreitung')), 15000))]);
  const remote = new Map(snap.docs.map(d => [d.id, d.data()]));
  const local = await idbAll();
  const localIds = new Set(local.map(p => p.id));
  let changed = false;
  for (const [id, d] of remote) if (!localIds.has(id) && d?.data) { await idbPut({ id, date: d.date, blob: await b64ToBlob(d.data, d.mime), synced: true }); changed = true; }
  for (const p of local) {
    if (remote.has(p.id)) continue;
    if (p.synced) { await idbDel(p.id); changed = true; } // im Konto gelöscht (anderes Gerät)
    else { try { await photoUp(p); } catch { /* später erneut */ } }
  }
  return { cloud: true, changed };
}
async function photoDelete(id) {
  const col = photoCol();
  if (col) await cap.db.doc(`${col}/${id}`).delete();
  await idbDel(id);
}

async function drawBlob(canvas, blob) {
  const bmp = await createImageBitmap(blob);
  canvas.width = bmp.width; canvas.height = bmp.height;
  canvas.getContext('2d').drawImage(bmp, 0, 0); bmp.close?.();
}

async function photosCard(host, synced = false) {
  let list;
  try { list = await idbAll(); } catch { host.innerHTML = '<p class="small muted">Fotospeicher auf diesem Gerät nicht verfügbar.</p>'; return; }
  if (!synced && photoCol()) syncPhotos().then(r => { if (r.changed && host.isConnected) photosCard(host, true); }).catch(() => { });
  const inAccount = !!photoCol();
  host.innerHTML = `<div class="row between"><h3>Fortschrittsfotos</h3><label class="btn small">${icon('camera')}Foto<input type="file" accept="image/*" id="ph-f" hidden></label></div>
    <p class="tiny" style="margin-top:4px">${icon('lock', 'width="12" height="12"')} ${inAccount ? 'Privat in deinem Konto gespeichert, auf all deinen Geräten sichtbar, nie geteilt.' : 'Ohne Verbindung zum Konto vorerst nur auf diesem Gerät.'} Standortdaten (EXIF) werden beim Speichern entfernt.</p>
    ${list.length ? `<div class="row" style="margin-top:8px;overflow-x:auto;flex-wrap:nowrap">${list.map(p => `<button class="tile" data-ph="${esc(p.id)}" style="padding:4px;flex:none;width:92px;border:0;cursor:pointer" aria-label="Foto vom ${esc(p.date)}"><canvas data-c="${esc(p.id)}" style="width:84px;height:112px;object-fit:cover;border-radius:10px;display:block"></canvas><span class="tiny">${parseLocalDate(p.date).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: '2-digit' })}</span></button>`).join('')}</div>
      ${list.length >= 2 ? `<button class="btn small" style="margin-top:8px" data-cmp>${icon('swap')}Vergleichen</button>` : ''}` : '<p class="small muted" style="margin-top:8px">Noch keine Fotos.</p>'}`;
  for (const p of list) { const c = host.querySelector(`[data-c="${CSS.escape(p.id)}"]`); if (c) drawBlob(c, p.blob).catch(() => { }); }
  host.querySelector('#ph-f').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const { blob } = await shrinkImage(f, 1200, 0.8);
      const p = { id: uid('ph'), date: localDate(), blob };
      await idbPut(p);
      let up = false; try { up = await photoUp(p); } catch { up = false; }
      toast(up ? 'Foto in deinem Konto gespeichert.' : 'Foto gespeichert – wird hochgeladen, sobald die Verbindung zum Konto steht.', { type: 'ok' });
      photosCard(host, true);
    }
    catch { toast('Foto konnte nicht gespeichert werden.', { type: 'err' }); }
  };
  host.onclick = async e => {
    const b = e.target.closest('[data-ph]');
    if (b) {
      const p = list.find(x => x.id === b.dataset.ph);
      const sh = openSheet(`<canvas id="ph-big" style="width:100%;border-radius:14px;display:block"></canvas><div class="row" style="justify-content:space-between;margin-top:10px"><span class="small muted">${esc(p.date)}</span><button class="btn ghost" data-del style="color:var(--err)">${icon('trash')}Löschen</button></div>`, { title: 'Foto' });
      drawBlob(sh.el.querySelector('#ph-big'), p.blob);
      sh.el.querySelector('[data-del]').onclick = async () => { if (await confirmDialog(inAccount ? 'Foto endgültig löschen – auf allen Geräten?' : 'Foto endgültig löschen?', { ok: 'Löschen', danger: true })) { try { await photoDelete(p.id); sh.close?.(); photosCard(host, true); } catch { toast('Löschen im Konto nicht möglich – bitte später erneut.', { type: 'err' }); } } };
    }
    if (e.target.closest('[data-cmp]')) compareSheet(list);
  };
}

function compareSheet(list) {
  const opts = list.map((p, i) => `<option value="${i}">${esc(p.date)}</option>`).join('');
  const sh = openSheet(`<div class="row nowrap"><select class="input" id="cp-a" aria-label="Vorher">${opts}</select><select class="input" id="cp-b" aria-label="Nachher">${opts}</select></div>
    <div class="compare" style="margin-top:10px"><canvas id="cp-cb" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"></canvas><canvas id="cp-ca" class="top" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"></canvas><div class="divider"></div></div>
    <input type="range" id="cp-r" min="0" max="100" value="50" aria-label="Vergleichsregler" style="margin-top:8px">`, { title: 'Vergleich', wide: true });
  const a = sh.el.querySelector('#cp-a'), b = sh.el.querySelector('#cp-b');
  a.value = String(list.length - 1); b.value = '0';
  const draw = () => { drawBlob(sh.el.querySelector('#cp-ca'), list[a.value].blob); drawBlob(sh.el.querySelector('#cp-cb'), list[b.value].blob); };
  a.onchange = b.onchange = draw; draw();
  sh.el.querySelector('#cp-r').oninput = e => sh.el.querySelector('.compare').style.setProperty('--pos', e.target.value + '%');
}

// ------------------------------------------------------------------ Ansicht
export function health(el, param) {
  let metric = 'sleep_min', range = 30;
  const draw = () => {
    const p = prefs();
    const mm = metricsMap();
    const t = localDate();
    const disabled = store.meta('recoveryDisabled', []);
    const off = disabled.includes('all');
    const r = off ? null : recoveryScore(mm, t, { disabled });
    const todayM = mm[t] || {};
    const anyVal = k => Object.values(mm).some(m => m[k] != null);
    const metricsShown = Object.keys(METRICS).filter(k => (k !== 'weight' || p.showWeight) && (!['body_fat_pct', 'muscle_kg', 'waist_cm', 'active_kcal', 'vo2max', 'distance_km'].includes(k) || anyVal(k)));
    el.innerHTML = `${pageHead('Gesundheit', 'Schlaf, Erholung, Körper – keine Diagnose', `<button class="btn primary" data-act="add">${icon('plus')}Tageswerte</button>`)}
      <div class="grid4">${[['sleep_min', 'Schlaf'], ['rhr', 'Ruhepuls'], ['hrv', 'HRV'], ['readiness', 'Bereitschaft']].map(([k, l]) => `<div class="tile metric"><b>${todayM[k] != null ? (k === 'sleep_min' ? `${Math.floor(todayM[k] / 60)}:${String(todayM[k] % 60).padStart(2, '0')} h` : METRICS[k].fmt(todayM[k])) : '–'}</b><span>${l} heute${todayM[k] != null && METRICS[k].unit && k !== 'sleep_min' ? ` (${METRICS[k].unit})` : ''}</span></div>`).join('')}</div>
      <div class="card" style="margin-top:12px"><div class="row between"><h3>Erholung</h3><button class="btn small ghost" data-act="recset">${icon('settings')}Eingaben</button></div>
        ${off ? '<p class="small muted" style="margin-top:6px">Recovery-Wert ausgeschaltet.</p>' : r.status === 'ok' ? `<div class="row nowrap" style="margin-top:8px"><b style="font:800 40px var(--display)">${r.score}</b><div><b>${esc(r.band)}</b><br><span class="small muted">Sicherheit ${Math.round(r.confidence * 100)} % · ${esc(RECOVERY_VERSION)}</span></div></div>
          <ul class="small" style="margin-top:8px">${r.used.map(u => `<li>${esc(u.name)}: ${u.k === 'sleep_min' ? fmtDuration(u.value * 60) : fmtNum(u.value, 0)} (Basis ${u.k === 'sleep_min' ? fmtDuration(u.baseline * 60) : fmtNum(u.baseline, 0)})</li>`).join('')}</ul>
          ${r.missing.length ? `<p class="tiny">Nicht berücksichtigt: ${r.missing.map(esc).join(', ')}</p>` : ''}
          <p class="small" style="margin-top:8px"><b>Optionen:</b> ${r.options.map(esc).join(' · ')}</p><p class="tiny">${esc(r.note)}</p>`
          : `<p class="small muted" style="margin-top:6px">${esc(r.message)}</p>`}</div>
      ${bodyCard()}
      <div class="card" style="margin-top:12px"><div class="row between"><h3>Verlauf</h3><div class="seg">${[7, 30, 90].map(d => `<button data-act="range" data-d="${d}" aria-pressed="${range === d}">${d} T</button>`).join('')}</div></div>
        <div class="chips" style="margin-top:8px">${metricsShown.map(k => `<button class="chip" data-act="metric" data-k="${k}" aria-pressed="${metric === k}">${METRICS[k].name}</button>`).join('')}</div>
        <div id="h-chart" style="margin-top:8px"></div><p class="tiny" id="h-note"></p></div>
      <div style="margin-top:12px">${groupRow(groups(), 'Mehr zur Gesundheit')}</div>`;
    drawChart();
  };
  /** Trainingsbelastung (RPE × Minuten), als Fenster in der Gruppe „Analysen“. */
  const loadSheet = () => {
    const loadByDate = {};
    let assumed = 0;
    for (const s of doneSessions()) { const min = sessionSummary(s, app.byId).duration_sec / 60; const rpe = s.rpe || (assumed++, 5); loadByDate[s.date] = (loadByDate[s.date] || 0) + rpe * min; }
    for (const a of activities()) { if (!a.duration_sec) continue; const rpe = a.rpe || (assumed++, 4); loadByDate[a.date] = (loadByDate[a.date] || 0) + rpe * a.duration_sec / 60; }
    const lt = loadTrend(loadByDate, localDate());
    openSheet(`${lt.status === 'ok' ? `<p class="small">Letzte 7 Tage: <b>${fmtNum(lt.acute, 0)}</b> · Wochenschnitt 4 Wochen: <b>${fmtNum(lt.chronic, 0)}</b> (Verhältnis ${fmtNum(lt.ratio, 2)})</p>
        <p class="small muted" style="margin-top:6px">${lt.ratio > 1.5 ? 'Diese Woche deutlich mehr als üblich. Steigerungen in kleinen Schritten sind meist besser verträglich.' : lt.ratio < 0.6 ? 'Diese Woche deutlich weniger als üblich – völlig in Ordnung, z. B. bei Entlastung oder Urlaub.' : 'Im Rahmen deiner üblichen Belastung.'}</p>` : '<p class="small muted">Noch zu wenige Einheiten für einen Trend.</p>'}
      <p class="tiny" style="margin-top:8px">Einheit: Anstrengung (RPE) × Minuten. ${assumed ? `${assumed} Einheiten ohne RPE mit Annahme (Kraft 5, Ausdauer 4).` : ''} Kein Verletzungsrisiko-Wert.</p>`, { title: 'Trainingsbelastung' });
  };
  /** Vier Gruppen statt sechs Karten: Analysen, Fotos, Schlaf-Tipps, Verbinden (Apple Health nur in der App). */
  const groups = () => [
    {
      key: 'analysen', icon: 'spark', title: 'Analysen', items: () => [
        { href: '#zusammenhaenge', icon: 'spark', title: 'Zusammenhänge', sub: 'Schlaf, Essen & Co. an Trainingstagen' },
        { href: '#zyklus', icon: 'calendar', title: 'Zyklus', sub: cycleStatus() },
        { run: loadSheet, icon: 'bolt', title: 'Trainingsbelastung', sub: 'Diese Woche im Vergleich' }
      ]
    },
    { key: 'fotos', icon: 'camera', title: 'Fotos', open: () => { const sh = openSheet('<div class="h-photos"></div>', { title: 'Fortschrittsfotos' }); photosCard(sh.el.firstElementChild); } },
    { key: 'schlaf', icon: 'moon', title: 'Schlaf', open: () => openSheet(`<ul class="small stack" style="padding-left:18px">
        <li>Möglichst regelmäßige Aufsteh- und Schlafenszeit, auch am Wochenende.</li><li>Helles Tageslicht am Morgen, gedimmtes Licht am Abend.</li>
        <li>Koffein eher am Vormittag; schwere Mahlzeiten und Alkohol spät abends können den Schlaf stören.</li><li>Kühl, dunkel, ruhig schlafen.</li>
        <li>Anhaltende Schlafprobleme, Schnarchen mit Atemaussetzern oder Tagesmüdigkeit ärztlich abklären lassen.</li></ul>`, { title: 'Schlaf-Basics' }) },
    native()
      ? { key: 'verbinden', icon: 'link', title: 'Verbinden', items: () => [
        { href: '#applehealth', icon: 'heart', title: 'Apple Health', sub: 'Schritte, Schlaf, Ruhepuls, Gewicht – automatisch' },
        { href: '#verbindungen', icon: 'link', title: 'Apps & Uhren', sub: 'Garmin, Strava, Polar, WHOOP, Oura …' }
      ] }
      : { key: 'verbinden', icon: 'link', title: 'Verbinden', href: '#verbindungen' }
  ];

  const drawChart = () => {
    const mm = metricsMap(); const t = localDate();
    const pts = [];
    for (let i = range - 1; i >= 0; i--) { const d = addDays(t, -i); const v = mm[d]?.[metric]; pts.push({ label: parseLocalDate(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }), v: v == null ? null : (METRICS[metric].conv ? round(METRICS[metric].conv(v), 2) : v) }); }
    if (metric === 'weight') { const ws = weightSeries(range, t); const off = range - ws.length; ws.forEach((w, i) => { if (pts[off + i]) pts[off + i].t = w.trend; }); }
    const c = el.querySelector('#h-chart'); if (!c) return;
    lineChart(c, pts, { unit: METRICS[metric].unit, fmt: v => fmtNum(v, DEC1.has(metric) ? 1 : 0) });
    const known = pts.filter(x => x.v != null).map(x => x.v);
    let note = `${known.length} von ${range} Tagen mit Wert; Lücken = keine Angabe.`;
    if (metric === 'weight' && known.length >= 3) note += ` Ø ${fmtNum(mean(known), 1)} kg. Dicke Linie = geglätteter Trend (Tagesschwankungen durch Wasser und Essen herausgerechnet), Punkte = Messungen.`;
    el.querySelector('#h-note').textContent = note;
  };
  if (!mod('health')) { el.innerHTML = `${pageHead('Gesundheit')}<div class="empty">${icon('heart')}<p>Das Gesundheitsmodul ist ausgeschaltet.</p><a class="btn" href="#einstellungen-bereiche">In Einstellungen aktivieren</a></div>`; return; }
  draw();
  if (param === 'add') setTimeout(() => { metricsSheet(); history.replaceState(null, '', '#health'); }, 50);
  if (param === 'body') setTimeout(() => { bodySheet(); history.replaceState(null, '', '#health'); }, 50);
  const offD = delegate(el, {
    add: () => metricsSheet(),
    body: () => bodySheet(),
    metric: b => { metric = b.dataset.k; el.querySelectorAll('[data-act=metric]').forEach(x => x.setAttribute('aria-pressed', x === b)); drawChart(); },
    range: b => { range = Number(b.dataset.d); el.querySelectorAll('[data-act=range]').forEach(x => x.setAttribute('aria-pressed', x === b)); drawChart(); },
    recset: () => {
      const dis = new Set(store.meta('recoveryDisabled', []));
      const sh = openSheet(`<div class="stack"><p class="small muted">Wähle, welche Werte in den Recovery-Wert einfließen. Ein Wert erscheint erst nach ${MIN_BASELINE_DAYS} Tagen persönlicher Basis.</p>
        <label class="switch"><span><b>Recovery-Wert anzeigen</b></span><input type="checkbox" data-k="all" ${dis.has('all') ? '' : 'checked'}></label>
        ${RECOVERY_INPUTS.map(i => `<label class="switch"><span>${esc(i.name)} <span class="tiny">Gewicht ${Math.round(i.w * 100)} %</span></span><input type="checkbox" data-k="${i.k}" ${dis.has(i.k) ? '' : 'checked'}></label>`).join('')}
        <p class="tiny">Methode ${RECOVERY_VERSION}: Abweichung von deinem 28-Tage-Mittel, gewichtet, auf 0–100 skaliert. Keine medizinische Aussage.</p></div>`, { title: 'Recovery-Eingaben' });
      sh.el.onchange = e => { const k = e.target.dataset.k; if (!k) return; e.target.checked ? dis.delete(k) : dis.add(k); store.setMeta('recoveryDisabled', [...dis]); };
    }
  });
  const offG = bindGroups(el, groups);
  const offS = store.on(c => { if (c === 'metrics' || c === 'meta') draw(); });
  return () => { offD(); offS(); offG(); };
}
