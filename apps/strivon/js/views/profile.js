// Profil, Einstellungen, Integrationen, Datenschutz & Datenexport, Fortschritt, Hilfe & Rechtliches
// (Kap. 41–50). Statusangaben sind ehrlich: nicht verfügbare Anbieter werden als solche benannt.
import { icon, esc, openSheet, toast, confirmDialog, readFile } from '../ui.js';
import { store, COLLS } from '../store.js';
import { app, prefs, setPrefs, applyA11y, profile, plan, doneSessions, activities, consent, setConsent, CONSENTS, CONSENT_VERSION, mod, grantXP, ENGINE_VERSION } from '../app.js';
import { localDate, addDays, startOfWeek, uid, parseNum, round } from '../core/util.js';
import { fmtNum, fmtDuration } from '../core/units.js';
import { sessionSummary, computePRs, STATS_VERSION } from '../core/stats.js';
import { totalXP, levelFor, streak, BADGES, XP_RULES, DAILY_CAP } from '../core/xp.js';
import { RECOVERY_VERSION } from '../core/recovery.js';
import { GOALS, LEVELS } from '../core/plan.js';
import { cap, saveFile, loadLegal, standalone, accountsAvailable, native, pushAvailable } from '../platform.js';
import { pageHead, delegate, syncDetails } from './common.js';
import { go } from '../main.js';
import { loadingBar } from '../loader.js';
import { accountSummary } from './account.js';
import { premiumStatus, redeemSheet } from './premium.js';
import { isWebBuild, isInstalled, installGuideHTML, onPwaChange, promptInstall } from '../pwa.js';

export const APP_VERSION = '1.0.0';

// ------------------------------------------------------------------ Profil-Übersicht
export function profileView(el) {
  const draw = () => {
    const pr = profile(); const xp = totalXP(store.all('xp')); const lv = levelFor(xp);
    const st = store.status;
    const name = store.meta('social', {})?.display_name;
    el.innerHTML = `${pageHead(name ? esc(name) : 'Profil', pr ? `${esc(GOALS[pr.goal] || '')} · ${esc(LEVELS[pr.experience] || '')} · ${pr.days} × ${pr.minutes} min` : '')}
      ${(() => { const ps = premiumStatus(); return `<section class="card pm-card ${ps.premium ? 'is-on' : ''}"><div class="row between"><span class="kicker">${icon('spark', 'width="14" height="14"')} STRIVON Premium</span><span class="pill ${ps.premium ? 'acc' : ''}">${esc(ps.title)}</span></div>
        <p class="small muted" style="margin-top:6px">${esc(ps.text)}</p><div class="row" style="margin-top:10px"><a class="btn small ${ps.premium ? '' : 'primary'}" href="#premium">Premium ansehen</a>${native() ? '' : '<button class="btn small ghost" data-act="code" type="button">Code aktivieren</button>'}</div></section>`; })()}
      ${mod('gamification') ? `<a class="card link row" href="#progress"><span class="avatar">${lv.level}</span><span class="grow"><b>Level ${lv.level}</b> · ${fmtNum(xp, 0)} XP<br><span class="hbar" style="display:block;margin-top:6px"><i style="width:${Math.round(lv.progress * 100)}%"></i></span></span>${icon('right')}</a>` : ''}
      ${(() => { const a = accountSummary(); return `<div class="card" style="margin-top:12px"><div class="row between"><h3>${standalone() ? 'Konto &amp; Sync' : 'Speicher &amp; Sync'}</h3>${a.mode === 'cloud' ? `<span class="pill acc">${icon('cloud', 'width="12" height="12"')} Konto</span>` : `<span class="pill">${icon('offline', 'width="12" height="12"')} Nur dieses Gerät</span>`}</div>
        <p class="small muted" style="margin-top:6px">${esc(a.text)}${st.lastSync && a.mode === 'cloud' ? ` Zuletzt: ${new Date(st.lastSync).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}</p>
        ${st.error ? `<p class="note warn" style="margin-top:6px">${esc(st.error)}</p>` : ''}
        ${a.login ? `<a class="btn primary small" href="#anmelden" style="margin-top:10px">Anmelden oder Konto erstellen</a>` : ''}
        ${standalone() && cap.server?.user ? `<a class="btn small" href="#konto" style="margin-top:10px">${icon('user')}Konto verwalten</a>` : ''}</div>`; })()}
      <div class="list card" style="margin-top:12px">
        ${native() ? '' : `<button class="li" data-act="code" type="button"><span class="thumb">${icon('spark')}</span><span class="grow"><span class="ttl">Code aktivieren</span><br><span class="sub">STRIVON Premium mit einem Code freischalten</span></span>${icon('right')}</button>`}
        ${[['progress', 'trophy', 'Fortschritt & Erfolge', 'XP, Abzeichen, Serie, Jahresrückblick'], ['health', 'heart', 'Gesundheit & Körper', 'Schlaf, Ruhepuls, HRV, Gewicht, Fortschrittsfotos'], ['applehealth', 'heart', 'Mit Apple Health verbinden', native() ? 'Schritte, Schlaf, Puls, Gewicht, Trainings – direkt vom iPhone' : 'Schritte, Schlaf, Puls, Gewicht, Trainings – täglich automatisch'], ['verbindungen', 'link', 'Apps & Geräte verbinden', 'Strava, Garmin (über Strava), Polar, WHOOP, Oura, Fitbit, Withings'], ['datenimport', 'upload', 'Daten importieren', 'Apple-Health-Export, FIT/GPX/TCX-Dateien, Strava-Export'], ['onboarding', 'edit', 'Ziele & Plan-Angaben', 'Ziel, Tage, Zeit, Ausrüstung, Einschränkungen'], ['orte', 'pin', 'Trainingsorte', 'Studio, Zuhause, Hotel – Ausrüstung je Ort'], ['planimport', 'upload', 'Eigenen Plan übernehmen', 'Aus Text, Diktat oder Foto'], ['laufziel', 'run', 'Laufziel', 'Distanz, Zielzeit, Termin → Laufplan'], ['einstellungen', 'settings', 'Einstellungen', 'Einheiten, Module, Training, Barrierefreiheit'], ['integrations', 'grid', 'Alle Integrationen', 'Status jeder Anbindung'], ['privacy', 'shield', 'Datenschutz & Daten', 'Einwilligungen, Export, Löschen'], ['help', 'help', 'Hilfe & Rechtliches', 'FAQ, Support, Impressum'], ...(isWebBuild() && !isInstalled() ? [['install', 'download', 'App auf dem Handy installieren', 'Ohne App Store – direkt auf den Home-Bildschirm']] : [])].map(([r, ic, t, d]) => `<a class="li" href="#${r}"><span class="thumb">${icon(ic)}</span><span class="grow"><span class="ttl">${t}</span><br><span class="sub">${d}</span></span>${icon('right')}</a>`).join('')}</div>
      <p class="tiny" style="margin-top:14px">STRIVON ${APP_VERSION} · Training kostenlos, Premium für Ernährung und Community · kein Medizinprodukt</p>`;
  };
  draw();
  const off = store.on(c => { if (c === 'status' || c === 'xp' || c === 'meta') draw(); });
  const offCode = delegate(el, { code: () => { if (!native()) redeemSheet(); } });
  return () => { off(); offCode(); };
}

// ------------------------------------------------------------------ Einstellungen
export function settings(el) {
  const draw = () => {
    const p = prefs();
    const sw = (k, label, sub = '', checked = p[k]) => `<label class="switch"><span>${label}${sub ? `<br><span class="tiny">${sub}</span>` : ''}</span><input type="checkbox" data-p="${k}" ${checked ? 'checked' : ''}></label>`;
    el.innerHTML = `${pageHead('Einstellungen', '', '', { r: 'profile', label: 'Profil' })}
      <div class="card stack"><h3>Design</h3>
        <div class="seg" role="group" aria-label="Design" style="justify-self:start">${[['dark', 'Dunkel'], ['light', 'Hell'], ['system', 'Wie System']].map(([k, l]) => `<button type="button" data-theme-opt="${k}" aria-pressed="${(p.theme || 'dark') === k}">${l}</button>`).join('')}</div>
        <p class="tiny">Standard ist Dunkel. „Wie System“ folgt der Hell/Dunkel-Einstellung deines Geräts.</p></div>
      <div class="card stack" style="margin-top:12px"><h3>Einheiten</h3>
        <div class="row between"><span>Gewicht</span><div class="seg">${['kg', 'lb'].map(u => `<button data-act="unit" data-k="units" data-v="${u}" aria-pressed="${p.units === u}">${u}</button>`).join('')}</div></div>
        <div class="row between"><span>Distanz</span><div class="seg">${['km', 'mi'].map(u => `<button data-act="unit" data-k="dist" data-v="${u}" aria-pressed="${p.dist === u}">${u}</button>`).join('')}</div></div>
        <p class="tiny">Gespeichert wird intern immer in kg/m – Umschalten verändert keine Daten.</p></div>
      <div class="card stack" style="margin-top:12px"><h3>Module</h3><p class="tiny">Ausgeschaltete Bereiche verschwinden aus Navigation und Dashboard; Daten bleiben erhalten.</p>
        ${[['nutrition', 'Ernährung'], ['endurance', 'Ausdauer'], ['health', 'Gesundheit & Erholung'], ['coach', 'STRIVON-Coach'], ['community', 'Community'], ['gamification', 'XP, Level & Abzeichen']].map(([k, l]) => `<label class="switch"><span>${l}</span><input type="checkbox" data-mod="${k}" ${p.modules[k] !== false ? 'checked' : ''}></label>`).join('')}
        <a class="btn small ghost" href="#today">Dashboard anpassen (auf „Heute“ → Bearbeiten)</a></div>
      ${p.modules.coach !== false ? `<div class="card stack" style="margin-top:12px"><h3>STRIVON-Coach</h3>
        ${sw('coachBuddy', 'Coach anzeigen', 'Die Figur gibt dir auf den Seiten kurze Tipps; antippen öffnet den Chat.', p.coachBuddy !== false)}
        <div class="stack" style="gap:6px"><span>Position</span><div class="seg" role="group" aria-label="Position der Coach-Figur">${[['auto', 'Wechselnd'], ['bl', 'Unten links'], ['tr', 'Oben rechts']].map(([k, l]) => `<button type="button" data-coach-pos="${k}" aria-pressed="${(p.coachPos === 'bl' || p.coachPos === 'tr' ? p.coachPos : 'auto') === k}">${l}</button>`).join('')}</div><span class="tiny">Wechselnd: Ich tauche auf jeder Seite woanders auf. Unten links / Oben rechts: fester Platz.</span></div>
        <button type="button" class="btn small ghost" data-coach-tour style="justify-self:start">${icon('play')}Einführung nochmal ansehen</button></div>` : ''}
      <div class="card stack" style="margin-top:12px"><h3>Training</h3>
        ${sw('rir', 'RIR erfassen', 'Wiederholungen in Reserve')}${sw('rpe', 'Gesamt-RPE abfragen')}
        ${sw('autoRest', 'Pausentimer automatisch starten')}
        <label class="field"><span>Standardpause (Sekunden)</span><input class="input" type="number" min="15" max="600" step="15" data-n="restDefault" value="${p.restDefault}"></label>
        ${sw('haptics', 'Vibration', 'falls vom Gerät unterstützt')}${sw('audioCues', 'Sprachansage „Pause vorbei“', cap.tts ? '' : 'Sprachausgabe hier nicht verfügbar')}${sw('voice', 'Spracheingabe anbieten', cap.dictation ? '' : 'Diktat hier nicht verfügbar')}</div>
      <div class="card stack" style="margin-top:12px"><h3>Studio (Scheibenrechner)</h3>
        <label class="field"><span>Langhantelstange (kg)</span><input class="input" inputmode="decimal" data-n="bar" value="${fmtNum(p.bar)}"></label>
        <p class="small">Scheiben (kg × Anzahl gesamt, also beide Seiten):</p>
        <div class="list">${p.plates.map((pl, i) => `<div class="li static" data-i="${i}"><span class="grow">${fmtNum(pl.w, 2)} kg</span><input class="input" type="number" min="0" max="40" step="2" value="${pl.n}" data-plate style="width:90px" aria-label="Anzahl ${fmtNum(pl.w, 2)} kg"><button class="btn icon small ghost" data-act="rmplate" aria-label="Entfernen">${icon('x')}</button></div>`).join('')}</div>
        <div class="row nowrap"><input class="input" id="np-w" inputmode="decimal" placeholder="Gewicht kg"><button class="btn small" data-act="addplate">${icon('plus')}Scheibe</button></div>
        <p class="tiny">Hinweis: Im Rechner wird je Seite die Hälfte der Gesamtanzahl verwendet.</p></div>
      <div class="card stack" style="margin-top:12px"><h3>Barrierefreiheit</h3>
        ${sw('reduceMotion', 'Bewegung reduzieren', 'Keine automatischen 3D-Animationen, weniger Übergänge')}
        <p class="tiny">Beide Designs haben hohen Kontrast (Text mindestens 4,5:1). Schriftgröße folgt den Browser-Einstellungen (Zoom bis 200 % unterstützt).</p></div>`;
  };
  draw();
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-theme-opt]'); if (b) { setPrefs({ theme: b.dataset.themeOpt }); draw(); }
    const cp = e.target.closest('[data-coach-pos]'); if (cp) { setPrefs({ coachPos: cp.dataset.coachPos }); draw(); toast('Gespeichert.', { ms: 1200 }); }
    if (e.target.closest('[data-coach-tour]')) import('../coachtour.js').then(m => m.startTour({ force: true }));
  });
  el.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.p) { setPrefs({ [t.dataset.p]: t.checked }); if (t.dataset.p === 'reduceMotion') applyA11y(); toast('Gespeichert.', { ms: 1200 }); }
    if (t.dataset.mod) { setPrefs({ modules: { ...prefs().modules, [t.dataset.mod]: t.checked } }); toast('Gespeichert.', { ms: 1200 }); }
    if (t.dataset.n) { const v = parseNum(t.value); if (v == null) return; const lim = t.dataset.n === 'bar' ? [0, 50] : [15, 600]; if (v < lim[0] || v > lim[1]) { toast('Wert außerhalb des Bereichs.', { type: 'err' }); return; } setPrefs({ [t.dataset.n]: v }); toast('Gespeichert.', { ms: 1200 }); }
    if (t.matches('[data-plate]')) { const i = Number(t.closest('[data-i]').dataset.i); const pl = prefs().plates.map(x => ({ ...x })); pl[i].n = Math.max(0, Math.min(40, Math.round(Number(t.value) || 0))); setPrefs({ plates: pl }); }
  });
  const off = delegate(el, {
    unit: b => { setPrefs({ [b.dataset.k]: b.dataset.v }); draw(); },
    rmplate: b => { const i = Number(b.closest('[data-i]').dataset.i); setPrefs({ plates: prefs().plates.filter((_, j) => j !== i) }); draw(); },
    addplate: () => { const w = parseNum(el.querySelector('#np-w').value); if (!(w > 0 && w <= 50)) { toast('Scheibengewicht 0–50 kg.', { type: 'err' }); return; } setPrefs({ plates: [...prefs().plates, { w, n: 2 }].sort((a, b) => b.w - a.w) }); draw(); }
  });
  return () => off();
}

// ------------------------------------------------------------------ Integrationen
const PROVIDERS = [
  { g: 'Verfügbar', items: [
    ['GPX-/TCX-Import', 'ok', 'Aktivitäten aus Uhren und Apps importieren (Garmin, Polar, Suunto, Coros, Strava u. a. bieten GPX/TCX-Export).', 'endurance'],
    ['Manuelle Erfassung', 'ok', 'Training, Ernährung, Ausdauer und Tageswerte (Schlaf, Ruhepuls, HRV, Gewicht).'],
    ['Datenexport', 'ok', 'Alle Daten als JSON/CSV, Aktivitäten als GPX.', 'privacy']] },
  { g: standalone() ? 'Über den STRIVON-Server (Webseite)' : 'Abhängig von der Claude-Umgebung', items: [
    ['Konto-Speicher & Sync', () => cap.db ? 'ok' : 'off', () => cap.db ? (standalone() ? 'Aktiv: verschlüsselt auf unserem Server, auf all deinen Geräten gleich.' : 'Aktiv: private Ablage in deinem Claude-Konto.') : (standalone() ? (accountsAvailable() ? 'Nicht angemeldet: Daten bleiben in diesem Browser. Anmelden unter Profil › Konto & Sync.' : 'Auf diesem Server nicht eingerichtet: Daten bleiben in diesem Browser.') : 'Nicht aktiv: STRIVON läuft lokal in diesem Browser.'), () => standalone() && accountsAvailable() ? (cap.uid ? 'konto' : 'anmelden') : null],
    ['KI-Antworten des STRIVON-Coach, Foto-, Etikett- und Texterfassung', () => cap.sample ? 'ok' : 'off', () => cap.sample ? (standalone() ? 'Verfügbar. Jede Anfrage nur auf deine Aktion; Fotos und Inhalte werden auf unserem Server nicht gespeichert.' : 'Verfügbar. Jede Anfrage nur auf deine Aktion, mit deinem Claude-Kontingent.') : (standalone() ? (cap.server?.ki ? 'Nach der Anmeldung verfügbar.' : 'Auf diesem Server nicht eingerichtet.') : 'Nur wenn STRIVON angemeldet in Claude geöffnet ist.')],
    ...(standalone() ? [
      ['Tägliche Coach-Nachricht (Push)', () => cap.uid && pushAvailable() ? 'ok' : 'off', () => pushAvailable() ? (cap.uid ? (native() ? 'Einschalten unter Profil › Konto (Uhrzeit wählbar). Kommt als Mitteilung aufs iPhone.' : 'Einschalten unter Profil › Konto (Uhrzeit wählbar). iPhone: nur als installierte App.') : 'Nach der Anmeldung verfügbar.') : 'Auf diesem Server nicht eingeschaltet.', () => cap.uid ? 'konto' : null],
      ['Apple Health & Apple Watch', () => cap.server?.health_import ? (cap.uid ? 'connect' : 'off') : 'off', () => cap.server?.health_import ? (cap.uid ? (native() ? 'Direkt aus Apple Health: einmal erlauben, dann holt die App Schritte, Schlaf, Puls, Gewicht und Trainings beim Öffnen selbst.' : 'Ein Kurzbefehl mit deiner Health-Freigabe schickt Schritte, Schlaf, Puls, Gewicht und Trainings täglich ins Konto.') : 'Nach der Anmeldung verfügbar.') : 'Auf diesem Server nicht eingeschaltet. Alternative: Health-Export importieren.', () => cap.server?.health_import ? (cap.uid ? 'applehealth' : null) : 'datenimport'],
      ['Strava, Polar, WHOOP, Oura, Fitbit, Withings', () => (cap.server?.verbindungen || []).length ? (cap.uid ? 'connect' : 'off') : 'off', () => { const on = cap.server?.verbindungen || []; return on.length ? (cap.uid ? `Direkt verbinden, du bestätigst beim Anbieter. Eingerichtet: ${on.map(k => ({ strava: 'Strava', polar: 'Polar', whoop: 'WHOOP', oura: 'Oura', fitbit: 'Fitbit', withings: 'Withings' })[k] || k).join(', ')}.` : 'Nach der Anmeldung verfügbar.') : 'Auf diesem Server noch nicht eingerichtet. Alternative: Dateien importieren.'; }, () => cap.uid ? 'verbindungen' : null],
      ['Garmin, Suunto, Coros, Wahoo, Zwift (über Strava)', () => (cap.server?.verbindungen || []).includes('strava') ? (cap.uid ? 'connect' : 'off') : 'off', () => (cap.server?.verbindungen || []).includes('strava') ? 'In der Garmin- bzw. Hersteller-App Strava verbinden, dann Strava hier – Trainings kommen automatisch.' : 'Läuft über Strava (hier noch nicht eingerichtet). Alternative: FIT/GPX/TCX importieren.', () => (cap.server?.verbindungen || []).includes('strava') ? 'verbindungen' : 'datenimport'],
      ['Live-GPS-Aufzeichnung', () => native() || 'geolocation' in navigator ? 'ok' : 'off', () => native() ? 'Läufe und Touren aufzeichnen – auch bei gesperrtem Bildschirm (Standort „Beim Verwenden der App“).' : 'geolocation' in navigator ? 'Läufe und Touren aufzeichnen, solange die Seite offen ist (Bildschirm an).' : 'Dieser Browser bietet keinen Standortzugriff.', () => native() || 'geolocation' in navigator ? 'aufzeichnen/run' : null],
      ['Produktdatenbank (Open Food Facts)', () => cap.server?.verfuegbar ? 'ok' : 'off', () => cap.server?.verfuegbar ? 'Unbekannte Barcodes fragt unser Server bei Open Food Facts nach (nur die Nummer, ohne Daten über dich). Daten: Open Food Facts, ODbL.' : 'Braucht den STRIVON-Server.'],
      ['Live-Kamera (Barcode, Essen, Nährwerttabelle)', 'ok', 'Eigene Kamera mit Rahmen; der Barcode wird auf dem Gerät erkannt.']] : []),
    ['Diktat', () => cap.dictation ? 'ok' : 'off', () => cap.dictation ? 'Verfügbar für Satz-Befehle, Coach und Ernährung.' : 'In dieser Ansicht nicht verfügbar.'],
    ['Sprachausgabe', () => cap.tts ? 'ok' : 'off', () => cap.tts ? 'Verfügbar (z. B. „Pause vorbei“).' : 'In dieser Ansicht nicht verfügbar.']] },
  { g: standalone() ? 'Noch nicht verfügbar (native App oder Partnerfreigabe nötig)' : 'Nicht verfügbar in dieser Ansicht', items: [
    ...(standalone() ? [] : [
      ['Apple Health & Apple Watch', 'no', 'Auf der STRIVON-Webseite mit Konto verbindbar (Kurzbefehl mit Health-Freigabe). Hier: Apple-Health-Export als Datei importieren.', 'datenimport'],
      ['Strava, Garmin (über Strava), Polar, WHOOP, Oura, Fitbit, Withings', 'no', 'Auf der STRIVON-Webseite mit Konto direkt verbindbar. Hier: Dateien importieren (FIT/GPX/TCX, Strava-Export).', 'datenimport'],
      ['Live-GPS-Aufzeichnung', 'no', 'Standortzugriff ist im eingebetteten Fenster gesperrt (auf der STRIVON-Webseite verfügbar).']]),
    ...(native() ? [] : [['Health Connect (Android)', 'no', 'Nur aus einer nativen Android-App lesbar. Alternative: Apps direkt verbinden oder Dateien importieren.', () => standalone() ? 'verbindungen' : 'datenimport']]),
    ['Garmin Connect (direkt)', 'no', 'Nur für Garmin-Geschäftspartner. Weg: über Strava (oben) oder FIT-Dateien.', () => standalone() ? 'verbindungen' : 'datenimport'],
    [native() ? 'Eigene Apple-Watch-App' : 'Eigene Uhr-App (Apple Watch, Wear OS)', 'no', 'Muss nativ entwickelt werden. Uhrdaten kommen über Apple Health bzw. verbundene Apps.'],
    ...(standalone() ? [] : [
      ['Live-Kamera-Barcodescan', 'no', 'Kamera-Stream im Fenster eventuell gesperrt (auf der STRIVON-Webseite verfügbar). Alternative: Barcode fotografieren – die Erkennung läuft lokal.'],
      ['Produktdatenbank (z. B. Open Food Facts)', 'no', 'Externe Netzwerkzugriffe sind hier blockiert (auf der STRIVON-Webseite verfügbar). Alternative: Etikett per KI lesen und als eigenes Lebensmittel speichern.'],
      ['Push-Erinnerungen', 'no', 'Hier nicht möglich (auf der STRIVON-Webseite mit Konto verfügbar). Alternative: Trainingszeiten als Kalenderdatei (ICS) mit Erinnerung exportieren.', 'calendar']]),
    ['WhatsApp-Coach (tägliche Nachricht, Fragen per WhatsApp)', 'no', 'Geplant für die Server-Version: braucht die WhatsApp-Business-Plattform, eine verifizierte Nummer und einen Server, der Nachrichten empfängt und sendet. Bis dahin: Coach-Chat in der App (Knopf unten rechts).', 'coach'],
    ['Standort (Trainingszeit automatisch abgleichen)', 'no', 'Standortzugriff ist im eingebetteten Fenster gesperrt; Hintergrund-Erkennung braucht eine native App. Alternative: Trainingszeiten und Ort selbst eintragen (Kalender → Trainingszeiten).', 'calendar'],
    ...(standalone() ? [] : [['Anmeldung mit Google, Apple oder E-Mail', 'no', 'Gibt es auf der STRIVON-Webseite. Hier nutzt STRIVON dein Claude-Konto: einmal angemeldet, bleibst du angemeldet und deine Daten werden privat synchronisiert.']])] }
];
export function integrations(el) {
  const draw = () => {
    const val = v => typeof v === 'function' ? v() : v;
    const badge = s => s === 'ok' ? '<span class="pill acc">verfügbar</span>' : s === 'connect' ? '<span class="pill acc">verfügbar – verbinden</span>' : s === 'off' ? '<span class="pill">inaktiv</span>' : '<span class="pill" style="color:var(--warn)">nicht verfügbar</span>';
    el.innerHTML = `${pageHead('Integrationen', 'Ehrlicher Status – keine simulierten Verbindungen', '', { r: 'profile', label: 'Profil' })}
      ${PROVIDERS.map(g => `<h2 class="label" style="margin:16px 0 8px">${g.g}</h2><div class="list card">${g.items.map(([n, s, d, link]) => `<div class="li static"><span class="grow"><span class="ttl">${esc(n)}</span><br><span class="sub">${esc(val(d))}</span></span>${badge(val(s))}${val(link) ? `<a class="btn icon small ghost" href="#${val(link)}" aria-label="Öffnen">${icon('right')}</a>` : ''}</div>`).join('')}</div>`).join('')}
      <p class="tiny" style="margin-top:14px">STRIVON zeigt nie Daten aus Diensten an, die nicht verbunden sind. Werte stammen nur aus deiner Eingabe, Importen oder verbundenen Quellen und tragen eine Quellenangabe.</p>`;
  };
  draw();
  const onCap = () => draw();
  document.addEventListener('athvx:cap', onCap);
  return () => document.removeEventListener('athvx:cap', onCap);
}

// ------------------------------------------------------------------ Datenschutz & Daten
const csvEsc = v => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function toCSV(rows) { return '\uFEFF' + rows.map(r => r.map(csvEsc).join(';')).join('\n'); }
function csvExports() {
  const n = v => v == null ? '' : String(v).replace('.', ',');
  const sets = [['datum', 'training', 'uebung', 'satztyp', 'gewicht_kg', 'wdh', 'sekunden', 'meter', 'rir']];
  for (const s of doneSessions()) for (const e of s.exercises) for (const x of e.sets) sets.push([s.date, s.title, app.byId.get(e.variant_id)?.name || e.variant_id, x.type, n(x.weight_kg), x.reps ?? '', x.sec ?? '', x.dist_m ?? '', x.rir ?? '']);
  const food = [['datum', 'mahlzeit', 'lebensmittel', 'menge', 'einheit', 'naehrwerte_je', 'kcal', 'protein_g', 'kh_g', 'fett_g', 'quelle']];
  for (const e of store.all('foodlog').sort((a, b) => a.date.localeCompare(b.date))) food.push([e.date, e.meal, e.food.name, n(e.amount), e.food.unit, `${n(e.food.per ?? 100)} ${e.food.unit}`, n(e.food.kcal), n(e.food.protein), n(e.food.carbs), n(e.food.fat), e.source]);
  const acts = [['datum', 'sport', 'titel', 'dauer_s', 'distanz_m', 'rpe', 'quelle']];
  for (const a of activities()) acts.push([a.date, a.sport, a.title, a.duration_sec ?? '', a.distance_m ?? '', a.rpe ?? '', a.source]);
  const met = [['datum', 'schlaf_min', 'ruhepuls', 'hrv', 'bereitschaft', 'gewicht_kg', 'schritte', 'wasser_ml']];
  for (const m of store.all('metrics').sort((a, b) => a.date.localeCompare(b.date))) met.push([m.date, m.sleep_min ?? '', m.rhr ?? '', m.hrv ?? '', m.readiness ?? '', n(m.weight), m.steps ?? '', m.water_ml ?? '']);
  return { 'strivon-saetze.csv': toCSV(sets), 'strivon-ernaehrung.csv': toCSV(food), 'strivon-ausdauer.csv': toCSV(acts), 'strivon-tageswerte.csv': toCSV(met) };
}

export function privacy(el) {
  const NAMES = { meta: 'Profil, Plan & Einstellungen', sessions: 'Trainings', foodlog: 'Ernährungseinträge', foods: 'Eigene Lebensmittel', recipes: 'Rezepte', metrics: 'Tageswerte', activities: 'Ausdaueraktivitäten', xp: 'XP-Ereignisse', planversions: 'Planversionen', templates: 'Workouts & Vorlagen', consents: 'Einwilligungen', myexercises: 'Eigene Übungen' };
  const draw = () => {
    el.innerHTML = `${pageHead('Datenschutz & Daten', 'Deine Daten gehören dir', '', { r: 'profile', label: 'Profil' })}
      <div class="card"><h3>Was wo liegt</h3><ul class="small" style="margin-top:6px">
        <li><b>Training, Ernährung, Gesundheit, Plan:</b> ${store.status.mode === 'cloud' ? (standalone() ? 'verschlüsselt in deinem STRIVON-Konto auf unserem Server (an niemanden weitergegeben) plus Kopie in diesem Browser für Offline-Nutzung.' : 'private Ablage in deinem Claude-Konto (nur für dich lesbar) plus Kopie in diesem Browser für Offline-Nutzung.') : 'nur in diesem Browser.'}</li>
        <li><b>Fortschrittsfotos:</b> nur auf diesem Gerät, nicht synchronisiert.</li>
        <li><b>Zyklusdaten:</b> nur mit Einwilligung; standardmäßig nur auf diesem Gerät (umstellbar und löschbar unter Gesundheit › Zyklus), nie an KI oder Community.</li>
        <li><b>Community:</b> nur was du in einer Vorschau freigibst – lesbar für Mitglieder dieser STRIVON-Instanz.</li>
        ${standalone() ? (cap.sample ? '<li><b>KI (Claude von Anthropic, USA):</b> nur bei deiner Aktion; gesendet werden Text bzw. Foto und die dafür nötigen Angaben. Unser Server speichert und protokolliert keine Fotos und keine Inhalte.</li>' : '<li><b>KI:</b> nicht aktiv – es werden keine Daten an KI-Dienste gesendet.</li>') : '<li><b>KI (Claude):</b> nur bei deiner Aktion; gesendet werden die Eingabe und die für den Coach freigegebenen Bereiche.</li>'}
        <li>Keine Werbung, kein Tracking, keine Analyse-Dienste, kein Verkauf von Daten.</li></ul></div>
      <div class="card" style="margin-top:12px"><h3>Einwilligungen</h3><div class="list" style="margin-top:4px">${Object.entries(CONSENTS).map(([k, l]) => { const c = store.get('consents', k); return `<div class="li static"><span class="grow"><span class="ttl">${esc(l)}</span><br><span class="sub">${c ? `${c.granted && !c.revoked_at ? 'erteilt' : 'widerrufen'} am ${new Date(c.revoked_at || c.granted_at).toLocaleDateString('de-DE')} · Version ${esc(c.version)}` : 'nicht erteilt'}</span></span>${k === 'terms' ? '' : `<label class="switch" style="min-height:0"><span class="sr-only">${esc(l)}</span><input type="checkbox" data-consent="${k}" ${consent(k) ? 'checked' : ''}></label>`}</div>`; }).join('')}</div>
        <p class="tiny" style="margin-top:6px">Widerruf gilt sofort für künftige Verarbeitung. Protokoll mit Zeitpunkten wird mit exportiert. Einwilligungsversion ${CONSENT_VERSION}.</p></div>
      <div class="card" style="margin-top:12px"><h3>Datenbestand</h3><div class="list" style="margin-top:4px">${COLLS.map(c => `<div class="li static"><span class="grow small">${NAMES[c] || c}</span><b class="tnum">${store.all(c).length}</b></div>`).join('')}</div></div>
      <div class="card stack" style="margin-top:12px"><h3>Export &amp; Import</h3>
        <div class="row"><button class="btn" data-act="json">${icon('download')}Alles als JSON</button><button class="btn" data-act="csv">${icon('download')}Tabellen als CSV</button></div>
        <label class="btn ghost">${icon('upload')}STRIVON-Export importieren<input type="file" accept=".json,application/json" id="imp" hidden></label>
        <div id="imp-load"></div>
        <p class="tiny">Der Import ergänzt Einträge (gleiche ID wird überschrieben); nichts wird gelöscht.</p></div>
      <div class="card stack" style="margin-top:12px;border-color:var(--err-line)"><h3 style="color:var(--err)">Konto-Daten löschen</h3>
        <p class="small">Löscht alle Trainings-, Ernährungs- und Gesundheitsdaten, Plan, Einstellungen, Einwilligungen, Community-Inhalte und Fotos auf diesem Gerät. Nicht umkehrbar – exportiere vorher, wenn du etwas behalten willst.</p>
        <button class="btn danger" data-act="wipe">${icon('trash')}Alles löschen</button></div>`;
  };
  draw();
  el.addEventListener('change', async e => {
    const k = e.target.dataset.consent;
    if (k) { setConsent(k, e.target.checked); if (k === 'live' && !e.target.checked) { setPrefs({ liveShare: false }); (await import('./community.js')).stopLive(); } if (k === 'community' && !e.target.checked) toast('Community-Profil bleibt bestehen, bis du es in der Community löschst (Profil → Verlassen).', { ms: 6000 }); draw(); }
    if (e.target.id === 'imp') {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      const box = el.querySelector('#imp-load');
      const bar = box ? loadingBar(box, { label: 'Datei wird gelesen …', delay: 120, creep: false }) : null;
      try {
        const j = JSON.parse(await readFile(f));
        bar?.set(0.2, 'Datei geprüft');
        if (!['strivon-export', 'athvx-export'].includes(j.format) || !j.collections) throw new Error('Kein STRIVON-Export.');
        const counts = Object.fromEntries(COLLS.map(c => [c, (j.collections[c] || []).length]));
        if (!await confirmDialog(`Import: ${Object.entries(counts).filter(([, n]) => n).map(([c, n]) => `${n} ${c}`).join(', ')}. Fortfahren?`, { ok: 'Importieren' })) { bar?.remove(); return; }
        const docs = COLLS.flatMap(c => (j.collections[c] || []).filter(d => d && d.id).map(d => [c, d]));
        for (let i = 0; i < docs.length; i++) {
          store.put(docs[i][0], docs[i][1], { keepTime: true, silent: true });
          if (i % 200 === 199) { bar?.set(0.2 + 0.8 * (i + 1) / docs.length, `Importiert: ${i + 1} von ${docs.length}`); await new Promise(r => setTimeout(r)); }
        }
        store.emit('*');
        if (bar) await bar.done();
        toast('Import abgeschlossen.', { type: 'ok' }); draw();
      } catch (err) { bar ? bar.fail(`Import fehlgeschlagen: ${err.message}`) : null; toast(`Import fehlgeschlagen: ${err.message}`, { type: 'err' }); }
    }
  });
  const off = delegate(el, {
    json: async () => { const data = store.exportAll(); data.app_version = APP_VERSION; data.consent_log = store.all('consents'); const r = await saveFile(`strivon-export-${localDate()}.json`, JSON.stringify(data, null, 2)); toast(r === 'saved' ? 'Export gespeichert.' : r === 'copied' ? 'Export in die Zwischenablage kopiert.' : 'Export nicht möglich.', { type: r === 'failed' ? 'err' : 'ok' }); },
    csv: async () => { let ok = 0; for (const [n, c] of Object.entries(csvExports())) { const r = await saveFile(n, c, 'text/csv'); if (r === 'saved') ok++; else if (r === 'copied') { toast('Download nicht verfügbar – bitte JSON-Export nutzen.', { type: 'err' }); return; } } toast(`${ok} CSV-Dateien gespeichert.`, { type: 'ok' }); },
    wipe: async () => {
      if (!await confirmDialog('Wirklich ALLE Daten löschen? Das kann nicht rückgängig gemacht werden.', { ok: 'Weiter', danger: true })) return;
      if (!await confirmDialog('Letzte Bestätigung: Alles endgültig löschen?', { ok: 'Endgültig löschen', danger: true, title: 'Löschen bestätigen' })) return;
      toast('Lösche …', { ms: 2000 });
      let errs = [];
      try { errs = errs.concat(await (await import('./community.js')).leaveCommunity()); } catch { /* */ }
      try { await (await import('./health.js')).wipePhotos(); } catch { /* */ }
      errs = errs.concat(await store.wipeAll());
      try { for (const k of Object.keys(localStorage)) if (k.startsWith('athvx:')) localStorage.removeItem(k); } catch { /* */ }
      if (errs.length) toast(`Lokal gelöscht. ${errs.length} Cloud-Einträge konnten nicht gelöscht werden – bei bestehender Verbindung erneut „Alles löschen“ ausführen.`, { type: 'err', ms: 9000 });
      else toast('Alle Daten gelöscht.', { type: 'ok' });
      go('welcome');
    }
  });
  return () => off();
}

// ------------------------------------------------------------------ Fortschritt & Erfolge
function badgeStats() {
  const ss = doneSessions(); const acts = activities();
  const weeks = new Set([...ss.map(s => startOfWeek(s.date)), ...acts.map(a => startOfWeek(a.date))]);
  let consecutive = 0, best = 0, w = startOfWeek(localDate());
  for (let i = 0; i < 104; i++) { if (weeks.has(w)) { consecutive++; best = Math.max(best, consecutive); } else if (i > 0) consecutive = 0; w = addDays(w, -7); }
  const xpl = store.all('xp');
  return { workouts: ss.length, activities: acts.length, consecutiveWeeks: best, distinctExercises: new Set(ss.flatMap(s => s.exercises.map(e => e.variant_id))).size, mobility: xpl.filter(x => x.type === 'mobility_done').length, comebacks: xpl.filter(x => x.type === 'comeback').length, friends: xpl.filter(x => x.type === 'friend_added').length };
}
export function progress(el) {
  const draw = () => {
    const xpl = store.all('xp').sort((a, b) => b.at.localeCompare(a.at));
    const xp = totalXP(xpl); const lv = levelFor(xp);
    const p = plan();
    const pauses = store.meta('pauses', []);
    const activePause = pauses.find(x => !x.to || x.to >= localDate());
    const st = streak({ activeDays: [...new Set([...doneSessions().map(x => x.date), ...activities().map(a => a.date)])], plannedWeekdays: p ? p.days.map(d => d.weekday) : [], pauses });
    const bs = badgeStats();
    const year = localDate().slice(0, 4);
    const ys = doneSessions().filter(s => s.date.startsWith(year)); const ya = activities().filter(a => a.date.startsWith(year));
    const topEx = Object.entries(ys.flatMap(s => s.exercises.map(e => e.variant_id)).reduce((m, id) => (m[id] = (m[id] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const prs = Object.values(computePRs(doneSessions(), app.byId)).filter(x => x.maxWeight?.date?.startsWith(year)).length;
    el.innerHTML = `${pageHead('Fortschritt', 'Belohnt Beständigkeit – nicht Extreme', '', { r: 'profile', label: 'Profil' })}
      ${!mod('gamification') ? '<p class="note" style="margin-bottom:12px">XP und Abzeichen sind ausgeschaltet (Einstellungen → Module). Der Jahresrückblick bleibt sichtbar.</p>' : `
      <div class="card hero"><div class="row between"><div><p class="kicker">LEVEL</p><b style="font:800 44px var(--display)">${lv.level}</b></div><div style="text-align:right"><b class="tnum">${fmtNum(xp, 0)} XP</b><br><span class="small muted">${fmtNum(lv.need - lv.into, 0)} bis Level ${lv.level + 1}</span></div></div><div class="progress" style="margin-top:10px"><i style="width:${Math.round(lv.progress * 100)}%"></i></div></div>
      <div class="grid4" style="margin-top:12px"><div class="tile metric"><b>${st.days}</b><span>Tage Serie</span></div><div class="tile metric"><b>${st.freezesUsed}</b><span>Freezes genutzt</span></div><div class="tile metric"><b>${BADGES.filter(b => b.test(bs)).length}/${BADGES.length}</b><span>Abzeichen</span></div></div>
      <p class="tiny" style="margin-top:6px">Ruhetage laut Plan zählen mit. 2 kostenlose Freezes pro Monat greifen automatisch. Im Pause-Modus ruht die Serie.</p>
      <div class="card" style="margin-top:12px"><div class="row between"><h3>Pause-Modus</h3><button class="btn small ${activePause ? 'primary' : ''}" data-act="pause">${activePause ? 'Pause beenden' : 'Pause starten'}</button></div><p class="small muted" style="margin-top:4px">${activePause ? `Aktiv seit ${esc(activePause.from)}${activePause.reason ? ` (${esc(activePause.reason)})` : ''}. Keine Erinnerungen, Serie bleibt erhalten.` : 'Für Krankheit, Urlaub, Verletzung oder einfach Erholung – ohne Verlust.'}</p></div>
      <a class="card link row nowrap" href="#monat" style="margin-top:12px;display:flex;align-items:center;gap:12px"><span class="thumb">${icon('calendar')}</span><span class="grow"><b>Monatsziele</b><br><span class="small muted">Jeden Monat drei neue Ziele und Monats-Abzeichen</span></span>${icon('right')}</a>
      <div class="card" style="margin-top:12px"><h3>Abzeichen</h3><div class="grid3" style="margin-top:8px">${BADGES.map(b => { const ok = b.test(bs); return `<div class="tile" style="${ok ? '' : 'opacity:.45'}"><b>${ok ? '🏅' : '○'} ${esc(b.name)}</b><p class="tiny">${esc(b.desc)}</p></div>`; }).join('')}</div></div>
      <div class="card" style="margin-top:12px"><h3>So gibt es XP</h3><ul class="small" style="margin-top:6px">${Object.entries(XP_RULES).map(([k, r]) => `<li>${esc(r.label || k)}: ${r.xp} XP</li>`).join('')}</ul><p class="tiny">Höchstens ${DAILY_CAP} XP pro Tag. Keine XP für Gewichtsverlust, Kaloriendefizit oder extreme Umfänge. Jede Aktion zählt nur einmal.</p>
        ${xpl.length ? `<details style="margin-top:6px"><summary class="small">Verlauf (${xpl.length})</summary><div class="list">${xpl.slice(0, 50).map(x => `<div class="li static"><span class="grow small">${esc(XP_RULES[x.type]?.label || x.type)}</span><span class="tiny">${esc(x.day)}</span><b class="tnum">+${x.xp}</b></div>`).join('')}</div></details>` : ''}</div>`}
      <div class="card" style="margin-top:12px"><h3>Jahresrückblick ${year}</h3><div class="grid4" style="margin-top:8px"><div class="tile metric"><b>${ys.length}</b><span>Krafteinheiten</span></div><div class="tile metric"><b>${ya.length}</b><span>Ausdauereinheiten</span></div><div class="tile metric"><b>${fmtNum(ya.reduce((s, a) => s + (a.distance_m || 0), 0) / 1000, 0)}</b><span>km</span></div><div class="tile metric"><b>${fmtNum((ys.reduce((s, x) => s + sessionSummary(x, app.byId).duration_sec, 0) + ya.reduce((s, a) => s + (a.duration_sec || 0), 0)) / 3600, 0)}</b><span>Stunden</span></div></div>
        ${topEx.length ? `<p class="small" style="margin-top:8px">Häufigste Übungen: ${topEx.map(([id, n]) => `${esc(app.byId.get(id)?.name || id)} (${n}×)`).join(', ')}</p>` : ''}${prs ? `<p class="small">${prs} Übungen mit neuer Höchstlast in diesem Jahr.</p>` : ''}</div>`;
  };
  draw();
  const off = delegate(el, {
    pause: async () => {
      const ps = store.meta('pauses', []).map(x => ({ ...x }));
      const act = ps.find(x => !x.to || x.to >= localDate());
      if (act) { act.to = addDays(localDate(), -1) < act.from ? act.from : addDays(localDate(), -1); store.setMeta('pauses', ps); toast('Willkommen zurück!', { type: 'ok' }); }
      else { const { promptDialog } = await import('../ui.js'); const r = await promptDialog('Grund (optional, nur für dich)', '', { ok: 'Pause starten', title: 'Pause-Modus' }); if (r == null) return; ps.push({ from: localDate(), to: null, reason: r.trim().slice(0, 60) }); store.setMeta('pauses', ps); toast('Pause aktiv. Erhol dich gut.', { type: 'ok' }); }
      draw();
    }
  });
  const offS = store.on(c => { if (c === 'xp' || c === 'meta' || c === 'sessions') draw(); });
  return () => { off(); offS(); };
}

// ------------------------------------------------------------------ Hilfe & Rechtliches
const FAQ = [
  ['Kostet STRIVON etwas?', (native() ? 'Training ist kostenlos, ohne Werbung. STRIVON Premium schaltet Ernährung (Essen, Rezepte, Essensplan) und Freunde/Community frei. Du kaufst es in der App über dein Apple-Konto (monatlich, jährlich oder einmalig; Preise siehe Profil › Premium). Abos verlängern sich automatisch und lassen sich in den Apple-ID-Einstellungen kündigen.' : standalone() ? 'Training ist kostenlos, ohne Werbung. STRIVON Premium schaltet Ernährung (Essen, Rezepte, Essensplan) und Freunde/Community frei: 9,99 € im Monat, 84 € im Jahr oder 199,99 € einmalig, jeweils inkl. MwSt. In der Beta lässt sich Premium noch nicht kaufen – es gibt Premium nur mit einem Code (Profil › Code aktivieren).' : 'Training ist kostenlos, ohne Werbung; Premium (Ernährung, Freunde/Community) gibt es in der Web-App. In dieser Testversion in Claude ist alles offen. KI-Funktionen nutzen dein eigenes Claude-Kontingent.')],
  ['Wie entsteht mein Plan?', 'Eine regelbasierte Engine wählt aus über 290 Übungsvarianten passend zu Ziel, Zeit, Ausrüstung, Erfahrung und Einschränkungen. Unter „Training → Warum?“ siehst du alle Gründe, Annahmen und Kompromisse.'],
  ['Was passiert ohne Internet?', 'Alles wird zuerst lokal gespeichert. Sobald wieder eine Verbindung besteht, wird synchronisiert. KI-Funktionen und Community brauchen eine Verbindung.'],
  ['Warum zeigt die Erholung keinen Wert?', 'Ein Recovery-Wert erscheint erst nach 7 Tagen persönlicher Basis mit HRV oder Ruhepuls bzw. Schlaf. Ohne genug Daten zeigt STRIVON bewusst nichts.'],
  ['Kann ich meine Uhr verbinden?', 'Automatische Verbindungen brauchen native Apps oder Partnerfreigaben. Exportiere Aktivitäten als GPX/TCX und importiere sie unter „Ausdauer“. Details unter „Integrationen“.'],
  ['Wie lösche ich meine Daten?', 'Profil → Datenschutz & Daten → „Alles löschen“. Vorher kannst du alles als JSON/CSV exportieren.'],
  ['Ist STRIVON medizinische Beratung?', 'Nein. STRIVON ist kein Medizinprodukt und stellt keine Diagnosen. Bei Schmerzen, Schwindel oder Unsicherheit ärztlichen Rat einholen.'],
  ['Wer sieht meine geteilten Beiträge?', 'Alle Mitglieder dieser STRIVON-Instanz können geteilte Inhalte lesen; dein Feed zeigt nur Freunde. Training, Ernährung und Gesundheit bleiben privat, solange du nichts teilst.']
];
// Rechtliches: Betreiberangaben kommen nur aus legal.json des eigenen Servers (nie erfunden).
function legalImpressum(d) {
  if (!d) return `<p class="note warn" style="margin-top:6px">Betreiberangaben fehlen. Vor einer öffentlichen Bereitstellung müssen Name, Anschrift und Kontakt des Anbieters ergänzt werden (§ 5 DDG). STRIVON erfindet hier keine Angaben.</p>`;
  const gap = l => `<span class="muted">[${l} – noch nicht hinterlegt]</span>`;
  return `<p class="small" style="margin-top:6px">Angaben gemäß § 5 DDG</p>
    <p style="margin-top:6px;white-space:pre-line">${d.operator_name ? esc(d.operator_name) : gap('Name')}<br>${d.address ? esc(d.address).replace(/\s*[;|]\s*/g, '<br>') : gap('Anschrift')}</p>
    <p class="small" style="margin-top:6px">E-Mail: ${d.email ? `<a href="mailto:${esc(d.email)}">${esc(d.email)}</a>` : gap('E-Mail')}${d.phone ? `<br>Telefon: ${esc(d.phone)}` : ''}</p>
    <p class="small" style="margin-top:6px">Verantwortlich für den Inhalt: ${d.operator_name ? esc(d.operator_name) : gap('Name')} (Anschrift wie oben)</p>`;
}
function legalPrivacy(d) {
  if (!standalone()) return `<ul class="small" style="margin-top:6px"><li>Verarbeitung nur zur Bereitstellung der App-Funktionen; keine Werbung, kein Tracking.</li><li>Private Daten liegen in deiner privaten Ablage des Claude-Kontos bzw. lokal im Browser.</li><li>KI-Anfragen werden nur auf deine Aktion an Claude gesendet.</li><li>Geteilte Community-Inhalte sind für Mitglieder dieser Instanz lesbar.</li><li>Auskunft, Export und Löschung jederzeit unter „Datenschutz &amp; Daten“.</li></ul><p class="tiny">Eine vollständige Datenschutzerklärung mit Verantwortlichem muss der Betreiber ergänzen.</p>`;
  const who = d?.operator_name ? `${esc(d.operator_name)}${d.address ? `, ${esc(d.address).replace(/\s*[;|]\s*/g, ', ')}` : ''}${d.email ? `, ${esc(d.email)}` : ''}` : '<span class="muted">[Betreiberangaben noch nicht hinterlegt]</span>';
  return `<p class="small" style="margin-top:6px"><b>Verantwortlich:</b> ${who}</p>
    ${cap.server?.verfuegbar ? `<p class="small" style="margin-top:8px"><b>Konto.</b> Für die Nutzung brauchst du ein kostenloses Konto. Beim Erstellen stimmst du ausdrücklich zu, dass wir Trainings-, Ernährungs-, Körper- und Einstellungsdaten verschlüsselt auf unserem eigenen Server (Betreiber und Hoster: siehe Impressum), damit sie auf allen deinen Geräten gleich sind (Art. 6 Abs. 1 lit. b DSGVO; Gesundheitsdaten mit deiner ausdrücklichen Einwilligung, Art. 9 Abs. 2 lit. a). Wir geben sie an niemanden weiter und werten sie nicht aus. Für die Anmeldung setzen wir ein technisch notwendiges Cookie; es gibt kein Tracking. Unter Profil › Konto kannst du alles exportieren und dein Konto samt aller Daten sofort löschen.</p>
    <p class="small" style="margin-top:8px"><b>Anmeldung.</b> Bei Google bzw. Apple erfahren wir deine E-Mail-Adresse und deinen Namen (bei Apple ggf. eine weitergeleitete Adresse). Beim E-Mail-Code verschicken wir den Code über unser Postfach.</p>
    <p class="small" style="margin-top:8px"><b>KI (Coach, Essensfoto, Nährwerttabelle, Ziele).</b> Nur wenn du eine KI-Funktion nutzt, senden wir deinen Text bzw. dein Foto und die dafür nötigen Angaben an Anthropic PBC (USA) zur Verarbeitung (Claude-API). Laut Anthropic werden API-Daten standardmäßig nicht zum Training genutzt. STRIVON speichert und protokolliert keine Fotos und keine Inhalte deiner KI-Anfragen und Antworten; wir zählen nur die Anzahl der Anfragen und verbrauchte Token, um Limits und Kosten einzuhalten. Die KI gibt Schätzungen und Tipps, keine medizinischen Diagnosen.</p>
    <p class="small" style="margin-top:8px"><b>Push.</b> ${native() ? 'Wenn du Mitteilungen einschaltest, speichern wir die Geräte-Kennung deines iPhones für Mitteilungen, die gewählte Uhrzeit und Zeitzone. Zugestellt wird über den Apple Push Notification Service (Apple).' : 'Wenn du die tägliche Coach-Nachricht einschaltest, speichern wir dein Browser-Abo, die gewählte Uhrzeit und Zeitzone. Zugestellt wird über den Push-Dienst deines Browsers (z. B. Apple, Google, Mozilla); der Inhalt ist Ende-zu-Ende verschlüsselt.'}</p>
    ${native() ? '<p class="small" style="margin-top:8px"><b>Käufe.</b> Premium kaufst du über dein Apple-Konto. Apple wickelt die Zahlung ab; wir erhalten nur die signierten Kaufbelege (Produkt, Laufzeit, Transaktionskennung), keine Zahlungsdaten.</p>' : ''}
    <p class="small" style="margin-top:8px"><b>Community.</b> Was du in der Community teilst, sehen andere angemeldete Nutzer. Du kannst es jederzeit löschen; gemeldete Beiträge können Moderatoren entfernen.</p>
    <p class="small" style="margin-top:8px"><b>Health-Import.</b> ${native() ? 'Wenn du Apple Health verbindest, liest die App nach deiner Freigabe in iOS Tageswerte und Trainings und schickt sie verschlüsselt in dein Konto. Wir schreiben nichts in Apple Health und nutzen die Daten nicht für Werbung. Die Freigabe änderst du in der Health-App unter Teilen › Apps › STRIVON.' : 'Mit deinem persönlichen Import-Schlüssel schickt ein iOS-Kurzbefehl Tageswerte direkt an unseren Server. Du kannst den Schlüssel jederzeit widerrufen.'}</p>
    <p class="small" style="margin-top:8px"><b>Verbundene Apps.</b> Wenn du Strava, Polar, WHOOP, Oura, Fitbit oder Withings verbindest, bestätigst du den Zugriff beim jeweiligen Anbieter. Unser Server ruft dann nur lesend deine Trainings und Tageswerte (z. B. Schritte, Schlaf, Ruhepuls, HRV, Gewicht) ab und speichert sie in deinem Konto; die Zugangsschlüssel liegen verschlüsselt auf unserem Server. Wir schreiben nichts zurück und geben nichts weiter. Unter Profil › Apps &amp; Geräte verbinden kannst du jede Verbindung jederzeit trennen – auf Wunsch samt der übernommenen Daten.</p>
    <p class="small" style="margin-top:8px"><b>Produktsuche.</b> Für unbekannte Barcodes fragt unser Server Open Food Facts nach dem Produkt (nur die Barcode-Nummer, ohne Daten über dich).</p>` : `    <p class="small" style="margin-top:8px"><b>Deine Einträge bleiben auf deinem Gerät.</b> Training, Ernährung, Gesundheitswerte und Einstellungen speichert STRIVON auf dieser Webseite nur im Speicher deines Browsers (localStorage). Sie werden nicht an unseren Server übertragen. Du kannst sie jederzeit unter „Datenschutz &amp; Daten“ exportieren und löschen; das Löschen der Website-Daten im Browser entfernt sie ebenfalls.</p>`}
    <p class="small" style="margin-top:8px"><b>Aufruf der Webseite.</b> Beim Abruf verarbeitet der Webserver technisch notwendige Zugriffsdaten (IP-Adresse, Zeitpunkt, abgerufene Datei, Browserkennung), um die Seite auszuliefern und vor Missbrauch zu schützen (Art. 6 Abs. 1 lit. f DSGVO). Diese Protokolle werden nicht ausgewertet, nicht zusammengeführt und automatisch rotierend überschrieben.${d?.host ? ` Hosting: ${esc(d.host)}.` : ''}</p>
    ${cap.server?.verfuegbar ? '<p class="small" style="margin-top:8px"><b>Keine Werbung, kein Tracking.</b> Keine Analyse- oder Werbedienste. Schriften und Bibliotheken werden von diesem Server geladen, nicht von fremden Anbietern.</p>' : `    <p class="small" style="margin-top:8px"><b>Keine Dritten.</b> Keine Cookies, keine Werbung, keine Analyse- oder Tracking-Dienste. Schriften und Bibliotheken werden von diesem Server geladen, nicht von fremden Anbietern. KI-Funktionen sind auf der Webseite derzeit nicht verfügbar; es werden keine Daten an KI-Dienste gesendet.</p>`}
    <p class="small" style="margin-top:8px"><b>Deine Rechte.</b> Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit und Widerspruch (Art. 15–21 DSGVO) sowie Beschwerde bei einer Datenschutz-Aufsichtsbehörde. Kontakt: siehe Impressum.</p>`;
}
export function help(el, param) {
  const diag = () => JSON.stringify({ app: APP_VERSION, engine: ENGINE_VERSION, stats: STATS_VERSION, recovery: RECOVERY_VERSION, catalog: app.catalog.length, foods: app.foods.length, mode: store.status.mode, pending: store.status.pending, failed: store.status.failed, error: store.status.error, caps: Object.fromEntries(['db', 'user', 'sample', 'dictation', 'downloads', 'tts'].map(k => [k, !!cap[k]])), counts: Object.fromEntries(COLLS.map(c => [c, store.all(c).length])), ua: navigator.userAgent, lang: navigator.language, time: new Date().toISOString() }, null, 2);
  el.innerHTML = `${pageHead(param === 'legal' ? 'Rechtliches' : 'Hilfe', '', '', profile() ? { r: 'profile', label: 'Profil' } : { r: 'welcome', label: 'Start' })}
    ${param !== 'legal' ? `<div class="stack">${FAQ.map(([q, a]) => `<details class="card"><summary><b>${esc(q)}</b></summary><p class="small" style="margin-top:6px">${esc(a)}</p></details>`).join('')}</div>
    ${profile() && mod('coach') ? `<div class="card" style="margin-top:12px"><h3>STRIVON-Coach</h3><p class="small muted" style="margin-top:4px">Frag den Coach, wie etwas in der App funktioniert, oder lass dir die App noch einmal zeigen.</p><div class="row" style="margin-top:8px"><button class="btn small" data-act="askcoach">${icon('chat')}Coach fragen</button><button class="btn small ghost" data-act="coachtour">${icon('play')}Einführung mit dem STRIVON-Coach</button></div></div>` : ''}
    <div class="card" style="margin-top:12px"><h3>Support &amp; Diagnose</h3><p class="small muted" style="margin-top:4px">Für Fehlermeldungen: Diagnose kopieren und beschreiben, was du gemacht hast. Enthält keine Trainings-, Ernährungs- oder Gesundheitsinhalte – nur Versionen, Anzahlen und Status.</p>
      <details style="margin-top:6px"><summary class="small">Diagnose ansehen</summary><pre class="tiny" style="white-space:pre-wrap;overflow:auto;max-height:240px">${esc(diag())}</pre></details>
      <button class="btn small" data-act="diag" style="margin-top:8px">${icon('copy')}Diagnose kopieren</button></div>
    ${isWebBuild() && !isInstalled() ? `<a class="card link row" href="#install" style="margin-top:12px">${icon('download')}<span class="grow"><b>App auf dem Handy installieren</b><br><span class="small muted">Ohne App Store – iPhone und Android</span></span>${icon('right')}</a>` : ''}
    <a class="card link row" href="#help-legal" style="margin-top:12px">${icon('shield')}<span class="grow"><b>Rechtliches</b><br><span class="small muted">Impressum, Datenschutz, Haftung, Lizenzen</span></span>${icon('right')}</a>` : `
    <div class="card" id="legal-imp"><h3>Impressum / Betreiber</h3>${legalImpressum(null)}</div>
    <div class="card" style="margin-top:12px" id="legal-ds"><h3>Datenschutz</h3>${legalPrivacy(null)}</div>
    <div class="card" style="margin-top:12px"><h3>Gesundheitlicher Hinweis</h3><p class="small" style="margin-top:6px">STRIVON ist kein Medizinprodukt, ersetzt keine ärztliche Beratung und stellt keine Diagnosen. Übungsanleitungen sind Redaktionsentwürfe, deren fachliche Prüfung aussteht. Trainiere im Rahmen deiner Gesundheit; bei Schmerzen, Schwindel, Atemnot oder Brustschmerz sofort abbrechen und ärztliche Hilfe suchen (Notruf 112).</p></div>
    <div class="card" style="margin-top:12px"><h3>Lizenzen</h3><ul class="small" style="margin-top:6px"><li>three.js – MIT-Lizenz</li><li>ZXing (zxing-js/library) – Apache-2.0</li><li>Inter, Manrope – SIL Open Font License</li><li>Lebensmittel-Basiswerte: generische, gerundete Durchschnittswerte (keine Markenprodukte)</li></ul></div>`}`;
  let alive = true;
  if (param === 'legal' && standalone()) loadLegal().then(d => {
    if (!alive || !d) return;
    const imp = el.querySelector('#legal-imp'), ds = el.querySelector('#legal-ds');
    if (imp) imp.innerHTML = `<h3>Impressum / Betreiber</h3>${legalImpressum(d)}`;
    if (ds) ds.innerHTML = `<h3>Datenschutz</h3>${legalPrivacy(d)}`;
  });
  const off0 = delegate(el, { askcoach: () => import('../coachbuddy.js').then(m => m.openCoachChat()), coachtour: () => import('../coachtour.js').then(m => m.startTour({ force: true })), diag: async () => { try { await navigator.clipboard.writeText(diag()); toast('Diagnose kopiert.', { type: 'ok' }); } catch { const r = await saveFile('strivon-diagnose.json', diag()); toast(r === 'saved' ? 'Diagnose gespeichert.' : 'Kopieren nicht möglich – Text oben markieren.', { type: r === 'saved' ? 'ok' : 'err' }); } } });
  return () => { alive = false; off0(); };
}

// ------------------------------------------------------------------ App auf dem Handy installieren (nur Web-Version)
export function install(el) {
  const head = () => pageHead('App auf dem Handy', 'Installieren ohne App Store', '', profile() ? { r: 'profile', label: 'Profil' } : { r: 'welcome', label: 'Start' });
  if (!isWebBuild()) {
    el.innerHTML = `${head()}<div class="card"><p class="small">Hier läuft STRIVON in Claude. Als App auf den Home-Bildschirm legen lässt sich nur die Webseiten-Version von STRIVON – öffne dafür die Adresse der Webseite in Safari (iPhone) oder Chrome (Android).</p></div>`;
    return;
  }
  const draw = () => { el.innerHTML = `${head()}${installGuideHTML()}`; };
  draw();
  const off = onPwaChange(draw);
  const off0 = delegate(el, { install: async () => { const r = await promptInstall(); if (r === 'dismissed') toast('Installation abgebrochen.', { ms: 2500 }); draw(); } });
  return () => { off(); off0(); };
}
