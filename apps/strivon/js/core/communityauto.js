// Wer ein Konto hat, ist automatisch in der Community: beim Anmelden und bei jedem App-Start still im Hintergrund
// (idempotent, ein Profil je Konto). Anzeigename = Vorname bzw. Benutzername, @Name = Konto-Benutzername.
// Wer die Community verlassen hat, wird nicht wieder eingetragen (Server merkt es; hier meta/social.verlassen),
// bis die Person selbst „Wieder beitreten“ wählt. Den Regeln stimmt man beim Anmelden zu (Satz auf dem Startbildschirm);
// ältere Konten sehen beim ersten Öffnen von „Freunde“ einmal das Fenster „Community-Regeln“.
import { store } from '../store.js';
import { cap, standalone } from '../platform.js';
import { consent, setConsent } from '../app.js';
import { communityProfil } from '../server.js';
import { REGELN_STAND } from './regeln.js';

let laeuft = null;
const verfuegbar = () => standalone() && !!cap.server?.community && !!cap.uid;

/** Profil anlegen bzw. angleichen. regeln: true, wenn die Person gerade beim Anmelden den Regeln zugestimmt hat.
 *  beitreten: true nur auf ausdrücklichen Wunsch (nach „Community verlassen“). Rückgabe: meta/social oder null. */
export function communityAutomatisch({ regeln = false, beitreten = false } = {}) {
  if (!verfuegbar()) return Promise.resolve(null);
  if (laeuft && !regeln && !beitreten) return laeuft;
  const job = (async () => {
    if (!beitreten && store.meta('social', {})?.verlassen) return null;
    const r = await communityProfil(beitreten ? 'beitreten' : 'auto');
    const jetzt = new Date().toISOString();
    const alt = store.meta('social', {}) || {}; // frisch lesen: ein paralleler Aufruf kann schon geschrieben haben
    if (r?.verlassen) {
      if (!alt.verlassen) store.setMeta('social', { verlassen: true, verlassen_at: jetzt });
      if (consent('community')) setConsent('community', false);
      return null;
    }
    const p = r?.profil || {};
    const { verlassen, verlassen_at, ...rest } = alt; // eslint-disable-line no-unused-vars
    const next = { ...rest, display_name: rest.display_name || p.display_name, handle: p.handle || rest.handle,
      joined_at: rest.joined_at || jetzt, auto: rest.auto ?? true,
      ...(regeln ? { regeln: REGELN_STAND, regeln_at: jetzt, regeln_via: 'anmeldung' } : {}) };
    if (p.display_name && r?.neu) next.display_name = p.display_name;
    if (JSON.stringify(next) !== JSON.stringify(alt)) store.setMeta('social', next);
    if (!consent('community')) setConsent('community', true);
    if (cap.server?.user && p.handle) cap.server.user.benutzername = p.handle;
    return next;
  })();
  const sicher = job.catch(() => null); // nie eine unbehandelte Ablehnung (offline, Server alt)
  if (!regeln && !beitreten) { laeuft = sicher; sicher.then(() => { setTimeout(() => { laeuft = null; }, 30000); }); }
  return sicher;
}
