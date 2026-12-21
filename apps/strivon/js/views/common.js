// Gemeinsame View-Bausteine.
import { store } from '../store.js';
import { icon, esc, openSheet } from '../ui.js';
import { fmtNum, fmtWeight, fromKg } from '../core/units.js';
import { prefs } from '../app.js';
import { cap, standalone } from '../platform.js';
import { REGELN, NULL_TOLERANZ, MELDEN } from '../core/regeln.js';

export const MUSCLE_NAMES = {
  chest: 'Brust', back: 'Rücken', shoulders: 'Schultern', triceps: 'Trizeps', biceps: 'Bizeps', forearms: 'Unterarme', core: 'Rumpf',
  glutes: 'Gesäß', quads: 'Quadrizeps', hamstrings: 'Hamstrings', calves: 'Waden', adductors: 'Adduktoren', abductors: 'Abduktoren', neck: 'Nacken'
};
export const PATTERN_NAMES = {
  push_h: 'Drücken horizontal', push_v: 'Drücken vertikal', pull_h: 'Ziehen horizontal', pull_v: 'Ziehen vertikal', squat: 'Kniebeuge',
  hinge: 'Hüftbeuge', lunge: 'Ausfallschritt', carry: 'Tragen', rotation: 'Rotation', anti_rotation: 'Anti-Rotation', anti_extension: 'Anti-Extension',
  anti_lateral: 'Anti-Lateralflexion', locomotion: 'Fortbewegung', elbow_flex: 'Armbeugen', elbow_ext: 'Armstrecken', shoulder_iso: 'Schulter isoliert',
  fly: 'Fliegende', knee_ext: 'Kniestreckung', knee_flex: 'Kniebeugung', hip_ext: 'Hüftstreckung', hip_abd: 'Abduktion', hip_add: 'Adduktion',
  calf: 'Waden', core_flex: 'Rumpfbeugung', wrist: 'Handgelenk', mobility: 'Mobility', conditioning: 'Kondition'
};

export function syncChip() {
  const s = store.status;
  let cls = 'ok', ic = 'cloud', txt = 'Synchronisiert';
  if (s.mode === 'local') { cls = ''; ic = 'lock'; txt = 'Nur auf diesem Gerät'; }
  else if (!s.online) { cls = 'warn'; ic = 'offline'; txt = s.pending ? `Offline · ${s.pending} ausstehend` : 'Offline · Cache'; }
  else if (s.loading) { cls = ''; ic = 'refresh'; txt = 'Lade …'; }
  else if (s.pending) { cls = s.failed ? 'warn' : ''; ic = 'refresh'; txt = `${s.pending} ausstehend`; }
  else if (s.mode === 'offline-cache') { cls = 'warn'; ic = 'offline'; txt = 'Cloud nicht erreichbar'; }
  const title = s.error || (s.lastSync ? `Zuletzt synchronisiert ${new Date(s.lastSync).toLocaleString('de-DE')}` : txt);
  return `<button class="pill ${cls}" data-sync title="${esc(title)}" style="border:0;cursor:pointer;min-height:28px">${icon(ic, 'width="14" height="14"')}<span>${esc(txt)}</span></button>`;
}

/** Sync-Chip live halten und Details zeigen. */
export function bindSync(root) {
  const upd = () => root.querySelectorAll('[data-sync]').forEach(el => { el.outerHTML = syncChip(); });
  document.addEventListener('athvx:status', upd);
  root.addEventListener('click', e => { if (e.target.closest('[data-sync]')) syncDetails(); });
  return () => document.removeEventListener('athvx:status', upd);
}

export function syncDetails() {
  const s = store.status;
  const rows = [
    ['Speicherort', s.mode === 'cloud' ? 'Private Cloud-Ablage deines Claude-Kontos' : s.mode === 'local' ? 'Nur dieser Browser (lokaler Modus)' : 'Cache dieses Geräts'],
    ['Verbindung', s.online ? 'Online' : 'Offline'],
    ['Ausstehende Änderungen', String(s.pending)],
    ['Letzte Synchronisation', s.lastSync ? new Date(s.lastSync).toLocaleString('de-DE') : '–'],
    ['Hinweis', s.error || 'Keine Fehler']
  ];
  const sh = openSheet(`<div class="list">${rows.map(([a, b]) => `<div class="li" style="cursor:default"><span class="grow sub">${esc(a)}</span><span>${esc(b)}</span></div>`).join('')}</div>
    <p class="small muted" style="margin-top:12px">Alle Einträge werden sofort lokal gespeichert und bei Verbindung in stabiler Reihenfolge hochgeladen. Doppelte Übertragungen erzeugen keine doppelten Datensätze.</p>
    ${s.mode === 'local' ? `<p class="note warn" style="margin-top:12px">${standalone() ? 'Deine Daten liegen nur in diesem Browser. Sichere sie regelmäßig per Export (Profil › Datenschutz &amp; Daten) – Konten mit Synchronisierung gibt es auf der Webseite noch nicht.' : 'Ohne Anmeldung bleiben Daten nur in diesem Browser. Öffne STRIVON angemeldet bei Claude, um sie geräteübergreifend und dauerhaft zu speichern.'}</p>` : ''}
    <div class="row" style="margin-top:14px"><button class="btn" data-retry>${icon('refresh')}Jetzt synchronisieren</button></div>`, { title: 'Synchronisation' });
  sh.el.querySelector('[data-retry]').onclick = async () => { await store.pull(); store.flush(); sh.close(); };
}

export function pageHead(title, sub = '', right = '', back = null) {
  return `${back ? `<a class="back" href="#${back.r}">${icon('left', 'width="16" height="16"')}${esc(back.label)}</a>` : ''}
  <header class="pagehead"><div><h1>${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="row">${right}</div></header>`;
}

/** Community-Regeln (Beitreten, Hilfe › Community-Regeln). */
export function regelnHTML() {
  return `<ul class="small regeln">${REGELN.map(([t, d]) => `<li><b>${esc(t)}.</b> ${esc(d)}</li>`).join('')}</ul>
    <p class="small" style="margin-top:8px"><b>${esc(NULL_TOLERANZ)}</b></p><p class="small" style="margin-top:6px">${esc(MELDEN)}</p>`;
}
export function w(kg, digits = 1) { return fmtWeight(kg, prefs().units, digits); }
export function wv(kg, digits = 1) { return kg == null ? '' : fmtNum(fromKg(kg, prefs().units), digits); }

export function setLine(s) {
  if (!s) return '–';
  const u = prefs().units;
  if (s.sec) return `${s.sec} s${s.weight_kg ? ` · ${fmtNum(fromKg(s.weight_kg, u))} ${u}` : ''}`;
  if (s.dist_m) return `${fmtNum(s.dist_m)} m${s.weight_kg ? ` · ${fmtNum(fromKg(s.weight_kg, u))} ${u}` : ''}`;
  if (s.weight_kg) return `${fmtNum(fromKg(s.weight_kg, u))} ${u} × ${s.reps ?? '–'} Wdh.`;
  return `${s.reps ?? '–'} Wdh.`;
}

export function muscleChips(v) {
  if (!v) return '';
  return `${(v.muscles?.primary || []).map(m => `<span class="chip static on">${esc(MUSCLE_NAMES[m] || m)}</span>`).join('')}${(v.muscles?.secondary || []).map(m => `<span class="chip static">${esc(MUSCLE_NAMES[m] || m)}</span>`).join('')}`;
}

export function aiAvailable() { return !!cap.sample; }
export function aiMissingNote(what = 'Diese KI-Funktion') {
  return `<p class="note">${esc(what)} ${standalone() ? 'ist auf der Webseite noch nicht verfügbar (dafür fehlt noch ein KI-Dienst).' : 'nutzt Claude und ist nur verfügbar, wenn STRIVON angemeldet in Claude geöffnet ist.'} Manuelle Erfassung funktioniert immer.</p>`;
}

/** Event-Delegation: data-act="name" → handlers[name](el, event) */
export function delegate(root, handlers, type = 'click') {
  const f = e => {
    const el = e.target.closest('[data-act]');
    if (!el || !root.contains(el)) return;
    const h = handlers[el.dataset.act];
    if (h) { if (type === 'click' && el.tagName === 'A' && el.getAttribute('href') === '#') e.preventDefault(); h(el, e); }
  };
  root.addEventListener(type, f);
  return () => root.removeEventListener(type, f);
}

/** Verständliche Fehlermeldung für KI-Aufrufe (Codes der sample-Fähigkeit). */
export function aiErrorText(e) {
  const c = e?.code;
  if (c === 'not_granted' || c === 'sampling_disabled' || c === 'capability_disabled' || c === 'not_declared') return 'KI ist für diese Ansicht nicht freigegeben. Manuelle Eingabe funktioniert weiterhin.';
  if (c === 'rate_limited') return 'KI-Limit erreicht – bitte später erneut versuchen.';
  if (c === 'images_unavailable') return 'Bildanalyse ist hier nicht verfügbar.';
  if (c === 'image_rejected') return 'Bild konnte nicht verarbeitet werden – anderes Foto versuchen.';
  if (c === 'invalid_json') return 'Antwort war nicht auswertbar – bitte erneut versuchen.';
  if (c === 'refused') return 'Die KI hat diese Anfrage abgelehnt.';
  if (c === 'cancelled') return 'Abgebrochen.';
  if (c === 'unavailable') return standalone() ? 'KI ist auf der Webseite noch nicht verfügbar.' : 'KI nur verfügbar, wenn STRIVON in Claude geöffnet ist.';
  if (c === 'session_expired') return 'Sitzung abgelaufen – bitte neu anmelden.';
  return 'KI gerade nicht erreichbar – bitte erneut versuchen.';
}

/** Bildfähigkeit der KI prüfen (nur wenn deklariert und in dieser Ansicht verfügbar). */
export async function aiImages() {
  if (!cap.sample?.limits) return false;
  try { return !!(await cap.sample.limits())?.images; } catch { return false; }
}
