// Gruppen statt vieler Knöpfe: Eine Seite zeigt wenige Kacheln; jede Kachel öffnet ein Fenster mit ihren Zielen.
// Gruppe: { key, icon, title, items: () => [{ href | run, icon, title, sub }], extra?: () => html } – leere Einträge (false/null) fallen weg.
// Statt items geht auch href (Kachel ist ein Link) oder open (eigenes Fenster).
import { icon, esc, openSheet } from '../ui.js';
import { store } from '../store.js';
import { mod } from '../app.js';
import { native } from '../platform.js';

/** Eine Reihe Gruppenkacheln (Symbol + kurzer Name). */
export function groupRow(groups, label = 'Mehr') {
  const gs = groups.filter(g => g && (g.href || g.open || g.items().some(Boolean)));
  const tile = g => g.href ? `<a class="grp" href="${esc(g.href)}">${icon(g.icon)}<b>${esc(g.title)}</b></a>`
    : `<button class="grp" data-grp="${esc(g.key)}" aria-haspopup="dialog">${icon(g.icon)}<b>${esc(g.title)}</b></button>`;
  return gs.length ? `<nav class="grp-row" aria-label="${esc(label)}" style="--n:${Math.min(4, gs.length)}">${gs.map(tile).join('')}</nav>` : '';
}

/** Klicks auf Gruppenkacheln in `el` öffnen das Fenster der Gruppe. Gibt die Abmeldefunktion zurück. */
export function bindGroups(el, groups) {
  const h = e => {
    const b = e.target.closest('[data-grp]'); if (!b || !el.contains(b)) return;
    const g = groups().find(x => x && x.key === b.dataset.grp); if (g) (g.open || openGroup)(g);
  };
  el.addEventListener('click', h);
  return () => el.removeEventListener('click', h);
}

/** Fenster einer Gruppe: Liste ihrer Ziele, darunter optional eigener Inhalt (g.extra, z. B. Kachelraster). */
export function openGroup(g) {
  const items = g.items().filter(Boolean);
  const row = (it, i) => {
    const inner = `<span class="thumb">${icon(it.icon)}</span><span class="grow"><span class="ttl">${esc(it.title)}</span>${it.sub ? `<br><span class="sub">${esc(it.sub)}</span>` : ''}</span>${icon('right')}`;
    return it.href ? `<a class="li" href="${esc(it.href)}">${inner}</a>` : `<button class="li" data-i="${i}">${inner}</button>`;
  };
  const sh = openSheet(`<div class="list grp-list">${items.map(row).join('')}</div>${g.extra ? g.extra() : ''}`, { title: g.title });
  sh.el.addEventListener('click', e => {
    if (e.target.closest('a[href]')) { sh.close(); return; }
    const b = e.target.closest('[data-i]'); if (!b) return;
    sh.close(); items[Number(b.dataset.i)].run();
  });
}

// ------------------------------------------------------------------ gemeinsame Gruppen (Start und Training)
/** Fortschritt: Auswertungen und Ziele – auf Start und im Training dieselbe Gruppe. */
export function progressGroup() {
  return {
    key: 'fortschritt', icon: 'trophy', title: 'Fortschritt', items: () => {
      const goals = store.meta('strengthGoals', []) || [];
      return [
        { href: '#rekorde', icon: 'trophy', title: 'Meine Rekorde', sub: 'Bestleistungen und Kurven je Übung' },
        { href: '#analysis', icon: 'body', title: 'Analyse', sub: 'Muskelkarte, Volumen und Bestwerte' },
        { href: '#ziele', icon: 'trophy', title: 'Kraftziele', sub: goals.length ? `${goals.length} ${goals.length === 1 ? 'Ziel' : 'Ziele'} mit Prognose` : 'Ziel setzen, mit Prognose' },
        { href: '#skills', icon: 'flag', title: 'Skill-Wege', sub: 'Klimmzug, Handstand und mehr' },
        { href: '#monat', icon: 'calendar', title: 'Monatsziele', sub: 'Wechselnde Abzeichen' },
        { href: '#monatsbericht', icon: 'history', title: 'Monatsbericht', sub: 'Dein Vormonat im Rückblick, teilbar' },
        mod('gamification') && { href: '#progress', icon: 'flame', title: 'Serie & Level', sub: 'Ruhetage zählen mit' }
      ];
    }
  };
}

/** Körper & Gesundheit: Tageswerte, Auswertungen, verbundene Apps. Apple Health nur in der iPhone-App. */
export function bodyGroup() {
  return mod('health') && {
    key: 'koerper', icon: 'heart', title: 'Körper', items: () => [
      { href: '#health', icon: 'heart', title: 'Gesundheit', sub: 'Schlaf, Ruhepuls, Gewicht' },
      { href: '#zusammenhaenge', icon: 'spark', title: 'Zusammenhänge', sub: 'Was deinen Trainingstagen guttut' },
      { href: '#zyklus', icon: 'calendar', title: 'Zyklus', sub: 'Optional, nur mit Einwilligung' },
      { href: '#verbindungen', icon: 'link', title: 'Apps & Uhren', sub: native() ? 'Apple Health, Garmin, Strava …' : 'Strava, Polar & Co. verbinden' }
    ]
  };
}

/** Coach: Chat, Wochenfazit, Technik-Check. */
export function coachGroup() {
  return mod('coach') && {
    key: 'coach', icon: 'chat', title: 'Coach', items: () => [
      { href: '#coach', icon: 'chat', title: 'Coach fragen', sub: 'Plan, Technik, Ernährung' },
      { href: '#wochenfazit', icon: 'history', title: 'Wochenfazit', sub: 'Deine Woche in drei Sätzen' },
      { href: '#technik', icon: 'camera', title: 'Technik-Check', sub: 'Foto deiner Ausführung' }
    ]
  };
}
