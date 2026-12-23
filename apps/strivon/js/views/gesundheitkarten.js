// Gesundheit auf der Startseite: Karten für Erholung, Schritte-Ziel und den Monatsbericht (Hinweis in der ersten
// Monatswoche) sowie gemeinsame Datenzugriffe für die Ansichten Erholung, Schlaf, Maße, Schritte und Monatsbericht.
// Karten sind reine HTML-Funktionen (Links, keine eigenen Knöpfe) – die anpassbare Startseite kann sie frei einbinden.
import { icon, esc, ring } from '../ui.js';
import { store } from '../store.js';
import { app, prefs, doneSessions, activities, mod } from '../app.js';
import { native } from '../platform.js';
import { localDate } from '../core/util.js';
import { sessionSummary } from '../core/stats.js';
import { erholungsWert, trainingslast } from '../core/erholung.js';
import { schrittZiel } from '../core/schritte.js';
import { faellig, vormonat, monatsName } from '../core/monatsbericht.js';
import { nativeUsable, healthOn } from './applehealth.js';

/** Tageswerte als { datum: doc }. */
export const metricsMap = () => Object.fromEntries(store.all('metrics').map(m => [m.date || m.id, m]));
/** Dauer einer Krafteinheit in Minuten. */
export const minutenVon = s => { try { return (sessionSummary(s, app.byId).duration_sec || 0) / 60; } catch { return 0; } };
/** Tagesziel Schritte (prefs.stepGoal, Standard 8.000). */
export const stepGoal = () => schrittZiel(prefs().stepGoal);
const fmtInt = n => Math.round(n).toLocaleString('de-DE');

/** Erholungs-Wert für heute mit allen Bausteinen (core/erholung.js). */
export function erholungHeute(heute = localDate()) {
  const last = trainingslast(doneSessions(), activities(), minutenVon);
  const r = erholungsWert({ metricsByDate: metricsMap(), lastByDate: last.byDate, hatTrainings: last.anzahl > 0, heute, disabled: store.meta('recoveryDisabled', []) || [] });
  return { ...r, angenommen: last.angenommen };
}

const FARBE = { hart: 'var(--accent)', normal: '#f5b83d', locker: '#7d8bff' };
const KURZ = { schlaf: 'Schlaf', herz: 'Herz', last: 'Belastung', gefuehl: 'Gefühl' };

/** Startseiten-Karte „Erholung“ (leer ohne Gesundheits-Modul oder wenn ausgeschaltet). */
export function erholungKarte() {
  if (!mod('health')) return '';
  const r = erholungHeute();
  if (r.status === 'off') return '';
  if (r.status !== 'ok') {
    return `<a class="card link gs-card" href="#erholung"><div class="row between"><h3>Erholung</h3>${icon('right', 'width="18" height="18"')}</div>
      <p class="small muted" style="margin-top:6px">${esc(r.message)}</p>
      <p class="tiny" style="margin-top:6px">Fehlt: ${r.fehlt.map(f => esc(f.name)).join(', ')}</p></a>`;
  }
  const e = r.empfehlung;
  return `<a class="card link gs-card gs-erh-${e.k}" href="#erholung"><div class="row nowrap" style="gap:14px">
    ${ring(r.score / 100, { size: 64, stroke: 7, color: FARBE[e.k], label: String(r.score), title: `Erholung ${r.score} von 100` })}
    <div class="grow"><p class="kicker">Erholung · Schätzung</p><h3 style="margin-top:2px">${esc(e.titel)}</h3>
      <p class="tiny" style="margin-top:4px">${r.teile.map(t => KURZ[t.k]).join(' · ')}${r.fehlt.length ? ` · fehlt: ${r.fehlt.map(f => KURZ[f.k]).join(', ')}` : ''}</p></div>
    ${icon('right', 'width="18" height="18"')}</div></a>`;
}

/** Startseiten-Karte „Schritte“: Ring zum Tagesziel. In der iPhone-App mit Apple Health zeigt die Health-Karte den Ring. */
export function schritteKarte() {
  if (!mod('health')) return '';
  if (native() && nativeUsable() && healthOn()) return '';
  const ziel = stepGoal(), s = metricsMap()[localDate()]?.steps;
  const has = s != null && Number.isFinite(Number(s));
  return `<a class="card link gs-card" href="#schritte"><div class="row nowrap" style="gap:14px">
    ${ring(has ? s / ziel : null, { size: 64, stroke: 7, label: has ? `${Math.min(999, Math.round(s / ziel * 100))}%` : '–', title: has ? `${fmtInt(s)} von ${fmtInt(ziel)} Schritten` : 'Heute noch keine Schritte' })}
    <div class="grow"><p class="kicker">Schritte heute</p><h3 style="margin-top:2px" class="tnum">${has ? fmtInt(s) : '–'} <small class="muted">/ ${fmtInt(ziel)}</small></h3>
      <p class="tiny" style="margin-top:4px">${has ? (s >= ziel ? 'Ziel erreicht.' : `Noch ${fmtInt(ziel - s)} bis zum Ziel.`) : 'Noch nichts erfasst – eintragen oder Apple Health verbinden.'}</p></div>
    ${icon('right', 'width="18" height="18"')}</div></a>`;
}

/** Hinweis „Dein Monatsbericht“ – nur in der ersten Woche eines Monats, bis der Bericht des Vormonats geöffnet wurde. */
export function monatsberichtHinweis(heute = localDate()) {
  if (!faellig(heute, store.meta('monatsberichtGesehen', null))) return '';
  if (!doneSessions().length && !activities().length && !store.all('metrics').length) return '';
  const ym = vormonat(heute);
  return `<a class="card link gs-card gs-mb-hint" href="#monatsbericht-${ym}"><div class="row nowrap" style="gap:12px">
    <span class="thumb">${icon('calendar')}</span><div class="grow"><p class="kicker">Neu</p><h3 style="margin-top:2px">Dein ${esc(monatsName(ym).split(' ')[0])} im Rückblick</h3>
    <p class="tiny" style="margin-top:4px">Trainings, Schlaf, Schritte und mehr – mit Coach-Fazit.</p></div>${icon('right', 'width="18" height="18"')}</div></a>`;
}
