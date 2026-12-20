// „Mit Apple Health verbinden“ (#applehealth) – Assistent in fünf Schritten.
//
// Ehrlich: Eine Web-App darf HealthKit nicht lesen (das geht nur in nativen Apps, gebaut mit Xcode auf einem Mac und
// verteilt über den App Store). Die echte Verbindung baut deshalb Apples eigene App „Kurzbefehle“: Sie liest die Werte,
// die du in iOS freigibst – iOS fragt beim ersten Ausführen „Zugriff auf Health erlauben?“, je Datentyp ein Schalter –,
// und schickt sie mit deinem persönlichen Schlüssel an POST /konto/health. Eine tägliche Automation macht das danach
// ohne Rückfrage. Der Server (health.py) speichert sie verschlüsselt in deinem Konto; der Assistent fragt
// GET /konto/health/status ab und zeigt, was wirklich ankam.
import { icon, esc, toast, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { cap, standalone } from '../platform.js';
import { consent, setConsent } from '../app.js';
import { pageHead, delegate } from './common.js';
import { loadingBar } from '../loader.js';

const server = () => import('../server.js');
const META = 'applehealth';
const SHORTCUT = 'STRIVON Health';
const POLL_MS = 5000, POLL_MAX_MS = 3 * 60 * 1000;

// App-Feld → Anzeige, Feld im Kurzbefehl (JSON) und wie man es in „Health-Samples suchen“ einstellt
const TYPES = [
  { k: 'steps', name: 'Schritte', json: 'schritte', how: 'Startdatum: ist heute · Gruppieren nach: Tag', get: 'Wert' },
  { k: 'active_kcal', name: 'Aktive Energie', json: 'aktive_energie', how: 'Startdatum: ist heute · Gruppieren nach: Tag', get: 'Wert' },
  { k: 'distance_km', name: 'Geh- und Laufdistanz', json: 'gehstrecke_km', how: 'Startdatum: ist heute · Gruppieren nach: Tag · Einheit: km', get: 'Wert' },
  { k: 'sleep_min', name: 'Schlaf', json: 'schlaf', how: 'Typ: Schlafanalyse · Startdatum: in den letzten 1 Tagen · Wert: ist nicht „Im Bett“ und ist nicht „Wach“', get: 'Dauer' },
  { k: 'rhr', name: 'Ruhepuls', json: 'ruhepuls', how: 'Startdatum: in den letzten 1 Tagen · Sortieren: Startdatum, Neuestes zuerst · Limit: 1', get: 'Wert' },
  { k: 'hrv', name: 'Herzfrequenzvariabilität (HRV)', json: 'hrv', how: 'Startdatum: in den letzten 1 Tagen (mehrere Werte werden gemittelt)', get: 'Wert' },
  { k: 'weight', name: 'Gewicht', json: 'gewicht', how: 'Startdatum: in den letzten 7 Tagen · Sortieren: Startdatum, Neuestes zuerst · Limit: 1', get: 'Wert' },
  { k: 'body_fat_pct', name: 'Körperfettanteil', json: 'koerperfett', how: 'wie Gewicht', get: 'Wert' },
  { k: 'vo2max', name: 'VO₂max (Cardiofitness)', json: 'vo2max', how: 'Startdatum: in den letzten 30 Tagen · Neuestes zuerst · Limit: 1', get: 'Wert' }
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

async function copy(text, what) {
  try { await navigator.clipboard.writeText(text); toast(`${what} kopiert.`, { type: 'ok' }); return true; }
  catch { toast('Kopieren nicht möglich – bitte den Text markieren und kopieren.', { type: 'err' }); return false; }
}

export function appleHealthView(el) {
  const meta = () => store.meta(META, {}) || {};
  const setMeta = patch => store.setMeta(META, { ...meta(), ...patch });
  let st = null, stErr = null, newToken = null, busy = false, step = 0, wait = null, timer = 0, alive = true;
  const S = cap.server;
  const usable = standalone() && S?.verfuegbar && S.health_import && cap.uid;

  // ---------- Ohne Server bzw. in der Claude-Ansicht: ehrlich sagen, was geht ----------
  if (!usable) {
    const why = !standalone()
      ? 'In dieser Ansicht (innerhalb von Claude) gibt es keinen STRIVON-Server, an den ein Kurzbefehl senden könnte.'
      : !S?.verfuegbar ? 'Auf diesem Server sind Konten nicht eingerichtet – ohne Konto kann nichts automatisch ankommen.'
        : !S.health_import ? 'Der Betreiber hat den Health-Import auf diesem Server ausgeschaltet.'
          : 'Bitte zuerst anmelden – die Werte landen in deinem Konto.';
    el.innerHTML = `${pageHead('Apple Health', 'Werte aus Health in STRIVON', '', { r: 'health', label: 'Gesundheit' })}
      <div class="card ah-card"><div class="ah-hero">${heartIcon()}<div><h2>Automatische Verbindung hier nicht möglich</h2><p class="muted small" style="margin-top:6px">${esc(why)}</p></div></div>
        <p class="small" style="margin-top:12px">Eine Web-App darf Apple Health grundsätzlich nicht direkt lesen – das können nur native Apps aus dem App Store. Auf der STRIVON-Webseite mit Konto übernimmt das Apples App „Kurzbefehle“: Sie liest die freigegebenen Werte und schickt sie täglich in dein Konto.</p>
        <div class="row" style="margin-top:14px">${standalone() && S?.verfuegbar && !cap.uid ? `<a class="btn primary" href="#anmelden">Anmelden</a>` : ''}<a class="btn${standalone() && S?.verfuegbar && !cap.uid ? '' : ' primary'}" href="#datenimport">${icon('download')}Health-Export-Datei importieren</a></div>
        <p class="small muted" style="margin-top:10px">Export: iPhone › Health › Profilbild › „Alle Gesundheitsdaten exportieren“ – die Datei <code>export.zip</code> kannst du hier einlesen (einmalig, nicht automatisch).</p></div>`;
    return;
  }

  const connected = () => !!(meta().verbunden_am && st?.aktiv && st?.letzte_uebertragung);

  async function load({ quiet = false } = {}) {
    let bar = null;
    const host = el.querySelector('#ah-load');
    if (!quiet && !st && host) { host.innerHTML = ''; bar = loadingBar(host, { label: 'Verbindung wird geprüft …', compact: true, delay: 150 }); }
    try { st = await (await server()).healthStatus(); stErr = null; bar?.done(); }
    catch (e) { stErr = e; bar?.fail(errText(e), { retry: () => load() }); if (bar) return; }
    if (!alive) return;
    if (!step) step = connected() ? 0 : startStep();
    draw();
  }
  function startStep() {
    const m = meta();
    if (!m.zustimmung_am || !consent('applehealth')) return 1;
    if (!st?.aktiv) return 2;
    return Math.min(Math.max(m.schritt || 3, 2), 5);
  }
  function go(n) { stopWait(); step = n; setMeta({ schritt: n }); draw(); el.querySelector('.ah-card')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }); }

  // ---------- Warten auf die erste (bzw. nächste) Übertragung ----------
  function startWait() {
    stopWait();
    wait = { since: st?.letzte_uebertragung || null, errSince: st?.fehler?.am || null, started: Date.now(), state: 'waiting', err: null };
    draw();
    const tick = async () => {
      if (!alive || !wait || wait.state !== 'waiting') return;
      try {
        const s = await (await server()).healthStatus();
        if (!alive || !wait) return;
        st = s;
        if (s.letzte_uebertragung && s.letzte_uebertragung !== wait.since) {
          wait.state = 'ok';
          setMeta({ verbunden_am: meta().verbunden_am || new Date().toISOString(), erste_uebertragung: s.letzte_uebertragung });
          draw(); return;
        }
        if (s.fehler?.am && s.fehler.am !== wait.errSince) { wait.state = 'error'; wait.err = s.fehler; draw(); return; }
      } catch { /* kurz offline: weiter warten */ }
      if (Date.now() - wait.started >= POLL_MAX_MS) { wait.state = 'timeout'; draw(); return; }
      timer = setTimeout(tick, POLL_MS);
      updateWaitBar();
    };
    timer = setTimeout(tick, POLL_MS);
  }
  function stopWait() { clearTimeout(timer); timer = 0; wait = null; }
  function updateWaitBar() {
    if (!wait || wait.state !== 'waiting') return;
    const host = el.querySelector('#ah-wait'); if (!host) return;
    if (!wait.bar || wait.host !== host) { host.innerHTML = ''; wait.host = host; wait.bar = loadingBar(host, { label: 'Warte auf die Übertragung …', creep: false }); }
    const left = Math.max(0, Math.round((POLL_MAX_MS - (Date.now() - wait.started)) / 1000));
    wait.bar.set(Math.min(0.97, (Date.now() - wait.started) / POLL_MAX_MS), `Warte auf die Übertragung … (noch ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} min)`);
  }

  // ---------- Bausteine ----------
  const stepper = () => `<ol class="ah-steps" aria-label="Schritte">${['Zustimmen', 'Schlüssel', 'Kurzbefehl', 'Testen', 'Täglich'].map((t, i) => `<li class="${i + 1 < step ? 'done' : i + 1 === step ? 'cur' : ''}" ${i + 1 === step ? 'aria-current="step"' : ''}><span>${i + 1 < step ? icon('check') : i + 1}</span><b>${t}</b></li>`).join('')}</ol>`;
  const valueChips = (have, all = TYPES.map(t => t.k)) => `<div class="ah-values">${all.map(k => `<span class="ah-val ${have.includes(k) ? 'on' : ''}">${have.includes(k) ? icon('check') : icon('x')}${esc(NAME[k] || k)}</span>`).join('')}</div>`;
  const keyBox = () => newToken
    ? `<div class="ah-key"><span class="small muted">Dein persönlicher Schlüssel (wird nur jetzt angezeigt)</span><code>${esc(newToken)}</code><div class="row"><button class="btn small primary" data-act="copykey">${icon('copy')}Schlüssel kopieren</button><button class="btn small ghost" data-act="copybearer">„Bearer …“ kopieren</button></div></div>`
    : '';
  const url = () => `${location.origin}/konto/health`;

  function body() {
    if (step === 0 && connected()) return statusCard();
    switch (step) {
      case 1: return `<div class="card ah-card">${stepper()}
        <h2>Darf STRIVON deine Health-Daten übernehmen?</h2>
        <p class="small" style="margin-top:8px">Eine Web-App darf Apple Health nicht direkt lesen. Deshalb übernimmt das Apples eigene App <b>Kurzbefehle</b>: Sie liest die Werte, die <b>du in iOS freigibst</b>, und schickt sie einmal am Tag verschlüsselt (HTTPS) in dein STRIVON-Konto.</p>
        <p class="label" style="margin-top:14px">Diese Werte kann der Kurzbefehl übertragen</p>
        <div class="ah-values">${TYPES.map(t => `<span class="ah-val on">${icon('heart')}${esc(t.name)}</span>`).join('')}<span class="ah-val on">${icon('run')}Trainings (auch Apple Watch)</span></div>
        <p class="small muted" style="margin-top:8px">Welche davon wirklich gelesen werden, entscheidest du in iOS selbst – beim ersten Start fragt iOS je Datentyp. Muskelmasse kennt Apple Health nicht; die trägst du weiter unter Gesundheit ein. Von Hand eingetragene Werte überschreibt der Import nie.</p>
        <label class="ah-consent"><input type="checkbox" id="ah-ok"><span>Ich stimme zu, dass STRIVON die von mir in iOS freigegebenen Gesundheits- und Trainingsdaten aus Apple Health in meinem Konto auf dem STRIVON-Server speichert, damit ich sie auf all meinen Geräten sehe. Die Daten werden verschlüsselt gespeichert und an niemanden weitergegeben. Ich kann die Verbindung jederzeit trennen.</span></label>
        <div class="row" style="margin-top:14px"><button class="btn primary" data-act="agree" ${busy ? 'disabled' : ''}>Zustimmen und weiter ${icon('right')}</button><a class="btn ghost" href="#health">Abbrechen</a></div></div>`;
      case 2: return `<div class="card ah-card">${stepper()}
        <h2>Dein persönlicher Schlüssel</h2>
        <p class="small" style="margin-top:8px">Mit diesem Schlüssel darf der Kurzbefehl Werte in <b>dein</b> Konto schreiben – und sonst nichts (kein Lesen, keine Anmeldung). Du kannst ihn jederzeit widerrufen.</p>
        ${newToken ? keyBox() : st?.aktiv ? `<div class="note" style="margin-top:12px">Ein Schlüssel ist schon aktiv (erstellt ${esc(fmtWhen(st.erstellt))}). Aus Sicherheitsgründen wird er nur beim Erzeugen angezeigt. Ist dein Kurzbefehl schon eingerichtet, kannst du direkt weiter – sonst erzeuge einen neuen.</div>` : ''}
        <div class="row" style="margin-top:14px">${newToken ? `<button class="btn primary" data-act="next" data-to="3">Weiter ${icon('right')}</button>` : `<button class="btn primary" data-act="newkey" ${busy ? 'disabled' : ''}>${icon('lock')}${st?.aktiv ? 'Neuen Schlüssel erzeugen' : 'Schlüssel erzeugen'}</button>${st?.aktiv ? `<button class="btn" data-act="next" data-to="3">Vorhandenen behalten ${icon('right')}</button>` : ''}`}<button class="btn ghost" data-act="next" data-to="1">Zurück</button></div></div>`;
      case 3: return shortcutStep();
      case 4: return testStep();
      case 5: return `<div class="card ah-card">${stepper()}
        <h2>Jeden Tag automatisch</h2>
        <p class="small" style="margin-top:8px">Damit du nichts mehr antippen musst, startet eine Automation den Kurzbefehl einmal am Tag:</p>
        <ol class="ah-list">
          <li>App <b>Kurzbefehle</b> öffnen → unten <b>Automation</b> → <b>+</b> (bzw. „Neue Automation“).</li>
          <li><b>Tageszeit</b> wählen → z. B. <b>21:30</b>, <b>Täglich</b>.</li>
          <li><b>Sofort ausführen</b> wählen (nicht „Vor Ausführen bestätigen“) und „Bei Ausführung benachrichtigen“ nach Wunsch ausschalten → <b>Weiter</b>.</li>
          <li>Kurzbefehl <b>„${SHORTCUT}“</b> auswählen → <b>Fertig</b>.</li>
        </ol>
        <p class="small muted" style="margin-top:8px">Tipp: Eine zweite Automation morgens um 8:00 überträgt den Schlaf der letzten Nacht früher. Mehrfaches Senden am selben Tag ist kein Problem – Werte werden aktualisiert, Trainings nicht doppelt angelegt.</p>
        <div class="row" style="margin-top:14px"><button class="btn primary" data-act="finish">${icon('check')}Fertig</button><button class="btn ghost" data-act="next" data-to="4">Zurück</button></div></div>`;
      default: return statusCard();
    }
  }

  function shortcutStep() {
    const link = st?.kurzbefehl_url || S.health_kurzbefehl_url || null;
    const head = `<div class="card ah-card">${stepper()}<h2>Kurzbefehl „${SHORTCUT}“ einrichten</h2>`;
    const keyHint = newToken ? keyBox() : `<p class="small muted" style="margin-top:8px">Den Schlüssel hast du beim Erzeugen kopiert. Nicht mehr da? <button class="linkbtn" data-act="next" data-to="2">Neuen Schlüssel erzeugen</button></p>`;
    if (link) {
      return `${head}
        <p class="small" style="margin-top:8px">Der Kurzbefehl ist fertig vorbereitet – du lädst ihn mit einem Tipp in die App Kurzbefehle.</p>
        <ol class="ah-list"><li>Schlüssel kopieren (falls noch nicht geschehen).</li><li><b>Kurzbefehl laden</b> → „Kurzbefehl hinzufügen“.</li><li>Fragt iOS nach dem <b>Schlüssel</b>: einfügen → fertig.</li></ol>
        ${keyHint}
        <a class="btn primary ah-big" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${icon('download')}Kurzbefehl laden</a>
        <div class="row" style="margin-top:12px"><button class="btn primary" data-act="next" data-to="4">Geladen – weiter ${icon('right')}</button><button class="btn ghost" data-act="next" data-to="2">Zurück</button></div>
        <details class="faq" style="margin-top:12px"><summary>Lieber selbst bauen?</summary>${guide()}</details></div>`;
    }
    return `${head}
      <p class="small" style="margin-top:8px">Einmal einrichten, ca. 10 Minuten. Am besten am iPhone: diese Seite und die App <b>Kurzbefehle</b> abwechselnd öffnen.</p>
      ${keyHint}
      ${guide()}
      <details class="faq" style="margin-top:12px"><summary>Für den Betreiber: mit einem Tipp für alle</summary><p class="small" style="margin-top:8px">Baue den Kurzbefehl einmal nach dieser Anleitung, richte in seinen Details für die Text-Aktion „Schlüssel“ eine <b>Importfrage</b> ein (so fragt iOS jede Person nach ihrem eigenen Schlüssel – deiner wird nicht mitgeteilt), teile ihn über „iCloud-Link kopieren“ und trage den Link auf dem Server ein:</p><code class="ah-cmd">malinpaulainvestieren strivon kurzbefehl https://www.icloud.com/shortcuts/…</code><p class="small muted" style="margin-top:6px">Danach zeigt dieser Schritt allen nur noch den Knopf „Kurzbefehl laden“.</p></details>
      <div class="row" style="margin-top:14px"><button class="btn primary" data-act="next" data-to="4">Eingerichtet – weiter ${icon('right')}</button><button class="btn ghost" data-act="next" data-to="2">Zurück</button></div></div>`;
  }

  function guide() {
    return `<ol class="ah-list ah-guide">
      <li>App <b>Kurzbefehle</b> → <b>+</b> → Name: <b>${SHORTCUT}</b>.</li>
      <li>Aktion <b>„Text“</b> hinzufügen, deinen Schlüssel einfügen (<code>stv_…</code>) und die Aktion in „Schlüssel“ umbenennen.</li>
      <li>Für jeden Wert, den du übertragen willst: Aktion <b>„Health-Samples suchen“</b> mit den Einstellungen unten, darunter <b>„Details von Health-Samples abrufen“</b> (Wert bzw. Dauer).
        <div class="ah-table" role="table">
          <div class="ah-tr ah-th" role="row"><span role="columnheader">Health-Typ</span><span role="columnheader">Einstellungen</span><span role="columnheader">Feldname</span></div>
          ${TYPES.map(t => `<div class="ah-tr" role="row"><span role="cell"><b>${esc(t.name)}</b></span><span role="cell" class="small">${esc(t.how)} → Details: <b>${esc(t.get)}</b></span><span role="cell"><code>${t.json}</code></span></div>`).join('')}
        </div>
        <p class="small muted" style="margin-top:6px">Heißt eine Aktion bei dir anders, tippe im Suchfeld „Health“ – je nach iOS-Version z. B. „Health-Samples suchen“ oder „Gesundheitsstichproben suchen“. Du musst nicht alle Werte nehmen.</p></li>
      <li>Aktion <b>„Inhalte von URL abrufen“</b>:
        <ul class="ah-sub">
          <li>URL: <code>${esc(url())}</code> <button class="linkbtn" data-act="copyurl">kopieren</button></li>
          <li>Methode: <b>POST</b></li>
          <li>Header: <code>Authorization</code> = <code>Bearer</code>, ein Leerzeichen und die Variable <b>Schlüssel</b>${newToken ? ` <button class="linkbtn" data-act="copybearer">„Bearer …“ kopieren</button>` : ''}</li>
          <li>Hauptteil anfordern: <b>JSON</b> – je Wert ein Feld: Schlüssel = <b>Feldname</b> aus der Tabelle, Typ <b>Text</b>, Wert = die Variable aus „Details von Health-Samples abrufen“.</li>
          <li>Ein Datum brauchst du nicht – ohne Datum gilt „heute“. Listen und Einheiten („7 Std., 12 Min.“, „81,4 kg“) liest STRIVON selbst.</li>
        </ul></li>
      <li>Optional <b>Trainings</b> (auch Apple Watch): „Health-Samples suchen“ mit Typ <b>Workouts</b> (falls deine iOS-Version ihn anbietet), Startdatum heute → <b>„Wiederholen mit jedem“</b> → <b>„Wörterbuch“</b> mit <code>art</code> (Typ), <code>start</code> und <code>ende</code> (Start-/Enddatum, Datumsformat <b>ISO 8601</b>), optional <code>distanz_km</code>, <code>kcal</code> → im JSON ein Feld <code>trainings</code> vom Typ <b>Array</b> mit den „Wiederholungsergebnissen“. Bietet iOS keine Workouts an: Trainings über den <a href="#datenimport">Datei-Import</a>.</li>
      <li>Optional zum Testen: <b>„Ergebnis anzeigen“</b> ans Ende – dann siehst du die Antwort des Servers.</li>
    </ol>`;
  }

  function testStep() {
    const w = wait;
    let inner;
    if (!w) {
      inner = `<p class="small" style="margin-top:8px">Öffne jetzt die App <b>Kurzbefehle</b> und tippe einmal auf <b>„${SHORTCUT}“</b>.</p>
        <ol class="ah-list"><li>iOS fragt: <b>„Zugriff auf Health erlauben?“</b> → die gewünschten Datentypen einschalten → <b>Erlauben</b>. Das ist deine Bestätigung bei Apple – du kannst sie jederzeit unter Einstellungen › Health › Datenzugriff &amp; Geräte ändern.</li>
        <li>Fragt iOS, ob der Kurzbefehl Daten an <b>${esc(location.host)}</b> senden darf → <b>Immer erlauben</b>.</li></ol>
        <div class="row" style="margin-top:14px"><button class="btn primary" data-act="wait">${icon('refresh')}Ich starte ihn jetzt – auf Übertragung warten</button><button class="btn ghost" data-act="next" data-to="3">Zurück</button></div>`;
    } else if (w.state === 'waiting') {
      inner = `<p class="small" style="margin-top:8px">Starte jetzt <b>„${SHORTCUT}“</b> in der App Kurzbefehle. Diese Seite prüft alle 5 Sekunden, ob etwas angekommen ist.</p>
        <div id="ah-wait" class="ah-wait"></div>
        <div class="row" style="margin-top:12px"><button class="btn ghost" data-act="stopwait">Warten abbrechen</button></div>`;
    } else if (w.state === 'ok') {
      inner = `<div class="note ok" style="margin-top:10px"><b>Verbunden ${icon('check')}</b> Übertragung ${esc(fmtWhen(st.letzte_uebertragung))}${st.anzahl_trainings ? ` · ${st.anzahl_trainings} Training${st.anzahl_trainings === 1 ? '' : 's'}` : ''}</div>
        <p class="label" style="margin-top:12px">Angekommen</p>${valueChips(st.werte || [])}
        ${(st.werte || []).length < TYPES.length ? `<p class="small muted" style="margin-top:8px">Fehlt etwas? Entweder fehlt das Feld im Kurzbefehl, iOS hat den Typ nicht freigegeben (Einstellungen › Health › Datenzugriff &amp; Geräte › Kurzbefehle) oder es gibt heute noch keinen Wert.</p>` : ''}
        ${hints()}
        <div class="row" style="margin-top:14px"><button class="btn primary" data-act="next" data-to="5">Weiter: täglich automatisch ${icon('right')}</button><button class="btn ghost" data-act="wait">Nochmal testen</button></div>`;
    } else if (w.state === 'error') {
      inner = `<div class="note err" style="margin-top:10px"><b>Der Kurzbefehl hat gesendet, aber es kam nichts Lesbares an.</b><br>${esc(w.err?.meldung || 'Unbekannter Fehler.')}</div>
        <p class="small" style="margin-top:8px">Prüfe die Feldnamen im JSON (genau wie in der Tabelle) und ob die Werte als Variable (nicht als leerer Text) eingesetzt sind. Danach nochmal testen.</p>
        <div class="row" style="margin-top:14px"><button class="btn primary" data-act="wait">${icon('refresh')}Nochmal testen</button><button class="btn ghost" data-act="next" data-to="3">Zur Anleitung</button></div>`;
    } else {
      inner = `<div class="note warn" style="margin-top:10px"><b>In 3 Minuten ist nichts angekommen.</b></div>
        <ul class="ah-list"><li>Lief der Kurzbefehl ohne Fehlermeldung? Mit „Ergebnis anzeigen“ am Ende siehst du die Antwort.</li><li>Steht die URL genau so drin: <code>${esc(url())}</code>?</li><li>Header <code>Authorization</code> = <code>Bearer stv_…</code> (mit Leerzeichen)? Ein neu erzeugter Schlüssel macht den alten ungültig.</li><li>Kam „Zu viele Importe“? Dann eine Stunde warten.</li></ul>
        <div class="row" style="margin-top:14px"><button class="btn primary" data-act="wait">${icon('refresh')}Erneut warten</button><button class="btn ghost" data-act="next" data-to="3">Zur Anleitung</button></div>`;
    }
    return `<div class="card ah-card">${stepper()}<h2>Einmal testen</h2>${inner}</div>`;
  }

  const hints = () => (st?.hinweise || []).length ? `<details class="faq" style="margin-top:10px"><summary>Hinweise vom Server (${st.hinweise.length})</summary><ul class="small" style="margin:6px 0 0 18px">${st.hinweise.map(h => `<li>${esc(h)}</li>`).join('')}</ul></details>` : '';

  function statusCard() {
    const ok = !!st?.letzte_uebertragung;
    const stale = ok && Date.now() - new Date(st.letzte_uebertragung) > 36 * 3600e3;
    return `<div class="card ah-card"><div class="ah-hero">${heartIcon()}<div><h2>${ok ? `Mit Apple Health verbunden ${icon('check', 'class="ah-ok"')}` : 'Apple Health'}</h2>
        <p class="small muted" style="margin-top:4px">Letzte Übertragung: <b>${esc(fmtWhen(st?.letzte_uebertragung))}</b>${st?.datum ? ` · für ${esc(new Date(st.datum + 'T12:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }))}` : ''}${st?.anzahl_trainings ? ` · ${st.anzahl_trainings} Training${st.anzahl_trainings === 1 ? '' : 's'}` : ''}</p></div></div>
      ${stale ? `<div class="note warn" style="margin-top:12px">Seit über 36 Stunden kam nichts mehr. Läuft die Automation (Kurzbefehle › Automation) mit „Sofort ausführen“?</div>` : ''}
      ${st?.fehler ? `<div class="note err" style="margin-top:12px">Letzter Versuch ${esc(fmtWhen(st.fehler.am))}: ${esc(st.fehler.meldung || '')}</div>` : ''}
      <p class="label" style="margin-top:14px">Zuletzt übertragen</p>${valueChips(st?.werte || [])}
      ${hints()}
      <div class="row" style="margin-top:14px"><button class="btn primary" data-act="test">${icon('refresh')}Jetzt testen</button><a class="btn" href="#health">${icon('heart')}Werte ansehen</a></div>
      <details class="faq" style="margin-top:12px"><summary>Einrichtung &amp; Schlüssel</summary>
        <p class="small muted" style="margin-top:8px">Schlüssel aktiv seit ${esc(fmtWhen(st?.erstellt))}, zuletzt benutzt ${esc(fmtWhen(st?.zuletzt_benutzt))}.</p>
        <div class="row" style="margin-top:8px"><button class="btn small" data-act="next" data-to="3">Anleitung Kurzbefehl</button><button class="btn small" data-act="next" data-to="5">Automation</button><button class="btn small ghost" data-act="next" data-to="2">Neuen Schlüssel</button></div></details>
      <div class="ah-foot"><button class="btn ghost small ah-danger" data-act="disconnect">${icon('x')}Verbindung trennen</button><span class="small muted">Schlüssel wird ungültig, Einwilligung widerrufen. Bisher übertragene Werte bleiben, bis du sie löschst.</span></div></div>`;
  }

  function draw() {
    if (!alive) return;
    const waiting = wait?.state === 'waiting';
    el.innerHTML = `${pageHead('Apple Health', 'Werte aus Health automatisch in STRIVON', '', { r: 'health', label: 'Gesundheit' })}
      <div id="ah-load"></div>
      ${st ? body() : ''}
      <p class="small muted ah-note">${icon('shield')}Ehrlich: Eine Web-App darf HealthKit nicht direkt lesen – das geht nur mit einer nativen App aus dem App Store. Die Verbindung läuft deshalb über Apples App Kurzbefehle; iOS fragt dich selbst nach dem Zugriff.</p>`;
    if (waiting) updateWaitBar();
  }

  const off = delegate(el, {
    agree: async () => {
      if (!el.querySelector('#ah-ok')?.checked) { toast('Bitte zuerst zustimmen (Häkchen setzen).', { type: 'err' }); el.querySelector('#ah-ok')?.focus(); return; }
      setConsent('health', true);      // Gesundheitswerte speichern
      setConsent('applehealth', true); // eigens für den Import aus Apple Health (widerrufbar mit „Verbindung trennen“)
      setMeta({ zustimmung_am: new Date().toISOString(), datentypen: [...TYPES.map(t => t.k), 'trainings'], getrennt_am: null });
      go(2);
    },
    newkey: async () => {
      if (st?.aktiv && !await confirmDialog('Neuen Schlüssel erzeugen? Der alte wird sofort ungültig – ein schon eingerichteter Kurzbefehl braucht dann den neuen.', { ok: 'Neu erzeugen' })) return;
      busy = true; draw();
      try {
        const r = await (await server()).healthTokenNeu();
        newToken = r.token; st = { ...(st || {}), aktiv: true, erstellt: new Date().toISOString() };
        setMeta({ schluessel_am: new Date().toISOString() });
        copy(newToken, 'Schlüssel');
      } catch (e) { toast(errText(e), { type: 'err' }); }
      busy = false; draw();
    },
    copykey: () => newToken && copy(newToken, 'Schlüssel'),
    copybearer: () => newToken && copy(`Bearer ${newToken}`, '„Bearer …“'),
    copyurl: () => copy(url(), 'Adresse'),
    next: b => go(Number(b.dataset.to) || 1),
    wait: () => startWait(),
    stopwait: () => { stopWait(); draw(); },
    test: () => { go(4); startWait(); },
    finish: () => {
      if (!st?.letzte_uebertragung) { toast('Es ist noch keine Übertragung angekommen – bitte zuerst testen.', { type: 'err' }); go(4); return; }
      setMeta({ verbunden_am: meta().verbunden_am || new Date().toISOString(), schritt: 5 }); step = 0; toast('Apple Health ist verbunden.', { type: 'ok' }); load({ quiet: true });
    },
    disconnect: async () => {
      if (!await confirmDialog('Verbindung zu Apple Health trennen? Der Schlüssel wird sofort ungültig und deine Einwilligung widerrufen. Bisher übertragene Werte bleiben gespeichert. Den Health-Zugriff selbst entziehst du in iOS unter Einstellungen › Health › Datenzugriff & Geräte › Kurzbefehle.', { ok: 'Trennen', danger: true })) return;
      try { await (await server()).healthTokenWiderrufen(); }
      catch (e) { toast(errText(e), { type: 'err' }); return; }
      setConsent('applehealth', false);
      store.setMeta(META, { getrennt_am: new Date().toISOString() });
      stopWait(); newToken = null; step = 1; st = { ...(st || {}), aktiv: false };
      toast('Verbindung getrennt.', { type: 'ok' });
      draw();
    }
  });

  draw();
  load();
  return () => { alive = false; stopWait(); off(); };
}

function heartIcon() {
  return `<span class="ah-badge" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26"><path fill="currentColor" d="M12 20.5s-8-4.9-8-10.9A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8 2.6c0 6-8 10.9-8 10.9z"/></svg></span>`;
}

/** Kurzer Stand für andere Ansichten (z. B. Gesundheit): {verbunden, letzte} aus dem synchronisierten meta-Dokument. */
export function appleHealthSummary() {
  const m = store.meta(META, {}) || {};
  const imp = store.meta('health_import', null);
  return { verbunden: !!m.verbunden_am && !m.getrennt_am, letzte: imp?.am || null, werte: imp?.werte || [] };
}
