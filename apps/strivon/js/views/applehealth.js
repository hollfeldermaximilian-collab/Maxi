// „Mit Apple Health verbinden“ (#applehealth) – nur in der iOS-App.
//
// STRIVON liest HealthKit direkt (Plugin StrivonNative) – einmal erlauben, danach automatisch beim Öffnen.
// Auf der Webseite gibt es diesen Bereich nicht (eine Web-App darf Apple Health nicht lesen).
import { icon, esc, toast, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { cap, standalone, native } from '../platform.js';
import { healthPayload, healthKeys, syncDue, mergeQuellen, MAX_TAGE } from '../core/nativehealth.js';
import { consent, setConsent } from '../app.js';
import { pageHead, delegate } from './common.js';

const server = () => import('../server.js');
const META = 'applehealth';

// App-Feld → Anzeige
const TYPES = [
  { k: 'steps', name: 'Schritte' }, { k: 'active_kcal', name: 'Aktive Energie' }, { k: 'distance_km', name: 'Geh- und Laufdistanz' },
  { k: 'sleep_min', name: 'Schlaf' }, { k: 'rhr', name: 'Ruhepuls' }, { k: 'hrv', name: 'Herzfrequenzvariabilität (HRV)' },
  { k: 'weight', name: 'Gewicht' }, { k: 'body_fat_pct', name: 'Körperfettanteil' }, { k: 'vo2max', name: 'VO₂max (Cardiofitness)' }
];
const NAME = Object.fromEntries([...TYPES.map(t => [t.k, t.name]), ['muscle_kg', 'Muskelmasse']]);

const fmtWhen = iso => {
  if (!iso) return '–';
  const d = new Date(iso); if (Number.isNaN(+d)) return '–';
  const t = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(d).setHours(0, 0, 0, 0) - day) / 864e5);
  return diff === 0 ? `heute ${t}` : diff === -1 ? `gestern ${t}` : `${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })} ${t}`;
};
const errText = e => ({ network: 'Server nicht erreichbar – bitte Internetverbindung prüfen.', unavailable: 'Der Health-Import ist auf diesem Server nicht eingeschaltet.', rate_limited: 'Zu viele Versuche – bitte kurz warten.' }[e?.code] || e?.message || 'Unbekannter Fehler.');

// ------------------------------------------------------------------ iOS-App: direkt über HealthKit
// In der App liest STRIVON Apple Health selbst (Plugin StrivonNative) – kein Kurzbefehl, kein Schlüssel. Stand je Gerät
// in localStorage (die Freigabe in iOS gilt auch nur für dieses iPhone).
const NAT_LS = 'strivon.health.nativ';
export const natState = () => { try { const v = JSON.parse(localStorage.getItem(NAT_LS) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const setNat = patch => { try { localStorage.setItem(NAT_LS, JSON.stringify({ ...natState(), ...patch })); } catch { } };
const nat = () => import('../native.js');
let syncing = null;
/** iOS-App mit Server, Health-Import und Anmeldung – nur dann lässt sich Apple Health verbinden. */
export const nativeUsable = () => native() && standalone() && !!cap.server?.verfuegbar && !!cap.server?.health_import && !!cap.uid;
/** Ist Apple Health in dieser App verbunden (Freigabe angefragt und Einwilligung erteilt)? */
export const healthOn = () => !!natState().an && consent('applehealth');
/** Einwilligungstext – überall gleich, wo Apple Health verbunden wird. */
export const HEALTH_CONSENT = 'Ich stimme zu, dass STRIVON die von mir in iOS freigegebenen Gesundheits- und Trainingsdaten aus Apple Health in meinem Konto auf dem STRIVON-Server speichert, damit ich sie auf all meinen Geräten sehe. Die Daten werden verschlüsselt gespeichert und an niemanden weitergegeben. Ich kann die Verbindung jederzeit trennen.';
/** Quellen (Apps und Geräte, die nach Apple Health schreiben) aus einer healthLesen-Antwort merken. */
export function merkeQuellen(res) { if (Array.isArray(res?.quellen)) setNat({ quellen: mergeQuellen(natState().quellen, res.quellen) }); }

/** Apple Health einschalten: iOS-Freigabe anfragen, Einwilligung speichern, Hintergrund-Abgleich an. Wirft {code}. */
export async function healthEinschalten() {
  const N = await nat();
  await N.healthErlauben();
  setConsent('health', true); setConsent('applehealth', true);
  store.setMeta(META, { ...(store.meta(META, {}) || {}), zustimmung_am: new Date().toISOString(), verbunden_am: new Date().toISOString(), datentypen: [...TYPES.map(t => t.k), 'trainings'], getrennt_am: null, weg: 'ios-app' });
  setNat({ an: true, verbunden_am: new Date().toISOString(), fehler: null });
  N.healthHintergrund(true).catch(() => { });
}
/** Verständliche Meldung, wenn healthEinschalten scheitert (null bei Abbruch). */
export const healthFehlerText = e => e?.code === 'abgebrochen' ? null : e?.code === 'unavailable' ? 'Apple Health ist auf diesem Gerät nicht verfügbar.' : (e?.message || 'Die Freigabe hat nicht geklappt.');

/** Apple Health lesen und an POST /konto/health schicken. force: ohne 30-Minuten-Sperre. */
export function nativeHealthSync({ force = false, minMs } = {}) {
  if (!nativeUsable()) return Promise.resolve({ skipped: 'aus' });
  const n = natState();
  if (!n.an || !consent('applehealth')) return Promise.resolve({ skipped: 'aus' });
  if (!force && !syncDue(n.letzte_versuch, Date.now(), minMs)) return Promise.resolve({ skipped: 'kuerzlich' });
  if (syncing) return syncing;
  const last = Date.parse(n.letzte || '');
  const tage = Number.isFinite(last) ? Math.max(2, Math.min(MAX_TAGE, Math.ceil((Date.now() - last) / 864e5) + 1)) : MAX_TAGE;
  setNat({ letzte_versuch: new Date().toISOString() });
  syncing = (async () => {
    const N = await nat();
    const res = await N.healthLesen(tage);
    merkeQuellen(res);
    const payload = healthPayload(res, { maxTage: tage });
    if (!payload) { setNat({ letzte: new Date().toISOString(), werte: [], trainings: 0, leer: true, fehler: null }); return { ok: true, leer: true }; }
    const r = await (await server()).healthSenden(payload);
    setNat({ letzte: new Date().toISOString(), werte: healthKeys(payload), tage: payload.tage.length, trainings: payload.trainings.length, leer: false, fehler: null });
    // Einschlafzeit und Schlafphasen speichert der Server nicht: nach dem Abgleich im Tages-Dokument ergänzen (views/schlaf.js)
    store.pull?.().catch(() => { }).then(() => import('./schlaf.js')).then(m => m.schlafMerken(res)).catch(() => { });
    return { ok: true, r, payload };
  })().catch(e => { setNat({ fehler: { am: new Date().toISOString(), meldung: errText(e), code: e?.code || null } }); throw e; })
    .finally(() => { syncing = null; document.dispatchEvent(new CustomEvent('strivon:health-sync')); });
  return syncing;
}
/** Beim App-Start: bei Start/Rückkehr (höchstens alle 30 min) und wenn iOS neue Health-Daten meldet. */
export function initNativeHealth() {
  if (!native()) return;
  const auto = minMs => nativeHealthSync({ minMs }).catch(() => { });
  let started = false;
  const start = () => {
    if (!nativeUsable() || !natState().an) return;
    auto();
    if (started) return;
    started = true;
    nat().then(N => N.healthHintergrund(true)).catch(() => { });
    // solange die App offen ist, regelmäßig nachsehen (neue Trainings z. B. von Garmin Connect); fällig höchstens alle 30 min
    setInterval(() => { if (document.visibilityState === 'visible' && nativeUsable() && natState().an) auto(); }, 15 * 60e3);
  };
  document.addEventListener('athvx:cap', start);
  document.addEventListener('strivon:resume', () => auto());
  document.addEventListener('strivon:health-geaendert', () => auto(5 * 60e3));
  start();
}

function nativeHealthView(el) {
  let busy = false, avail = null, alive = true;
  const S = cap.server;
  const head = pageHead('Apple Health', 'Werte direkt aus Apple Health', '', { r: 'health', label: 'Gesundheit' });
  if (!nativeUsable()) {
    const why = !S?.verfuegbar ? 'Der STRIVON-Server ist gerade nicht erreichbar.' : !S.health_import ? 'Der Health-Import ist auf dem Server gerade ausgeschaltet.' : 'Bitte zuerst anmelden – die Werte landen in deinem Konto.';
    el.innerHTML = `${head}<div class="card ah-card"><div class="ah-hero">${heartIcon()}<div><h2>Gerade nicht möglich</h2><p class="muted small" style="margin-top:6px">${esc(why)}</p></div></div>
      ${S?.verfuegbar && !cap.uid ? '<div class="row" style="margin-top:14px"><a class="btn primary" href="#anmelden">Anmelden</a></div>' : ''}</div>`;
    return;
  }
  const on = healthOn;
  const valueChips = have => `<div class="ah-values">${TYPES.map(t => t.k).map(k => `<span class="ah-val ${have.includes(k) ? 'on' : ''}">${have.includes(k) ? icon('check') : icon('x')}${esc(NAME[k] || k)}</span>`).join('')}</div>`;
  function draw() {
    if (!alive) return;
    const n = natState();
    let body;
    if (avail === false) body = `<div class="card ah-card"><div class="ah-hero">${heartIcon()}<div><h2>Apple Health ist auf diesem Gerät nicht verfügbar</h2><p class="muted small" style="margin-top:6px">iOS meldet, dass Apple Health hier nicht genutzt werden kann (z. B. auf manchen iPads). Werte kannst du unter Gesundheit selbst eintragen.</p></div></div>
      <div class="row" style="margin-top:14px"><a class="btn" href="#health">${icon('heart')}Zu Gesundheit</a></div></div>`;
    else if (!on()) body = `<div class="card ah-card"><div class="ah-hero">${heartIcon()}<div><h2>Mit Apple Health verbinden</h2><p class="muted small" style="margin-top:6px">STRIVON liest die Werte, die du in iOS freigibst, und speichert sie in deinem Konto. Danach geht das beim Öffnen der App automatisch.</p></div></div>
      <p class="label" style="margin-top:14px">Diese Werte kann STRIVON lesen</p>
      <div class="ah-values">${TYPES.map(t => `<span class="ah-val on">${icon('heart')}${esc(t.name)}</span>`).join('')}<span class="ah-val on">${icon('run')}Trainings (auch Apple Watch)</span></div>
      <p class="small muted" style="margin-top:10px">iOS fragt dich gleich selbst, welche Werte du freigibst – je Wert ein Schalter. STRIVON liest nur, schreibt nichts in Apple Health und nutzt die Daten nicht für Werbung.</p>
      <label class="ah-consent"><input type="checkbox" id="ah-ok"><span>${esc(HEALTH_CONSENT)}</span></label>
      <div class="row" style="margin-top:14px"><button class="btn primary" data-act="natconnect" ${busy ? 'disabled' : ''}>${icon('heart')}${busy ? 'Verbinde …' : 'Mit Apple Health verbinden'}</button><a class="btn ghost" href="#health">Abbrechen</a></div></div>`;
    else {
      const ok = !!n.letzte, stale = ok && Date.now() - Date.parse(n.letzte) > 36 * 3600e3;
      body = `<div class="card ah-card"><div class="ah-hero">${heartIcon()}<div><h2>${ok ? `Mit Apple Health verbunden ${icon('check', 'class="ah-ok"')}` : 'Apple Health'}</h2>
        <p class="small muted" style="margin-top:4px">Letzter Abgleich: <b>${esc(fmtWhen(n.letzte))}</b>${n.tage ? ` · ${n.tage} Tag${n.tage === 1 ? '' : 'e'}` : ''}${n.trainings ? ` · ${n.trainings} Training${n.trainings === 1 ? '' : 's'}` : ''}</p></div></div>
        ${n.fehler ? `<div class="note err" style="margin-top:12px">Letzter Versuch ${esc(fmtWhen(n.fehler.am))}: ${esc(n.fehler.meldung || '')}</div>` : ''}
        ${n.leer ? `<div class="note warn" style="margin-top:12px">Beim letzten Abgleich kamen keine Werte. Prüfe in der Health-App unter Teilen › Apps › STRIVON, welche Werte freigegeben sind.</div>` : stale ? '<div class="note warn" style="margin-top:12px">Seit über 36 Stunden kein Abgleich. Öffne STRIVON ab und zu – dann holt die App die neuen Werte.</div>' : ''}
        <p class="label" style="margin-top:14px">Zuletzt übernommen</p>${valueChips(n.werte || [])}
        <div class="row" style="margin-top:14px"><button class="btn primary" data-act="natsync" ${busy ? 'disabled' : ''}>${icon('refresh')}${busy ? 'Gleiche ab …' : 'Jetzt abgleichen'}</button><a class="btn" href="#health">${icon('heart')}Werte ansehen</a></div>
        <p class="small muted" style="margin-top:10px">Automatisch beim Öffnen der App (höchstens alle 30 Minuten) und wenn iOS neue Werte meldet. Welche Werte STRIVON lesen darf, änderst du in der Health-App unter Teilen › Apps › STRIVON.</p>
        <div class="ah-foot"><button class="btn ghost small ah-danger" data-act="natoff">${icon('x')}Verbindung trennen</button><span class="small muted">Einwilligung widerrufen, kein Abgleich mehr. Bisher übernommene Werte bleiben, bis du sie löschst.</span></div></div>`;
    }
    el.innerHTML = `${head}${body}<p class="small muted ah-note">${icon('shield')}Gesundheitsdaten verlassen dein iPhone nur verschlüsselt in dein STRIVON-Konto. STRIVON stellt keine Diagnosen.</p>`;
  }
  async function sync(first) {
    busy = true; draw();
    try {
      const r = await nativeHealthSync({ force: true });
      if (r?.leer) toast(first ? 'Verbunden – aber iOS hat keine Werte freigegeben oder es gibt noch keine. Prüfe die Freigaben in der Health-App.' : 'Keine neuen Werte in Apple Health gefunden.', { ms: 6500 });
      else if (r?.ok) toast(first ? 'Apple Health ist verbunden.' : 'Abgleich fertig.', { type: 'ok' });
    } catch (e) { if (e?.code !== 'abgebrochen') toast(errText(e), { type: 'err', ms: 6500 }); }
    busy = false; draw();
  }
  const off = delegate(el, {
    natconnect: async () => {
      if (busy) return;
      if (!el.querySelector('#ah-ok')?.checked) { toast('Bitte zuerst zustimmen (Häkchen setzen).', { type: 'err' }); el.querySelector('#ah-ok')?.focus(); return; }
      busy = true; draw();
      try { await healthEinschalten(); } catch (e) {
        busy = false; draw();
        const t = healthFehlerText(e); if (t) toast(t, { type: 'err', ms: 6500 });
        return;
      }
      await sync(true);
    },
    natsync: () => { if (!busy) sync(false); },
    natoff: async () => {
      if (!await confirmDialog('Verbindung zu Apple Health trennen? STRIVON liest dann nichts mehr; deine Einwilligung wird widerrufen. Bisher übernommene Werte bleiben gespeichert. Den Zugriff selbst entziehst du in der Health-App unter Teilen › Apps › STRIVON.', { ok: 'Trennen', danger: true })) return;
      setConsent('applehealth', false);
      store.setMeta(META, { ...(store.meta(META, {}) || {}), getrennt_am: new Date().toISOString() });
      setNat({ an: false });
      nat().then(N => N.healthHintergrund(false)).catch(() => { });
      toast('Verbindung getrennt.', { type: 'ok' });
      draw();
    }
  });
  const re = () => draw();
  document.addEventListener('strivon:health-sync', re);
  draw();
  nat().then(N => N.healthVerfuegbar()).then(v => { avail = v !== false; draw(); }).catch(() => { });
  return () => { alive = false; off(); document.removeEventListener('strivon:health-sync', re); };
}

export function appleHealthView(el) {
  if (native()) return nativeHealthView(el);
  // Webseite: Eine Web-App darf Apple Health nicht lesen – dort gibt es diesen Bereich nicht.
  location.replace(`${location.pathname}${location.search}#today`);
}

function heartIcon() {
  return `<span class="ah-badge" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26"><path fill="currentColor" d="M12 20.5s-8-4.9-8-10.9A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8 2.6c0 6-8 10.9-8 10.9z"/></svg></span>`;
}

