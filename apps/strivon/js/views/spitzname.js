// Spitznamen für Freunde: PRIVAT. Nur die Person selbst sieht sie – gespeichert in den eigenen, synchronisierten
// Nutzerdaten (meta/spitznamen), nie in shared/social, profiles oder einem anderen für andere lesbaren Dokument.
// Angezeigt überall, wo Namen aus den Profilen kommen (readColl('profiles') in community.js wendet sie an).
import { icon, esc, openSheet, toast } from '../ui.js';
import { store } from '../store.js';
import { cap, standalone } from '../platform.js';
import { spitznamePruefen } from '../server.js';
import { mitSpitznamen, spitznameNorm, spitznameSetzen, SPITZNAME_MAX } from '../core/freunde.js';

const KEY = 'spitznamen';
export const spitznamen = () => { const m = store.meta(KEY, {}); return m && typeof m === 'object' ? m : {}; };
export const spitzname = id => spitznameNorm(spitznamen()[id]);
/** Profile mit Spitznamen (für die Anzeige). */
export const profileMitSpitznamen = profiles => mitSpitznamen(profiles, spitznamen(), cap.uid || null);

async function pruefen(name) {
  if (!name || !standalone() || !cap.server?.community || !cap.uid) return { ok: true, name };
  try { return await spitznamePruefen(name); } catch (e) { return e?.status === 429 ? { ok: false, fehler: e.message } : { ok: true, name }; }
}

/** Spitzname setzen/ändern/entfernen. echt = echter Anzeigename, handle = @Benutzername (beides nur zur Anzeige). */
export function spitznameSheet(id, { echt = '', handle = '', onSaved = null } = {}) {
  const alt = spitzname(id);
  const sh = openSheet(`<form class="stack" novalidate>
      <p class="small muted">${esc(echt || 'Unbekannt')}${handle ? ` · @${esc(handle)}` : ''}</p>
      <label class="field"><span>Spitzname</span><input class="input" id="sp-n" maxlength="${SPITZNAME_MAX}" autocomplete="off" placeholder="z. B. ${esc((echt || 'Ben').split(' ')[0])} der Große" value="${esc(alt)}"></label>
      <p class="tiny muted">${icon('lock', 'width="12" height="12"')} Nur du siehst ihn – ${esc(echt || 'die Person')} und andere nicht. Höchstens ${SPITZNAME_MAX} Zeichen.</p>
      <p class="tiny cf-check" id="sp-err" role="alert"></p>
      <div class="row" style="justify-content:flex-end;gap:8px">${alt ? '<button type="button" class="btn ghost" data-del>Spitzname entfernen</button>' : ''}<button class="btn primary">Speichern</button></div></form>`,
    { title: alt ? 'Spitzname ändern' : 'Spitzname geben' });
  const inp = sh.el.querySelector('#sp-n'), err = sh.el.querySelector('#sp-err');
  setTimeout(() => inp?.focus(), 50);
  const speichern = async name => {
    const v = spitznameNorm(name);
    if (v) {
      const r = await pruefen(v);
      if (!r.ok) { err.textContent = r.fehler || 'Dieser Spitzname geht nicht.'; err.classList.add('err'); return; }
    }
    store.setMeta(KEY, spitznameSetzen(spitznamen(), id, v));
    sh.close();
    toast(v ? `Spitzname „${v}“ gespeichert – nur du siehst ihn.` : 'Spitzname entfernt.', { type: 'ok' });
    onSaved?.(v);
  };
  sh.el.querySelector('form').addEventListener('submit', e => { e.preventDefault(); speichern(inp.value); });
  sh.el.querySelector('[data-del]')?.addEventListener('click', () => speichern(''));
  return sh;
}
