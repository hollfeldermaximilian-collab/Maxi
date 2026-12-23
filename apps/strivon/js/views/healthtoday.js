// Startseite: kompakte Apple-Health-Karte (nur in der iOS-App). Schritte mit Tagesziel, aktive Kilokalorien, Schlaf
// der letzten Nacht und – wenn die Daten reichen – der STRIVON-Schlafindex (eigene Schätzung, kein medizinischer Wert).
// Liest beim Öffnen der Startseite und bei Rückkehr in die App frisch aus HealthKit (nur lesen, auf dem iPhone; das
// Speichern im Konto macht wie bisher nativeHealthSync). Fehlt ein Wert, steht „–“ – es wird nichts geschätzt.
import { icon, esc, ring, openSheet, toast } from '../ui.js';
import { native } from '../platform.js';
import { prefs, setPrefs } from '../app.js';
import { todayHealth, localDay } from '../core/nativehealth.js';
import { nativeUsable, healthOn, healthEinschalten, healthFehlerText, nativeHealthSync, merkeQuellen, HEALTH_CONSENT } from './applehealth.js';
import { delegate } from './common.js';

const HIDE_KEY = 'strivon.start.health.aus';
const FRESH_MS = 15e3;
const GOALS = [6000, 8000, 10000, 12000, 15000];
let cache = null; // {am, werte} – letzte Lesung (bleibt beim Neuzeichnen der Startseite erhalten)
let reading = null;

const stepGoal = () => { const g = Number(prefs().stepGoal); return Number.isFinite(g) && g >= 1000 && g <= 100000 ? Math.round(g) : 8000; }; // Standard wie core/schritte.js
const fmtInt = n => (n == null ? '–' : Math.round(n).toLocaleString('de-DE'));
const fmtSleep = m => (m == null ? '–' : `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')} min`);
const hidden = () => { try { return localStorage.getItem(HIDE_KEY) === '1'; } catch { return false; } };
const HEART = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="#ff375f" d="M12 21s-8.5-5.2-8.5-11.5A4.9 4.9 0 0 1 12 6.6a4.9 4.9 0 0 1 8.5 2.9C20.5 15.8 12 21 12 21z"/></svg>';

function ensureStyle() {
  if (document.getElementById('ht-style')) return;
  const s = document.createElement('style');
  s.id = 'ht-style';
  s.textContent = `.ht-src{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--ink3,var(--ink2))}
.ht-grid{display:flex;gap:16px;align-items:center;margin-top:12px}
.ht-ring{flex:none;display:grid;justify-items:center;gap:6px;background:none;border:0;padding:0;color:inherit;font:inherit;cursor:pointer}
.ht-cap{font-size:12px;color:var(--ink2)}
.ht-vals{flex:1;min-width:0;display:grid;gap:8px}
.ht-v{display:flex;gap:10px;align-items:center;text-align:left;background:var(--raised);border:0;border-radius:12px;padding:8px 10px;color:inherit;font:inherit;width:100%}
button.ht-v{cursor:pointer}
.ht-v b{display:block;font-size:17px;line-height:1.15;font-variant-numeric:tabular-nums}.ht-v b small{font-size:12px;color:var(--ink2);font-weight:600;margin-left:2px}
.ht-v span:not(.ht-i){display:flex;align-items:center;gap:4px;font-size:12px;color:var(--ink2)}
.ht-i{flex:none;display:inline-grid;place-items:center;width:30px;height:30px;border-radius:9px}
.ht-i.k{color:#ff7a45;background:color-mix(in srgb,#ff7a45 16%,transparent)}
.ht-i.s{color:#7d8bff;background:color-mix(in srgb,#7d8bff 16%,transparent)}
.ht-i.x{color:var(--accent);background:color-mix(in srgb,var(--accent) 16%,transparent)}
.ht-off .ht-head{display:flex;gap:12px;align-items:flex-start}
.ht-badge{flex:none;display:inline-grid;place-items:center;width:40px;height:40px;border-radius:12px;background:color-mix(in srgb,#ff375f 14%,transparent)}`;
  document.head.appendChild(s);
}

function connectCard() {
  return `<section class="card ht ht-off" id="ht-card" aria-label="Apple Health verbinden">
    <div class="ht-head"><span class="ht-badge">${HEART.replace('width="14" height="14"', 'width="22" height="22"')}</span>
      <div class="grow"><h3>Apple Health verbinden</h3><p class="small muted" style="margin-top:2px">Schritte, aktive Kalorien und Schlaf auf einen Blick.</p></div>
      <button class="btn icon small ghost" data-act="hthide" aria-label="Ausblenden">${icon('x')}</button></div>
    <p class="tiny" style="margin-top:8px">Mit „Zustimmen &amp; verbinden“ stimmst du zu, dass STRIVON die in iOS freigegebenen Gesundheits- und Trainingsdaten verschlüsselt in deinem Konto speichert – nur für dich, jederzeit trennbar. <button class="linkbtn tiny" data-act="htwhy" style="min-height:0;padding:0">Mehr</button></p>
    <div class="row" style="margin-top:10px"><button class="btn primary small" data-act="htconnect">${icon('heart')}Zustimmen &amp; verbinden</button></div></section>`;
}

/** HTML der Karte (leer im Web, ohne Konto/Server oder wenn ausgeblendet). */
function healthTodayCard() {
  if (!native() || !nativeUsable()) return '';
  ensureStyle();
  if (!healthOn()) return hidden() ? '' : connectCard();
  const w = cache?.werte?.tag === localDay() ? cache.werte : null;
  const goal = stepGoal(), steps = w?.schritte ?? null, idx = w?.index || null;
  const pending = !w && reading;
  return `<section class="card ht" id="ht-card" aria-label="Heute aus Apple Health" ${pending ? 'aria-busy="true"' : ''}>
    <div class="row between"><h3>Heute</h3><span class="ht-src">${HEART}Apple Health</span></div>
    <div class="ht-grid">
      <button class="ht-ring" data-act="htgoal" aria-label="Schritte: ${fmtInt(steps)} von ${fmtInt(goal)}. Tagesziel ändern">${ring(steps == null ? null : steps / goal, { size: 104, stroke: 10, label: pending ? '…' : fmtInt(steps), title: `Schritte ${fmtInt(steps)} von ${fmtInt(goal)}` })}<span class="ht-cap">Schritte · Ziel ${fmtInt(goal)}</span></button>
      <div class="ht-vals">
        <div class="ht-v"><span class="ht-i k">${icon('flame')}</span><div><b>${fmtInt(w?.kcal)}</b><span>kcal aktiv</span></div></div>
        <div class="ht-v"><span class="ht-i s">${icon('moon')}</span><div><b>${fmtSleep(w?.schlaf_min)}</b><span>Schlaf letzte Nacht</span></div></div>
        <button class="ht-v" data-act="htsleep" aria-label="Schlafindex ${idx ? `${idx.wert} von 100` : 'nicht verfügbar'} – Erklärung"><span class="ht-i x">${icon('spark')}</span><div><b>${idx ? `${idx.wert}<small>/100</small>` : '–'}</b><span>Schlafindex ${icon('info', 'width="13" height="13"')}</span></div></button>
      </div>
    </div></section>`;
}

/** Platzhalter für die Startseite (display:contents – leer nimmt er keinen Platz im Raster ein). */
export const healthTodaySlot = () => `<div id="ht-slot" style="display:contents">${healthTodayCard()}</div>`;

function patch(el) {
  const slot = el.querySelector('#ht-slot');
  if (slot) slot.innerHTML = healthTodayCard();
}

/** Frisch aus HealthKit lesen (höchstens alle 15 s, außer force). */
function read(el, { force = false } = {}) {
  if (!native() || !nativeUsable() || !healthOn()) return Promise.resolve(null);
  if (!force && cache && Date.now() - cache.am < FRESH_MS) return Promise.resolve(cache);
  if (reading) return reading;
  reading = (async () => {
    const N = await import('../native.js');
    const res = await N.healthLesen(7);
    merkeQuellen(res);
    cache = { am: Date.now(), werte: todayHealth(res) };
    return cache;
  })().catch(() => null).finally(() => { reading = null; patch(el); });
  patch(el);
  return reading;
}

function goalSheet() {
  const cur = stepGoal();
  const sh = openSheet(`<p class="small muted">Wie viele Schritte möchtest du am Tag gehen? Der Ring auf der Startseite füllt sich bis zu diesem Ziel.</p>
    <div class="chips" style="margin-top:14px">${GOALS.map(g => `<button class="chip ${g === cur ? 'on' : ''}" data-g="${g}">${fmtInt(g)}</button>`).join('')}</div>
    <label class="field" style="margin-top:14px"><span>Eigenes Ziel</span><input class="input" type="number" inputmode="numeric" min="1000" max="100000" step="500" id="ht-g" value="${cur}"></label>
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn ghost" data-close>Abbrechen</button><button class="btn primary" data-save>Speichern</button></div>`, { title: 'Schrittziel' });
  const save = v => {
    const g = Math.round(Number(v));
    if (!Number.isFinite(g) || g < 1000 || g > 100000) { toast('Bitte ein Ziel zwischen 1.000 und 100.000 Schritten wählen.', { type: 'err' }); return; }
    setPrefs({ stepGoal: g }); sh.close(); toast(`Schrittziel: ${fmtInt(g)}.`, { type: 'ok' });
  };
  sh.el.addEventListener('click', e => {
    const b = e.target.closest('[data-g]'); if (b) { save(b.dataset.g); return; }
    if (e.target.closest('[data-save]')) save(sh.el.querySelector('#ht-g').value);
  });
}

function sleepSheet() {
  const w = cache?.werte?.tag === localDay() ? cache.werte : null;
  const i = w?.index || null, p = w?.phasen || null;
  const pct = v => (v == null ? '–' : `${Math.round(v * 100)} %`);
  const line = (name, val, teil, how) => `<li class="row between nowrap" style="gap:12px;padding:8px 0;border-bottom:1px solid var(--line);align-items:flex-start"><span style="flex:1;min-width:0"><b>${name}</b><br><span class="small muted">${how}</span></span><span class="tnum" style="flex:none;text-align:right;white-space:nowrap"><b>${val}</b><br><span class="small muted">${teil == null ? '' : `Teilwert ${pct(teil)}`}</span></span></li>`;
  openSheet(`${i ? `<p style="font-size:34px;font-weight:800;line-height:1">${i.wert}<span class="muted" style="font-size:16px;font-weight:600"> / 100</span></p>` : '<p class="muted">Für letzte Nacht liegt in Apple Health kein Schlaf vor.</p>'}
    <p class="small muted" style="margin-top:8px">Der Schlafindex ist eine eigene, einfache Schätzung von STRIVON aus deinen Apple-Health-Daten – <b>kein medizinischer Wert</b> und keine Diagnose. Fühlst du dich dauerhaft unausgeschlafen, sprich mit einer Ärztin oder einem Arzt.</p>
    <ul style="list-style:none;margin:14px 0 0;padding:0">
      ${line('Dauer (50 %)', i ? fmtSleep(i.dauer_min) : '–', i?.dauer, '8 Stunden zählen voll, darunter weniger.')}
      ${line('Tief- und REM-Schlaf (25 %)', i?.phasen != null ? pct(i.tief_rem_anteil) : '–', i?.phasen, p && (p.tief != null || p.rem != null) ? `Tief ${fmtSleep(p.tief)}, REM ${fmtSleep(p.rem)}, Kern ${fmtSleep(p.kern)}. Ein Anteil von 40 % zählt voll.` : 'Braucht Schlafphasen (z. B. Apple Watch); sonst entfällt dieser Teil.')}
      ${line('Regelmäßigkeit (25 %)', i?.regel != null ? `± ${i.streuung_min} min` : '–', i?.regel, i?.regel != null ? `Einschlafzeit der letzten ${i.naechte} Nächte – je gleichmäßiger, desto besser.` : 'Braucht mindestens 3 Nächte; sonst entfällt dieser Teil.')}
    </ul>
    <p class="tiny" style="margin-top:10px">Fehlt ein Teil, verteilt sich sein Gewicht auf die anderen. Quelle: Apple Health.</p>`, { title: 'Schlafindex' });
}

/** Auf der Startseite einhängen: frisch lesen beim Öffnen, bei Rückkehr in die App und nach einem Abgleich. */
export function mountHealthToday(el) {
  if (!native()) return () => { };
  const off = delegate(el, {
    htgoal: () => goalSheet(),
    htsleep: () => sleepSheet(),
    htwhy: () => openSheet(`<p class="small">${esc(HEALTH_CONSENT)}</p><p class="small muted" style="margin-top:10px">iOS fragt dich danach selbst, welche Werte du freigibst – je Wert ein Schalter. STRIVON liest nur und schreibt nichts in Apple Health.</p>`, { title: 'Apple Health' }),
    hthide: () => { try { localStorage.setItem(HIDE_KEY, '1'); } catch { /* */ } patch(el); toast('Ausgeblendet. Apple Health verbindest du jederzeit unter Profil › Fortschritt & Gesundheit › Apple Health.', { ms: 5000 }); },
    htconnect: async b => {
      b.disabled = true;
      try { await healthEinschalten(); } catch (e) {
        b.disabled = false;
        const t = healthFehlerText(e); if (t) toast(t, { type: 'err', ms: 6500 });
        return;
      }
      toast('Apple Health ist verbunden.', { type: 'ok' });
      await read(el, { force: true });
      nativeHealthSync({ force: true }).catch(() => { });
    }
  });
  const onResume = () => read(el, { force: true });
  const onVisible = () => { if (document.visibilityState === 'visible') read(el); };
  const onChange = () => read(el, { force: true });
  document.addEventListener('strivon:resume', onResume);
  document.addEventListener('visibilitychange', onVisible);
  document.addEventListener('strivon:health-geaendert', onChange);
  document.addEventListener('athvx:cap', onVisible);
  read(el);
  return () => {
    off();
    document.removeEventListener('strivon:resume', onResume);
    document.removeEventListener('visibilitychange', onVisible);
    document.removeEventListener('strivon:health-geaendert', onChange);
    document.removeEventListener('athvx:cap', onVisible);
  };
}
