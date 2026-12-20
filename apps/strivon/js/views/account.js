// Konto auf der eigenen Webseite (Dienst strivon-api): Anmeldung mit Apple, Google oder E-Mail-Code,
// Konto-Verwaltung, tägliche Coach-Nachricht (Push) und Health-Import per iOS-Kurzbefehl.
// Ehrlich: Was der Server nicht eingerichtet hat, wird nicht angeboten. Ohne Konto funktioniert alles lokal.
import { icon, esc, toast, confirmDialog, WORDMARK } from '../ui.js';
import { store } from '../store.js';
import { cap, standalone, refreshAccount, accountsAvailable, saveFile } from '../platform.js';
import { profile } from '../app.js';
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
  push_denied: 'Benachrichtigungen sind für STRIVON nicht erlaubt (Einstellungen des Browsers bzw. iPhones).'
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
export async function afterLogin(bar) {
  const settled = cloudSettled();
  await refreshAccount();
  bar?.set(0.6, 'Deine Daten werden geladen …').creep(0.9, 4000);
  await settled;
  if (bar) await bar.done();
  toast(cap.server?.user?.email ? `Angemeldet als ${cap.server.user.email}` : 'Angemeldet.', { type: 'ok' });
  go(profile() ? 'today' : 'onboarding');
}

// ------------------------------------------------------------------ Anmeldeseite (#anmelden)
export function loginView(el) {
  let step = 'start', email = '', info = null, busy = false, error = lastLoginError ? errText({ code: lastLoginError }) : null;
  lastLoginError = null;
  const providers = () => cap.server?.providers || {};

  const draw = () => {
    if (!cap.resolved) { el.innerHTML = `<div class="login"><div class="login-load"></div></div>`; loadingBar(el.querySelector('.login-load'), { label: 'Verbindung wird geprüft …', delay: 150 }); return; }
    if (cap.uid) { go(profile() ? 'today' : 'onboarding'); return; }
    if (!accountsAvailable()) { go('onboarding'); return; }
    const p = providers();
    el.innerHTML = `<div class="login">
      <div class="login-head"><div class="wordmark">${WORDMARK}</div>
        <h1>${step === 'code' ? 'Code eingeben' : step === 'email' ? 'Mit E-Mail fortfahren' : 'Willkommen'}</h1>
        <p class="muted">${step === 'code' ? `Wir haben einen Code an <b>${esc(email)}</b> geschickt${info?.gueltig_min ? ` – gültig ${info.gueltig_min} Minuten` : ''}.` : step === 'email' ? 'Wir schicken dir einen Anmeldecode. Kein Passwort nötig.' : 'Melde dich an, damit dein Training auf all deinen Geräten gleich ist.'}</p></div>
      ${error ? `<p class="note warn" role="alert">${esc(error)}</p>` : ''}
      <div class="login-btns">${step === 'start' ? `
        ${p.apple ? `<button class="btn block login-apple" data-act="apple">${APPLE}Mit Apple fortfahren</button>` : ''}
        ${p.google ? `<button class="btn block login-google" data-act="google">${GOOGLE}Mit Google fortfahren</button>` : ''}
        ${p.email ? `<button class="btn block" data-act="email">${icon('mail')}Mit E-Mail fortfahren</button>` : ''}`
        : step === 'email' ? `<form id="lf-mail" class="stack" novalidate>
          <input class="input" type="email" name="email" autocomplete="email" inputmode="email" placeholder="name@beispiel.de" aria-label="E-Mail-Adresse" value="${esc(email)}" required>
          <button class="btn primary block" ${busy ? 'disabled' : ''}>${busy ? 'Wird gesendet …' : 'Code senden'}</button></form>
          <button class="btn ghost block" data-act="back">Andere Anmeldung wählen</button>`
        : `<form id="lf-code" class="stack" novalidate>
          <input class="input login-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="Code" aria-label="Anmeldecode" required>
          <button class="btn primary block" ${busy ? 'disabled' : ''}>${busy ? 'Wird geprüft …' : 'Anmelden'}</button></form>
          <div class="row" style="justify-content:center"><button class="btn ghost small" data-act="resend">Neuen Code senden</button><button class="btn ghost small" data-act="email">Andere Adresse</button></div>`}
      </div>
      <div class="login-load"></div>
      <a class="login-skip" href="#onboarding" data-act="skip">Ohne Konto ausprobieren</a>
      <p class="tiny login-legal">Ohne Konto bleiben deine Daten nur in diesem Browser. Mit Konto speichern wir sie verschlüsselt auf unserem Server und geben sie an niemanden weiter. Mehr unter <a href="#help-legal">Datenschutz</a>.</p>
    </div>`;
    el.querySelector('input')?.focus();
  };

  const sendCode = async () => {
    busy = true; error = null; draw();
    try { info = await (await server()).emailStart(email); step = 'code'; }
    catch (e) { error = errText(e); }
    busy = false; draw();
  };
  el.addEventListener('submit', async e => {
    e.preventDefault();
    if (busy) return;
    if (e.target.id === 'lf-mail') {
      email = e.target.email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { error = ERR.email; draw(); return; }
      sendCode();
    }
    if (e.target.id === 'lf-code') {
      const code = e.target.code.value.replace(/\s+/g, '');
      if (!code) return;
      busy = true; error = null; draw();
      const bar = loadingBar(el.querySelector('.login-load'), { label: 'Anmeldung …' });
      try { await (await server()).emailPruefen(email, code); await afterLogin(bar); }
      catch (err) { bar.remove(); busy = false; error = errText(err); draw(); }
    }
  });
  const off = delegate(el, {
    apple: async () => { (await server()).anmelden('apple'); },
    google: async () => { (await server()).anmelden('google'); },
    email: () => { step = 'email'; error = null; draw(); },
    back: () => { step = 'start'; error = null; draw(); },
    resend: () => sendCode(),
    skip: () => { try { sessionStorage.setItem('strivon.ohneKonto', '1'); } catch { /* */ } }
  });
  const onCap = () => { if (step === 'start' && !busy) draw(); };
  document.addEventListener('athvx:cap', onCap);
  draw();
  return () => { off(); document.removeEventListener('athvx:cap', onCap); };
}

/** Ziel für „Kostenlos starten“: erst Anmeldung (wenn der Server Konten anbietet), dann die Fragen. */
export function startTarget() {
  let skipped = false; try { skipped = sessionStorage.getItem('strivon.ohneKonto') === '1'; } catch { /* */ }
  return standalone() && !cap.uid && !skipped && (!cap.resolved || accountsAvailable()) ? 'anmelden' : 'onboarding';
}

// ------------------------------------------------------------------ Konto-Seite (#konto)
const fmtDate = iso => iso ? new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–';
const PROV = { google: 'Google', apple: 'Apple', email: 'E-Mail-Code' };

export function accountView(el) {
  let push = null, pushErr = null, health = null, newToken = null, busy = '';
  const load = async () => {
    if (!cap.uid || !cap.server) return;
    const S = await server();
    await Promise.all([
      cap.server.push?.vapid_public_key && (async () => { try { push = await S.pushStand(); pushErr = null; } catch (e) { push = null; pushErr = errText(e); } draw(); })(),
      cap.server.health_import && (async () => { try { health = await S.healthToken(); } catch { health = null; } draw(); })()
    ]);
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
    el.innerHTML = `${pageHead('Konto', esc(u.email || u.name || ''), '', { r: 'profile', label: 'Profil' })}
      <div class="card"><div class="row between"><h3>Angemeldet</h3><span class="pill acc">${icon('cloud', 'width="12" height="12"')} Sync an</span></div>
        <p class="small muted" style="margin-top:6px">${u.name ? `${esc(u.name)} · ` : ''}${esc(u.email || '')}${u.anbieter ? ` · über ${esc(PROV[u.anbieter] || u.anbieter)}` : ''}</p>
        <p class="small" style="margin-top:8px">${st.loading ? 'Synchronisiert gerade …' : st.pending ? `${st.pending} Änderung(en) warten auf Upload.` : 'Alles synchronisiert.'}${st.lastSync ? ` Zuletzt: ${new Date(st.lastSync).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}</p>
        ${st.error ? `<p class="note warn" style="margin-top:6px">${esc(st.error)}</p>` : ''}
        <div class="row" style="margin-top:12px"><button class="btn small" data-act="sync">${icon('refresh')}Jetzt synchronisieren</button><button class="btn small" data-act="logout">${icon('logout')}Abmelden</button></div></div>

      ${s.push?.vapid_public_key ? `<div class="card" style="margin-top:12px"><div class="row between"><h3>Tägliche Coach-Nachricht</h3>${push?.server?.aktiv ? '<span class="pill acc">An</span>' : '<span class="pill">Aus</span>'}</div>
        <p class="small muted" style="margin-top:6px">Einmal am Tag eine kurze Nachricht vom Coach: was heute ansteht und ein Tipp. Auf dem iPhone nur in der installierten App (Home-Bildschirm, ab iOS 16.4).</p>
        ${pushErr ? `<p class="note warn" style="margin-top:6px">${esc(pushErr)}</p>` : ''}
        <div class="row" style="margin-top:10px"><label class="row nowrap small">Uhrzeit <input class="input" type="time" id="push-t" value="${esc(time)}" style="width:120px"></label>
          ${push?.server?.aktiv ? `<button class="btn small primary" data-act="pushon">Speichern</button><button class="btn small" data-act="pushtest">Test senden</button><button class="btn small ghost" data-act="pushoff">Ausschalten</button>` : `<button class="btn small primary" data-act="pushon" ${busy === 'push' ? 'disabled' : ''}>${icon('bell')}Einschalten</button>`}</div></div>` : ''}

      ${s.health_import ? `<div class="card" id="kurzbefehl" style="margin-top:12px"><h3>Apple Health &amp; Garmin automatisch</h3>
        <p class="small muted" style="margin-top:6px">Eine Web-App kann Apple Health nicht direkt lesen. Ein Kurzbefehl auf dem iPhone schickt deine Tageswerte (Schritte, Schlaf, Ruhepuls, HRV, Gewicht, Trainings) einmal am Tag an dein Konto. Garmin-Werte kommen mit, wenn die Garmin-App in Apple Health schreibt.</p>
        ${newToken ? `<div class="note ok" style="margin-top:10px"><b>Dein Import-Schlüssel</b> (wird nur jetzt angezeigt):<code class="token">${esc(newToken.token)}</code><button class="btn small" data-act="copytoken">${icon('copy')}Kopieren</button></div>` : ''}
        <p class="small" style="margin-top:8px">${health?.aktiv ? `Schlüssel aktiv seit ${fmtDate(health.erstellt)} · zuletzt benutzt: ${fmtDate(health.zuletzt_benutzt)}` : 'Noch kein Schlüssel erzeugt.'}</p>
        <div class="row" style="margin-top:10px"><button class="btn small primary" data-act="tokennew">${health?.aktiv ? 'Neuen Schlüssel erzeugen' : 'Schlüssel erzeugen'}</button>${health?.aktiv ? '<button class="btn small ghost" data-act="tokenrevoke">Widerrufen</button>' : ''}</div>
        <details class="faq" style="margin-top:10px"><summary>So richtest du den Kurzbefehl ein</summary><ol class="small" style="margin:8px 0 0 18px;display:grid;gap:6px">
          <li>App <b>Kurzbefehle</b> → Automation → <b>+</b> → <b>Tageszeit</b> (z. B. 21:30, täglich) → „Sofort ausführen“.</li>
          <li>„<b>Health-Samples suchen</b>“: Schritte (heute, Summe), Ruhepuls (letzter), Herzfrequenzvariabilität (Durchschnitt), Gewicht und Körperfettanteil (letzter), Schlafanalyse „Geschlafen“ (Summe, Stunden).</li>
          <li>„<b>Inhalte von URL abrufen</b>“: URL <code>${esc(location.origin)}/konto/health</code>, Methode <b>POST</b>, Header <code>Authorization</code> = <code>Bearer</code> + Leerzeichen + dein Schlüssel, Hauptteil <b>JSON</b>: <code>datum</code> (heute), <code>schritte</code>, <code>schlaf_h</code>, <code>ruhepuls</code>, <code>hrv</code>, <code>gewicht</code>, <code>koerperfett</code> – jeweils als Zahl.</li>
          <li>Einmal von Hand ausführen – die Antwort zeigt, was übernommen wurde. Werte, die du in STRIVON selbst geändert hast, werden nicht überschrieben.</li></ol></details></div>` : ''}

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
    go(profile() ? 'profile' : 'welcome');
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
      try { await (await server()).pushAbonnieren({ uhrzeit: t }); toast(`Coach-Nachricht täglich um ${t}.`, { type: 'ok' }); } catch (e) { toast(errText(e), { type: 'err', ms: 6000 }); }
      busy = ''; load();
    },
    pushoff: async () => { try { await (await server()).pushKuendigen(); toast('Coach-Nachricht aus.', { type: 'ok' }); } catch (e) { toast(errText(e), { type: 'err' }); } load(); },
    pushtest: async () => { try { await (await server()).pushTest(); toast('Testnachricht gesendet.', { type: 'ok' }); } catch (e) { toast(errText(e), { type: 'err' }); } },
    tokennew: async () => {
      if (health?.aktiv && !await confirmDialog('Neuen Schlüssel erzeugen? Der alte wird sofort ungültig – den Kurzbefehl musst du dann anpassen.', { ok: 'Neu erzeugen' })) return;
      try { newToken = await (await server()).healthTokenNeu(); draw(); } catch (e) { toast(errText(e), { type: 'err' }); } load();
    },
    tokenrevoke: async () => {
      if (!await confirmDialog('Schlüssel widerrufen? Der Kurzbefehl kann danach nichts mehr senden.', { ok: 'Widerrufen', danger: true })) return;
      try { await (await server()).healthTokenWiderrufen(); newToken = null; toast('Schlüssel widerrufen.', { type: 'ok' }); } catch (e) { toast(errText(e), { type: 'err' }); } load();
    },
    copytoken: async () => { try { await navigator.clipboard.writeText(newToken.token); toast('Schlüssel kopiert.', { type: 'ok' }); } catch { toast('Kopieren nicht möglich – bitte markieren.', { type: 'err' }); } }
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
