// STRIVON Premium (#premium): Training bleibt kostenlos; Ernährung (Essen, Rezepte, Essensplan) und Freunde/Community
// gehören zu Premium. Beta: Kaufen ist noch nicht möglich – der Kaufweg ist vollständig, endet aber immer mit einem
// ehrlichen Hinweis (nichts abgebucht). Zugang gibt es nur mit Codes vom Betreiber (Profil › Code aktivieren).
// Ohne Premium zeigt main.js für gesperrte Bereiche paywall() statt der Ansicht.
// iOS-App (native()): ausschließlich In-App-Kauf über Apple (StoreKit 2) – Preise nur aus dem App Store, kein Code-Feld,
// keine Hinweise auf andere Kaufwege. Die Web-Version bleibt unverändert.

import { icon, esc, toast, openSheet } from '../ui.js';
import { cap, standalone, premium, premiumTest, native } from '../platform.js';
import { iapIds, iapPlans, perMonth } from '../core/iap.js';
import { store } from '../store.js';
import { pageHead, delegate } from './common.js';

const server = () => import('../server.js');

export const PREISE = { monat: 9.99, jahr: 84, lifetime: 199.99 };
const PLANS = [
  { k: 'monat', t: 'Monat', sub: 'monatlich kündbar', unit: '/ Monat' },
  { k: 'jahr', t: 'Jahr', sub: 'entspricht 7,00 € im Monat', unit: '/ Jahr', tag: 'rund 30 % günstiger' },
  { k: 'lifetime', t: 'Lifetime', sub: 'einmal zahlen, für immer', unit: 'einmalig' }
];
const PAY = [
  { k: 'karte', t: 'Karte', d: 'Visa, Mastercard, American Express' },
  { k: 'applepay', t: 'Apple Pay', d: 'mit Face ID oder Touch ID' },
  { k: 'paypal', t: 'PayPal', d: 'mit deinem PayPal-Konto' }
];
const FREE = ['Krafttraining, Cardio und Workouts erfassen', 'Eigene Übungen, Verlauf und Statistiken', 'GPS-Aufzeichnung',
  'Apple Health und verbundene Apps', 'Coach'];
const PLUS = ['Essen erfassen: Foto, Barcode, Suche', 'Rezepte und Essensplan', 'Mahlzeit-Analyse mit Nährwerten',
  'Freunde und Community'];
const BETA = 'Kaufen ist in der Beta noch nicht verfügbar – es wurde nichts abgebucht. Du kannst Premium mit einem Code freischalten.';
const ERR = {
  code_ungueltig: 'Dieser Code ist ungültig. Bitte prüfe die Schreibweise.',
  code_verbraucht: 'Dieser Code wurde bereits eingelöst. Jeder Code funktioniert nur einmal.',
  code_abgelaufen: 'Dieser Code ist abgelaufen.',
  schon_lifetime: 'Du hast bereits Premium Lifetime – der Code bleibt unverbraucht.',
  zu_viele: 'Zu viele Versuche. Bitte in einer Stunde erneut versuchen.',
  session_expired: 'Bitte melde dich erneut an.',
  network: 'Keine Verbindung zum Server – bitte später erneut versuchen.',
  unavailable: 'Konten sind auf diesem Server nicht eingerichtet – Codes gehen nur mit Konto.'
};

export const euro = v => `${Number(v).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const datum = iso => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const abo = () => cap.server?.abo || null;
const preise = () => ({ ...PREISE, ...(cap.server?.bezahlung?.preise || {}) });

/** Kurzer Stand für Profil und Premium-Seite. */
export function premiumStatus() {
  if (premiumTest()) return { premium: true, title: 'Testversion', text: 'In Claude gibt es keinen STRIVON-Server: Alle Funktionen sind zum Ausprobieren offen. Codes und Käufe gibt es nur in der Web-App mit Konto.' };
  const a = abo();
  if (!a?.premium) return { premium: false, title: 'Free', text: 'Training ist kostenlos. Premium schaltet Ernährung und Freunde/Community frei.' };
  if (a.lifetime || (!a.bis && /lifetime/.test(a.plan || ''))) return { premium: true, title: 'Premium Lifetime', text: 'Alle Premium-Funktionen, dauerhaft.' };
  const bis = a.bis ? datum(a.bis) : '';
  return {
    premium: true, title: `Premium bis ${bis}`,
    text: a.abo_laeuft ? 'Abo verlängert sich automatisch – kündbar unter „Abo verwalten“.' : a.kuendigt_zum ? `Gekündigt – endet am ${datum(a.kuendigt_zum)}.` : 'Verlängert sich nicht automatisch.'
  };
}

function changed(r) {
  if (cap.server && r?.abo) cap.server.abo = r.abo;
  if (premium()) store.releaseHold?.();
  document.dispatchEvent(new CustomEvent('strivon:premium'));
  syncAbo().then(() => document.dispatchEvent(new CustomEvent('strivon:premium'))).catch(() => { });
}

/** Premium-Stand neu vom Server holen (ohne die Synchronisierung neu zu verbinden). */
export async function syncAbo() {
  if (!standalone() || !cap.server?.verfuegbar) return null;
  const s = await (await server()).status();
  if (cap.server && !s.fehler) Object.assign(cap.server, { abo: s.abo ?? null, bezahlung: s.bezahlung ?? cap.server.bezahlung });
  return cap.server?.abo || null;
}

// ------------------------------------------------------------------ iOS-App: In-App-Kauf
const nat = () => import('../native.js');
const IAP_OFFEN = 'strivon.iap.offen';
const IAP_ERR = {
  apple_aus: 'Käufe über Apple werden gerade nicht angenommen. Es wurde nichts freigeschaltet – bitte später erneut versuchen.',
  zu_viele: 'Zu viele Versuche. Bitte später erneut versuchen.',
  session_expired: 'Bitte melde dich erneut an.',
  network: 'Keine Verbindung zum Server.',
  unavailable: 'Käufe sind auf diesem Gerät nicht verfügbar.'
};
const appleInfo = () => cap.server?.abo?.apple || cap.server?.abo_apple || null;
const offeneKaeufe = () => { try { const a = JSON.parse(localStorage.getItem(IAP_OFFEN) || '[]'); return Array.isArray(a) ? a.filter(x => typeof x === 'string') : []; } catch { return []; } };
const setOffen = a => { try { a.length ? localStorage.setItem(IAP_OFFEN, JSON.stringify([...new Set(a)].slice(-20))) : localStorage.removeItem(IAP_OFFEN); } catch { } };
function merkeApple(r) {
  const ap = r?.apple || r?.abo?.apple;
  if (cap.server && ap) cap.server.abo_apple = ap;
}
/** Signierte Apple-Transaktionen an den Server; was nicht ankommt, bleibt gemerkt und wird später nachgereicht. */
async function belegeSenden(liste) {
  const S = await server(); let last = null, err = null;
  const rest = [];
  for (const jws of liste) {
    try { last = await S.aboApple(jws); }
    catch (e) { err = e; if (!['eingabe', 'ungueltig', 'jws', 'bad_request'].includes(e?.code) && e?.status !== 400) rest.push(jws); }
  }
  setOffen([...offeneKaeufe().filter(x => !liste.includes(x)), ...rest]);
  if (last) changed(last);
  return { last, err, offen: rest.length };
}
/** Beim Start der App: Kaufmeldungen von Apple (Verlängerung, Familienfreigabe, ausstehende Käufe) annehmen. */
export function initNativePremium() {
  if (!native()) return;
  const flush = () => { const o = offeneKaeufe(); if (o.length && cap.uid) belegeSenden(o).catch(() => { }); };
  document.addEventListener('strivon:iap', e => {
    const jws = e.detail?.jws; if (typeof jws !== 'string' || !jws) return;
    setOffen([...offeneKaeufe(), jws]);
    if (cap.uid) belegeSenden([jws]).then(r => { if (r.last && premium()) toast('Premium ist freigeschaltet.', { type: 'ok' }); }).catch(() => { });
  });
  document.addEventListener('athvx:cap', flush);
  document.addEventListener('strivon:resume', flush);
  flush();
}
async function nativeKaufen(plan, root) {
  const N = await nat();
  const ap = appleInfo();
  const r = await N.iapKaufen(plan.id, ap?.app_account_token || undefined);
  if (r?.status === 'abgebrochen') return;
  if (r?.status === 'ausstehend') { toast('Der Kauf wartet noch auf eine Bestätigung (z. B. „Kaufen anfragen“). Premium wird freigeschaltet, sobald Apple ihn bestätigt.', { ms: 7000 }); return; }
  if (r?.status !== 'ok' || typeof r.jws !== 'string') throw Object.assign(new Error('Apple hat keinen Kaufbeleg geliefert. Es wurde nichts freigeschaltet.'), { code: 'kein_beleg' });
  setOffen([...offeneKaeufe(), r.jws]);
  const res = await belegeSenden([r.jws]);
  if (res.last && premium()) { toast(plan.k === 'lifetime' ? 'Premium Lifetime ist freigeschaltet. Danke!' : 'Premium ist freigeschaltet. Danke!', { type: 'ok', ms: 5000 }); return; }
  if (res.offen) { toast('Kauf bei Apple abgeschlossen. Die Freischaltung wird nachgeholt, sobald der Server erreichbar ist.', { ms: 7000 }); return; }
  throw res.err || new Error('Die Freischaltung hat nicht geklappt. Tippe auf „Käufe wiederherstellen“.');
}
async function nativeWiederherstellen() {
  const N = await nat();
  const r = await N.iapWiederherstellen();
  const liste = (Array.isArray(r?.jws) ? r.jws : []).filter(x => typeof x === 'string' && x);
  if (!liste.length) { toast('Für dieses Apple-Konto wurden keine Käufe gefunden.', { ms: 5000 }); return; }
  const res = await belegeSenden(liste);
  if (premium()) toast('Käufe wiederhergestellt – Premium ist aktiv.', { type: 'ok' });
  else if (res.offen) toast('Die Käufe werden nachgereicht, sobald der Server erreichbar ist.', { ms: 6000 });
  else toast(res.err ? (IAP_ERR[res.err.code] || res.err.message || 'Wiederherstellen hat nicht geklappt.') : 'Keine aktiven Käufe gefunden (abgelaufen oder erstattet).', { ms: 6000 });
}
const AGB_APPLE = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';
function nativePremiumView(el) {
  let produkte = null, fehler = '', busy = '';
  async function ladeProdukte() {
    fehler = ''; produkte = null; draw();
    try { const r = await (await nat()).iapProdukte(iapIds(cap.server?.abo || { apple: appleInfo() })); produkte = iapPlans(r?.produkte); if (!produkte.length) fehler = 'Der App Store hat keine Angebote geliefert. Bitte später erneut versuchen.'; }
    catch (e) { produkte = []; fehler = e?.code === 'unavailable' ? 'Käufe sind auf diesem Gerät nicht verfügbar (z. B. durch Bildschirmzeit eingeschränkt).' : 'Die Preise konnten nicht aus dem App Store geladen werden. Bitte prüfe die Verbindung.'; }
    draw();
  }
  function draw() {
    const st = premiumStatus(), ap = appleInfo();
    const login = !cap.uid, aus = ap && ap.aktiv === false;
    const sub = x => x.k === 'monat' ? 'Abo · verlängert sich monatlich' : x.k === 'jahr' ? `Abo · verlängert sich jährlich${perMonth(x) ? ` · entspricht ${perMonth(x)} im Monat` : ''}` : 'Einmalkauf · kein Abo';
    const unit = x => x.k === 'monat' ? '/ Monat' : x.k === 'jahr' ? '/ Jahr' : 'einmalig';
    const t = x => x.k === 'monat' ? 'Monat' : x.k === 'jahr' ? 'Jahr' : 'Lifetime';
    el.innerHTML = `${pageHead('STRIVON Premium', 'Training kostenlos – Premium für Ernährung und Community', '', { r: 'profile', label: 'Profil' })}
      <section class="card pm-hero ${st.premium ? 'is-on' : ''}"><div class="pm-badge">${icon(st.premium ? 'check' : 'spark')}</div>
        <div class="grow"><span class="small muted">Dein Stand</span><h2>${esc(st.title)}</h2><p class="small muted">${esc(st.text)}</p></div></section>
      <section class="pm-compare">
        <div class="card"><h3>Kostenlos</h3>${list(FREE, 'check')}</div>
        <div class="card pm-plus"><h3>${icon('spark')}Premium</h3><p class="small muted">Alles aus Kostenlos, dazu:</p>${list(PLUS, 'check')}</div>
      </section>
      ${login ? `<p class="pm-note">${icon('info')}<span>Bitte melde dich zuerst an – Premium gilt für dein STRIVON-Konto auf all deinen Geräten. <a href="#anmelden">Anmelden</a></span></p>` : ''}
      ${aus ? `<p class="pm-note">${icon('info')}<span>Käufe über Apple werden gerade nicht angenommen. Bitte später erneut versuchen.</span></p>` : ''}
      ${produkte == null ? `<p class="pm-note pm-iap-load" role="status">${icon('info')}<span>Preise werden aus dem App Store geladen …</span></p>`
        : fehler ? `<p class="pm-note" role="alert">${icon('info')}<span>${esc(fehler)}</span></p><button class="btn small" data-act="reload">Erneut laden</button>`
        : `<section class="pm-plans pm-iap" aria-label="Angebote im App Store">${produkte.map(x => `
        <button class="pm-plan" data-act="iapbuy" data-id="${esc(x.id)}" ${login || aus || busy ? 'disabled' : ''}>${x.k === 'jahr' ? '<span class="pill acc">am günstigsten im Abo</span>' : ''}<b>${esc(x.titel || t(x))}</b>
          <span class="pm-price tnum">${esc(x.preis)}</span><span class="small muted">${unit(x)} · ${esc(sub(x))}</span><span class="btn small primary">${busy === x.id ? 'Bitte warten …' : 'Kaufen'}</span></button>`).join('')}</section>`}
      <div class="list pm-actions">
        <button class="li" data-act="restore" ${login || busy ? 'disabled' : ''}>${icon('refresh')}<span class="grow"><b>Käufe wiederherstellen</b><span class="small muted" style="display:block">Schon gekauft? Hier mit deinem Apple-Konto übernehmen</span></span>${icon('right')}</button>
        <button class="li" data-act="iapmanage">${icon('settings')}<span class="grow"><b>Abo verwalten</b><span class="small muted" style="display:block">Kündigen oder wechseln – in deinen Apple-Konto-Einstellungen</span></span>${icon('right')}</button>
      </div>
      <section class="card pm-terms" style="margin-top:12px"><h3>Abo-Bedingungen</h3>
        <p class="small muted">Bezahlt wird beim Bestätigen des Kaufs über dein Apple-Konto. „Monat“ und „Jahr“ sind Abos, die sich automatisch um denselben Zeitraum zum angezeigten Preis verlängern, wenn du sie nicht spätestens 24 Stunden vor Ende des Zeitraums kündigst; die Verlängerung wird innerhalb von 24 Stunden vor Ende berechnet. Kündigen und verwalten kannst du jederzeit unter „Abo verwalten“ oder in den Einstellungen deines Apple-Kontos. „Lifetime“ ist ein einmaliger Kauf ohne Verlängerung. Preise inkl. MwSt., wie im App Store angezeigt.</p>
        <p class="small" style="margin-top:8px"><a href="#help-legal">Datenschutz</a> · <a href="${AGB_APPLE}" target="_blank" rel="noopener">Nutzungsbedingungen (EULA)</a></p></section>
      <p class="small muted pm-vat">Niemand muss kaufen – dein Training bleibt kostenlos.</p>`;
  }
  const run = async (key, fn) => {
    if (busy) return; busy = key; draw();
    try { await fn(); }
    catch (e) { if (e?.code !== 'abgebrochen') toast(IAP_ERR[e?.code] || e?.message || 'Das hat nicht geklappt. Es wurde nichts abgebucht.', { type: 'err', ms: 6500 }); }
    finally { busy = ''; draw(); }
  };
  draw();
  const off = delegate(el, {
    iapbuy: b => { const x = (produkte || []).find(p => p.id === b.dataset.id); if (x) run(x.id, () => nativeKaufen(x)); },
    restore: () => run('restore', nativeWiederherstellen),
    iapmanage: () => nat().then(N => N.iapVerwalten()).catch(e => toast(e?.message || 'Die Abo-Verwaltung lässt sich gerade nicht öffnen.', { type: 'err' })),
    reload: () => ladeProdukte()
  });
  const re = () => draw();
  document.addEventListener('strivon:premium', re);
  ladeProdukte();
  if (cap.server?.verfuegbar && cap.uid) server().then(S => S.abo()).then(r => { if (cap.server) { if (r.abo) cap.server.abo = r.abo; merkeApple(r); } draw(); }).catch(() => { });
  return () => { off(); document.removeEventListener('strivon:premium', re); };
}

/** Code aktivieren (Profil, Premium-Seite, Sperrseite). Erfolg: „Premium bis …“ bzw. „Premium Lifetime“. */
export function redeemSheet({ onDone } = {}) {
  if (native()) { location.hash = '#premium'; return null; }
  const offline = premiumTest() || !cap.server?.verfuegbar || !cap.uid;
  const sh = openSheet(`<div class="pm-redeem">
    <p class="small muted">Codes gibt es nur vom STRIVON-Team. Jeder Code funktioniert genau einmal und schaltet Premium für einen Monat oder für immer frei.</p>
    ${offline ? `<p class="pm-note" role="status">${icon('info')}<span>${premiumTest() ? 'In dieser Testversion (ohne Server) lassen sich keine Codes einlösen – hier ist schon alles offen.' : !cap.server?.verfuegbar ? 'Konten sind auf diesem Server nicht eingerichtet – Codes gehen nur mit Konto.' : 'Bitte zuerst anmelden – der Code wird deinem Konto gutgeschrieben.'}</span></p>` : ''}
    <label class="pm-field"><span class="small">Code</span>
      <input id="pm-code" class="input pm-code" type="text" inputmode="text" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="40" placeholder="z. B. STRV-AB12-CD34" ${offline ? 'disabled' : 'autofocus'}></label>
    <p class="pm-err small" role="alert" hidden></p>
    <div class="row" style="margin-top:12px"><button class="btn primary grow" data-act="go" ${offline ? 'disabled' : ''}>${icon('check')}Aktivieren</button></div>
  </div>`, { title: 'Code aktivieren' });
  const inp = sh.el.querySelector('#pm-code'), errEl = sh.el.querySelector('.pm-err'), btn = sh.el.querySelector('[data-act=go]');
  const showErr = t => { errEl.textContent = t; errEl.hidden = !t; inp.setAttribute('aria-invalid', t ? 'true' : 'false'); };
  let busy = false;
  async function go() {
    if (busy || offline) return;
    const code = inp.value.trim();
    if (!code) { showErr('Bitte gib deinen Code ein.'); inp.focus(); return; }
    busy = true; btn.disabled = true; showErr('');
    try {
      const r = await (await server()).codeEinloesen(code);
      sh.close();
      const a = r.abo || {};
      toast(a.lifetime ? 'Premium Lifetime ist freigeschaltet.' : `Premium bis ${a.bis ? datum(a.bis) : '…'} freigeschaltet.`, { type: 'ok', ms: 5000 });
      if (r.hinweis) setTimeout(() => toast(r.hinweis, { ms: 7000 }), 600);
      changed(r);
      onDone?.(r);
    } catch (e) {
      showErr(ERR[e?.code] || e?.message || 'Das hat nicht geklappt. Bitte später erneut versuchen.');
      busy = false; btn.disabled = false; inp.focus(); inp.select();
    }
  }
  btn.addEventListener('click', go);
  inp?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  inp?.addEventListener('input', () => showErr(''));
  return sh;
}

/** Kaufweg: Plan → Zahlungsart → Zustimmung → „Bezahlen“. In der Beta endet er immer mit dem ehrlichen Hinweis. */
export function checkoutSheet(plan = 'jahr') {
  if (native()) { location.hash = '#premium'; return null; }
  let sel = plan, pay = 'karte', step = 'form';
  const P = preise();
  const sh = openSheet('<div class="pm-checkout"></div>', { title: 'STRIVON Premium kaufen' });
  const root = sh.el.querySelector('.pm-checkout');
  function draw() {
    if (step === 'beta') {
      root.innerHTML = `<div class="pm-stop" role="alert">${icon('info')}<div><h3>Noch nicht verfügbar</h3><p>${esc(BETA)}</p></div></div>
        <p class="small muted" style="margin-top:10px">STRIVON ist in der Beta (Testphase). Sobald Kaufen freigeschaltet ist, geht es hier direkt zur sicheren Bezahlseite.</p>
        <div class="row" style="margin-top:14px"><button class="btn primary grow" data-act="code">${icon('spark')}Code aktivieren</button><button class="btn" data-act="back">Zurück</button></div>`;
      return;
    }
    const p = PLANS.find(x => x.k === sel);
    root.innerHTML = `<fieldset class="pm-step"><legend>1. Plan wählen</legend><div class="pm-opts">${PLANS.map(x => `
        <label class="pm-opt"><input type="radio" name="pm-plan" value="${x.k}" ${x.k === sel ? 'checked' : ''}><span class="pm-opt-main"><b>${x.t}</b><span class="small muted">${x.sub}</span></span><span class="pm-opt-price tnum">${euro(P[x.k])}<small>${x.unit}</small></span></label>`).join('')}</div></fieldset>
      <fieldset class="pm-step"><legend>2. Zahlungsart</legend><div class="pm-opts">${PAY.map(x => `
        <label class="pm-opt"><input type="radio" name="pm-pay" value="${x.k}" ${x.k === pay ? 'checked' : ''}><span class="pm-opt-main"><b>${x.t}</b><span class="small muted">${x.d}</span></span></label>`).join('')}</div>
        <p class="small muted" style="margin-top:6px">Bezahlt wird auf der sicheren Seite unseres Zahlungsdienstleisters (Stripe); STRIVON sieht keine Karten- oder Kontodaten.</p></fieldset>
      <fieldset class="pm-step"><legend>3. Bestätigen</legend>
        <label class="pm-consent"><input type="checkbox" id="pm-ok"><span>Ich stimme zu, dass STRIVON sofort mit der Leistung beginnt, und weiß, dass mein Widerrufsrecht damit erlischt.</span></label>
        <p class="pm-err small" role="alert" hidden></p></fieldset>
      <div class="pm-sum"><span>Gesamt</span><b class="tnum">${euro(P[sel])} <small>${p.unit}</small></b></div>
      <p class="small muted">Preise inkl. MwSt. ${sel === 'lifetime' ? 'Einmalzahlung, kein Abo.' : `Abo verlängert sich ${sel === 'monat' ? 'monatlich' : 'jährlich'}, jederzeit kündbar unter „Abo verwalten“.`} Es gelten die AGB.</p>
      <button class="btn primary pm-pay" data-act="pay">${icon('lock')}Bezahlen · ${euro(P[sel])}</button>`;
  }
  draw();
  root.addEventListener('change', e => {
    if (e.target.name === 'pm-plan') { sel = e.target.value; draw(); }
    else if (e.target.name === 'pm-pay') pay = e.target.value;
    else if (e.target.id === 'pm-ok') { const er = root.querySelector('.pm-err'); if (er) er.hidden = true; }
  });
  let busy = false;
  root.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'back') { step = 'form'; draw(); return; }
    if (b.dataset.act === 'code') { sh.close(); setTimeout(() => redeemSheet(), 60); return; }
    if (b.dataset.act !== 'pay' || busy) return;
    const ok = root.querySelector('#pm-ok')?.checked;
    if (!ok) { const er = root.querySelector('.pm-err'); er.textContent = 'Bitte bestätige zuerst den sofortigen Beginn – sonst kann der Kauf nicht starten.'; er.hidden = false; return; }
    // Beta: ohne freigeschalteten Verkauf (oder ohne Server) gar nicht erst anfragen
    if (premiumTest() || !standalone() || !cap.server?.bezahlung?.verfuegbar) { step = 'beta'; draw(); return; }
    busy = true; b.disabled = true;
    try {
      const r = await (await server()).aboKaufen(sel, true);
      location.assign(r.url); // Stripe-Bezahlseite; zurück auf #premium=ok bzw. #premium=abbruch
    } catch (er) {
      busy = false;
      if (er?.code === 'verkauf_aus') { step = 'beta'; draw(); return; }
      b.disabled = false;
      const x = root.querySelector('.pm-err'); x.textContent = er?.message || 'Kaufen hat nicht geklappt – es wurde nichts abgebucht.'; x.hidden = false;
    }
  });
  return sh;
}

async function manage() {
  if (premiumTest() || !cap.server?.verfuegbar) { toast('In dieser Version gibt es keine Verträge – nichts zu kündigen.'); return; }
  try {
    const r = await (await server()).aboVerwalten();
    location.assign(r.url);
  } catch (e) {
    toast(e?.code === 'kein_abo' ? 'Du hast kein laufendes Abo. Per Code freigeschaltetes Premium verlängert sich nicht und muss nicht gekündigt werden.' : (e?.message || 'Verwaltung gerade nicht erreichbar.'), { ms: 6500 });
  }
}

const list = (items, ic) => `<ul class="pm-list">${items.map(t => `<li>${icon(ic)}<span>${esc(t)}</span></li>`).join('')}</ul>`;

/** #premium */
export function premiumView(el) {
  if (native()) return nativePremiumView(el);
  function draw() {
    const st = premiumStatus(), P = preise(), a = abo();
    const sale = !!cap.server?.bezahlung?.verfuegbar && !premiumTest();
    el.innerHTML = `${pageHead('STRIVON Premium', 'Training kostenlos – Premium für Ernährung und Community', '', { r: 'profile', label: 'Profil' })}
      <section class="card pm-hero ${st.premium ? 'is-on' : ''}"><div class="pm-badge">${icon(st.premium ? 'check' : 'spark')}</div>
        <div class="grow"><span class="small muted">Dein Stand</span><h2>${esc(st.title)}</h2><p class="small muted">${esc(st.text)}</p></div></section>
      ${sale ? '' : `<p class="pm-note">${icon('info')}<span><b>Beta:</b> Kaufen ist noch nicht möglich. Premium gibt es aktuell nur mit einem Code.</span></p>`}
      <section class="pm-compare">
        <div class="card"><h3>Kostenlos</h3>${list(FREE, 'check')}</div>
        <div class="card pm-plus"><h3>${icon('spark')}Premium</h3><p class="small muted">Alles aus Kostenlos, dazu:</p>${list(PLUS, 'check')}</div>
      </section>
      <section class="pm-plans" aria-label="Preise">${PLANS.map(x => `
        <button class="pm-plan" data-act="buy" data-plan="${x.k}">${x.tag ? `<span class="pill acc">${esc(x.tag)}</span>` : ''}<b>${x.t}</b>
          <span class="pm-price tnum">${euro(P[x.k])}</span><span class="small muted">${x.unit} · ${esc(x.sub)}</span><span class="btn small primary">Auswählen</span></button>`).join('')}</section>
      <p class="small muted pm-vat">Alle Preise inkl. MwSt. Niemand muss kaufen – dein Training bleibt kostenlos.</p>
      <div class="list pm-actions">
        <button class="li" data-act="code">${icon('spark')}<span class="grow"><b>Code aktivieren</b><span class="small muted" style="display:block">Premium mit einem Code freischalten</span></span>${icon('right')}</button>
        <button class="li" data-act="manage">${icon('settings')}<span class="grow"><b>Abo verwalten / Verträge hier kündigen</b><span class="small muted" style="display:block">${a?.verwaltbar ? 'Kündigen, Zahlungsart, Rechnungen' : 'Kein gekauftes Abo – Codes verlängern sich nicht'}</span></span>${icon('right')}</button>
      </div>`;
  }
  draw();
  const off = delegate(el, {
    buy: b => checkoutSheet(b.dataset.plan),
    code: () => redeemSheet(),
    manage: () => manage()
  });
  const re = () => draw();
  document.addEventListener('strivon:premium', re);
  // Stand frisch vom Server (z. B. nach einem Code auf einem anderen Gerät)
  if (standalone() && cap.server?.verfuegbar && cap.uid) server().then(S => S.abo()).then(r => { if (cap.server) { cap.server.abo = r.abo; cap.server.bezahlung = r.bezahlung; } draw(); }).catch(() => { });
  return () => { off(); document.removeEventListener('strivon:premium', re); };
}

const LOCK = {
  nutrition: { t: 'Ernährung ist Teil von STRIVON Premium', d: 'Mahlzeiten erfassen (Foto, Barcode, Suche), Nährwerte, Rezepte und Essensplan.', ic: 'cutlery' },
  community: { t: 'Freunde & Community sind Teil von STRIVON Premium', d: 'Freunde finden, Trainings teilen, Challenges und gemeinsame Pläne.', ic: 'users' }
};

/** Sperrseite für Bereiche ohne Premium (main.js). Ehrlich: was fehlt, was bleibt, wie es freigeschaltet wird. */
export function paywall(el, name) {
  const k = name === 'community' ? 'community' : 'nutrition', L = LOCK[k];
  const old = k === 'nutrition' && store.all('foodlog').length;
  el.innerHTML = `<div class="pm-lock">
    <div class="pm-lock-ic">${icon(L.ic)}<span>${icon('lock')}</span></div>
    <h1>${esc(L.t)}</h1>
    <p class="muted">${esc(L.d)}</p>
    <p class="small muted">Dein Training bleibt kostenlos.${old ? ' Deine bisherigen Ernährungseinträge bleiben gespeichert und lassen sich jederzeit unter Profil › Daten exportieren abrufen.' : ''}</p>
    <div class="row pm-lock-btns"><a class="btn primary" href="#premium">${icon('spark')}Premium ansehen</a>${native() ? '' : '<button class="btn" data-act="code">Code aktivieren</button>'}</div>
    ${native() ? '<p class="small muted">Kauf über dein Apple-Konto · Preise im App Store</p>' : `<p class="small muted">Ab ${euro(preise().jahr / 12)} im Monat (Jahresabo) · Preise inkl. MwSt.</p>`}
  </div>`;
  return delegate(el, { code: () => redeemSheet() });
}
export const paywallFor = name => el => paywall(el, name);

/** Kleiner Hinweis für die Startseite (statt der Ernährungskarte). */
export function premiumTeaser() {
  return `<section class="card pm-teaser"><div class="row between"><div><h2>${icon('spark')}Ernährung mit Premium</h2>
    <p class="small muted">Essen, Rezepte, Essensplan und Freunde – Training bleibt kostenlos.</p></div>
    <a class="btn small" href="#premium">Ansehen</a></div></section>`;
}
