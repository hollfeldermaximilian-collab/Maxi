// Ausdauer (Kap. 21, 22, 23): Aktivitäten, GPX/TCX-Import, Routen mit Privatzone, Laufplan, Schuhe.
// Live-GPS: auf der Webseite über #aufzeichnen-<sport> (views/gpsrec.js); im eingebetteten Claude-Fenster gesperrt → ehrlicher Hinweis.
import { icon, esc, openSheet, toast, confirmDialog, lineChart, bars } from '../ui.js';
import { store } from '../store.js';
import { prefs, activities, grantXP, SPORTS, profile, mod } from '../app.js';
import { localDate, addDays, uid, parseNum, startOfWeek, isoWeek, parseLocalDate, round, WEEKDAYS } from '../core/util.js';
import { fmtNum, fmtDist, fmtDuration, fmtPace } from '../core/units.js';
import { parseTrack, trackStats, applyPrivacy, routePath, toGPX, MAX_FILE_BYTES } from '../core/gpx.js';
import { makeRacePlan } from '../core/plan.js';
import { saveFile, standalone } from '../platform.js';
import { pageHead, delegate } from './common.js';
import { sportOfActivity, sportInfo } from '../core/sports.js';
import { go } from '../main.js';
import { loadingBar } from '../loader.js';

const ENDURANCE = ['run', 'bike', 'swim', 'walk', 'hike', 'row', 'hiit', 'yoga', 'team', 'other'];
const MAX_POINTS = 1500;

function compact(points) {
  const step = Math.max(1, Math.ceil(points.length / MAX_POINTS));
  const out = [];
  for (let i = 0; i < points.length; i += step) { const p = points[i]; out.push([round(p.lat, 5), round(p.lon, 5), p.ele == null ? null : round(p.ele, 1), p.t ?? null, p.hr ?? null]); }
  const last = points[points.length - 1];
  if (points.length > 1 && (points.length - 1) % step) out.push([round(last.lat, 5), round(last.lon, 5), last.ele == null ? null : round(last.ele, 1), last.t ?? null, last.hr ?? null]);
  return out;
}
const expand = arr => (arr || []).map(a => ({ lat: a[0], lon: a[1], ele: a[2], t: a[3], hr: a[4] }));

function shoes() { return store.meta('shoes', []); }
function shoeKm(id) { return activities().filter(a => a.shoe_id === id).reduce((s, a) => s + (a.distance_m || 0), 0) / 1000; }

function routeSVG(points, { privacy = 0, w = 320, h = 200 } = {}) {
  if (points.length < 2) return '';
  const shown = privacy ? applyPrivacy(points, { radius: privacy }) : points;
  const full = routePath(points, w, h, 12);
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Streckenverlauf"><rect width="${w}" height="${h}" rx="14" fill="var(--raised)"/>
    ${privacy ? `<path d="${full}" fill="none" stroke="var(--line2)" stroke-width="2" stroke-dasharray="3 4"/>` : ''}
    ${shown.length > 1 ? `<path d="${privacy ? pathSubset(points, shown, w, h) : full}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>` : ''}</svg>`;
}
// Teilmenge im gleichen Maßstab wie die Gesamtroute zeichnen (Privatzone als Lücke)
function pathSubset(all, subset, w, h) {
  const keep = new Set(subset);
  const lat0 = all.reduce((a, p) => a + p.lat, 0) / all.length * Math.PI / 180;
  const xy = all.map(p => [p.lon * Math.cos(lat0), -p.lat]);
  const xs = xy.map(p => p[0]), ys = xy.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys), pad = 12;
  const s = Math.min((w - 2 * pad) / ((maxX - minX) || 1e-9), (h - 2 * pad) / ((maxY - minY) || 1e-9));
  const ox = (w - (maxX - minX) * s) / 2, oy = (h - (maxY - minY) * s) / 2;
  let d = '', open = false;
  all.forEach((p, i) => { if (!keep.has(p)) { open = false; return; } d += `${open ? 'L' : 'M'}${((xy[i][0] - minX) * s + ox).toFixed(1)} ${((xy[i][1] - minY) * s + oy).toFixed(1)}`; open = true; });
  return d;
}

const statsLine = a => [a.distance_m ? fmtDist(a.distance_m, prefs().dist) : null, a.duration_sec ? fmtDuration(a.duration_sec) : null, a.distance_m && a.duration_sec && (a.sport === 'run' || a.sport === 'walk' || a.sport === 'hike') ? fmtPace(a.duration_sec / (a.distance_m / 1000), prefs().dist) : null, a.distance_m && a.duration_sec && a.sport === 'bike' ? `${fmtNum(a.distance_m / a.duration_sec * 3.6, 1)} km/h` : null].filter(Boolean).join(' · ');

// ------------------------------------------------------------------ Manuell erfassen / bearbeiten
export function activityForm(act = null, { date = localDate(), sport = 'run' } = {}) {
  const a = act || { sport: ENDURANCE.includes(sport) ? sport : 'other', title: '', date, start: null, duration_sec: null, distance_m: null, rpe: null, notes: '' };
  const h = a.duration_sec ? Math.floor(a.duration_sec / 3600) : '', m = a.duration_sec ? Math.floor(a.duration_sec % 3600 / 60) : '', s = a.duration_sec ? Math.round(a.duration_sec % 60) : '';
  const sh = openSheet(`<form class="stack" id="af">
    <label class="field"><span>Sportart</span><select class="input" name="sport">${ENDURANCE.map(k => `<option value="${k}" ${a.sport === k ? 'selected' : ''}>${SPORTS[k].name}</option>`).join('')}</select></label>
    <label class="field"><span>Titel (optional)</span><input class="input" name="title" maxlength="80" value="${esc(a.title || '')}"></label>
    <div class="grid2"><label class="field"><span>Datum</span><input class="input" type="date" name="date" max="${localDate()}" value="${esc(a.date)}" required></label>
      <label class="field"><span>Startzeit (optional)</span><input class="input" type="time" name="time" value="${a.start ? new Date(a.start).toTimeString().slice(0, 5) : ''}"></label></div>
    <div class="field"><span>Dauer</span><div class="row nowrap"><input class="input" name="h" inputmode="numeric" placeholder="h" value="${h}" aria-label="Stunden"><input class="input" name="m" inputmode="numeric" placeholder="min" value="${m}" aria-label="Minuten"><input class="input" name="s" inputmode="numeric" placeholder="s" value="${s}" aria-label="Sekunden"></div></div>
    <label class="field"><span>Distanz (km, optional)</span><input class="input" name="dist" inputmode="decimal" value="${a.distance_m ? fmtNum(a.distance_m / 1000, 2) : ''}"></label>
    <label class="field"><span>Anstrengung RPE 1–10 (optional)</span><select class="input" name="rpe"><option value="">–</option>${[...Array(10)].map((_, i) => `<option ${a.rpe === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>
    ${shoes().filter(x => !x.retired).length ? `<label class="field"><span>Schuh</span><select class="input" name="shoe"><option value="">–</option>${shoes().filter(x => !x.retired).map(x => `<option value="${esc(x.id)}" ${a.shoe_id === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : ''}
    <label class="field"><span>Notiz</span><textarea class="input" name="notes" maxlength="1000">${esc(a.notes || '')}</textarea></label>
    <button class="btn primary">${icon('check')}Speichern</button></form>`, { title: act ? 'Aktivität bearbeiten' : 'Aktivität erfassen' });
  sh.el.querySelector('#af').onsubmit = e => {
    e.preventDefault(); const fd = new FormData(e.target);
    const dur = (parseNum(fd.get('h')) || 0) * 3600 + (parseNum(fd.get('m')) || 0) * 60 + (parseNum(fd.get('s')) || 0);
    if (!(dur > 0) || dur > 48 * 3600) { toast('Bitte eine Dauer zwischen 1 Sekunde und 48 Stunden angeben.', { type: 'err' }); return; }
    const km = parseNum(fd.get('dist'));
    if (km != null && (km < 0 || km > 1000)) { toast('Distanz unplausibel.', { type: 'err' }); return; }
    const d = String(fd.get('date')); if (d > localDate()) { toast('Datum liegt in der Zukunft.', { type: 'err' }); return; }
    const t = String(fd.get('time') || '');
    const sport = String(fd.get('sport'));
    const doc = { ...(act || { id: uid('act'), source: 'manuell' }), sport, title: String(fd.get('title')).trim() || SPORTS[sport].name, date: d, start: t ? new Date(`${d}T${t}`).toISOString() : (act?.start || `${d}T12:00:00`), duration_sec: Math.round(dur), distance_m: km ? round(km * 1000, 0) : null, rpe: parseInt(fd.get('rpe')) || null, notes: String(fd.get('notes')).trim(), shoe_id: fd.get('shoe') || null };
    store.put('activities', doc);
    if (!act) { const xp = grantXP(`activity:${doc.id}`, sport === 'yoga' ? 'mobility_done' : 'activity_logged'); toast(`Gespeichert${xp ? ` · +${xp} XP` : ''}.`, { type: 'ok' }); }
    else toast('Gespeichert.', { type: 'ok' });
    sh.close();
  };
}

// ------------------------------------------------------------------ GPX/TCX-Import
/** Datei als Text lesen; meldet echten Fortschritt (gelesene Bytes) an onP(0…1). */
function readWithProgress(file, onP) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onprogress = e => { if (e.lengthComputable && e.total) onP(e.loaded / e.total); };
    r.onload = () => res(r.result); r.onerror = () => rej(r.error || new Error('Datei nicht lesbar'));
    r.readAsText(file);
  });
}

async function importFile(file, slot) {
  if (file.size > MAX_FILE_BYTES) { toast('Datei größer als 15 MB.', { type: 'err' }); return; }
  // Ladebalken: Lesen (echte Bytes, bis 70 %) → Auswerten (nicht messbar) → Vorschau erst bei 100 %
  slot?.replaceChildren();
  const bar = loadingBar(slot, { label: `${file.name.slice(0, 40)} wird gelesen …`, creep: false, className: 'ldb-inline' });
  let parsed, pts, st;
  try {
    const text = await readWithProgress(file, f => bar.set(0.7 * f));
    bar.set(0.7, 'Strecke wird ausgewertet …').creep(0.9, 1200);
    await new Promise(r => setTimeout(r, 30)); // Text zeichnen lassen, dann rechnen
    parsed = parseTrack(text);
    pts = parsed.points;
    st = pts.length ? trackStats(pts) : null;
  } catch (e) {
    const msg = `Import nicht möglich: ${e?.message || e}`;
    bar.fail(msg); if (!bar.el.isConnected) toast(msg, { type: 'err', ms: 6000 });
    return;
  }
  await bar.done();
  const start = st?.start_time || null;
  const dup = start && activities().find(a => a.start && Math.abs(Date.parse(a.start) - Date.parse(start)) < 120000);
  const warn = [];
  if (parsed.indoor) warn.push('Keine GPS-Punkte (Indoor/Laufband) – nur Zeitdaten übernommen, falls vorhanden.');
  if (parsed.dropped) warn.push(`${parsed.dropped} ungültige Punkte verworfen.`);
  if (parsed.badTime) warn.push(`${parsed.badTime} unplausible Zeitstempel ignoriert.`);
  if (st?.gps_jumps) warn.push(`${st.gps_jumps} GPS-Sprünge nicht in die Distanz gerechnet.`);
  if (st?.gaps) warn.push(`${st.gaps} Aufzeichnungslücke(n) > 2 min.`);
  if (!st?.duration_sec) warn.push('Keine Zeitstempel – Dauer bitte manuell ergänzen.');
  if (dup) warn.push(`Mögliches Duplikat: „${dup.title}“ startet zur gleichen Zeit.`);
  let privacy = prefs().privacyRadius ?? 200;
  const sh = openSheet(`<div class="stack">
    <div class="route" id="im-r">${routeSVG(pts, { privacy })}</div>
    <div class="grid4">${[['Distanz', st ? fmtDist(st.distance_m, prefs().dist) : '–'], ['Dauer', st?.duration_sec ? fmtDuration(st.duration_sec) : '–'], ['Höhenmeter', st?.elev_gain_m != null ? `${fmtNum(st.elev_gain_m, 0)} m` : '–'], ['Ø Puls', st?.avg_hr ? `${st.avg_hr}` : '–']].map(([l, v]) => `<div class="tile metric"><b>${v}</b><span>${l}</span></div>`).join('')}</div>
    ${warn.map(x => `<p class="note warn">${esc(x)}</p>`).join('')}
    <div class="grid2"><label class="field"><span>Sportart</span><select class="input" id="im-s">${ENDURANCE.map(k => `<option value="${k}" ${(parsed.sport || 'run') === k ? 'selected' : ''}>${SPORTS[k].name}</option>`).join('')}</select></label>
      <label class="field"><span>Titel</span><input class="input" id="im-t" value="${esc(parsed.name || '')}" maxlength="80"></label></div>
    <label class="field"><span>Privatzone um Start/Ziel beim Teilen: <b id="im-pv">${privacy} m</b></span><input type="range" id="im-p" min="0" max="1000" step="50" value="${privacy}"></label>
    <p class="tiny">Die Originaldaten bleiben privat in deinem Konto. Die Privatzone gilt für Vorschauen und geteilte Karten; gestrichelt = ausgeblendet. ${parsed.format}, ${pts.length} Punkte (gespeichert werden höchstens ${MAX_POINTS}).</p>
    <div class="row" style="justify-content:flex-end"><button class="btn ghost" data-close>Abbrechen</button><button class="btn primary" data-ok>${icon('check')}Importieren</button></div></div>`, { title: `Import: ${file.name}`.slice(0, 60), wide: true });
  sh.el.querySelector('#im-p').oninput = e => { privacy = Number(e.target.value); sh.el.querySelector('#im-pv').textContent = `${privacy} m`; sh.el.querySelector('#im-r').innerHTML = routeSVG(pts, { privacy }); };
  sh.el.querySelector('[data-ok]').onclick = () => {
    const sport = sh.el.querySelector('#im-s').value;
    const d = start ? new Date(start) : new Date();
    const doc = { id: uid('act'), sport, title: sh.el.querySelector('#im-t').value.trim() || SPORTS[sport].name, date: localDate(d), start: start || d.toISOString(), duration_sec: st?.duration_sec ? Math.round(st.duration_sec) : null, distance_m: st ? Math.round(st.distance_m) : null, rpe: null, notes: '', source: `${parsed.format}-Import`, privacy: { radius: privacy }, points: compact(pts), stats: st ? { moving_sec: st.moving_sec, elev_gain_m: st.elev_gain_m, elev_loss_m: st.elev_loss_m, avg_hr: st.avg_hr, max_hr: st.max_hr, splits: st.splits, gps_jumps: st.gps_jumps, gaps: st.gaps } : null };
    setPrefsPrivacy(privacy);
    store.put('activities', doc);
    const xp = grantXP(`activity:${doc.id}`, 'activity_logged');
    sh.close(); toast(`Importiert${xp ? ` · +${xp} XP` : ''}.`, { type: 'ok' }); go(`act-${doc.id}`);
  };
}
function setPrefsPrivacy(r) { import('../app.js').then(m => m.setPrefs({ privacyRadius: r })); }

// ------------------------------------------------------------------ Laufplan
function racePlanSheet() {
  const pr = profile() || {};
  const sh = openSheet(`<form class="stack">
    <label class="field"><span>Ziel</span><select class="input" name="d"><option value="5k">5 km</option><option value="10k" selected>10 km</option><option value="hm">Halbmarathon</option><option value="m">Marathon</option></select></label>
    <div class="grid2"><label class="field"><span>Wochen bis zum Wettkampf</span><input class="input" type="number" name="w" min="4" max="24" value="10"></label>
      <label class="field"><span>Lauftage pro Woche</span><input class="input" type="number" name="n" min="2" max="6" value="3"></label></div>
    <div class="grid2"><label class="field"><span>Max. Minuten pro Einheit (unter der Woche)</span><input class="input" type="number" name="min" min="20" max="120" value="${pr.minutes || 45}"></label>
      <label class="field"><span>Erfahrung</span><select class="input" name="lv"><option value="beginner">Einsteiger</option><option value="intermediate" ${pr.experience === 'intermediate' ? 'selected' : ''}>Fortgeschritten</option><option value="advanced" ${pr.experience === 'advanced' ? 'selected' : ''}>Erfahren</option></select></label></div>
    <label class="field"><span>Aktuelle 5-km-Zeit (optional, mm:ss)</span><input class="input" name="t5" placeholder="z. B. 28:30"></label>
    <p class="tiny">Konservativer Aufbau: langer Lauf max. ~10 %/Woche, jede 4. Woche Entlastung, 2 Wochen Taper. Keine medizinische Freigabe – bei Beschwerden pausieren.</p>
    <button class="btn primary">Plan erstellen</button></form>`, { title: 'Wettkampfplan' });
  sh.el.querySelector('form').onsubmit = e => {
    e.preventDefault(); const fd = new FormData(e.target);
    const t5 = String(fd.get('t5')).trim(); let sec = null;
    if (t5) { const m = t5.match(/^(\d{1,2}):(\d{2})$/); if (!m) { toast('5-km-Zeit als mm:ss angeben.', { type: 'err' }); return; } sec = Number(m[1]) * 60 + Number(m[2]); }
    const rp = makeRacePlan({ distance: fd.get('d'), weeks: Number(fd.get('w')), daysPerWeek: Number(fd.get('n')), minutes: Number(fd.get('min')), level: fd.get('lv'), recent5kSec: sec });
    store.setMeta('raceplan', { ...rp, start: startOfWeek(localDate()), created_at: new Date().toISOString() });
    sh.close(); toast('Wettkampfplan erstellt.', { type: 'ok' });
  };
}

function racePlanCard() {
  const rp = store.meta('raceplan', null);
  if (!rp) return `<div class="card row between"><div><h3>Wettkampfplan</h3><p class="small muted">5 km bis Marathon, mit Entlastungswochen und Taper.</p></div><button class="btn" data-act="race">${icon('flag')}Erstellen</button></div>`;
  const wk = Math.floor((parseLocalDate(localDate()) - parseLocalDate(rp.start)) / (7 * 86400000)) + 1;
  const cur = rp.plan.find(w => w.week === wk);
  const done = activities().filter(a => a.sport === 'run' && a.date >= addDays(startOfWeek(localDate()), 0)).length;
  return `<div class="card"><div class="row between"><div><p class="kicker">WETTKAMPFPLAN · ${esc(rp.distance)}</p><h3>${cur ? `Woche ${wk} von ${rp.weeks} · ${esc(cur.focus)}` : wk > rp.weeks ? 'Plan abgeschlossen' : 'Startet nächste Woche'}</h3></div><button class="btn icon small ghost" data-act="raceview" aria-label="Ganzen Plan anzeigen">${icon('list')}</button></div>
    ${cur ? `<div class="list" style="margin-top:6px">${cur.sessions.map((s, i) => `<div class="li static"><span class="grow"><span class="ttl">${esc(s.label)}</span><br><span class="sub">${s.min ? `${s.min} min · ` : ''}${esc(s.target)}</span></span>${i < done ? icon('check') : ''}</div>`).join('')}</div><p class="tiny">${done} Lauf/Läufe diese Woche erfasst. Verpasste Einheiten nicht nachholen.</p>` : ''}
    ${rp.paces ? `<p class="small" style="margin-top:6px">Locker ${fmtPace(rp.paces.easy[0])}–${fmtPace(rp.paces.easy[1])} · Tempo ${fmtPace(rp.paces.tempo[0])}–${fmtPace(rp.paces.tempo[1])}</p><p class="tiny">${esc(rp.paces.note)}</p>` : ''}</div>`;
}

// ------------------------------------------------------------------ Übersicht
export function endurance(el, param) {
  const draw = () => {
    const acts = activities();
    const t = localDate(), ws = startOfWeek(t);
    const week = acts.filter(a => a.date >= ws);
    const weeks = [...Array(8)].map((_, i) => addDays(ws, -7 * (7 - i)));
    const wkKm = weeks.map(wk => { const e = addDays(wk, 7); const xs = acts.filter(a => a.date >= wk && a.date < e && a.distance_m); return { label: `KW${isoWeek(wk)}`, value: xs.length ? round(xs.reduce((s, a) => s + a.distance_m, 0) / 1000, 1) : null, title: xs.length ? `${fmtNum(xs.reduce((s, a) => s + a.distance_m, 0) / 1000, 1)} km` : 'keine Daten' }; });
    const sh = shoes();
    el.innerHTML = `${pageHead('Ausdauer', 'Laufen, Rad, Schwimmen und mehr', `<button class="btn primary" data-act="add">${icon('plus')}Erfassen</button>`)}
      <div class="row" style="margin-bottom:12px"><label class="btn">${icon('upload')}GPX/TCX importieren<input type="file" id="en-f" accept=".gpx,.tcx,application/gpx+xml,application/xml,text/xml" hidden></label><a class="btn ghost" href="#datenimport">${icon('upload')}FIT, Apple Health, Strava …</a></div>
      <div id="en-imp"></div>
      ${standalone() ? `<div class="row" style="margin-bottom:12px"><a class="btn" href="#aufzeichnen-run">${icon('pin')}Live mit GPS aufzeichnen</a><a class="btn ghost" href="#training">${icon('list')}Workouts nach Sportart</a></div>`
        : `<p class="note" style="margin-bottom:14px">${icon('info', 'width="14" height="14"')} Live-GPS-Aufzeichnung ist im eingebetteten Fenster nicht möglich (Standortzugriff gesperrt). Auf der STRIVON-Webseite bzw. als App auf dem Home-Bildschirm geht es; sonst mit Uhr oder Handy aufzeichnen und die GPX/TCX-Datei importieren.</p>`}
      <div class="grid4"><div class="tile metric"><b>${week.length}</b><span>Einheiten diese Woche</span></div><div class="tile metric"><b>${fmtNum(week.reduce((s, a) => s + (a.distance_m || 0), 0) / 1000, 1)}</b><span>km diese Woche</span></div><div class="tile metric"><b>${fmtDuration(week.reduce((s, a) => s + (a.duration_sec || 0), 0))}</b><span>Zeit diese Woche</span></div></div>
      <div class="card" style="margin-top:12px"><h3>Kilometer pro Woche</h3><div style="margin-top:8px">${bars(wkKm)}</div></div>
      <div style="margin-top:12px">${racePlanCard()}</div>
      <div class="card" style="margin-top:12px"><div class="row between"><h3>Schuhe</h3><button class="btn small ghost" data-act="shoe">${icon('plus')}Schuh</button></div>
        ${sh.length ? `<div class="list" style="margin-top:4px">${sh.map(x => { const km = shoeKm(x.id); return `<div class="li static"><span class="grow"><span class="ttl">${esc(x.name)}</span>${x.retired ? ' <span class="pill">ausgemustert</span>' : ''}<br><span class="sub">${fmtNum(km, 0)} von ${x.limit_km} km${km >= x.limit_km && !x.retired ? ' · Grenze erreicht – Zustand prüfen' : ''}</span></span><span class="hbar" style="width:90px"><i style="width:${Math.min(100, km / x.limit_km * 100)}%;${km >= x.limit_km ? 'background:var(--warn)' : ''}"></i></span><button class="btn icon small ghost" data-act="shoeedit" data-id="${esc(x.id)}" aria-label="Schuh bearbeiten">${icon('edit')}</button></div>`; }).join('')}</div>` : '<p class="small muted" style="margin-top:4px">Lege Schuhe an, um Kilometer automatisch zu zählen.</p>'}</div>
      <h2 style="margin:18px 0 8px">Aktivitäten</h2>
      ${acts.length ? `<div class="list">${acts.slice(0, 50).map(a => `<a class="li" href="#act-${esc(a.id)}"><span class="thumb">${icon(SPORTS[a.sport]?.icon || 'route')}</span><span class="grow"><span class="ttl">${esc(a.title)}</span><br><span class="sub">${parseLocalDate(a.date).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })} · ${statsLine(a) || '–'} · ${esc(a.source)}</span></span>${icon('right')}</a>`).join('')}</div>` : `<div class="empty">${icon('run')}<p>Noch keine Aktivitäten. Erfasse eine Einheit manuell oder importiere eine GPX/TCX-Datei.</p></div>`}`;
    el.querySelector('#en-f').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importFile(f, el.querySelector('#en-imp')); };
  };
  if (!mod('endurance')) { el.innerHTML = `${pageHead('Ausdauer')}<div class="empty">${icon('run')}<p>Das Ausdauermodul ist ausgeschaltet.</p><a class="btn" href="#einstellungen">In Einstellungen aktivieren</a></div>`; return; }
  draw();
  if (param === 'add') setTimeout(() => { activityForm(); history.replaceState(null, '', '#endurance'); }, 50);
  const off = delegate(el, {
    add: () => activityForm(),
    race: () => racePlanSheet(),
    raceview: () => {
      const rp = store.meta('raceplan');
      const sh = openSheet(`<div class="stack">${rp.plan.map(w => `<div class="card tight"><b>Woche ${w.week} · ${esc(w.focus)}</b><p class="small muted">${w.sessions.map(s => `${esc(s.label)}${s.min ? ` (${s.min} min)` : ''}`).join(' · ')}</p></div>`).join('')}
        <ul class="small muted">${rp.rules.map(r => `<li>${esc(r)}</li>`).join('')}</ul><p class="tiny">Engine ${esc(rp.engine_version)}</p>
        <button class="btn ghost" data-del style="color:var(--err)">${icon('trash')}Plan löschen</button></div>`, { title: `Wettkampfplan ${rp.distance}`, wide: true });
      sh.el.querySelector('[data-del]').onclick = async () => { if (await confirmDialog('Wettkampfplan löschen?', { ok: 'Löschen', danger: true })) { store.setMeta('raceplan', null); } };
    },
    shoe: () => shoeSheet(null),
    shoeedit: b => shoeSheet(shoes().find(x => x.id === b.dataset.id))
  });
  const offS = store.on(c => { if (c === 'activities' || c === 'meta') draw(); });
  return () => { off(); offS(); };
}

function shoeSheet(shoe) {
  const s = shoe || { id: uid('shoe'), name: '', limit_km: 700, retired: false };
  const sh = openSheet(`<form class="stack"><label class="field"><span>Name</span><input class="input" name="n" value="${esc(s.name)}" required maxlength="60"></label>
    <label class="field"><span>Hinweis ab (km)</span><input class="input" type="number" name="l" min="100" max="3000" value="${s.limit_km}"></label>
    <p class="tiny">Richtwert, keine Regel – der Zustand des Schuhs zählt mehr als die Kilometer.</p>
    ${shoe ? `<label class="switch"><span>Ausgemustert</span><input type="checkbox" name="r" ${s.retired ? 'checked' : ''}></label>` : ''}
    <button class="btn primary">Speichern</button></form>`, { title: shoe ? 'Schuh bearbeiten' : 'Neuer Schuh' });
  sh.el.querySelector('form').onsubmit = e => {
    e.preventDefault(); const fd = new FormData(e.target);
    const next = { ...s, name: String(fd.get('n')).trim(), limit_km: Math.max(100, Math.min(3000, Number(fd.get('l')) || 700)), retired: !!fd.get('r') };
    if (!next.name) return;
    const list = shoes().filter(x => x.id !== s.id); list.push(next);
    store.setMeta('shoes', list); sh.close();
  };
}

// ------------------------------------------------------------------ Detail
export function activityDetail(el, id) {
  const draw = () => {
    const a = store.get('activities', id);
    if (!a) { el.innerHTML = `<div class="empty">${icon('info')}<p>Aktivität nicht gefunden.</p><a class="btn" href="#endurance">Zur Übersicht</a></div>`; return; }
    const pts = expand(a.points);
    const st = a.stats || {};
    const pv = a.privacy?.radius ?? 200;
    el.innerHTML = `${pageHead(esc(a.title), `${SPORTS[a.sport]?.name || a.sport} · ${a.start ? new Date(a.start).toLocaleString('de-DE', { dateStyle: 'full', timeStyle: a.source === 'manuell' && a.start?.endsWith('T12:00:00') ? undefined : 'short' }) : a.date}`, `<button class="btn icon ghost" data-act="menu" aria-label="Optionen">${icon('more')}</button>`, { r: `sport-${sportOfActivity(a)}:verlauf`, label: sportInfo(sportOfActivity(a)).name })}
      ${pts.length > 1 ? `<div class="card" style="padding:10px"><div class="route" id="ad-r">${routeSVG(pts, { privacy: 0, w: 640, h: 360 })}</div>
        <div class="row between" style="margin-top:8px"><label class="switch" style="min-height:0"><span class="small">Vorschau mit Privatzone (${pv} m)</span><input type="checkbox" id="ad-pv"></label></div></div>` : ''}
      <div class="grid4" style="margin-top:12px">${[['Distanz', a.distance_m ? fmtDist(a.distance_m, prefs().dist) : '–'], ['Dauer', a.duration_sec ? fmtDuration(a.duration_sec, true) : '–'], [a.sport === 'bike' ? 'Ø Tempo' : 'Ø Pace', a.distance_m && a.duration_sec ? (a.sport === 'bike' ? `${fmtNum(a.distance_m / a.duration_sec * 3.6, 1)} km/h` : fmtPace(a.duration_sec / (a.distance_m / 1000), prefs().dist)) : '–'], ['Bewegungszeit', st.moving_sec ? fmtDuration(st.moving_sec) : '–'], ['Anstieg', st.elev_gain_m != null ? `${fmtNum(st.elev_gain_m, 0)} m` : '–'], ['Ø / max. Puls', st.avg_hr ? `${st.avg_hr} / ${st.max_hr}` : '–'], ['RPE', a.rpe ?? '–']].map(([l, v]) => `<div class="tile metric"><b>${v}</b><span>${l}</span></div>`).join('')}</div>
      ${st.gps_jumps || st.gaps ? `<p class="tiny" style="margin-top:6px">${st.gps_jumps ? `${st.gps_jumps} GPS-Sprünge ignoriert. ` : ''}${st.gaps ? `${st.gaps} Aufzeichnungslücken.` : ''}</p>` : ''}
      ${pts.some(p => p.ele != null) ? `<div class="card" style="margin-top:12px"><h3>Höhenprofil</h3><div id="ad-e" style="margin-top:6px"></div></div>` : ''}
      ${st.splits?.length ? `<div class="card" style="margin-top:12px"><h3>Kilometer-Splits</h3><table class="sets" style="margin-top:6px"><thead><tr><th>km</th><th>Zeit</th><th>Pace</th></tr></thead><tbody>${st.splits.map(s => `<tr><td>${s.km}</td><td class="tnum">${fmtDuration(s.sec, true)}</td><td class="tnum">${fmtPace(s.sec)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${a.intervals?.plan ? `<div class="card tight" style="margin-top:12px"><b>${icon('timer', 'width="16" height="16" style="vertical-align:-3px;color:var(--accent)"')} ${esc(a.intervals.plan)}</b>${a.intervals.rounds ? `<p class="small muted">${a.intervals.done_rounds ?? a.intervals.rounds} von ${a.intervals.rounds} Runden absolviert</p>` : ''}${a.template_id && store.get('templates', a.template_id) ? `<a class="btn small" style="margin-top:8px" href="#sport-play:${esc(a.template_id)}">${icon('play')}Workout erneut starten</a>` : ''}</div>` : ''}
      ${a.notes ? `<p class="card tight small" style="margin-top:12px">📝 ${esc(a.notes)}</p>` : ''}
      <p class="tiny" style="margin-top:12px">Quelle: ${esc(a.source)}${a.shoe_id ? ` · Schuh: ${esc(shoes().find(x => x.id === a.shoe_id)?.name || '')}` : ''}</p>`;
    const ec = el.querySelector('#ad-e');
    if (ec) {
      const cum = trackStats(pts).cum;
      const step = Math.max(1, Math.floor(pts.length / 120));
      const ser = [];
      for (let i = 0; i < pts.length; i += step) ser.push({ label: `${fmtNum(cum[i] / 1000, 1)} km`, v: pts[i].ele });
      lineChart(ec, ser, { unit: 'm', color: 'var(--info)', fmt: v => fmtNum(v, 0) });
    }
    el.querySelector('#ad-pv')?.addEventListener('change', e => { el.querySelector('#ad-r').innerHTML = routeSVG(pts, { privacy: e.target.checked ? pv : 0, w: 640, h: 360 }); });
  };
  draw();
  const off = delegate(el, {
    menu: () => {
      const a = store.get('activities', id);
      const sh = openSheet(`<div class="list">
        <button class="li" data-m="edit"><span class="thumb">${icon('edit')}</span><span class="grow">Bearbeiten</span></button>
        ${a.points?.length ? `<button class="li" data-m="gpx"><span class="thumb">${icon('download')}</span><span class="grow">Als GPX exportieren</span></button>` : ''}
        ${mod('community') ? `<button class="li" data-m="share"><span class="thumb">${icon('share')}</span><span class="grow">Teilen (mit Vorschau)</span></button>` : ''}
        <button class="li" data-m="del"><span class="thumb" style="color:var(--err)">${icon('trash')}</span><span class="grow" style="color:var(--err)">Löschen</span></button></div>`, { title: a.title });
      sh.el.onclick = async e => {
        const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return; sh.close();
        if (m === 'edit') activityForm(a);
        if (m === 'gpx') { const r = await saveFile(`${a.title.replace(/[^\w\-äöüÄÖÜß ]/g, '').trim() || 'aktivitaet'}.gpx`, toGPX(a.title, expand(a.points)), 'application/gpx+xml'); toast(r === 'saved' ? 'GPX gespeichert.' : r === 'copied' ? 'GPX in Zwischenablage kopiert.' : 'Export nicht möglich.', { type: r === 'failed' ? 'err' : 'ok' }); }
        if (m === 'share') import('./community.js').then(x => x.shareActivitySheet(id));
        if (m === 'del') {
          if (!await confirmDialog('Aktivität löschen? XP bleiben erhalten.', { ok: 'Löschen', danger: true })) return;
          const prev = store.del('activities', id); go('endurance');
          toast('Gelöscht.', { action: { label: 'Rückgängig', run: () => store.put('activities', prev, { keepTime: true }) } });
        }
      };
    }
  });
  const offS = store.on(c => { if (c === 'activities') draw(); });
  return () => { off(); offS(); };
}
