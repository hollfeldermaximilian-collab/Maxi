// Brücke zur Figur des STRIVON-Coach („Strivon“, schwarzer Panther) aus js/strivon-coach.js + css/strivon-coach.css.
// Die App spricht nur mit dieser Datei: eine Figur einhängen, Stimmung setzen, sprechen lassen, wieder entfernen.
// Auftritt, Abgang und Position macht der jeweilige Wrapper (coachbuddy.css), nicht die Figur.
import { mountCoach, MOODS } from './strivon-coach.js';

export const NAME = 'Strivon, dein STRIVON-Coach';
/** Breite : Höhe der Figur (viewBox 360 × 400). */
export const RATIO = 0.9;

// Alte Zustandsnamen der App → Stimmungen der Figur
const ALIAS = { 'sc-idle': 'idle', 'sc-wave': 'hallo', 'sc-talk': 'spricht', 'sc-cheer': 'jubelt', 'sc-think': 'denkt', 'sc-point-up': 'pfeift', 'sc-point-right': 'hallo' };
const mood = m => (MOODS[m] ? m : ALIAS[m] || 'idle');

/**
 * Hängt Strivon in `host` ein.
 * opts: mood, label (leer + deco = nur Schmuck, z. B. in einem beschrifteten Knopf), deco, follow, boop
 * Rückgabe: { el, mood, set(m, ms), talk(on), destroy() } – set mit ms = Stimmung für eine Weile, dann zurück zu „idle“.
 */
export function mountFigure(host, { mood: m = 'idle', label = NAME, deco = false, follow = true, boop = true } = {}) {
  const c = mountCoach(host, { mood: mood(m), label, follow, boop });
  c.el.setAttribute('focusable', 'false');
  if (deco) { c.el.removeAttribute('role'); c.el.removeAttribute('aria-label'); c.el.setAttribute('aria-hidden', 'true'); }
  let gone = false;
  return {
    el: c.el,
    get mood() { return c.mood; },
    set(next, ms = 0) {
      if (gone) return;
      const k = mood(next);
      if (ms > 0) c.flash(k, ms, 'idle');
      else if (k === 'spricht') c.talk(true);
      else c.setMood(k);
    },
    talk(on) { if (!gone) c.talk(on); },
    destroy() { if (!gone) { gone = true; c.destroy(); } }
  };
}
