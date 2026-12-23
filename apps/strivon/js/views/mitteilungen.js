// Profil › Mitteilungen (#mitteilungen) und die Karte „Mitteilungen aktivieren?“ auf Start.
// Ein Weg für alles: iOS-Erlaubnis (bzw. Browser-Erlaubnis) holen, das Gerät beim Server anmelden (Nachrichten, Anfragen,
// Coach) und die lokalen Erinnerungen planen (iOS: core/erinnerungen.js). Der Zustand wird ehrlich gezeigt:
// an · in iOS verboten (mit Weg zu den Einstellungen) · Server noch nicht bereit (APNs-Schlüssel fehlt).
// Einstellungen liegen in meta/mitteilungen (synchronisiert; der Server liest sie für Push, strivon_api/push.py).
import { icon, esc, toast } from '../ui.js';
import { store } from '../store.js';
import { cap, native } from '../platform.js';
import { pageHead, delegate } from './common.js';
import { KATEGORIEN, VORLAUF, einstellungen } from '../core/mitteilungen.js';

const server = () => import('../server.js');
const HINWEIS_KEY = 'strivon:mt-hinweis';
const FEHLER = {
  push_denied: () => native() ? 'Mitteilungen sind für STRIVON in den iPhone-Einstellungen ausgeschaltet.' : 'Mitteilungen sind für STRIVON im Browser blockiert (Website-Einstellungen).',
  push_unavailable: () => 'Mitteilungen sind auf diesem Gerät gerade nicht verfügbar.',
  apns_aus: () => 'Der STRIVON-Server ist für Mitteilungen ans iPhone noch nicht eingerichtet.',
  unavailable: () => 'Mitteilungen sind auf diesem Server ausgeschaltet.',
  rate_limited: () => 'Bitte etwas warten, bevor du noch eine Test-Mitteilung schickst.'
};
const fehlerText = e => (FEHLER[e?.code]?.() || e?.message || 'Das hat nicht geklappt. Bitte erneut versuchen.');

/** Einstellungen dieser Person (mit Standardwerten). */
export const mtEinstellungen = () => einstellungen(store.meta('mitteilungen', null));
const setzen = patch => store.setMeta('mitteilungen', { ...mtEinstellungen(), ...patch });

// ------------------------------------------------------------------ Zustand
// erlaubnis: granted | denied | prompt | unsupported · server: Abo dieses Geräts oder null · bereit: Server kann zustellen
let stand = null, laden = null;
const angemeldet = () => !!cap.server?.user;
const serverBereit = () => (native() ? !!cap.server?.push?.apns : !!cap.server?.push?.vapid_public_key);

export function mtStand({ neu = false } = {}) {
  if (laden && !neu) return laden;
  laden = (async () => {
    const st = { erlaubnis: 'prompt', server: null, bereit: serverBereit(), lokal: false, fehler: null };
    if (native()) {
      const E = await import('../core/erinnerungen.js');
      const lokal = await E.erinnerungStand();
      if (lokal) { st.lokal = true; st.erlaubnis = lokal.erlaubnis === 'granted' ? 'granted' : lokal.erlaubnis === 'denied' ? 'denied' : 'prompt'; }
      else { const N = await import('../native.js'); const p = await N.pushErlaubnis(); st.erlaubnis = p === 'default' ? 'prompt' : p; }
    } else if (typeof Notification === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      st.erlaubnis = 'unsupported';
    } else {
      st.erlaubnis = Notification.permission === 'default' ? 'prompt' : Notification.permission;
    }
    if (angemeldet() && st.bereit && st.erlaubnis === 'granted') {
      try { st.server = (await (await server()).pushStand())?.server || null; } catch (e) { st.fehler = fehlerText(e); }
    }
    stand = st;
    return st;
  })();
  return laden;
}

/** Aus einem Tipp heraus: Erlaubnis holen, Gerät anmelden, Erinnerungen planen. Gibt den neuen Stand zurück. */
export async function mtAktivieren() {
  let erlaubnis = 'prompt';
  if (native()) {
    const E = await import('../core/erinnerungen.js');
    if (await E.erinnerungStand()) erlaubnis = (await E.erinnerungErlauben()).erlaubnis;
    else { const N = await import('../native.js'); await N.apnsToken({ ask: true }); erlaubnis = 'granted'; } // ältere App-Version
  } else {
    if (typeof Notification === 'undefined') throw { code: 'push_unavailable' };
    erlaubnis = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  }
  if (erlaubnis !== 'granted') { await mtStand({ neu: true }); throw { code: 'push_denied' }; }
  if (angemeldet() && serverBereit()) {
    const S = await server();
    const alt = stand?.server;
    await S.pushAbonnieren({ uhrzeit: alt?.uhrzeit || '07:30', coach: alt ? alt.coach !== false && alt.aktiv : false });
  }
  try { localStorage.setItem(HINWEIS_KEY, '1'); } catch { /* privat */ }
  return mtStand({ neu: true });
}

// ------------------------------------------------------------------ Karte auf Start
const ausgeblendet = () => { try { return localStorage.getItem(HINWEIS_KEY) === '1'; } catch { return false; } };
const hinweisNoetig = st => st && angemeldet() && !ausgeblendet() && st.erlaubnis === 'prompt';
const hinweisHTML = () => `<div class="card mt-hint" data-mt-hint><div class="row nowrap" style="gap:12px;align-items:flex-start"><span class="thumb acc">${icon('bell')}</span>
  <span class="grow"><b>Mitteilungen aktivieren?</b><br><span class="small muted">Kurz vor dem Training, abends fürs Essen und wenn dir Freunde schreiben – alles einzeln abschaltbar.</span></span></div>
  <div class="row" style="margin-top:10px;gap:8px"><button class="btn small primary" data-act="mthint-on">${icon('bell')}Aktivieren</button><button class="btn small ghost" data-act="mthint-x">Später</button><a class="linkbtn small" href="#mitteilungen">Einstellungen</a></div></div>`;

/** Platzhalter auf Start – wird nach der Prüfung (mountMitteilungenHinweis) gefüllt. */
export const mitteilungenSlot = () => `<div data-mt-slot>${hinweisNoetig(stand) ? hinweisHTML() : ''}</div>`;
export function mountMitteilungenHinweis(el) {
  const patch = () => { const s = el.querySelector('[data-mt-slot]'); if (s) s.innerHTML = hinweisNoetig(stand) ? hinweisHTML() : ''; };
  if (angemeldet()) mtStand().then(patch).catch(() => {});
  const off = delegate(el, {
    'mthint-on': async b => {
      b.disabled = true;
      try { await mtAktivieren(); toast('Mitteilungen sind an. Einzeln einstellen: Profil › Mitteilungen.', { type: 'ok', ms: 5000 }); }
      catch (e) { toast(fehlerText(e), { type: 'err', ms: 6000 }); }
      patch();
    },
    'mthint-x': () => { try { localStorage.setItem(HINWEIS_KEY, '1'); } catch { /* */ } patch(); toast('Ausgeblendet. Mitteilungen findest du unter Profil › Mitteilungen.', { ms: 4500 }); }
  });
  return off;
}

// ------------------------------------------------------------------ Ansicht
const VORLAUF_TEXT = { 0: 'zur Startzeit', 15: '15 min vorher', 30: '30 min vorher', 60: '1 Std. vorher' };

function statusHTML(st, busy) {
  if (!st) return `<div class="card"><p class="small muted">Wird geprüft …</p></div>`;
  const an = st.erlaubnis === 'granted';
  const pill = an ? '<span class="pill acc">An</span>' : st.erlaubnis === 'denied' ? '<span class="pill warn">Blockiert</span>' : '<span class="pill">Aus</span>';
  let body = '';
  if (st.erlaubnis === 'unsupported') {
    body = `<p class="small muted" style="margin-top:6px">Dieser Browser kann keine Mitteilungen zeigen. Auf dem iPhone: STRIVON zum Home-Bildschirm hinzufügen (ab iOS 16.4) oder die STRIVON-App nutzen.</p>`;
  } else if (st.erlaubnis === 'denied') {
    body = `<p class="small muted" style="margin-top:6px">${native() ? 'Du hast Mitteilungen für STRIVON in iOS ausgeschaltet. Einschalten: Einstellungen › Mitteilungen › STRIVON › „Mitteilungen erlauben“.' : 'Der Browser blockiert Mitteilungen von STRIVON. Erlauben kannst du sie in den Website-Einstellungen (Schloss-Symbol neben der Adresse).'}</p>
      ${native() ? `<button class="btn small primary" data-act="ios" style="margin-top:10px">${icon('settings')}iPhone-Einstellungen öffnen</button>` : ''}`;
  } else if (!an) {
    body = `<p class="small muted" style="margin-top:6px">Kurz vor dem Training, abends fürs Essen, Nachrichten und Anfragen von Freunden. Was davon kommt, stellst du unten ein.</p>
      <button class="btn primary" data-act="on" style="margin-top:12px" ${busy ? 'disabled' : ''}>${icon('bell')}Mitteilungen aktivieren</button>`;
  } else {
    const zeilen = [];
    if (native()) zeilen.push(`${icon('check', 'width="14" height="14"')} Erinnerungen kommen auf dieses iPhone – auch ohne Internet.`);
    if (st.server) zeilen.push(`${icon('check', 'width="14" height="14"')} ${native() ? 'Nachrichten und Anfragen von Freunden kommen auf dieses iPhone.' : 'Mitteilungen kommen in diesem Browser an.'}`);
    else if (angemeldet() && st.bereit) zeilen.push(`<button class="btn small" data-act="on" ${busy ? 'disabled' : ''}>${icon('bell')}${native() ? 'Auch Nachrichten von Freunden bekommen' : 'In diesem Browser anmelden'}</button>`);
    else if (native()) zeilen.push(`${icon('info', 'width="14" height="14"')} Nachrichten und Anfragen von Freunden kommen aufs iPhone, sobald der STRIVON-Server dafür eingerichtet ist.`);
    body = `<div class="stack" style="gap:6px;margin-top:8px">${zeilen.map(z => `<p class="small">${z}</p>`).join('')}</div>
      <div class="row" style="margin-top:12px;gap:8px"><button class="btn small" data-act="test" ${busy ? 'disabled' : ''}>${icon('send')}Test-Mitteilung senden</button>${st.server ? '<button class="btn small ghost" data-act="off">Auf diesem Gerät abmelden</button>' : ''}</div>`;
  }
  return `<div class="card"><div class="row between"><h3>Auf diesem Gerät</h3>${pill}</div>${body}${st.fehler ? `<p class="note warn" style="margin-top:8px">${esc(st.fehler)}</p>` : ''}</div>`;
}

function kategorienHTML(p) {
  const zeit = (k, v) => `<input class="input mt-time" type="time" data-t="${k}" value="${esc(v)}" aria-label="Uhrzeit">`;
  const extra = {
    training: () => `<label class="row nowrap small mt-sub">Wann <select class="input" data-vorlauf style="width:auto">${VORLAUF.map(v => `<option value="${v}" ${p.trainingVorlauf === v ? 'selected' : ''}>${VORLAUF_TEXT[v]}</option>`).join('')}</select></label><p class="tiny muted mt-sub">Nur an Tagen mit Uhrzeit im Plan (Start › Heute anpassen › Trainingszeiten).</p>`,
    essen: () => `<label class="row nowrap small mt-sub">Um ${zeit('essenZeit', p.essenZeit)}</label>`,
    wasser: () => `<div class="row small mt-sub" style="gap:6px">Um ${p.wasserZeiten.map((t, i) => `<input class="input mt-time" type="time" data-w="${i}" value="${esc(t)}" aria-label="Uhrzeit ${i + 1}">`).join('')}</div>`,
    supps: () => '<p class="tiny muted mt-sub">Einstellen unter Essen › Nahrungsergänzung.</p>',
    wochenfazit: () => `<label class="row nowrap small mt-sub">Sonntags um ${zeit('fazitZeit', p.fazitZeit)}</label>`
  };
  return KATEGORIEN.map(([k, t, d]) => `<div class="mt-kat"><label class="switch"><span>${esc(t)}<br><span class="tiny">${esc(d)}</span></span><input type="checkbox" data-k="${k}" ${p[k] ? 'checked' : ''}></label>${p[k] && extra[k] ? extra[k]() : ''}</div>`).join('');
}

export function mitteilungenView(el) {
  let busy = false;
  const draw = () => {
    const p = mtEinstellungen(), st = stand;
    const coachMoeglich = !!st?.server;
    const coachAn = !!(st?.server?.aktiv && st.server.coach !== false);
    el.innerHTML = `${pageHead('Mitteilungen', '', '', { r: 'profile', label: 'Profil' })}
      ${statusHTML(st, busy)}
      <div class="card stack" style="margin-top:12px;gap:2px"><h3 style="margin-bottom:4px">Was soll kommen?</h3>${kategorienHTML(p)}</div>
      <div class="card stack" style="margin-top:12px;gap:2px"><h3 style="margin-bottom:4px">Tägliche Coach-Nachricht</h3>
        <label class="switch"><span>Einmal am Tag: was heute ansteht<br><span class="tiny">${coachMoeglich ? 'Kommt über den STRIVON-Server.' : 'Braucht Mitteilungen über den Server (oben).'}</span></span><input type="checkbox" data-coach ${coachAn ? 'checked' : ''} ${coachMoeglich ? '' : 'disabled'}></label>
        ${coachAn ? `<label class="row nowrap small mt-sub">Um <input class="input mt-time" type="time" data-coachzeit value="${esc(st.server.uhrzeit || '07:30')}" aria-label="Uhrzeit der Coach-Nachricht"></label>` : ''}</div>
      <div class="card stack" style="margin-top:12px;gap:2px"><h3 style="margin-bottom:4px">Datenschutz & Ruhe</h3>
        <label class="switch"><span>Nachrichtentext zeigen<br><span class="tiny">Aus: Mitteilungen nennen nur, von wem eine Nachricht ist – nicht, was drinsteht.</span></span><input type="checkbox" data-vorschau ${p.vorschau ? 'checked' : ''}></label>
        <label class="switch"><span>Ruhezeit<br><span class="tiny">Keine Erinnerungen. Nachrichten von Freunden kommen ohne Ton.</span></span><input type="checkbox" data-ruhe ${p.ruhe.an ? 'checked' : ''}></label>
        ${p.ruhe.an ? `<div class="row small mt-sub" style="gap:6px">Von <input class="input mt-time" type="time" data-rv value="${esc(p.ruhe.von)}" aria-label="Ruhezeit von"> bis <input class="input mt-time" type="time" data-rb value="${esc(p.ruhe.bis)}" aria-label="Ruhezeit bis"></div>` : ''}</div>
      <p class="tiny muted" style="margin-top:12px">Ganz aus: ${native() ? 'iPhone-Einstellungen › Mitteilungen › STRIVON' : 'Website-Einstellungen des Browsers'}. Mitteilungen enthalten nie Gesundheitswerte.</p>`;
  };
  const refresh = async () => { await mtStand({ neu: true }); draw(); };
  const aktiv = async fn => { if (busy) return; busy = true; draw(); try { await fn(); } catch (e) { toast(fehlerText(e), { type: 'err', ms: 6500 }); } busy = false; await refresh(); };
  const offClick = delegate(el, {
    on: () => aktiv(async () => { await mtAktivieren(); toast('Mitteilungen sind an.', { type: 'ok' }); }),
    off: () => aktiv(async () => { await (await server()).pushKuendigen(); toast('Dieses Gerät bekommt keine Mitteilungen mehr vom Server.', { type: 'ok' }); }),
    ios: async () => { try { const N = await import('../native.js'); await N.mitteilungsEinstellungen(); } catch { toast('Bitte öffne Einstellungen › Mitteilungen › STRIVON.', { ms: 6000 }); } },
    test: () => aktiv(async () => {
      if (stand?.server) { await (await server()).pushTest(); toast('Test-Mitteilung ist unterwegs.', { type: 'ok' }); return; }
      if (native()) {
        const N = await import('../native.js');
        const r = await N.mitteilungTesten('STRIVON', 'So sehen Mitteilungen von STRIVON aus.');
        if (!r?.ok) throw { code: 'push_denied' };
        toast('Test-Mitteilung kommt in 3 Sekunden.', { type: 'ok' }); return;
      }
      throw { code: 'push_unavailable' };
    })
  });
  const onChange = async e => {
    const t = e.target;
    if (t.dataset.k) { setzen({ [t.dataset.k]: t.checked }); draw(); return; }
    if (t.matches('[data-vorlauf]')) { setzen({ trainingVorlauf: Number(t.value) }); return; }
    if (t.dataset.t && t.value) { setzen({ [t.dataset.t]: t.value }); return; }
    if (t.dataset.w != null && t.value) { const w = [...mtEinstellungen().wasserZeiten]; w[Number(t.dataset.w)] = t.value; setzen({ wasserZeiten: w }); draw(); return; }
    if (t.matches('[data-vorschau]')) { setzen({ vorschau: t.checked }); return; }
    if (t.matches('[data-ruhe]')) { setzen({ ruhe: { ...mtEinstellungen().ruhe, an: t.checked } }); draw(); return; }
    if (t.matches('[data-rv]') && t.value) { setzen({ ruhe: { ...mtEinstellungen().ruhe, von: t.value } }); return; }
    if (t.matches('[data-rb]') && t.value) { setzen({ ruhe: { ...mtEinstellungen().ruhe, bis: t.value } }); return; }
    if (t.matches('[data-coach]') || (t.matches('[data-coachzeit]') && t.value)) {
      const an = t.matches('[data-coach]') ? t.checked : true;
      const uhrzeit = el.querySelector('[data-coachzeit]')?.value || stand?.server?.uhrzeit || '07:30';
      await aktiv(async () => { await (await server()).pushAbonnieren({ uhrzeit, coach: an }); toast(an ? `Coach-Nachricht täglich um ${uhrzeit}.` : 'Coach-Nachricht aus.', { type: 'ok' }); });
    }
  };
  el.addEventListener('change', onChange);
  draw();
  refresh();
  return () => { offClick(); el.removeEventListener('change', onChange); };
}
