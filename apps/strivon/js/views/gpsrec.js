// Live-Aufzeichnung mit dem Handy-GPS (Laufen, Gehen, Wandern, Rad …) – auf der STRIVON-Webseite
// bzw. als Home-Bildschirm-App. Zeit, Distanz, Pace/Tempo, Höhenmeter, Auto-Pause, Runden, km-Ansage,
// optional Intervall-Führung aus einer Vorlage (templates[id].steps). Strecke als SVG-Linie (keine Kartendienste).
// Läuft weiter, wenn man in der App eine andere Seite öffnet (kleine Leiste oben führt zurück).
// Ehrlich: iPhone/Safari stoppt GPS, wenn der Bildschirm gesperrt ist oder die App im Hintergrund liegt.
// In der iOS-App läuft das GPS über das Plugin BackgroundGeolocation weiter, auch bei gesperrtem Bildschirm.
import { icon, esc, toast, confirmDialog, haptic } from '../ui.js';
import { store } from '../store.js';
import { prefs, SPORTS, grantXP } from '../app.js';
import { localDate, uid } from '../core/util.js';
import { fmtNum, fmtDist, fmtDuration, fmtPace } from '../core/units.js';
import { haversine, routePath } from '../core/gpx.js';
import { standalone, native } from '../platform.js';
import { gpsBeobachten, gpsEinstellungen, nativeLocToPos } from '../native.js';
import { pageHead, delegate } from './common.js';
import { go } from '../main.js';

const KEY = 'strivon:rec:v1', OPT = 'strivon:rec:opt';
const MAX_ACC = 35;           // Meter: ungenauere Punkte nicht in die Strecke
const MAX_POINTS = 1500;      // gespeicherte Punkte (wie Import)
const AUTOPAUSE_S = 10;
const SPEED_MAX = { run: 9, walk: 4, hike: 4, bike: 25, row: 8, other: 25 }; // m/s – schneller = GPS-Sprung
const REC_SPORTS = ['run', 'walk', 'hike', 'bike', 'row', 'other'];
const LABEL = { run: 'Laufen', walk: 'Gehen', hike: 'Wandern', bike: 'Radfahren', row: 'Rudern', other: 'Sonstiges' };
const ICON = { run: 'run', walk: 'route', hike: 'route', bike: 'bike', row: 'route', other: 'route' };
const KIND = { warmup: 'Aufwärmen', work: 'Belastung', rest: 'Erholung', cooldown: 'Abwärmen' };
const sportName = k => LABEL[k] || SPORTS[k]?.name || 'Training';

// ------------------------------------------------------------------ Intervall-Vorlage
/** templates[id].steps → flache Liste [{kind, sec, m, target, rep}] (Wiederholungen ausgeschrieben). */
export function flattenSteps(steps, out = [], rep = '') {
  for (const s of steps || []) {
    if (s?.kind === 'repeat') {
      const n = Math.max(1, Math.min(50, Number(s.times) || 1));
      for (let i = 1; i <= n; i++) flattenSteps(s.steps, out, `${i}/${n}`);
    } else if (s && KIND[s.kind] && (s.sec > 0 || s.m > 0)) out.push({ kind: s.kind, sec: s.sec > 0 ? Math.round(s.sec) : null, m: s.m > 0 ? Math.round(s.m) : null, target: s.target ? String(s.target).slice(0, 80) : '', rep });
  }
  return out;
}
const stepText = s => [s.sec ? fmtDuration(s.sec, s.sec % 60 !== 0) : null, s.m ? (s.m >= 1000 ? `${fmtNum(s.m / 1000, s.m % 1000 ? 1 : 0)} km` : `${s.m} m`) : null].filter(Boolean).join(' / ');

// ------------------------------------------------------------------ Aufzeichnung (bleibt beim Seitenwechsel)
const R = { st: null, watch: null, wake: null, tick: null, ui: new Set(), fix: null, err: null, audio: null, pill: null, saveAt: 0 };
const opts = () => { try { return { voice: true, autopause: true, ...JSON.parse(localStorage.getItem(OPT) || '{}') }; } catch { return { voice: true, autopause: true }; } };
const setOpt = (k, v) => { try { localStorage.setItem(OPT, JSON.stringify({ ...opts(), [k]: v })); } catch { /* */ } };

function persist(force = false) {
  if (!R.st) return;
  const now = Date.now();
  if (!force && now - R.saveAt < 4000) return;
  R.saveAt = now; R.st.updated = now;
  try { localStorage.setItem(KEY, JSON.stringify(R.st)); } catch { /* voll: Aufzeichnung läuft im Speicher weiter */ }
}
function saved() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } }
function clearSaved() { try { localStorage.removeItem(KEY); } catch { /* */ } }
const notify = () => { for (const f of R.ui) { try { f(); } catch (e) { console.error(e); } } updatePill(); };

/** Laufzeit ohne manuelle Pausen (für Intervalle), aktive Zeit zusätzlich ohne Auto-Pausen. */
function times(st = R.st, now = Date.now()) {
  if (!st) return { run: 0, active: 0, total: 0 };
  const end = st.status === 'stopped' ? st.stoppedAt : now;
  const manual = st.pausedMs + (st.status === 'paused' ? end - st.pausedAt : 0);
  const auto = st.autoMs + (st.autoFrom && st.status === 'running' ? end - st.autoFrom : 0);
  const total = end - st.started;
  return { run: Math.max(0, total - manual), active: Math.max(0, total - manual - auto), total };
}

function newRecording(sport, tplId) {
  const tpl = tplId ? store.get('templates', tplId) : null;
  const steps = tpl ? flattenSteps(tpl.steps) : [];
  return {
    v: 1, id: uid('act'), sport, tplId: tpl ? tplId : null, tplTitle: tpl?.title || null, steps,
    started: Date.now(), status: 'running', pausedAt: null, pausedMs: 0, autoFrom: null, autoMs: 0, lastMove: Date.now(),
    pts: [], dist: 0, gain: 0, loss: 0, eleRef: null, jumps: 0, gaps: 0, laps: [], splits: [], nextKm: 1,
    step: steps.length ? { i: 0, run0: 0, d0: 0 } : null, updated: Date.now()
  };
}

function onPosition(pos) {
  const c = pos.coords, t = pos.timestamp || Date.now();
  R.fix = { acc: c.accuracy, t: Date.now() }; R.err = null;
  const st = R.st;
  if (!st || st.status !== 'running') { notify(); return; }
  if (!(c.accuracy <= MAX_ACC)) { notify(); return; } // schwaches Signal: anzeigen, nicht werten
  const p = [Math.round(c.latitude * 1e6) / 1e6, Math.round(c.longitude * 1e6) / 1e6, Number.isFinite(c.altitude) ? Math.round(c.altitude * 10) / 10 : null, t, Math.round(c.accuracy)];
  const last = st.pts[st.pts.length - 1];
  if (!last) { st.pts.push(p); st.lastMove = Date.now(); persist(true); notify(); return; }
  const dt = (t - last[3]) / 1000;
  if (dt <= 0) return;
  const d = haversine({ lat: last[0], lon: last[1] }, { lat: p[0], lon: p[1] });
  if (d / dt > (SPEED_MAX[st.sport] || 25) && dt < 60) { st.jumps++; notify(); return; }
  const minStep = Math.max(3, c.accuracy * 0.5);
  if (d < minStep && dt < 20) { notify(); return; } // Stehen/Zittern: kein neuer Punkt
  if (d >= minStep) {
    if (st.autoFrom) { st.autoMs += Date.now() - st.autoFrom; st.autoFrom = null; cue('Weiter', 'resume'); }
    st.lastMove = Date.now();
    st.dist += d;
  }
  if (dt > 120) st.gaps++;
  if (p[2] != null) {
    if (st.eleRef == null) st.eleRef = p[2];
    const de = p[2] - st.eleRef;
    if (Math.abs(de) >= 4) { if (de > 0) st.gain += de; else st.loss -= de; st.eleRef = p[2]; }
  }
  st.pts.push(p);
  // km-Splits und Ansage
  const every = st.sport === 'bike' ? 5 : 1;
  while (st.dist >= st.nextKm * 1000) {
    const act = times().active / 1000;
    const prev = st.splits.reduce((s, x) => s + x.sec, 0);
    st.splits.push({ km: st.nextKm, sec: Math.round(act - prev) });
    if (st.nextKm % every === 0) announceKm(st.nextKm, act);
    st.nextKm++;
  }
  persist();
  notify();
}

function onPosError(e) {
  R.err = e.code === 1 ? 'denied' : e.code === 2 ? 'unavailable' : 'timeout';
  if (e.code === 1) stopWatch();
  notify();
}

function startWebWatch() {
  if (!navigator.geolocation) { R.err = 'unavailable'; notify(); return; }
  try { R.watch = navigator.geolocation.watchPosition(onPosition, onPosError, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }); } catch { R.err = 'unavailable'; }
}
function startWatch() {
  if (R.watch != null) return;
  if (!native()) { startWebWatch(); return; }
  const token = R.watch = { native: true, stop: null, dead: false };
  gpsBeobachten(loc => { const p = nativeLocToPos(loc); if (p && !token.dead) onPosition(p); },
    e => { if (token.dead) return; onPosError({ code: e?.code === 'NOT_AUTHORIZED' || /not.?auth|denied/i.test(e?.message || '') ? 1 : 2 }); })
    .then(stop => {
      if (token.dead) { stop?.(); return; }
      if (stop) { token.stop = stop; return; }
      if (R.watch === token) { R.watch = null; startWebWatch(); } // Plugin fehlt: wie im Web
    });
}
function stopWatch() {
  const w = R.watch; if (w == null) return;
  R.watch = null;
  if (typeof w === 'object' && w.native) { w.dead = true; w.stop?.(); return; }
  try { navigator.geolocation.clearWatch(w); } catch { /* */ }
}

async function wakeOn() {
  if (native() || !('wakeLock' in navigator) || R.wake) return; // App: GPS läuft auch bei gesperrtem Bildschirm
  try { R.wake = await navigator.wakeLock.request('screen'); R.wake.addEventListener('release', () => { R.wake = null; notify(); }); } catch { R.wake = null; }
  notify();
}
function wakeOff() { try { R.wake?.release(); } catch { /* */ } R.wake = null; }

function onTick() {
  const st = R.st;
  if (!st) return;
  if (st.status === 'running') {
    // Auto-Pause: seit AUTOPAUSE_S Sekunden keine Bewegung
    if (opts().autopause && !st.autoFrom && st.pts.length && Date.now() - st.lastMove > AUTOPAUSE_S * 1000) { st.autoFrom = st.lastMove; cue('Auto-Pause', 'pause'); }
    // Intervalle
    if (st.step && st.step.i < st.steps.length) {
      const s = st.steps[st.step.i], run = times().run / 1000;
      if ((s.sec && run - st.step.run0 >= s.sec) || (!s.sec && s.m && st.dist - st.step.d0 >= s.m)) {
        st.step = { i: st.step.i + 1, run0: run, d0: st.dist };
        const n = st.steps[st.step.i];
        if (n) cue(`${KIND[n.kind]}${n.rep ? ` ${n.rep.replace('/', ' von ')}` : ''}: ${stepText(n).replace(/:/g, ' ')}${n.target ? `. ${n.target}` : ''}`, 'step');
        else cue('Intervalle geschafft. Die Aufzeichnung läuft weiter.', 'step');
        persist(true);
      }
    }
  }
  persist();
  notify();
}

function beep(kind) {
  try {
    if (!R.audio) return;
    const ctx = R.audio, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = kind === 'pause' ? 440 : 880; g.gain.value = 0.08;
    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + (kind === 'step' ? 0.35 : 0.15));
  } catch { /* kein Ton */ }
}
function say(text) {
  if (!opts().voice || !('speechSynthesis' in window)) return;
  try { const u = new SpeechSynthesisUtterance(text); u.lang = 'de-DE'; u.rate = 1.02; speechSynthesis.speak(u); } catch { /* */ }
}
function cue(text, kind) { beep(kind); haptic(kind === 'step' ? 200 : 40); if (kind === 'step') say(text); notify(); if (kind === 'step') toast(text); }
function announceKm(km, activeSec) {
  const st = R.st;
  const mm = Math.floor(activeSec / 60), ss = Math.round(activeSec % 60);
  const pace = activeSec / (st.dist / 1000);
  const pTxt = st.sport === 'bike' ? `Tempo ${fmtNum(st.dist / activeSec * 3.6, 1).replace(',', ' Komma ')} Kilometer pro Stunde` : `Pace ${Math.floor(pace / 60)} Minuten ${Math.round(pace % 60)}`;
  say(`${km} Kilometer. Zeit ${mm} Minuten ${ss}. ${pTxt}.`);
  beep('km');
}

function begin(sport, tplId) {
  // Ton und Sprache müssen auf dem iPhone durch einen Tipp freigeschaltet werden
  try { R.audio = R.audio || new (window.AudioContext || window.webkitAudioContext)(); R.audio.resume?.(); } catch { R.audio = null; }
  try { if (opts().voice && 'speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance('')); } catch { /* */ }
  R.st = newRecording(sport, tplId);
  if (R.st.steps.length) { const s = R.st.steps[0]; say(`${KIND[s.kind]}: ${stepText(s)}`); }
  attach();
  persist(true);
}
/** Laufende (auch wiederhergestellte) Aufzeichnung an GPS, Wecker und Bildschirm koppeln. */
function attach() {
  startWatch(); wakeOn();
  clearInterval(R.tick); R.tick = setInterval(onTick, 1000);
  ensureGlobal();
  notify();
}
function detach() { stopWatch(); wakeOff(); clearInterval(R.tick); R.tick = null; updatePill(); }

function pause() {
  const st = R.st; if (!st || st.status !== 'running') return;
  if (st.autoFrom) { st.autoMs += Date.now() - st.autoFrom; st.autoFrom = null; }
  st.status = 'paused'; st.pausedAt = Date.now(); persist(true); notify();
}
function resume() {
  const st = R.st; if (!st || st.status !== 'paused') return;
  st.pausedMs += Date.now() - st.pausedAt; st.pausedAt = null; st.status = 'running'; st.lastMove = Date.now();
  startWatch(); wakeOn(); persist(true); notify();
}
function lap() {
  const st = R.st; if (!st) return;
  const act = times().active / 1000;
  const prevSec = st.laps.reduce((s, l) => s + l.sec, 0), prevM = st.laps.reduce((s, l) => s + l.m, 0);
  st.laps.push({ n: st.laps.length + 1, sec: Math.round(act - prevSec), m: Math.round(st.dist - prevM) });
  haptic(60); beep('km'); persist(true); notify();
}
function stop() {
  const st = R.st; if (!st) return;
  if (st.status === 'paused') { st.pausedMs += Date.now() - st.pausedAt; st.pausedAt = null; }
  if (st.autoFrom) { st.autoMs += Date.now() - st.autoFrom; st.autoFrom = null; }
  st.status = 'stopped'; st.stoppedAt = Date.now();
  detach(); persist(true); notify();
}
function discard() { detach(); R.st = null; clearSaved(); notify(); }

/** Fertige Aufzeichnung als Aktivität (Format wie GPX-Import in endurance.js). */
export function recordingToActivity(st, { title, sport, rpe, notes } = {}) {
  const tm = times(st, st.stoppedAt || Date.now());
  const pts = st.pts;
  const step = Math.max(1, Math.ceil(pts.length / MAX_POINTS));
  const points = [];
  for (let i = 0; i < pts.length; i += step) points.push([Math.round(pts[i][0] * 1e5) / 1e5, Math.round(pts[i][1] * 1e5) / 1e5, pts[i][2], pts[i][3], null]);
  if (pts.length > 1 && (pts.length - 1) % step) { const l = pts[pts.length - 1]; points.push([Math.round(l[0] * 1e5) / 1e5, Math.round(l[1] * 1e5) / 1e5, l[2], l[3], null]); }
  const sp = sport || st.sport;
  const stats = {
    moving_sec: Math.round(tm.active / 1000), elapsed_sec: Math.round(tm.total / 1000),
    elev_gain_m: pts.some(p => p[2] != null) ? Math.round(st.gain) : null, elev_loss_m: pts.some(p => p[2] != null) ? Math.round(st.loss) : null,
    splits: st.splits, laps: st.laps.length > 1 ? st.laps : null, gps_jumps: st.jumps || null, gaps: st.gaps || null,
    intervals: st.tplTitle ? { template: st.tplTitle, done: Math.min(st.step?.i ?? 0, st.steps.length), of: st.steps.length } : null
  };
  for (const k of Object.keys(stats)) if (stats[k] == null || (Array.isArray(stats[k]) && !stats[k].length)) delete stats[k];
  const d = new Date(st.started);
  return {
    id: st.id, sport: sp, title: (title || '').trim() || `${sportName(sp)} (Live)`, date: localDate(d), start: d.toISOString(),
    duration_sec: Math.max(1, Math.round(tm.active / 1000)), distance_m: st.dist > 0 ? Math.round(st.dist) : null,
    rpe: rpe || null, notes: (notes || '').trim(), source: 'Live-GPS', privacy: { radius: prefs().privacyRadius ?? 200 },
    ...(points.length > 1 ? { points } : {}), stats, ...(st.tplId ? { template_id: st.tplId } : {})
  };
}

// ------------------------------------------------------------------ Leiste oben, wenn man woanders in der App ist
function ensureGlobal() {
  if (R.global) return;
  R.global = true;
  addEventListener('hashchange', updatePill);
  addEventListener('beforeunload', e => { if (R.st && R.st.status !== 'stopped') { persist(true); e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('visibilitychange', () => {
    if (!R.st || R.st.status === 'stopped') return;
    if (document.visibilityState === 'visible') { wakeOn(); if (R.st.status === 'running') startWatch(); }
    else persist(true);
  });
}
function updatePill() {
  const show = R.st && R.st.status !== 'stopped' && !/^#aufzeichnen/.test(location.hash);
  if (!show) { R.pill?.remove(); R.pill = null; return; }
  if (!R.pill) {
    R.pill = document.createElement('a');
    R.pill.className = 'rec-pill'; R.pill.href = `#aufzeichnen/${R.st.sport}`;
    R.pill.setAttribute('aria-label', 'Zur laufenden Aufzeichnung');
    document.body.appendChild(R.pill);
  }
  const tm = times();
  R.pill.innerHTML = `<i class="${R.st.status === 'paused' ? 'off' : ''}"></i>${R.st.status === 'paused' ? 'Pausiert' : 'Aufzeichnung'} · ${fmtDuration(tm.active / 1000, true)} · ${fmtNum(R.st.dist / 1000, 2)} km`;
}

// ------------------------------------------------------------------ Ansicht
export function recordView(el, param) {
  const [pSport, pTpl] = String(param || '').split(':');
  let sport = REC_SPORTS.includes(pSport) ? pSport : (pSport === 'walk' || pSport === 'hike' ? pSport : 'run');
  const tplId = pTpl || null;
  const canGps = native() || (standalone() && !!navigator.geolocation && window.isSecureContext !== false);
  let perm = null, built = null;

  // Nach Neuladen: unterbrochene Aufzeichnung anbieten
  if (!R.st) {
    const s = saved();
    if (s && s.v === 1) { R.st = s; R.restored = s.status !== 'stopped'; if (R.restored && s.status === 'running') { s.status = 'paused'; s.pausedAt = s.updated || Date.now(); } }
  }
  if (canGps && !native() && navigator.permissions?.query) navigator.permissions.query({ name: 'geolocation' }).then(p => { perm = p.state; p.onchange = () => { perm = p.state; draw(); }; if (!R.st) draw(); }).catch(() => {});

  const back = { r: 'endurance', label: 'Ausdauer' };
  const draw = () => {
    built = null;
    if (!canGps) return drawNoGps();
    if (!R.st) return drawSetup();
    if (R.st.status === 'stopped') return drawSummary();
    if (R.restored) return drawRestore();
    return drawLive();
  };

  function drawNoGps() {
    el.innerHTML = `${pageHead('Live aufzeichnen', '', '', back)}
      <div class="card"><div class="row nowrap"><span class="thumb">${icon('info')}</span><div><h3>Hier ist kein GPS verfügbar</h3>
      <p class="small muted">${standalone() ? 'Dieser Browser erlaubt keinen Standortzugriff (nur über https und mit Freigabe).' : 'In der Claude-Ansicht ist der Standort gesperrt (eingebettetes Fenster). Auf der STRIVON-Webseite bzw. als App auf dem Home-Bildschirm funktioniert die Live-Aufzeichnung.'}</p></div></div></div>
      <div class="row" style="margin-top:12px"><a class="btn primary" href="#datenimport">${icon('upload')}Aufzeichnung von Uhr/App importieren</a><a class="btn" href="#endurance/add">${icon('plus')}Von Hand erfassen</a></div>`;
  }

  function tplCard() {
    const tpl = tplId ? store.get('templates', tplId) : null;
    if (!tplId) return '';
    if (!tpl) return '<p class="note warn">Die Intervall-Vorlage wurde nicht gefunden – es wird ohne Intervalle aufgezeichnet.</p>';
    const steps = flattenSteps(tpl.steps);
    return `<div class="card" style="margin-top:12px"><p class="kicker">INTERVALLE</p><h3>${esc(tpl.title || 'Vorlage')}</h3>
      ${steps.length ? `<p class="small muted" style="margin-top:4px">${steps.length} Abschnitte · ${steps.slice(0, 6).map(s => `${KIND[s.kind]} ${stepText(s)}`).join(' · ')}${steps.length > 6 ? ' …' : ''}</p><p class="tiny">Ansage per Ton und Stimme beim Wechsel.</p>` : '<p class="small muted">Die Vorlage hat keine Abschnitte mit Zeit oder Distanz.</p>'}</div>`;
  }

  function drawSetup() {
    const o = opts();
    el.innerHTML = `${pageHead('Live aufzeichnen', 'Mit dem GPS deines Handys', '', back)}
      <div class="chips rec-sports" role="radiogroup" aria-label="Sportart">${REC_SPORTS.map(k => `<button class="chip" data-act="sport" data-k="${k}" aria-pressed="${sport === k}">${icon(ICON[k])}${sportName(k)}</button>`).join('')}</div>
      ${tplCard()}
      <div class="card" style="margin-top:12px"><div class="list">
        <label class="li static"><span class="grow"><span class="ttl">Sprachansagen</span><br><span class="sub">${sport === 'bike' ? 'alle 5 km' : 'jeden Kilometer'} Zeit und ${sport === 'bike' ? 'Tempo' : 'Pace'}${'speechSynthesis' in window ? '' : ' · in diesem Browser nicht verfügbar'}</span></span><span class="switch" style="min-height:0"><input type="checkbox" data-opt="voice" ${o.voice ? 'checked' : ''}></span></label>
        <label class="li static"><span class="grow"><span class="ttl">Auto-Pause</span><br><span class="sub">Zeit hält an, wenn du ${AUTOPAUSE_S} s stehst</span></span><span class="switch" style="min-height:0"><input type="checkbox" data-opt="autopause" ${o.autopause ? 'checked' : ''}></span></label>
      </div></div>
      ${perm === 'denied' || R.err === 'denied' ? deniedNote() : ''}
      <button class="btn primary rec-start" data-act="start">${icon('play')}Start</button>
      ${native() ? `<p class="small muted rec-honest">${icon('info', 'width="14" height="14"')} Die Aufzeichnung läuft auch bei gesperrtem Bildschirm weiter – iOS zeigt dann oben eine blaue Standort-Anzeige. Beim ersten Start fragt iOS nach dem Standort: „Beim Verwenden der App“ reicht.</p>` : `<p class="small muted rec-honest">${icon('info', 'width="14" height="14"')} Wichtig auf dem iPhone: Bildschirm anlassen und STRIVON im Vordergrund lassen. Wird gesperrt oder die App gewechselt, pausiert Safari das GPS – die Aufzeichnung macht danach weiter, die Lücke wird als gerade Linie gezählt und markiert. ${'wakeLock' in navigator ? 'STRIVON hält den Bildschirm während der Aufzeichnung an.' : 'Dieser Browser kann den Bildschirm nicht anhalten – bitte die automatische Sperre in den Einstellungen für die Zeit verlängern.'}</p>`}`;
  }

  function deniedNote() {
    if (native()) return `<div class="note warn" style="margin-top:12px"><b>Standort ist für STRIVON gesperrt.</b> Einstellungen › STRIVON › Standort › „Beim Verwenden der App“ und „Genauer Standort“ einschalten.<div class="row" style="margin-top:8px"><button class="btn small" data-act="gpssettings">${icon('settings')}Einstellungen öffnen</button></div></div>`;
    return `<div class="note warn" style="margin-top:12px"><b>Standort ist gesperrt.</b> iPhone: Einstellungen › Datenschutz & Sicherheit › Ortungsdienste › Safari-Websites (bzw. STRIVON) › „Beim Verwenden der App“ und „Genauer Standort“ an. Android/Chrome: Schloss-Symbol in der Adresszeile › Berechtigungen › Standort erlauben. Danach diese Seite neu laden.</div>`;
  }

  function drawRestore() {
    const st = R.st, tm = times(st);
    el.innerHTML = `${pageHead('Aufzeichnung unterbrochen', '', '', back)}
      <div class="card"><h3>${esc(sportName(st.sport))} seit ${new Date(st.started).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</h3>
        <p class="small muted">${fmtNum(st.dist / 1000, 2)} km · ${fmtDuration(tm.active / 1000, true)} aktiv · zuletzt gespeichert ${new Date(st.updated).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}. Die Seite wurde neu geladen oder geschlossen; die Zeit seitdem zählt als Pause.</p>
        <div class="row" style="margin-top:12px"><button class="btn primary" data-act="cont">${icon('play')}Fortsetzen</button><button class="btn" data-act="finish">${icon('check')}Beenden & ansehen</button><button class="btn ghost" data-act="discard" style="color:var(--err)">${icon('trash')}Verwerfen</button></div></div>`;
  }

  function drawLive() {
    const st = R.st;
    el.innerHTML = `<div class="rec">
      <div class="row between rec-top"><span class="pill">${icon(ICON[st.sport] || 'route', 'width="14" height="14"')}${esc(sportName(st.sport))}</span><span class="rec-gps" id="rg"></span></div>
      <div class="rec-time tnum" id="rt">0:00:00</div><p class="rec-sub" id="rs"></p>
      <div class="rec-grid">
        <div class="tile metric"><b class="tnum" id="rd">0,00</b><span>${prefs().dist === 'mi' ? 'Meilen' : 'Kilometer'}</span></div>
        <div class="tile metric"><b class="tnum" id="rp">–</b><span>${st.sport === 'bike' ? 'km/h jetzt' : 'Pace jetzt'}</span></div>
        <div class="tile metric"><b class="tnum" id="ra">–</b><span>${st.sport === 'bike' ? 'Ø km/h' : 'Ø Pace'}</span></div>
        <div class="tile metric"><b class="tnum" id="re">–</b><span>Anstieg</span></div>
      </div>
      <div id="ri"></div>
      <div class="route rec-route" id="rr"></div>
      <div id="rl"></div>
      <div class="rec-ctrl">
        <button class="btn ghost rec-sm" data-act="lap" aria-label="Runde">${icon('flag')}<span>Runde</span></button>
        <button class="btn primary rec-big" data-act="toggle" id="rb" aria-label="Pause"></button>
        <button class="btn ghost rec-sm" data-act="stop" aria-label="Beenden">${icon('check')}<span>Beenden</span></button>
      </div>
      <p class="tiny rec-honest" id="rw"></p></div>`;
    built = 'live';
    update();
  }

  let lastRoute = 0;
  function update() {
    if (built !== 'live' || !R.st) return;
    const st = R.st, tm = times(), $ = id => el.querySelector(`#${id}`);
    if (!$('rt')) return;
    $('rt').textContent = fmtClock(tm.active / 1000);
    $('rs').textContent = st.status === 'paused' ? 'Pausiert' : st.autoFrom ? 'Auto-Pause – du stehst' : `Gesamt ${fmtClock(tm.total / 1000)}`;
    $('rs').className = `rec-sub ${st.status === 'paused' || st.autoFrom ? 'warn' : ''}`;
    $('rd').textContent = (prefs().dist === 'mi' ? st.dist / 1609.344 : st.dist / 1000).toFixed(2).replace('.', ',');
    const cur = currentSpeed(st);
    $('rp').textContent = cur == null || st.autoFrom || st.status !== 'running' ? '–' : st.sport === 'bike' ? fmtNum(cur * 3.6, 1) : fmtPace(1000 / cur, prefs().dist);
    $('ra').textContent = st.dist > 50 ? (st.sport === 'bike' ? fmtNum(st.dist / (tm.active / 1000) * 3.6, 1) : fmtPace((tm.active / 1000) / (st.dist / 1000), prefs().dist)) : '–';
    $('re').textContent = st.pts.some(p => p[2] != null) ? `${fmtNum(st.gain, 0)} m` : '–';
    const acc = R.fix && Date.now() - R.fix.t < 15000 ? R.fix.acc : null;
    $('rg').innerHTML = R.err === 'denied' ? `<i class="bad"></i>Standort gesperrt` : acc == null ? `<i class="bad"></i>GPS wird gesucht …` : `<i class="${acc <= 12 ? 'ok' : acc <= MAX_ACC ? 'mid' : 'bad'}"></i>GPS ±${Math.round(acc)} m`;
    $('rb').innerHTML = st.status === 'paused' ? `${icon('play')}<span>Weiter</span>` : `${icon('pause')}<span>Pause</span>`;
    $('rb').setAttribute('aria-label', st.status === 'paused' ? 'Fortsetzen' : 'Pause');
    // Intervall
    if (st.step && st.steps.length) {
      const s = st.steps[st.step.i];
      const run = tm.run / 1000;
      if (s) {
        const left = s.sec ? Math.max(0, s.sec - (run - st.step.run0)) : null, leftM = !s.sec && s.m ? Math.max(0, s.m - (st.dist - st.step.d0)) : null;
        const frac = s.sec ? Math.min(1, (run - st.step.run0) / s.sec) : Math.min(1, (st.dist - st.step.d0) / s.m);
        const next = st.steps[st.step.i + 1];
        $('ri').innerHTML = `<div class="card rec-int ${s.kind}"><div class="row between"><b>${KIND[s.kind]}${s.rep ? ` ${s.rep}` : ''}</b><span class="tnum">${left != null ? fmtClock(left) : `${Math.round(leftM)} m`}</span></div>
          ${s.target ? `<p class="small">${esc(s.target)}</p>` : ''}<span class="hbar"><i style="width:${Math.round(frac * 100)}%"></i></span>
          <p class="tiny">${next ? `Danach: ${KIND[next.kind]} ${stepText(next)}` : 'Letzter Abschnitt'} · <button class="linkbtn" data-act="skip">überspringen</button></p></div>`;
      } else $('ri').innerHTML = '<p class="note">Intervalle geschafft – die Aufzeichnung läuft weiter.</p>';
    }
    if (Date.now() - lastRoute > 3000 || !$('rr').firstChild) {
      lastRoute = Date.now();
      const pts = st.pts.map(p => ({ lat: p[0], lon: p[1] }));
      $('rr').innerHTML = pts.length > 1 ? `<svg viewBox="0 0 320 180" role="img" aria-label="Bisherige Strecke"><rect width="320" height="180" rx="14" fill="var(--raised)"/><path d="${routePath(pts, 320, 180, 14)}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/></svg>` : `<div class="rec-route-empty small muted">${acc == null ? 'Warte auf GPS-Signal …' : 'Strecke erscheint, sobald du losläufst.'}</div>`;
      $('rl').innerHTML = st.laps.length ? `<div class="list rec-laps">${st.laps.slice(-3).reverse().map(l => `<div class="li static"><span class="grow">Runde ${l.n}</span><span class="tnum small">${fmtDist(l.m, prefs().dist)} · ${fmtClock(l.sec)}</span></div>`).join('')}</div>` : '';
    }
    $('rw').textContent = `${R.wake ? 'Bildschirm bleibt an. ' : 'wakeLock' in navigator ? '' : 'Bildschirm bitte anlassen. '}Gesperrter Bildschirm oder App im Hintergrund pausiert das GPS (iPhone).${st.gaps ? ` ${st.gaps} Lücke(n) erkannt.` : ''}${st.jumps ? ` ${st.jumps} GPS-Sprünge ignoriert.` : ''}`;
  }

  function drawSummary() {
    const st = R.st, a = recordingToActivity(st), tm = times(st);
    const pts = st.pts.map(p => ({ lat: p[0], lon: p[1] }));
    el.innerHTML = `${pageHead('Aufzeichnung beendet', new Date(st.started).toLocaleString('de-DE', { dateStyle: 'full', timeStyle: 'short' }), '', back)}
      ${pts.length > 1 ? `<div class="card" style="padding:10px"><div class="route"><svg viewBox="0 0 640 360" role="img" aria-label="Strecke"><rect width="640" height="360" rx="14" fill="var(--raised)"/><path d="${routePath(pts, 640, 360, 16)}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/></svg></div></div>` : '<p class="note">Keine GPS-Strecke aufgezeichnet (kein Signal) – gespeichert wird die Zeit.</p>'}
      <div class="grid4" style="margin-top:12px">${[['Distanz', a.distance_m ? fmtDist(a.distance_m, prefs().dist) : '–'], ['Aktive Zeit', fmtDuration(tm.active / 1000, true)], ['Gesamtzeit', fmtDuration(tm.total / 1000, true)],
        [st.sport === 'bike' ? 'Ø Tempo' : 'Ø Pace', a.distance_m ? (st.sport === 'bike' ? `${fmtNum(a.distance_m / a.duration_sec * 3.6, 1)} km/h` : fmtPace(a.duration_sec / (a.distance_m / 1000), prefs().dist)) : '–'],
        ['Anstieg', a.stats.elev_gain_m != null ? `${a.stats.elev_gain_m} m` : '–'], ['Runden', st.laps.length || '–']].map(([l, v]) => `<div class="tile metric"><b>${v}</b><span>${l}</span></div>`).join('')}</div>
      ${st.splits.length ? `<div class="card" style="margin-top:12px"><h3>Splits</h3><table class="sets" style="margin-top:6px"><thead><tr><th>km</th><th>Zeit</th></tr></thead><tbody>${st.splits.map(s => `<tr><td>${s.km}</td><td class="tnum">${fmtClock(s.sec)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <form class="card stack" id="rf" style="margin-top:12px">
        <div class="grid2"><label class="field"><span>Sportart</span><select class="input" name="sport">${REC_SPORTS.map(k => `<option value="${k}" ${st.sport === k ? 'selected' : ''}>${sportName(k)}</option>`).join('')}</select></label>
          <label class="field"><span>Titel</span><input class="input" name="title" maxlength="80" placeholder="${esc(a.title)}"></label></div>
        <label class="field"><span>Anstrengung RPE 1–10 (optional)</span><select class="input" name="rpe"><option value="">–</option>${[...Array(10)].map((_, i) => `<option>${i + 1}</option>`).join('')}</select></label>
        <label class="field"><span>Notiz</span><textarea class="input" name="notes" maxlength="1000"></textarea></label>
        <div class="row" style="justify-content:space-between"><button type="button" class="btn ghost" data-act="discard" style="color:var(--err)">${icon('trash')}Verwerfen</button><button class="btn primary">${icon('check')}Speichern</button></div>
      </form>`;
    el.querySelector('#rf').onsubmit = e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const doc = recordingToActivity(R.st, { title: String(fd.get('title') || ''), sport: String(fd.get('sport')), rpe: parseInt(fd.get('rpe')) || null, notes: String(fd.get('notes') || '') });
      store.put('activities', doc);
      const xp = grantXP(`activity:${doc.id}`, 'activity_logged');
      R.st = null; R.restored = false; clearSaved(); updatePill();
      toast(`Gespeichert${xp ? ` · +${xp} XP` : ''}.`, { type: 'ok' });
      go(`act-${doc.id}`);
    };
  }

  const ui = () => { if (built === 'live') update(); else if (!R.st && R.err === 'denied' && el.querySelector('.rec-start') && !el.querySelector('.note.warn')) draw(); };
  R.ui.add(ui);
  draw();
  if (R.st && R.st.status !== 'stopped' && !R.restored && R.tick == null) attach(); // Seite neu geöffnet, Aufzeichnung lief im Speicher
  updatePill();

  const off = delegate(el, {
    sport: b => { sport = b.dataset.k; draw(); },
    gpssettings: () => gpsEinstellungen(),
    start: async () => {
      if (perm === 'denied') { toast('Standortzugriff ist gesperrt – siehe Hinweis.', { type: 'err' }); return; }
      begin(sport, tplId);
      draw();
    },
    toggle: () => { if (R.st?.status === 'paused') resume(); else pause(); },
    lap: () => lap(),
    skip: () => { const st = R.st; if (!st?.step) return; st.step = { i: st.step.i + 1, run0: times().run / 1000, d0: st.dist }; persist(true); update(); },
    stop: async () => {
      if (!await confirmDialog('Aufzeichnung beenden?', { ok: 'Beenden' })) return;
      stop(); draw();
    },
    cont: () => { R.restored = false; const st = R.st; if (st.status === 'paused') { st.pausedMs += Date.now() - st.pausedAt; st.pausedAt = null; st.status = 'running'; st.lastMove = Date.now(); st.gaps++; } attach(); draw(); },
    finish: () => { R.restored = false; stop(); draw(); },
    discard: async () => { if (!await confirmDialog('Aufzeichnung verwerfen? Sie ist dann weg.', { ok: 'Verwerfen', danger: true })) return; discard(); R.restored = false; draw(); }
  });
  const onChange = e => { const o = e.target.closest('[data-opt]'); if (o) setOpt(o.dataset.opt, o.checked); };
  el.addEventListener('change', onChange);
  return () => { off(); el.removeEventListener('change', onChange); R.ui.delete(ui); updatePill(); };
}

function currentSpeed(st) {
  const pts = st.pts; if (pts.length < 2) return null;
  const now = pts[pts.length - 1][3];
  let d = 0, i = pts.length - 1;
  while (i > 0 && now - pts[i - 1][3] <= 30000) { d += haversine({ lat: pts[i - 1][0], lon: pts[i - 1][1] }, { lat: pts[i][0], lon: pts[i][1] }); i--; }
  const dt = (now - pts[i][3]) / 1000;
  return dt >= 5 && d > 5 ? d / dt : null;
}
function fmtClock(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
