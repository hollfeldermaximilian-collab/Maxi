// Konto (Dienst strivon-api): Anmelden mit Apple, Google, E-Mail oder Testcode, Konto-Verwaltung und Link zu den
// Mitteilungen (views/mitteilungen.js). Angeboten wird nur, was der Server wirklich kann. Die Zustimmung zur Speicherung holt
// die Einrichtung (onboarding.js) direkt nach der Anmeldung als eigenen Schritt ein.
import { icon, esc, toast, confirmDialog, openSheet, LOGO } from '../ui.js';
import { store } from '../store.js';
import { cap, standalone, refreshAccount, accountsAvailable, saveFile, native, pushAvailable } from '../platform.js';
import { profile } from '../app.js';
import { go } from '../main.js';
import { pageHead, delegate, regelnHTML } from './common.js';
import { loadingBar } from '../loader.js';
import { localDate } from '../core/util.js';
import { LOGIN_FOTO } from '../core/fotos.js';
import { benutzernameNorm, benutzernameFehler } from '../core/freunde.js';

const server = () => import('../server.js');

// Marken-Zeichen nur so, wie die Anbieter sie für Anmelde-Knöpfe vorsehen
const APPLE = '<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path fill="currentColor" d="M16.37 1.43c0 1.14-.49 2.27-1.18 3.08-.74.9-1.99 1.57-2.99 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.57-2.27 1.21-2.98.8-.94 2.14-1.64 3.25-1.68.03.13.05.28.05.43zm4.56 15.71c-.03.07-.46 1.58-1.52 3.12-.95 1.34-1.94 2.71-3.43 2.71-1.52 0-1.9-.88-3.63-.88-1.7 0-2.3.91-3.67.91-1.38 0-2.33-1.26-3.43-2.8C4 18.38 2.96 15.57 2.96 12.92c0-4.28 2.8-6.55 5.55-6.55 1.45 0 2.68.95 3.6.95.87 0 2.22-1.01 3.9-1.01.61 0 2.89.06 4.37 2.19-.13.09-2.38 1.37-2.38 4.19 0 3.26 2.85 4.42 2.96 4.45z"/></svg>';
const GOOGLE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>';

const ERR = {
  email: 'Bitte eine gültige E-Mail-Adresse eingeben.',
  rate_limited: 'Zu viele Versuche – bitte in ein paar Minuten erneut.',
  mail: 'Die E-Mail konnte gerade nicht verschickt werden. Bitte später erneut versuchen.',
  unavailable: 'Anmeldung gerade nicht möglich. Bitte später erneut versuchen.',
  'nicht-eingerichtet': 'Dieser Anmeldeweg ist gerade nicht verfügbar.',
  network: 'Keine Verbindung – bitte Internet prüfen und erneut versuchen.',
  falscher_code: 'Der Code stimmt nicht.',
  zu_viele_versuche: 'Zu viele falsche Codes. Bitte einen neuen Code anfordern.',
  abgelaufen: 'Die Anmeldung hat zu lange gedauert. Bitte erneut versuchen.',
  abgebrochen: 'Anmeldung abgebrochen.',
  sitzung: 'Die Anmeldung konnte nicht abgeschlossen werden. Bitte erneut versuchen.',
  anbieter: 'Der Anbieter hat die Anmeldung nicht bestätigt. Bitte erneut versuchen.',
  token: 'Die Anmeldung konnte nicht bestätigt werden. Bitte erneut versuchen.', // Rückweg von Google/Apple
  passwort_schwach: 'Das Passwort braucht mindestens 8 Zeichen.',
  email_vergeben: 'Für diese Adresse gibt es schon ein Konto – bitte anmelden.',
  falsche_daten: 'E-Mail oder Passwort stimmt nicht.',
  push_denied: () => native() ? 'Mitteilungen sind für STRIVON nicht erlaubt (Einstellungen › Mitteilungen › STRIVON).' : 'Benachrichtigungen sind für STRIVON nicht erlaubt (Website-Einstellungen des Browsers).',
  apple_token: 'Apple hat die Anmeldung nicht bestätigt. Bitte erneut versuchen.',
  code: 'Die Anmeldung ist abgelaufen. Bitte erneut versuchen.',
  code_ungueltig: 'Diesen Testcode gibt es nicht. Bitte genau so eingeben, wie du ihn bekommen hast.',
  code_gesperrt: 'Dieser Testcode ist gesperrt.',
  'konto-gesperrt': 'Dieses Konto ist wegen Verstößen gegen die Community-Regeln gesperrt.', // Rückweg von Google/Apple
  push_unavailable: 'Mitteilungen sind auf diesem Gerät gerade nicht verfügbar.'
};
function errText(e) {
  const m = ERR[e?.code];
  const base = (typeof m === 'function' ? m() : m) || e?.message || 'Unbekannter Fehler.';
  return e?.code === 'falscher_code' && Number.isFinite(e.rest) ? `${base} Noch ${e.rest} Versuch${e.rest === 1 ? '' : 'e'}.` : base;
}

/** Ergebnis der Rückkehr von Google/Apple im Web (main.js setzt es beim Start). */
let lastLoginError = null;
export function setLoginError(code) { lastLoginError = code; }

// Gerade erst angelegtes Konto: Lehnt jemand danach die Speicherung ab, wird es wieder gelöscht (statt nur abgemeldet).
const NEW_KEY = 'strivon.neuesKonto';
function markNewAccount() { try { sessionStorage.setItem(NEW_KEY, '1'); } catch { /* */ } }
export function isNewAccount() { try { return sessionStorage.getItem(NEW_KEY) === '1'; } catch { return false; } }
export function clearNewAccount() { try { sessionStorage.removeItem(NEW_KEY); } catch { /* */ } }

/** Wartet, bis main.js nach einer Konto-Änderung synchronisiert hat (Ereignis strivon:cloud). */
function cloudSettled(ms = 15000) {
  return new Promise(r => { const t = setTimeout(r, ms); document.addEventListener('strivon:cloud', () => { clearTimeout(t); r(); }, { once: true }); });
}
/** Nach erfolgreicher Anmeldung: Fähigkeiten neu laden, Daten holen, weiter zu Heute bzw. zur Einrichtung. */
async function afterLogin(bar, { name = '' } = {}) {
  const settled = cloudSettled();
  await refreshAccount();
  bar?.set(0.6, 'Deine Daten werden geladen …').creep(0.9, 4000);
  await settled;
  // Mit Konto automatisch in der Community; den Regeln wurde auf dem Anmeldebildschirm zugestimmt (ZUSTIMMUNG)
  import('../core/communityauto.js').then(m => m.communityAutomatisch({ regeln: true })).catch(() => {});
  if (name && !store.meta('account', null)?.name) store.setMeta('account', { ...(store.meta('account', null) || {}), name, created_at: store.meta('account', null)?.created_at || new Date().toISOString(), via: 'server' });
  if (bar) await bar.done();
  go(profile() ? 'today' : 'onboarding');
}

/** Abmelden ('logout', 'all') oder Konto löschen ('delete'), danach zurück zur Anmeldung. */
export async function signOut(how, msg) {
  try {
    const S = await server();
    await (how === 'delete' ? S.kontoLoeschen() : S.abmelden(how === 'all'));
  } catch (e) { if (e?.status !== 401) { toast(errText(e), { type: 'err' }); return false; } }
  store.disconnect({ forget: true });
  await refreshAccount();
  toast(msg, { type: 'ok' });
  go('anmelden');
  return true;
}

// ------------------------------------------------------------------ Konto-Pflicht
/** Darf die App benutzt werden? Nur mit Konto. Offline mit zuletzt angemeldetem Konto: ja (Sync folgt). */
export function hasAccount() {
  if (standalone()) return !!cap.uid || (!!store.scope && store.scope !== 'local' && !!cap.server?.fehler);
  return !!cap.uid && !!(store.meta('account', null) || profile());
}

// Apple-Richtlinie 1.2: Zustimmung zu den Community-Regeln beim Anlegen/Anmelden (Profil in der Community kommt automatisch)
const ZUSTIMMUNG = `<p class="tiny muted login-legal">Mit dem Fortfahren stimmst du den <button type="button" class="linkbtn" data-act="regelnzeigen">Community-Regeln</button> zu. Du bist dann automatisch bei „Freunde“ – sichtbar sind nur Vorname, Benutzername und Profilbild. <a href="./datenschutz.html" target="_blank" rel="noopener">Datenschutz</a></p>`;

// ------------------------------------------------------------------ Anmelden (#anmelden) – der Start der App
// Ein Bildschirm ohne Scrollen: Logo, Apple/Google/E-Mail, darunter klein der Testcode (für Testkonten und die App-Prüfung).
export function loginView(el) {
  let step = 'start', mode = 'register', email = '', name = '', busy = false, showPw = false, info = null, tcode = '';
  let error = lastLoginError ? (ERR[lastLoginError] ? errText({ code: lastLoginError }) : ERR.anbieter) : null;
  lastLoginError = null;
  const P = () => cap.server?.providers || {};
  const app = native();
  const note = () => error ? `<p class="note warn login-note" role="alert">${esc(error)}</p>` : '';
  const back = (act = 'back') => `<button class="ob-back login-back" data-act="${act}" aria-label="Zurück" type="button">${icon('left')}</button>`;
  const page = (cls, inner) => `<div class="login ${cls}">${inner}<div class="login-load"></div></div>`;

  let pwKeep = ''; // nur im Speicher dieser Ansicht, damit „Anzeigen“ oder ein Hinweis das Eingetippte nicht löscht
  const keepForm = () => {
    const f = el.querySelector('#lf-pw'); if (!f) return;
    const v = n => f.elements.namedItem(n)?.value; // nicht f.name: das ist das name-Attribut des Formulars
    if (v('email') != null) email = v('email').trim();
    if (v('name') != null) name = v('name').trim();
    if (v('passwort') != null) pwKeep = v('passwort');
  };
  const draw = () => { keepForm(); drawInner(); const pw = el.querySelector('#lf-pw [name=passwort]'); if (pw && pwKeep) pw.value = pwKeep; };
  const drawInner = () => {
    if (!cap.resolved) { el.innerHTML = page('login-start', ''); loadingBar(el.querySelector('.login-load'), { label: 'Verbindung wird geprüft …', delay: 150 }); return; }
    if (hasAccount() && step !== 'busy') { go(profile() ? 'today' : 'onboarding'); return; }
    if (!standalone()) return drawClaude();
    const p = P();
    const pwOK = p.passwort !== false && (p.passwort || p.email || p.google || p.apple);
    // „Mit Apple“: in der iOS-App nativ (Bundle-ID), auf der Webseite über die Services-ID des Servers (providers.apple)
    const apple = app ? !!cap.server?.ios?.apple_anmeldung : !!p.apple;
    const anyWay = cap.server?.verfuegbar && (apple || p.google || pwOK || p.email || p.code);
    if (step === 'start') {
      el.innerHTML = page('login-start login-photo', `<div class="mono-photo" aria-hidden="true"><img src="${LOGIN_FOTO.src}" alt="" width="1200" height="800" decoding="async" fetchpriority="high"></div>
        <div class="login-brand">${LOGO}</div>
        <div class="login-hero"><p class="mono-label">Training · Essen · Erholung</p><h1 class="mono-h">Stärker.<br>Jeden Tag.</h1></div>
        <div class="login-actions">${note()}
          ${anyWay ? `<div class="login-btns">
            ${apple ? `<button class="btn block login-apple" data-act="${app ? 'applenativ' : 'apple'}" ${busy ? 'disabled' : ''}>${APPLE}Mit Apple fortfahren</button>` : ''}
            ${p.google ? `<button class="btn block login-google" data-act="${app ? 'googlenativ' : 'google'}" ${busy ? 'disabled' : ''}>${GOOGLE}Mit Google fortfahren</button>` : ''}
            ${pwOK || p.email ? `<button class="btn block login-mail" data-act="${pwOK ? 'email' : 'code'}" ${busy ? 'disabled' : ''}>${icon('mail')}Mit E-Mail fortfahren</button>` : ''}</div>
            ${p.code ? `<button class="login-skip" data-act="testcode" type="button">Testcode eingeben</button>` : ''}
            ${ZUSTIMMUNG}`
          : `<p class="muted login-off">${cap.server?.fehler === 'network' ? 'Keine Verbindung. Bitte Internet prüfen.' : 'STRIVON ist gerade nicht erreichbar. Bitte versuche es gleich noch einmal.'}</p>
            <button class="btn primary block" data-act="retry">${icon('refresh')}Erneut versuchen</button>`}</div>`);
      return;
    }
    if (step === 'email') {
      const reg = mode === 'register';
      el.innerHTML = page('login-form', `${back()}<h1>${reg ? 'Konto erstellen' : 'Anmelden'}</h1>
        <div class="seg login-seg" role="group" aria-label="Konto"><button type="button" data-act="register" aria-pressed="${reg}">Neu hier</button><button type="button" data-act="login" aria-pressed="${!reg}">Ich habe ein Konto</button></div>
        ${note()}
        <form id="lf-pw" class="stack" novalidate>
          ${reg ? `<input class="input" name="name" autocomplete="given-name" placeholder="Vorname (optional)" aria-label="Vorname" value="${esc(name)}" maxlength="60">` : ''}
          <input class="input" type="email" name="email" autocomplete="${reg ? 'email' : 'username'}" inputmode="email" autocapitalize="off" placeholder="E-Mail-Adresse" aria-label="E-Mail-Adresse" value="${esc(email)}" required>
          <div class="login-pw"><input class="input" type="${showPw ? 'text' : 'password'}" name="passwort" autocomplete="${reg ? 'new-password' : 'current-password'}" placeholder="${reg ? 'Passwort (mind. 8 Zeichen)' : 'Passwort'}" aria-label="Passwort" minlength="${reg ? 8 : 1}" required><button type="button" class="btn ghost small" data-act="showpw" aria-label="${showPw ? 'Passwort verbergen' : 'Passwort anzeigen'}">${showPw ? 'Verbergen' : 'Anzeigen'}</button></div>
          <button class="btn primary block" ${busy ? 'disabled' : ''}>${busy ? 'Einen Moment …' : reg ? 'Konto erstellen' : 'Anmelden'}</button>
        </form>${reg ? ZUSTIMMUNG : ''}
        ${!reg && cap.server?.passwort_reset ? `<button type="button" class="login-skip" data-act="forgot">Passwort vergessen?</button>` : ''}
        ${p.email ? `<button type="button" class="login-skip" data-act="code">Lieber mit Code per E-Mail</button>` : ''}`);
      return;
    }
    if (step === 'code' || step === 'codeverify') {
      el.innerHTML = page('login-form', `${back(step === 'codeverify' ? 'codeback' : 'back')}<h1>${step === 'codeverify' ? 'Code eingeben' : 'Code per E-Mail'}</h1>
        <p class="muted">${step === 'codeverify' ? `Wir haben einen Code an <b>${esc(email)}</b> geschickt${info?.gueltig_min ? ` – gültig ${info.gueltig_min} Minuten` : ''}.` : 'Wir schicken dir einen Anmeldecode. Kein Passwort nötig.'}</p>
        ${note()}
        ${step === 'code' ? `<form id="lf-mail" class="stack" novalidate><input class="input" type="email" name="email" autocomplete="email" inputmode="email" autocapitalize="off" placeholder="E-Mail-Adresse" aria-label="E-Mail-Adresse" value="${esc(email)}" required><button class="btn primary block" ${busy ? 'disabled' : ''}>${busy ? 'Wird gesendet …' : 'Code senden'}</button></form>`
          : `<form id="lf-code" class="stack" novalidate><input class="input login-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="Code" aria-label="Anmeldecode" required><button class="btn primary block" ${busy ? 'disabled' : ''}>${busy ? 'Wird geprüft …' : 'Bestätigen'}</button></form>
          <button class="login-skip" data-act="resend" type="button">Neuen Code senden</button>`}`);
      el.querySelector('input')?.focus(); return;
    }
    if (step === 'testcode') {
      el.innerHTML = page('login-form', `${back()}<h1>Testcode eingeben</h1>
        <p class="muted">Für Testkonten: Derselbe Code meldet dich immer im selben Testkonto an.</p>
        ${note()}
        <form id="lf-test" class="stack" novalidate><input class="input login-code login-testcode" name="code" autocomplete="one-time-code" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="40" placeholder="STRV-XXXX-XXXX" aria-label="Testcode" value="${esc(tcode)}" required>
          <button class="btn primary block" ${busy ? 'disabled' : ''}>${busy ? 'Einen Moment …' : 'Anmelden'}</button></form>`);
      el.querySelector('input')?.focus(); return;
    }
    if (step === 'forgot' || step === 'reset') {
      el.innerHTML = page('login-form', `${back('toemail')}<h1>Passwort vergessen</h1>
        <p class="muted">${step === 'reset' ? `Code an <b>${esc(email)}</b> geschickt. Gib ihn mit deinem neuen Passwort ein.` : 'Wir schicken dir einen Code an deine E-Mail-Adresse.'}</p>
        ${note()}
        ${step === 'forgot' ? `<form id="lf-forgot" class="stack" novalidate><input class="input" type="email" name="email" autocomplete="email" autocapitalize="off" placeholder="E-Mail-Adresse" aria-label="E-Mail-Adresse" value="${esc(email)}" required><button class="btn primary block" ${busy ? 'disabled' : ''}>Code senden</button></form>`
          : `<form id="lf-reset" class="stack" novalidate><input class="input login-code" name="code" inputmode="numeric" autocomplete="one-time-code" placeholder="Code" aria-label="Code" required><input class="input" type="password" name="neu" autocomplete="new-password" placeholder="Neues Passwort (mind. 8 Zeichen)" aria-label="Neues Passwort" minlength="8" required><button class="btn primary block" ${busy ? 'disabled' : ''}>Passwort speichern</button></form>`}`);
      el.querySelector('input')?.focus();
    }
  };

  // In Claude: Das Konto ist dein Claude-Konto (private Ablage, auf allen Geräten gleich) – kein eigenes Passwort.
  const drawClaude = () => {
    el.innerHTML = page('login-start', `<div class="login-brand">${LOGO}<p class="login-claim">Trainieren. Essen. Erholen.</p></div>
      <div class="login-actions">${note()}
      ${cap.uid ? `<form id="lf-claude" class="stack" novalidate><p class="small muted login-off">Dein STRIVON-Konto wird mit deinem Claude-Konto verknüpft – kein extra Passwort.</p>
          <input class="input" name="name" autocomplete="given-name" placeholder="Vorname (optional)" aria-label="Vorname" value="${esc(name)}" maxlength="60">
          <button class="btn primary block">Los geht's</button></form>`
        : `<p class="muted login-off">Die Anmeldung über dein Claude-Konto ist gerade nicht verfügbar.</p><button class="btn primary block" data-act="retry">${icon('refresh')}Erneut versuchen</button>`}</div>`);
  };

  const finish = async () => {
    const bar = loadingBar(el.querySelector('.login-load') || el, { label: 'Dein Konto wird eingerichtet …' });
    step = 'busy';
    try { await afterLogin(bar, { name }); }
    finally { step = 'start'; }
  };
  const sendCode = async () => {
    busy = true; error = null; draw();
    try { info = await (await server()).emailStart(email); step = 'codeverify'; } catch (e) { error = errText(e); }
    busy = false; draw();
  };
  const okEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  // Anmeldung ohne Seitenwechsel (App mit Apple/Google, überall Passwort und Testcode); neue Konten merken
  const loginWith = async fn => {
    if (busy) return;
    busy = true; error = null; draw();
    try {
      const r = await fn(await server());
      busy = false;
      if (r?.name && !name) name = r.name;
      if (r?.neu) markNewAccount();
      await finish();
    } catch (e) { busy = false; if (e?.code !== 'abgebrochen') error = errText(e); draw(); }
  };

  el.addEventListener('submit', async e => {
    e.preventDefault();
    if (busy) return;
    const f = e.target;
    if (f.id === 'lf-claude') {
      name = (f.elements.namedItem('name')?.value || '').trim();
      store.setMeta('account', { created_at: new Date().toISOString(), via: 'claude', name: name || null });
      markNewAccount();
      go(profile() ? 'today' : 'onboarding');
      return;
    }
    if (f.id === 'lf-pw') {
      email = f.elements.namedItem('email').value.trim(); name = f.elements.namedItem('name')?.value.trim() || name;
      const pw = f.passwort.value;
      if (!okEmail(email)) { error = ERR.email; draw(); return; }
      if (mode === 'register' && pw.length < 8) { error = ERR.passwort_schwach; draw(); return; }
      if (!pw) return;
      loginWith(async S => mode === 'register' ? { ...(await S.registrieren(email, pw, name)), neu: true } : S.passwortAnmelden(email, pw));
      return;
    }
    if (f.id === 'lf-mail') {
      email = f.email.value.trim();
      if (!okEmail(email)) { error = ERR.email; draw(); return; }
      sendCode();
      return;
    }
    if (f.id === 'lf-code') {
      const code = f.code.value.replace(/\s+/g, ''); if (!code) return;
      loginWith(S => S.emailPruefen(email, code));
      return;
    }
    if (f.id === 'lf-test') {
      const S = await server();
      tcode = S.normCode(f.code.value);
      if (tcode.length < 4) { error = ERR.code_ungueltig; draw(); return; }
      loginWith(() => S.codeAnmelden(tcode));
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
      mode = 'login';
      loginWith(S => S.passwortZuruecksetzen(email, code, neu));
    }
  });
  const to = s => () => { step = s; error = null; draw(); };
  const off = delegate(el, {
    applenativ: () => { loginWith(S => S.appleNativ()); },
    googlenativ: () => { loginWith(S => S.webNativ('google')); },
    google: async () => (await server()).anmelden('google'),
    apple: async () => (await server()).anmelden('apple'),
    email: to('email'), code: to('code'), testcode: to('testcode'),
    regelnzeigen: () => openSheet(`<div class="stack">${regelnHTML()}</div>`, { title: 'Community-Regeln' }),
    back: to('start'), codeback: to('code'), toemail: to('email'),
    register: () => { mode = 'register'; error = null; draw(); },
    login: () => { mode = 'login'; error = null; draw(); },
    resend: () => sendCode(),
    forgot: () => { const v = el.querySelector('input[name=email]')?.value.trim(); if (v) email = v; step = 'forgot'; error = null; draw(); },
    showpw: () => { showPw = !showPw; draw(); el.querySelector('input[name=passwort]')?.focus(); },
    retry: async () => { el.innerHTML = page('login-start', ''); const bar = loadingBar(el.querySelector('.login-load'), { label: 'Verbindung wird geprüft …' }); await refreshAccount(); bar.remove(); draw(); }
  });
  const onCap = () => { if (!busy && step !== 'busy') draw(); };
  document.addEventListener('athvx:cap', onCap);
  draw();
  return () => { off(); document.removeEventListener('athvx:cap', onCap); };
}

// ------------------------------------------------------------------ Konto-Seite (#konto)
const PROV = { google: 'Google', apple: 'Apple', email: 'E-Mail-Code' };

export function accountView(el) {
  let push = null, pushErr = null, busy = '', nameEdit = false;
  const load = async () => {
    if (!cap.uid || !cap.server) return;
    const S = await server();
    if (pushAvailable()) { try { push = await S.pushStand(); pushErr = null; } catch (e) { push = null; pushErr = errText(e); } draw(); }
  };
  const draw = () => {
    const s = cap.server, u = s?.user, st = store.status;
    if (!standalone() || !s?.verfuegbar) {
      el.innerHTML = `${pageHead('Konto', '', '', { r: 'profile', label: 'Profil' })}<div class="card"><p class="muted">${standalone() ? 'Dein Konto ist gerade nicht erreichbar. Bitte später erneut versuchen.' : 'In Claude nutzt STRIVON dein Claude-Konto – hier gibt es kein eigenes Konto.'}</p></div>`;
      return;
    }
    if (!u) {
      el.innerHTML = `${pageHead('Konto', '', '', { r: 'profile', label: 'Profil' })}<div class="card"><h3>Nicht angemeldet</h3><p class="small muted" style="margin-top:6px">Mit einem kostenlosen Konto sind deine Daten auf allen Geräten gleich – verschlüsselt gespeichert, an niemanden weitergegeben.</p>${accountsAvailable() ? `<a class="btn primary" href="#anmelden" style="margin-top:12px">Anmelden</a>` : '<p class="note" style="margin-top:8px">Anmeldung gerade nicht möglich. Bitte später erneut versuchen.</p>'}</div>`;
      return;
    }
    const coachOn = !!(push?.server?.aktiv && push.server.coach !== false);
    el.innerHTML = `${pageHead('Konto', esc(u.email || u.name || ''), '', { r: 'profile', label: 'Profil' })}
      <div class="card"><div class="row between"><h3>Angemeldet</h3><span class="pill acc">${icon('cloud', 'width="12" height="12"')} Sync an</span></div>
        <p class="small muted" style="margin-top:6px">${u.name ? `${esc(u.name)} · ` : ''}${esc(u.email || '')}${u.anbieter ? ` · über ${esc(PROV[u.anbieter] || u.anbieter)}` : ''}</p>
        <p class="small" style="margin-top:8px">${st.loading ? 'Synchronisiert gerade …' : st.pending ? `${st.pending} Änderung(en) warten auf Upload.` : 'Alles synchronisiert.'}${st.lastSync ? ` Zuletzt: ${new Date(st.lastSync).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}</p>
        ${st.error ? `<p class="note warn" style="margin-top:6px">${esc(st.error)}</p>` : ''}
        <div class="row" style="margin-top:12px"><button class="btn small" data-act="sync">${icon('refresh')}Jetzt synchronisieren</button><button class="btn small" data-act="logout">${icon('logout')}Abmelden</button></div></div>

      <a class="card link row" href="#mitteilungen" style="margin-top:12px"><span class="thumb acc">${icon('bell')}</span><span class="grow"><b>Mitteilungen</b><br><span class="small muted">Coach-Nachricht ${coachOn ? `um ${esc(push.server.uhrzeit || '')}` : 'aus'} · Erinnerungen, Nachrichten, Anfragen</span></span>${icon('right')}</a>
      ${pushErr ? `<p class="note warn" style="margin-top:6px">${esc(pushErr)}</p>` : ''}

      ${s.health_import && native() ? `<a class="card link row" href="#applehealth" style="margin-top:12px"><span class="thumb acc">${icon('heart')}</span><span class="grow"><b>Apple Health</b><br><span class="small muted">${native() ? 'Schritte, Schlaf, Ruhepuls, HRV, Gewicht und Trainings direkt aus Apple Health – mit einem Tipp verbinden.' : 'Schritte, Schlaf, Ruhepuls, HRV, Gewicht und Trainings täglich automatisch in dein Konto – Schritt für Schritt einrichten.'}</span></span>${icon('right')}</a>`
        : ''}

      ${s.community ? `<div class="card" style="margin-top:12px">${u.benutzername ? (nameEdit
        ? `<form id="acc-un" class="stack" style="margin-bottom:14px" novalidate><label class="field"><span>Benutzername</span><input class="input" name="n" value="${esc(u.benutzername)}" maxlength="20" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" aria-describedby="acc-un-h acc-un-c"></label><p class="tiny muted" id="acc-un-h">3–20 Zeichen: a–z, 0–9, Punkt und Unterstrich. Jeden Benutzernamen gibt es nur einmal.</p><p class="tiny cf-check" id="acc-un-c" aria-live="polite"></p><div class="row" style="gap:8px"><button class="btn small primary" ${busy === 'name' ? 'disabled' : ''}>Speichern</button><button class="btn small ghost" type="button" data-act="unab">Abbrechen</button></div></form>`
        : `<div class="row between" style="gap:10px;margin-bottom:14px"><span class="grow"><b>Benutzername</b><br><span class="acc-handle" style="font-size:1.05rem;font-weight:600;user-select:all">@${esc(u.benutzername)}</span><br><span class="small muted">Gib ihn weiter – Freunde finden dich damit unter „Freunde“.</span></span><button class="btn small" data-act="unedit">Ändern</button></div>`) : ''}<label class="switch"><span><b>In der Freunde-Suche auffindbar</b><br><span class="small muted">Freunde finden dich im Reiter „Freunde“ über deinen Benutzernamen und deinen Vornamen bzw. deinen Namen in der Community – nie über E-Mail-Adresse oder Nachnamen.</span></span><input type="checkbox" id="acc-find" ${u.auffindbar !== false ? 'checked' : ''} ${busy === 'find' ? 'disabled' : ''}></label>
        ${store.meta('social', {})?.verlassen
          ? `<div class="row between" style="gap:10px;margin-top:14px"><span class="grow"><b>Community</b><br><span class="small muted">Du hast die Community verlassen – Freunde, Chats und Feed sind aus. Du wirst nicht automatisch wieder eingetragen.</span></span><button class="btn small" data-act="rejoin" ${busy === 'comm' ? 'disabled' : ''}>Wieder beitreten</button></div>`
          : `<div class="row between" style="gap:10px;margin-top:14px"><span class="grow"><b>In der Community sichtbar</b><br><span class="small muted">Mit deinem Konto bist du automatisch dabei. Andere sehen nur Anzeigename, Benutzername und Profilbild.</span></span><button class="btn small ghost" data-act="leavecomm" style="color:var(--err)" ${busy === 'comm' ? 'disabled' : ''}>Community verlassen</button></div>`}</div>` : ''}

      <div class="card" style="margin-top:12px"><h3>Deine Daten im Konto</h3>
        <p class="small muted" style="margin-top:6px">Verschlüsselt gespeichert, an niemanden weitergegeben, nicht ausgewertet.</p>
        <div class="row" style="margin-top:10px"><button class="btn small" data-act="export">${icon('download')}Konto exportieren (JSON)</button><button class="btn small ghost" data-act="logoutall">Auf allen Geräten abmelden</button></div>
        <button class="btn danger small" data-act="delete" style="margin-top:12px">${icon('trash')}Konto und alle Daten löschen</button></div>`;
  };

  const off = delegate(el, {
    sync: async () => { await store.pull(); store.flush(); draw(); },
    unedit: () => { nameEdit = true; draw(); el.querySelector('#acc-un [name=n]')?.focus(); },
    unab: () => { nameEdit = false; draw(); },
    unvorschlag: b => { const i = el.querySelector('#acc-un [name=n]'); if (i) { i.value = b.dataset.n; i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); } },
    leavecomm: async () => {
      if (!await confirmDialog('Community verlassen? Profil, Profilbild, Beiträge, Kommentare, Reaktionen, geteilte Pläne, Challenges und Live-Status werden gelöscht. Du wirst danach nicht automatisch wieder eingetragen.', { ok: 'Verlassen & löschen', danger: true })) return;
      busy = 'comm'; draw();
      try { const errs = await (await import('./community.js')).leaveCommunity(); toast(errs.length ? `Teilweise gelöscht (nicht: ${errs.join(', ')}).` : 'Du hast die Community verlassen.', { type: errs.length ? 'err' : 'ok' }); }
      catch (e) { toast(errText(e), { type: 'err' }); }
      busy = ''; draw();
    },
    rejoin: async () => {
      busy = 'comm'; draw();
      try { const r = await (await import('../core/communityauto.js')).communityAutomatisch({ beitreten: true }); toast(r ? 'Willkommen zurück in der Community!' : 'Hat nicht geklappt. Bitte später erneut versuchen.', { type: r ? 'ok' : 'err' }); }
      catch (e) { toast(errText(e), { type: 'err' }); }
      busy = ''; draw();
    },
    logout: async () => {
      if (store.status.pending && !await confirmDialog(`${store.status.pending} Änderung(en) sind noch nicht hochgeladen und gehen beim Abmelden auf diesem Gerät verloren. Trotzdem abmelden?`, { ok: 'Abmelden', danger: true })) return;
      signOut('logout', 'Abgemeldet. Deine Daten bleiben im Konto.');
    },
    logoutall: async () => {
      if (!await confirmDialog('Auf allen Geräten abmelden? Du musst dich danach überall neu anmelden.', { ok: 'Überall abmelden' })) return;
      signOut('all', 'Auf allen Geräten abgemeldet.');
    },
    delete: async () => {
      if (!await confirmDialog('Konto mit allen Trainings-, Ernährungs- und Gesundheitsdaten endgültig löschen? Tipp: vorher das Konto exportieren.', { ok: 'Weiter', danger: true })) return;
      if (!await confirmDialog('Letzte Bestätigung: Konto und alle Daten jetzt endgültig löschen?', { ok: 'Endgültig löschen', danger: true, title: 'Konto löschen' })) return;
      signOut('delete', 'Konto und alle Daten gelöscht.');
    },
    export: async () => {
      try { const d = await (await server()).exportieren(); const r = await saveFile(`strivon-konto-${localDate()}.json`, JSON.stringify(d, null, 2)); toast(r === 'saved' ? 'Export gespeichert.' : r === 'copied' ? 'Export in die Zwischenablage kopiert.' : 'Export nicht möglich.', { type: r === 'failed' ? 'err' : 'ok' }); }
      catch (e) { toast(errText(e), { type: 'err' }); }
    }
  });
  const onFind = async e => {
    if (e.target.id !== 'acc-find') return;
    const an = e.target.checked; busy = 'find'; draw();
    try {
      await (await server()).auffindbarSetzen(an);
      if (cap.server?.user) cap.server.user.auffindbar = an;
      toast(an ? 'Freunde können dich jetzt finden.' : 'Du erscheinst nicht mehr in der Freunde-Suche.', { type: 'ok' });
    } catch (err) { toast(errText(err), { type: 'err' }); }
    busy = ''; draw();
  };
  const onName = async e => {
    if (e.target.id !== 'acc-un') return;
    e.preventDefault();
    const n = benutzernameNorm(e.target.querySelector('[name=n]').value);
    const f = benutzernameFehler(n);
    if (f) { toast(f, { type: 'err' }); return; }
    busy = 'name'; draw();
    try {
      const r = await (await server()).benutzernameSetzen(n);
      if (cap.server?.user) cap.server.user.benutzername = r.benutzername;
      const so = store.meta('social', null); if (so?.handle) store.setMeta('social', { ...so, handle: r.benutzername });
      nameEdit = false; toast(`Dein Benutzername ist jetzt @${r.benutzername}.`, { type: 'ok' });
    } catch (err) { toast(errText(err), { type: 'err' }); }
    busy = ''; draw();
  };
  // Beim Tippen prüfen: Regeln sofort, „frei/vergeben“ kurz danach über den Server (mit freiem Vorschlag). Kein @ nötig.
  let unT = 0, unAbort = null;
  const onUnInput = e => {
    if (e.target.name !== 'n' || !e.target.closest('#acc-un')) return;
    const inp = e.target; if (inp.value.includes('@')) inp.value = inp.value.replace(/@/g, '');
    const out = el.querySelector('#acc-un-c'); if (!out) return;
    const n = benutzernameNorm(inp.value), f = benutzernameFehler(n);
    clearTimeout(unT); unAbort?.abort(); out.className = 'tiny cf-check';
    if (f) { out.textContent = f; out.classList.add('err'); return; }
    if (n === u0()?.benutzername) { out.textContent = 'Das ist dein aktueller Benutzername.'; return; }
    out.textContent = 'Wird geprüft …';
    unT = setTimeout(async () => {
      const ctl = unAbort = new AbortController();
      try {
        const r = await (await server()).benutzernamePruefen(n, { signal: ctl.signal });
        if (ctl.signal.aborted || !out.isConnected) return;
        if (r.frei) { out.innerHTML = `${icon('check', 'width="12" height="12"')} @${esc(r.name)} ist frei.`; out.classList.add('ok'); }
        else { out.innerHTML = `${esc(r.fehler || 'Schon vergeben.')}${r.vorschlag ? ` Frei wäre z. B. <button type="button" class="linkbtn" data-act="unvorschlag" data-n="${esc(r.vorschlag)}">@${esc(r.vorschlag)}</button>` : ''}`; out.classList.add('err'); }
      } catch (err) { if (err?.code !== 'cancelled' && out.isConnected) out.textContent = ''; }
    }, 350);
  };
  const u0 = () => cap.server?.user;
  el.addEventListener('input', onUnInput);
  el.addEventListener('change', onFind);
  el.addEventListener('submit', onName);
  const offS = store.on(c => { if (c === 'status') draw(); });
  const onCap = () => { draw(); load(); };
  document.addEventListener('athvx:cap', onCap);
  draw(); load();
  return () => { off(); offS(); clearTimeout(unT); el.removeEventListener('input', onUnInput); el.removeEventListener('change', onFind); el.removeEventListener('submit', onName); document.removeEventListener('athvx:cap', onCap); };
}

/** Kurztext für Profil und Einstellungen. */
export function accountSummary() {
  const st = store.status;
  if (standalone()) {
    const u = cap.server?.user;
    if (u && st.mode === 'cloud') return { mode: 'cloud', text: `Dein STRIVON-Konto${u.email ? ` (${u.email})` : ''} – verschlüsselt gespeichert, auf allen Geräten gleich. ${st.pending ? `${st.pending} Änderung(en) warten auf Upload.` : 'Alles synchronisiert.'}` };
    if (accountsAvailable()) return { mode: 'local', text: 'Deine Daten sind nur auf diesem Gerät. Mit einem kostenlosen Konto sind sie auf all deinen Geräten gleich.', login: true };
    return { mode: 'local', text: 'Deine Daten bleiben auf diesem Gerät. Sichere sie ab und zu per Export.' };
  }
  if (st.mode === 'cloud') return { mode: 'cloud', text: `Private Ablage in deinem Claude-Konto. ${st.pending ? `${st.pending} Änderung(en) warten auf Upload.` : 'Alles synchronisiert.'}` };
  return { mode: 'local', text: 'Ohne Anmeldung über Claude bleiben Daten in diesem Browser. Für Geräte-Sync STRIVON angemeldet in Claude öffnen.' };
}
