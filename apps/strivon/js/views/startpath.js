// „Dein Start“: sieben erste Schritte auf der Startseite – zeigt, was die App kann, und führt direkt hin.
// Jeder Haken kommt aus echten Daten (kein Abhaken von Hand). Ausblendbar; verschwindet, wenn alles erledigt ist.
import { icon, esc, openSheet } from '../ui.js';
import { store } from '../store.js';
import { profile } from '../app.js';
import { cap, standalone, premium } from '../platform.js';

const STEPS = [
  { k: 'account', t: 'Konto erstellen', d: 'Deine Daten sicher auf jedem Gerät', href: '#konto', done: () => !!cap.uid },
  { k: 'profile', t: 'Ziel & Plan festlegen', d: 'Ein paar Fragen, dann steht dein Plan', href: '#onboarding', done: () => !!profile() },
  { k: 'workout', t: 'Eigenes Workout anlegen', d: 'Übungen, Sätze, Wiederholungen, Gewicht', href: '#training', done: () => store.all('templates').length > 0 },
  { k: 'session', t: 'Erstes Training abschließen', d: 'Kraft, Laufen, Rad – alles zählt', href: '#training', done: () => store.all('sessions').some(s => s.ended_at) || store.all('activities').length > 0 },
  { k: 'food', t: 'Erste Mahlzeit erfassen', d: 'Foto, Barcode oder Suche im Essen-Reiter', href: '#nutrition', done: () => store.all('foodlog').length > 0 },
  { k: 'health', t: 'Apple Health verbinden', d: 'Schritte, Schlaf, Puls und Gewicht automatisch', href: '#applehealth', done: () => !!store.meta('applehealth', null)?.connected || store.all('metrics').some(m => /apple/i.test(m.source || '')) },
  { k: 'friends', t: 'Freunde finden', d: 'Gemeinsam trainieren, Challenges', href: '#community', done: () => !!store.meta('social', null)?.display_name }
];

// Essen und Freunde gehören zu STRIVON Premium: ohne Premium führt der Schritt zur Premium-Seite (ehrlich gekennzeichnet)
const PREMIUM_STEPS = new Set(['food', 'friends']);

function state() {
  const locked = !premium();
  const list = STEPS.filter(s => s.k !== 'health' || standalone()).map(s => ({
    ...s, ...(locked && PREMIUM_STEPS.has(s.k) ? { href: '#premium', d: `${s.d} · mit Premium`, premium: true } : {}),
    ok: (() => { try { return !!s.done(); } catch { return false; } })()
  }));
  // Gesperrte Premium-Schritte zählen nicht mit: niemand muss kaufen, um „Dein Start“ abzuschließen
  const core = list.filter(s => !s.premium);
  return { list, core, n: core.filter(s => s.ok).length, total: core.length, next: core.find(s => !s.ok) };
}

/** Karte für „Start“ – leer, wenn ausgeblendet oder alles erledigt. */
export function startPathCard() {
  if (store.meta('startpath', null)?.hidden) return '';
  const { core, n, total, next } = state();
  if (!next) return '';
  return `<button class="card link startpath" data-act="startpath" type="button">
    <span class="sp-ic">${icon('flag')}</span>
    <span class="grow"><span class="row between"><span class="kicker">Dein Start</span><span class="tiny">${n} von ${total}</span></span>
      <span class="sp-next"><b>Weiter:</b> ${esc(next.t)}</span>
      <span class="sp-dots" aria-hidden="true">${core.map(s => `<i class="${s.ok ? 'ok' : s === next ? 'cur' : ''}"></i>`).join('')}</span></span>
    ${icon('right')}</button>`;
}

export function startPathSheet() {
  const { list, n, total } = state();
  const s = openSheet(`<p class="muted">${n} von ${total} erledigt. Tippe auf einen Schritt, um direkt hinzukommen.</p>
    <div class="list" style="margin-top:10px">${list.map(x => `<a class="li" href="${x.href}" data-close><span class="thumb ${x.ok ? 'acc' : ''}">${icon(x.ok ? 'check' : x.premium ? 'lock' : 'right')}</span><span class="grow"><span class="ttl">${esc(x.t)}</span><br><span class="sub">${x.ok ? 'Erledigt' : esc(x.d)}</span></span></a>`).join('')}</div>
    <button class="btn ghost small" data-hide style="margin-top:12px">Ausblenden</button>`, { title: 'Dein Start' });
  s.el.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) s.close();
    if (e.target.closest('[data-hide]')) { store.setMeta('startpath', { hidden: true, at: new Date().toISOString() }); s.close(); }
  });
}
