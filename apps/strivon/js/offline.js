// Dezenter Offline-Hinweis oben: „Offline – wird später abgeglichen“ (mit Zahl der wartenden Änderungen).
// Alles Eingetragene bleibt auf dem Gerät (Store-Warteschlange) und geht beim Wiederverbinden hoch; danach kurz
// „Wieder online – abgeglichen“. Server-Funktionen (Chat, Coach, Suche …) sagen offline selbst, dass sie Internet brauchen
// (server.js, Fehlercode „offline“).
import { icon } from './ui.js';

/** Text für den Hinweis (rein, getestet). */
export function offlineText({ online, pending = 0, syncing = false } = {}) {
  if (online === false) return pending > 0 ? `Offline – ${pending} ${pending === 1 ? 'Änderung wird' : 'Änderungen werden'} später abgeglichen` : 'Offline – wird später abgeglichen';
  if (syncing && pending > 0) return `Wieder online – gleiche ${pending} ${pending === 1 ? 'Änderung' : 'Änderungen'} ab …`;
  return '';
}

let el = null, okTimer = 0, warOffline = false;

export function startOfflineHinweis(store) {
  if (el || typeof document === 'undefined') return () => {};
  el = document.createElement('div');
  el.className = 'offline-hinweis';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.hidden = true;
  document.body.appendChild(el);
  const draw = () => {
    const online = navigator.onLine !== false;
    const pending = store.status?.pending || 0;
    const txt = offlineText({ online, pending, syncing: warOffline });
    if (!online) warOffline = true;
    if (txt) {
      clearTimeout(okTimer);
      el.className = 'offline-hinweis';
      el.innerHTML = `${icon(online ? 'refresh' : 'offline', 'width="15" height="15"')}<span></span>`;
      el.querySelector('span').textContent = txt;
      el.hidden = false;
    } else if (warOffline && online && !pending) {
      warOffline = false;
      el.className = 'offline-hinweis ok';
      el.innerHTML = `${icon('check', 'width="15" height="15"')}<span>Wieder online – alles abgeglichen</span>`;
      el.hidden = false;
      clearTimeout(okTimer);
      okTimer = setTimeout(() => { el.hidden = true; }, 2600);
    } else if (!warOffline) el.hidden = true;
  };
  const offStore = store.on(c => { if (c === 'status') draw(); });
  addEventListener('online', draw);
  addEventListener('offline', draw);
  draw();
  return () => { offStore(); removeEventListener('online', draw); removeEventListener('offline', draw); el?.remove(); el = null; };
}
