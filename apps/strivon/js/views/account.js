// Konto auf der eigenen Webseite (Dienst strivon-api): Anmeldung mit Apple, Google oder E-Mail-Code,
// Konto-Verwaltung, tägliche Coach-Nachricht (Push) und Health-Import per iOS-Kurzbefehl.
// Ehrlich: Was der Server nicht eingerichtet hat, wird nicht angeboten. Ohne Konto funktioniert alles lokal.
import { icon, esc, toast, confirmDialog, LOGO } from '../ui.js';
import { store } from '../store.js';
import { cap, standalone, refreshAccount, accountsAvailable, saveFile, native, pushAvailable } from '../platform.js';
import { profile, consent, setConsent } from '../app.js';
import { go } from '../main.js';
import { pageHead, delegate } from './common.js';
import { loadingBar } from '../loader.js';
import { localDate } from '../core/util.js';

const server = () => import('../server.js');

// Marken-Zeichen nur so, wie die Anbieter sie für Anmelde-Knöpfe vorsehen
const APPLE = '<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path fill="currentColor" d="M16.37 1.43c0 1.14-.49 2.27-1.18 3.08-.74.9-1.99 1.57-2.99 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.57-2.27 1.21-2.98.8-.94 2.14-1.64 3.25-1.68.03.13.05.28.05.43zm4.56 15.71c-.03.07-.46 1.58-1.52 3.12-.95 1.34-1.94 2.71-3.43 2.71-1.52 0-1.9-.88-3.63-.88-1.7 0-2.3.91-3.67.91-1.38 0-2.33-1.26-3.43-2.8C4 18.38 2.96 15.57 2.96 12.92c0-4.28 2.8-6.55 5.55-6.55 1.45 0 2.68.95 3.6.95.87 0 2.22-1.01 3.9-1.01.61 0 2.89.06 4.37 2.19-.13.09-2.38 1.37-2.38 4.19 0 3.26 2.85 4.42 2.96 4.45z"/></svg>';
const GOOGLE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>';

const ERR = {
  email: 'Bitte eine gültige E-Mail-Adresse eingeben.',
  rate_limited: 'Zu viele Versuche – bitte in ein paar Minuten erneut.',
  mail: 'Die E-Mail konnte gerade nicht verschickt werden. Bitte später erneut versuchen.',
  unavailable: 'Anmeldung ist auf diesem Server nicht eingerichtet.',
  'nicht-eingerichtet': 'Dieser Anmeldeweg ist auf dem Server nicht eingerichtet.',
  network: 'Server nicht erreichbar – bitte Internetverbindung prüfen.',
  falscher_code: 'Der Code stimmt nicht.',
  zu_viele_versuche: 'Zu viele falsche Codes. Bitte einen neuen Code anfordern.',
  abgelaufen: 'Die Anmeldung hat zu lange gedauert. Bitte erneut versuchen.',
  abgebrochen: 'Anmeldung abgebrochen.',
  sitzung: 'Die Anmeldung konnte nicht zugeordnet werden (Cookies blockiert oder anderer Browser). Bitte erneut versuchen.',
  anbieter: 'Der Anbieter hat die Anmeldung nicht bestätigt. Bitte erneut versuchen.',
  passwort_schwach: 'Das Passwort braucht mindestens 8 Zeichen.',
  email_vergeben: 'Für diese Adresse gibt es schon ein Konto – bitte anmelden.',
  falsche_daten: 'E-Mail oder Passwort stimmt nicht.',
  push_denied: 'Benachrichtigungen sind für STRIVON nicht erlaubt (iPhone: Einstellungen › Mitteilungen › STRIVON; im Browser: Website-Einstellungen).',
  apple_token: 'Apple hat die Anmeldung nicht bestätigt. Bitte erneut versuchen.',
  code: 'Die Anmeldung ist abgelaufen. Bitte erneut versuchen.',
  code_ungueltig: 'Diesen Testcode gibt es nicht. Bitte genau so eingeben, wie du ihn bekommen hast.',
  code_gesperrt: 'Dieser Testcode ist gesperrt.',
  'konto-gesperrt': 'Dieses Konto ist wegen Verstößen gegen die Community-Regeln gesperrt.', // Rückweg von Google/Apple
  push_unavailable: 'Mitteilungen sind auf diesem Gerät gerade nicht verfügbar.'
};
export function errText(e) {
  const base = ERR[e?.code] || e?.message || 'Unbekannter Fehler.';
  return e?.code === 'falscher_code' && Number.isFinite(e.rest) ? `${base} Noch ${e.rest} Versuch${e.rest === 1 ? '' : 'e'}.` : base;
}

/** Ergebnis der Rückkehr von Google/Apple (main.js setzt es beim Start). */
let lastLoginError = null;
export function setLoginError(code) { lastLoginError = code; }

/** Wartet, bis main.js nach einer Konto-Änderung synchronisiert hat (Ereignis strivon:cloud). */
function cloudSettled(ms = 15000) {
  return new Promise(r => { const t = setTimeout(r, ms); document.addEventListener('strivon:cloud', () => { clearTimeout(t); r(); }, { once: true }); });
}
/** Nach erfolgreicher Anmeldung: Fähigkeiten neu laden, Daten holen, weiter zu Heute bzw. zu den Fragen. */
export async function afterLogin(bar, { consent: agreed = false, name = '' } = {}) {
  const settled = cloudSettled();
  await refreshAccount();
  bar?.set(0.6, 'Deine Daten werden geladen …').creep(0.9, 4000);
  await settled;
  if (agreed) recordAccountConsent();
  if (name && !store.meta('account', null)?.name) store.setMeta('account', { ...(store.meta('account', null) || {}), name, created_at: store.meta('account', null)?.created_at || new Date().toISOString(), via: 'server' });
  if (bar) await bar.done();
  toast(cap.server?.user?.email ? `Angemeldet als ${cap.server.user.email}` : 'Angemeldet.', { type: 'ok' });
  go(profile() ? 'today' : 'onboarding');
}

// ------------------------------------------------------------------ Konto-Pflicht
/** Darf die App benutzt werden? Nur mit Konto. Offline mit zuletzt angemeldetem Konto: ja (Sync folgt). */
export function hasAccount() {
  if (standalone()) return !!cap.uid || (!!store.scope && store.scope !== 'local' && !!cap.server?.fehler);
  return !!cap.uid && !!(store.meta('account', null) || profile());
}
/** Zustimmung zur Speicherung auf dem Server – Pflicht beim Erstellen des Kontos (wird im Konto protokolliert). */
export const ACCOUNT_CONSENT = 'Ich stimme zu, dass STRIVON meine Trainings-, Ernährungs-, Körper- und Gesundheitsdaten in meinem Konto auf dem Server speichert, damit ich sie auf jedem Gerät sehe. Die Daten werden verschlüsselt gespeichert und an niemanden weitergegeben.';
function recordAccountConsent() { if (!consent('account')) setConsent('account', true); }

// ------------------------------------------------------------------ Konto erstellen / Anmelden (#anmelden)
export function loginView(el) {
  let mode = 'register', step = 'form', email = '', name = '', busy = false, agreed = false, showPw = false, info = null, tcode = '';
  let error = lastLoginError ? errText({ code: lastLoginError }) : null;
  lastLoginError = null;
  const P = () => cap.server?.providers || {};
  const wrap = (inner) => `<div class="login"><div class="login-head"><div class="wordmark">${LOGO}</div>${inner}</div>`;

  let pwKeep = ''; // nur im Speicher dieser Ansicht, damit ein Hinweis oder „Anzeigen“ das Eingetippte nicht löscht
  const keepForm = () => {
    const f = el.querySelector('#lf-pw'); if (!f) return;
    const v = n => f.elements.namedItem(n)?.value; // nicht f.name: das ist das name-Attribut des Formulars
    if (v('email') != null) email = v('email').trim();
    if (v('name') != null) name = v('name').trim();
    if (v('passwort') != null) pwKeep = v('passwort');
    const ok = el.querySelector('#lg-ok'); if (ok) agreed = ok.checked;
  };
  const draw = () => { keepForm(); drawInner(); const pw = el.querySelector('#lf-pw [name=passwort]'); if (pw && pwKeep) pw.value = pwKeep; };
  const drawInner = () => {
    if (!cap.resolved) { el.innerHTML = `<div class="login"><div class="login-load"></div></div>`; loadingBar(el.querySelector('.login-load'), { label: 'Verbindung wird geprüft …', delay: 150 }); return; }
    if (hasAccount() && step !== 'busy') { go(profile() ? 'today' : 'onboarding'); return; }
    if (!standalone()) return drawClaude();
    if (!cap.server?.verfuegbar) {
      el.innerHTML = wrap(`<h1>Konto nötig</h1><p class="muted">Für STRIVON brauchst du ein Konto. Der Konto-Server ist gerade nicht erreichbar${cap.server?.fehler === 'network' ? ' – bitte Internetverbindung prüfen' : ''}.</p></div>
        <button class="btn primary block" data-act="retry">${icon('refresh')}Erneut versuchen</button>
        <details class="faq"><summary>Hinweis für den Betreiber</summary><p class="small">Der Dienst strivon-api antwortet nicht unter /konto/status. Auf dem Server: <code>malinpaulainvestieren update</code>, danach <code>malinpaulainvestieren strivon konten</code>.</p></details></div>`);
      return;
    }
    const p = P(), pwOK = p.passwort !== false && (p.passwort || p.email || p.google || p.apple);
    const reg = mode === 'register';
    // iOS-App: „Mit Apple anmelden“ nativ und ganz oben (App-Store-Richtlinie 4.8); Google über den Browser
    const app = native(), appleApp = app && !!cap.server?.ios?.apple_anmeldung;
    const appleBtn = `<button class="btn block login-apple" data-act="${app ? 'applenativ' : 'apple'}" ${busy ? 'disabled' : ''}>${APPLE}${reg ? 'Mit Apple registrieren' : 'Mit Apple anmelden'}</button>`;
    const providerBtns = `${!app && p.apple ? appleBtn : ''}
        ${p.google ? `<button class="btn block login-google" data-act="${app ? 'googlenativ' : 'google'}" ${busy ? 'disabled' : ''}>${GOOGLE}${reg ? 'Mit Google registrieren' : 'Mit Google anmelden'}</button>` : ''}
        ${p.email ? `<button class="btn block" data-act="code">${icon('mail')}${reg ? 'Mit E-Mail-Code registrieren' : 'Mit E-Mail-Code anmelden'}</button>` : ''}`;
    const hasProv = (!app && p.apple) || p.google || p.email;
    const appleTop = appleApp ? `<div class="login-btns">${appleBtn}</div>${pwOK || hasProv ? '<div class="login-or"><span>oder</span></div>' : ''}` : '';
    const consentBox = reg ? `<label class="login-consent"><input type="checkbox" id="lg-ok" ${agreed ? 'checked' : ''}><span>${esc(ACCOUNT_CONSENT)} <a href="#help-legal">Datenschutz</a></span></label>` : '';
    if (step === 'code' || step === 'codeverify') {
      el.innerHTML = wrap(`<h1>${step === 'codeverify' ? 'Code eingeben' : 'E-Mail-Code'}</h1><p class="muted">${step === 'codeverify' ? `Wir haben einen Code an <b>${esc(email)}</b> geschickt${info?.gueltig_min ? ` – gültig ${info.gueltig_min} Minuten` : ''}.` : 'Wir schicken dir einen Anmeldecode. Kein Passwort nötig.'}</p></div>
        ${error ? `<p class="note warn" role="alert">${esc(error)}</p>` : ''}
        ${step === 'code' ? `<form id="lf-mail" class="stack" novalidate><input class="input" type="email" name="email" autocomplete="email" inputmode="email" placeholder="E-Mail-Adresse" aria-label="E-Mail-Adresse" value="${esc(email)}" required>${consentBox}<button class="btn primary block" ${busy ? 'disabled' : ''}>${busy ? 'Wird gesendet …' : 'Code senden'}</button></form>`
          : `<form id="lf-code" class="stack" novalidate><input class="input login-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="Code" aria-label="Anmeldecode" required><button class="btn primary block" ${busy ? 'disabled' : ''}>${busy ? 'Wird geprüft …' : 'Bestätigen'}</button></form>
          <button class="btn ghost small" data-act="resend" style="align-self:center">Neuen Code senden</button>`}
        <div class="login-load"></div><button class="login-skip" data-act="back">Zurück</button></div>`);
      el.querySelector('input')?.focus(); return;
    }
    if (step === 'testcode') {
      el.innerHTML = wrap(`<h1>Mit Testcode anmelden</h1><p class="muted">Für Testkonten: Gib den Zugangscode ein, den du bekommen hast. Beim ersten Mal wird dein Testkonto angelegt, danach meldet dich derselbe Code immer wieder in diesem Konto an.</p></div>
        ${error ? `<p class="note warn" role="alert">${esc(error)}</p>` : ''}
        <form id="lf-test" class="stack" novalidate><input class="input login-code login-testcode" name="code" autocomplete="one-time-code" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="40" placeholder="Testcode" aria-label="Testcode" value="${esc(tcode)}" required>
          <label class="login-consent"><input type="checkbox" id="lg-ok" ${agreed ? 'checked' : ''}><span>${esc(ACCOUNT_CONSENT)} <a href="#help-legal">Datenschutz</a></span></label>
          <button class="btn primary block" ${busy ? 'disabled' : ''}>${busy ? 'Einen Moment …' : 'Anmelden'}</button></form>
        <div class="login-load"></div><button class="login-skip" data-act="back">Zurück</button></div>`);
      el.querySelector('input')?.focus(); return;
    }
    if (step === 'forgot' || step === 'reset') {
      el.innerHTML = wrap(`<h1>Passwort vergessen</h1><p class="muted">${step === 'reset' ? `Code an <b>${esc(email)}</b> geschickt. Gib ihn mit deinem neuen Passwort ein.` : 'Wir schicken dir einen Code an deine E-Mail-Adresse.'}</p></div>
        ${error ? `<p class="note warn" role="alert">${esc(error)}</p>` : ''}
        ${step === 'forgot' ? `<form id="lf-forgot" class="stack" novalidate><input class="input" type="email" name="email" autocomplete="email" placeholder="E-Mail-Adresse" aria-label="E-Mail-Adresse" value="${esc(email)}" required><button class="btn primary block" ${busy ? 'disabled' : ''}>Code senden</button></form>`
          : `<form id="lf-reset" class="stack" novalidate><input class="input login-code" name="code" inputmode="numeric" autocomplete="one-time-code" placeholder="Code" aria-label="Code" required><input class="input" type="password" name="neu" autocomplete="new-password" placeholder="Neues Passwort (mind. 8 Zeichen)" aria-label="Neues Passwort" minlength="8" required><button class="btn primary block" ${busy ? 'disabled' : ''}>Passwort speichern</button></form>`}
        <div class="login-load"></div><button class="login-skip" data-act="back">Zurück zur Anmeldung</button></div>`);
      el.querySelector('input')?.focus(); return;
    }
    el.innerHTML = wrap(`<h1>${reg ? 'Konto erstellen' : 'Anmelden'}</h1><p class="muted">${reg ? 'Kostenlos. Deine Daten liegen sicher in deinem Konto und sind auf jedem Gerät gleich.' : 'Willkommen zurück! Melde dich mit deinem Konto an.'}</p></div>
      ${error ? `<p class="note warn" role="alert">${esc(error)}</p>` : ''}
      ${appleTop}
      ${pwOK ? `<form id="lf-pw" class="stack" novalidate>
        ${reg ? `<input class="input" name="name" autocomplete="given-name" placeholder="Vorname (optional)" aria-label="Vorname" value="${esc(name)}" maxlength="60">` : ''}
        <input class="input" type="email" name="email" autocomplete="${reg ? 'email' : 'username'}" inputmode="email" placeholder="E-Mail-Adresse" aria-label="E-Mail-Adresse" value="${esc(email)}" required>
        <div class="login-pw"><input class="input" type="${showPw ? 'text' : 'password'}" name="passwort" autocomplete="${reg ? 'new-password' : 'current-password'}" placeholder="${reg ? 'Passwort (mind. 8 Zeichen)' : 'Passwort'}" aria-label="Passwort" minlength="${reg ? 8 : 1}" required><button type="button" class="btn ghost small" data-act="showpw" aria-label="${showPw ? 'Passwort verbergen' : 'Passwort anzeigen'}">${showPw ? 'Verbergen' : 'Anzeigen'}</button></div>
        ${consentBox}
        <button class="btn primary block" ${busy ? 'disabled' : ''}>${busy ? 'Einen Moment …' : reg ? 'Konto erstellen' : 'Anmelden'}</button>
        ${!reg && cap.server?.passwort_reset ? `<button type="button" class="btn ghost small" data-act="forgot" style="align-self:center">Passwort vergessen?</button>` : ''}
      </form>` : ''}
      ${hasProv ? `${pwOK ? '<div class="login-or"><span>oder</span></div>' : ''}<div class="login-btns">${providerBtns}</div>` : ''}
      ${p.code ? `<button class="btn ghost block login-test" data-act="testcode" type="button">${icon('lock')}Mit Testcode anmelden</button>` : ''}
      <div class="login-load"></div>
      <button class="login-skip" data-act="mode">${reg ? 'Schon ein Konto? <b>Anmelden</b>' : 'Noch kein Konto? <b>Konto erstellen</b>'}</button>
    </div>`);
  };

  // In Claude: Das Konto ist dein Claude-Konto (private Ablage, auf allen Geräten gleich) – kein eigenes Passwort.
  const drawClaude = () => {
    if (!cap.uid) {
      el.innerHTML = wrap(`<h1>Konto nötig</h1><p class="muted">STRIVON braucht ein Konto, damit deine Daten sicher gespeichert und auf jedem Gerät gleich sind. In Claude ist dein Claude-Konto dein STRIVON-Konto – die Anmeldung ist hier gerade nicht verfügbar.</p></div>
        <button class="btn primary block" data-act="retry">${icon('refresh')}Erneut versuchen</button></div>`);
      return;
    }
    el.innerHTML = wrap(`<h1>Konto erstellen</h1><p class="muted">Dein STRIVON-Konto wird mit deinem Claude-Konto verknüpft – kein extra Passwort. Deine Daten liegen in einer privaten Ablage, die nur du lesen kannst, und sind auf jedem Gerät gleich.</p></div>
      ${error ? `<p class="note warn" role="alert">${esc(error)}</p>` : ''}
      <form id="lf-claude" class="stack" novalidate>
        <input class="input" name="name" autocomplete="given-name" placeholder="Vorname (optional)" aria-label="Vorname" value="${esc(name)}" maxlength="60">
        <label class="login-consent"><input type="checkbox" id="lg-ok" ${agreed ? 'checked' : ''}><span>${esc(ACCOUNT_CONSENT.replace('auf dem Server', 'in meiner privaten Claude-Ablage'))}</span></label>
        <button class="btn primary block">Konto erstellen</button></form></div>`);
  };

  const needConsent = () => { agreed = !!el.querySelector('#lg-ok')?.checked; if (mode === 'register' && !agreed) { error = 'Bitte stimme der Speicherung in deinem Konto zu – ohne sie kann STRIVON deine Daten nicht speichern.'; draw(); return false; } return true; };
  const finish = async () => {
    const bar = loadingBar(el.querySelector('.login-load') || el, { label: 'Dein Konto wird eingerichtet …' });
    step = 'busy';
    try { await afterLogin(bar, { consent: mode === 'register' || agreed, name }); }
    finally { step = 'form'; }
  };
  const sendCode = async () => {
    busy = true; error = null; draw();
    try { info = await (await server()).emailStart(email); step = 'codeverify'; } catch (e) { error = errText(e); }
    busy = false; draw();
  };
  const okEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

  el.addEventListener('submit', async e => {
    e.preventDefault();
    if (busy) return;
    const f = e.target;
    if (f.id === 'lf-claude') {
      if (!needConsent()) return;
      name = (f.elements.namedItem('name')?.value || '').trim();
      store.setMeta('account', { created_at: new Date().toISOString(), via: 'claude', name: name || null });
      recordAccountConsent();
      toast('Konto erstellt.', { type: 'ok' });
      go(profile() ? 'today' : 'onboarding');
      return;
    }
    if (f.id === 'lf-pw') {
      email = f.elements.namedItem('email').value.trim(); name = f.elements.namedItem('name')?.value.trim() || name;
      const pw = f.passwort.value;
      if (!okEmail(email)) { error = ERR.email; draw(); return; }
      if (mode === 'register' && pw.length < 8) { error = ERR.passwort_schwach; draw(); return; }
      if (!pw) return;
      if (!needConsent()) return;
      busy = true; error = null; draw();
      try {
        const S = await server();
        if (mode === 'register') await S.registrieren(email, pw, name); else await S.passwortAnmelden(email, pw);
        busy = false; await finish();
      } catch (err) { busy = false; error = errText(err); draw(); }
      return;
    }
    if (f.id === 'lf-mail') {
      email = f.email.value.trim();
      if (!okEmail(email)) { error = ERR.email; draw(); return; }
      if (!needConsent()) return;
      sendCode();
      return;
    }
    if (f.id === 'lf-code') {
      const code = f.code.value.replace(/\s+/g, ''); if (!code) return;
      busy = true; error = null; draw();
      try { await (await server()).emailPruefen(email, code); busy = false; await finish(); }
      catch (err) { busy = false; error = errText(err); draw(); }
      return;
    }
    if (f.id === 'lf-test') {
      const S = await server();
      tcode = S.normCode(f.code.value);
      if (tcode.length < 4) { error = ERR.code_ungueltig; draw(); return; }
      agreed = !!el.querySelector('#lg-ok')?.checked;
      loginWith(() => S.codeAnmelden(tcode), { ask: false });
      return;
    }
    if (f.id === 'lf-forgot') {
      email = f.email.value.trim(); if (!okEmail(email)) { error = ERR.email; draw(); return; }
      busy = true; error = null; draw();
      try { await (await server()).passwortVergessen(email); step = 'reset'; } catch (err) { error = errText(err); }
      busy = false; draw(); return;
    }
    if (f.id === 'lf-reset') {
      const code = f.code.value, neu = f.neu.value;
      if (neu.length < 8) { error = ERR.passwort_schwach; draw(); return; }
      busy = true; error = null; draw();
      try { await (await server()).passwortZuruecksetzen(email, code, neu); busy = false; mode = 'login'; await finish(); }
      catch (err) { busy = false; error = errText(err); draw(); }
    }
  });
  el.addEventListener('change', e => { if (e.target.id === 'lg-ok') { agreed = e.target.checked; if (agreed && error && /zustimme|stimme/.test(error)) { error = null; draw(); } } });
  // Anmeldung ohne Seitenwechsel (iOS-App mit Apple/Google, überall mit Testcode) – in der App kommt die Sitzung
  // direkt in den Schlüsselbund. Neues Konto ohne Häkchen: Zustimmung danach einholen, sonst wieder löschen.
  const loginWith = async (fn, { ask = true } = {}) => {
    if (busy || (ask && !needConsent())) return;
    busy = true; error = null; draw();
    try {
      const r = await fn(await server());
      busy = false;
      if (r?.name && !name) name = r.name;
      // Neues Konto über „Anmelden“ ohne Häkchen: Zustimmung jetzt einholen – ohne sie wird nichts gespeichert
      if (r?.neu && !agreed) {
        const ok = await confirmDialog(ACCOUNT_CONSENT, { ok: 'Zustimmen', title: 'Neues Konto' });
        if (!ok) { try { await (await server()).kontoLoeschen(); } catch { /* */ } await refreshAccount(); error = 'Ohne Zustimmung kann STRIVON deine Daten nicht speichern – das neue Konto wurde wieder gelöscht.'; draw(); return; }
        agreed = true;
      }
      await finish();
    } catch (e) { busy = false; if (e?.code !== 'abgebrochen') error = errText(e); draw(); }
  };
  const off = delegate(el, {
    applenativ: () => loginWith(S => S.appleNativ()),
    googlenativ: () => loginWith(S => S.webNativ('google')),
    testcode: () => { agreed = !!el.querySelector('#lg-ok')?.checked; step = 'testcode'; error = null; draw(); },
    apple: async () => { if (!needConsent()) return; rememberConsent(); (await server()).anmelden('apple'); },
    google: async () => { if (!needConsent()) return; rememberConsent(); (await server()).anmelden('google'); },
    code: () => { agreed = !!el.querySelector('#lg-ok')?.checked; step = 'code'; error = null; draw(); },
    back: () => { step = 'form'; error = null; draw(); },
    resend: () => sendCode(),
    forgot: () => { const v = el.querySelector('input[name=email]')?.value.trim(); if (v) email = v; step = 'forgot'; error = null; draw(); },
    mode: () => { const v = el.querySelector('input[name=email]')?.value.trim(); if (v) email = v; mode = mode === 'register' ? 'login' : 'register'; error = null; draw(); },
    showpw: () => { const v = el.querySelector('input[name=passwort]')?.value || ''; const ev = el.querySelector('input[name=email]')?.value || email; email = ev; showPw = !showPw; draw(); const i = el.querySelector('input[name=passwort]'); if (i) { i.value = v; i.focus(); } },
    retry: async () => { el.innerHTML = '<div class="login"><div class="login-load"></div></div>'; const bar = loadingBar(el.querySelector('.login-load'), { label: 'Verbindung wird geprüft …' }); await refreshAccount(); bar.remove(); draw(); }
  });
  const onCap = () => { if (step === 'form' && !busy) draw(); };
  document.addEventListener('athvx:cap', onCap);
  draw();
  return () => { off(); document.removeEventListener('athvx:cap', onCap); };
}
// Rückkehr von Google/Apple: Zustimmung, die vor der Weiterleitung gegeben wurde, nach der Anmeldung protokollieren
function rememberConsent() { try { sessionStorage.setItem('strivon.kontoZustimmung', '1'); } catch { /* */ } }
export function pendingConsent() { try { const v = sessionStorage.getItem('strivon.kontoZustimmung') === '1'; sessionStorage.removeItem('strivon.kontoZustimmung'); return v; } catch { return false; } }
export { recordAccountConsent };

/** Ziel für „Kostenlos starten“: ohne Konto immer erst die Konto-Seite. */
export function startTarget() { return hasAccount() ? (profile() ? 'today' : 'onboarding') : 'anmelden'; }

// ------------------------------------------------------------------ Konto-Seite (#konto)
const fmtDate = iso => iso ? new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';
const PROV = { google: 'Google', apple: 'Apple', email: 'E-Mail-Code' };

export function accountView(el) {
  let push = null, pushErr = null, busy = '';
  const load = async () => {
    if (!cap.uid || !cap.server) return;
    const S = await server();
    if (pushAvailable()) { try { push = await S.pushStand(); pushErr = null; } catch (e) { push = null; pushErr = errText(e); } draw(); }
  };
  const draw = () => {
    const s = cap.server, u = s?.user, st = store.status;
    if (!standalone() || !s?.verfuegbar) {
      el.innerHTML = `${pageHead('Konto', '', '', { r: 'profile', label: 'Profil' })}<div class="card"><p class="muted">${standalone() ? 'Auf diesem Server sind keine Konten eingerichtet. Deine Daten bleiben in diesem Browser.' : 'In Claude nutzt STRIVON dein Claude-Konto – hier gibt es kein eigenes Konto.'}</p></div>`;
      return;
    }
    if (!u) {
      el.innerHTML = `${pageHead('Konto', '', '', { r: 'profile', label: 'Profil' })}<div class="card"><h3>Nicht angemeldet</h3><p class="small muted" style="margin-top:6px">Mit einem kostenlosen Konto sind deine Daten auf allen Geräten gleich – verschlüsselt auf unserem Server, an niemanden weitergegeben.</p>${accountsAvailable() ? `<a class="btn primary" href="#anmelden" style="margin-top:12px">Anmelden</a>` : '<p class="note" style="margin-top:8px">Auf diesem Server ist noch kein Anmeldeweg eingerichtet.</p>'}</div>`;
      return;
    }
    const time = push?.server?.uhrzeit || '12:00';
    const coachOn = !!(push?.server?.aktiv && push.server.coach !== false);
    el.innerHTML = `${pageHead('Konto', esc(u.email || u.name || ''), '', { r: 'profile', label: 'Profil' })}
      <div class="card"><div class="row between"><h3>Angemeldet</h3><span class="pill acc">${icon('cloud', 'width="12" height="12"')} Sync an</span></div>
        <p class="small muted" style="margin-top:6px">${u.name ? `${esc(u.name)} · ` : ''}${esc(u.email || '')}${u.anbieter ? ` · über ${esc(PROV[u.anbieter] || u.anbieter)}` : ''}</p>
        <p class="small" style="margin-top:8px">${st.loading ? 'Synchronisiert gerade …' : st.pending ? `${st.pending} Änderung(en) warten auf Upload.` : 'Alles synchronisiert.'}${st.lastSync ? ` Zuletzt: ${new Date(st.lastSync).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}</p>
        ${st.error ? `<p class="note warn" style="margin-top:6px">${esc(st.error)}</p>` : ''}
        <div class="row" style="margin-top:12px"><button class="btn small" data-act="sync">${icon('refresh')}Jetzt synchronisieren</button><button class="btn small" data-act="logout">${icon('logout')}Abmelden</button></div></div>

      ${pushAvailable() ? `<div class="card" style="margin-top:12px"><div class="row between"><h3>Tägliche Coach-Nachricht</h3>${coachOn ? '<span class="pill acc">An</span>' : '<span class="pill">Aus</span>'}</div>
        <p class="small muted" style="margin-top:6px">Einmal am Tag eine kurze Nachricht vom Coach: was heute ansteht und ein Tipp.${native() ? ' Kommt als Mitteilung auf dieses iPhone.' : ' Auf dem iPhone nur in der installierten App (Home-Bildschirm, ab iOS 16.4).'}</p>
        ${pushErr ? `<p class="note warn" style="margin-top:6px">${esc(pushErr)}</p>` : ''}
        <div class="row" style="margin-top:10px"><label class="row nowrap small">Uhrzeit <input class="input" type="time" id="push-t" value="${esc(time)}" style="width:120px"></label>
          ${coachOn ? `<button class="btn small primary" data-act="pushon">Speichern</button><button class="btn small" data-act="pushtest">Test senden</button><button class="btn small ghost" data-act="pushoff">Ausschalten</button>` : `<button class="btn small primary" data-act="pushon" ${busy === 'push' ? 'disabled' : ''}>${icon('bell')}Einschalten</button>`}</div></div>` : ''}

      ${s.health_import ? `<a class="card link row" href="#applehealth" style="margin-top:12px"><span class="thumb acc">${icon('heart')}</span><span class="grow"><b>Apple Health</b><br><span class="small muted">${native() ? 'Schritte, Schlaf, Ruhepuls, HRV, Gewicht und Trainings direkt aus Apple Health – mit einem Tipp verbinden.' : 'Schritte, Schlaf, Ruhepuls, HRV, Gewicht und Trainings täglich automatisch in dein Konto – Schritt für Schritt einrichten.'}</span></span>${icon('right')}</a>`
        : ''}

      <div class="card" style="margin-top:12px"><h3>Deine Daten im Konto</h3>
        <p class="small muted" style="margin-top:6px">Verschlüsselt auf unserem eigenen Server gespeichert, an niemanden weitergegeben, nicht ausgewertet.</p>
        <div class="row" style="margin-top:10px"><button class="btn small" data-act="export">${icon('download')}Server-Export (JSON)</button><button class="btn small ghost" data-act="logoutall">Auf allen Geräten abmelden</button></div>
        <button class="btn danger small" data-act="delete" style="margin-top:12px">${icon('trash')}Konto und alle Daten löschen</button></div>`;
  };

  const leave = async (fn, msg) => {
    try { await fn(); } catch (e) { if (e?.status !== 401) { toast(errText(e), { type: 'err' }); return; } }
    store.disconnect({ forget: true });
    await refreshAccount();
    toast(msg, { type: 'ok' });
    go('anmelden');
  };
  const off = delegate(el, {
    sync: async () => { await store.pull(); store.flush(); draw(); },
    logout: async () => {
      if (store.status.pending && !await confirmDialog(`${store.status.pending} Änderung(en) sind noch nicht hochgeladen und gehen beim Abmelden auf diesem Gerät verloren. Trotzdem abmelden?`, { ok: 'Abmelden', danger: true })) return;
      const S = await server(); leave(() => S.abmelden(false), 'Abgemeldet. Deine Daten bleiben im Konto.');
    },
    logoutall: async () => {
      if (!await confirmDialog('Auf allen Geräten abmelden? Du musst dich danach überall neu anmelden.', { ok: 'Überall abmelden' })) return;
      const S = await server(); leave(() => S.abmelden(true), 'Auf allen Geräten abgemeldet.');
    },
    delete: async () => {
      if (!await confirmDialog('Konto mit allen Trainings-, Ernährungs- und Gesundheitsdaten auf dem Server endgültig löschen? Tipp: vorher den Server-Export sichern.', { ok: 'Weiter', danger: true })) return;
      if (!await confirmDialog('Letzte Bestätigung: Konto und alle Daten jetzt endgültig löschen?', { ok: 'Endgültig löschen', danger: true, title: 'Konto löschen' })) return;
      const S = await server(); leave(() => S.kontoLoeschen(), 'Konto und alle Server-Daten gelöscht.');
    },
    export: async () => {
      try { const d = await (await server()).exportieren(); const r = await saveFile(`strivon-konto-${localDate()}.json`, JSON.stringify(d, null, 2)); toast(r === 'saved' ? 'Export gespeichert.' : r === 'copied' ? 'Export in die Zwischenablage kopiert.' : 'Export nicht möglich.', { type: r === 'failed' ? 'err' : 'ok' }); }
      catch (e) { toast(errText(e), { type: 'err' }); }
    },
    pushon: async () => {
      const t = el.querySelector('#push-t')?.value || '12:00';
      busy = 'push'; draw();
      try { await (await server()).pushAbonnieren({ uhrzeit: t, coach: true }); toast(`Coach-Nachricht täglich um ${t}.`, { type: 'ok' }); } catch (e) { toast(errText(e), { type: 'err', ms: 6000 }); }
      busy = ''; load();
    },
    pushoff: async () => {
      // Erinnerungen (Nahrungsergänzung) brauchen das Abo weiter – dann nur die Coach-Nachricht abschalten
      const reminders = (store.meta('supplements', []) || []).some(x => x?.remind?.on);
      try { const S = await server(); reminders ? await S.pushAbonnieren({ uhrzeit: push?.server?.uhrzeit || '12:00', coach: false }) : await S.pushKuendigen(); toast(reminders ? 'Coach-Nachricht aus. Deine Erinnerungen bleiben an.' : 'Coach-Nachricht aus.', { type: 'ok' }); } catch (e) { toast(errText(e), { type: 'err' }); }
      load();
    },
    pushtest: async () => { try { await (await server()).pushTest(); toast('Testnachricht gesendet.', { type: 'ok' }); } catch (e) { toast(errText(e), { type: 'err' }); } }
  });
  const offS = store.on(c => { if (c === 'status') draw(); });
  const onCap = () => { draw(); load(); };
  document.addEventListener('athvx:cap', onCap);
  draw(); load();
  return () => { off(); offS(); document.removeEventListener('athvx:cap', onCap); };
}

/** Kurztext für Profil und Einstellungen. */
export function accountSummary() {
  const st = store.status;
  if (standalone()) {
    const u = cap.server?.user;
    if (u && st.mode === 'cloud') return { mode: 'cloud', text: `Dein STRIVON-Konto${u.email ? ` (${u.email})` : ''} – verschlüsselt auf unserem Server, auf allen Geräten gleich. ${st.pending ? `${st.pending} Änderung(en) warten auf Upload.` : 'Alles synchronisiert.'}` };
    if (accountsAvailable()) return { mode: 'local', text: 'Deine Daten sind nur in diesem Browser. Mit einem kostenlosen Konto sind sie auf all deinen Geräten gleich.', login: true };
    return { mode: 'local', text: 'Deine Daten bleiben in diesem Browser auf deinem Gerät. Sichere sie ab und zu per Export.' };
  }
  if (st.mode === 'cloud') return { mode: 'cloud', text: `Private Ablage in deinem Claude-Konto. ${st.pending ? `${st.pending} Änderung(en) warten auf Upload.` : 'Alles synchronisiert.'}` };
  return { mode: 'local', text: 'Ohne Anmeldung über Claude bleiben Daten in diesem Browser. Für Geräte-Sync STRIVON angemeldet in Claude öffnen.' };
}
