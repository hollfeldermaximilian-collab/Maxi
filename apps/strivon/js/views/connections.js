// Verbundene Apps (#verbindungen): Strava, Polar, WHOOP, Oura, Fitbit, Withings über den STRIVON-Server (OAuth beim
// Anbieter, Tokens nur verschlüsselt auf dem Server) – plus ehrlich, was nur auf anderem Weg geht (Garmin & Co. über
// Strava, Apple Health über den Kurzbefehl, Dateien über den Import). Nie simulierte Verbindungen oder Werte.
import { icon, esc, toast, confirmDialog, openSheet } from '../ui.js';
import { cap, standalone, native } from '../platform.js';
import { pageHead, delegate } from './common.js';
import { loadingBar } from '../loader.js';

const AUTO_KEY = 'strivon.verbindungen.auto';
const AUTO_MIN_MS = 60 * 60 * 1000;

// Eigene Kennzeichen (Monogramme in neutralen Farben) – keine Logos der Anbieter
const MARKS = {
  strava: ['St', '#c2532b'], polar: ['Po', '#b3243a'], whoop: ['Wh', '#3d3d45'], oura: ['Ou', '#6b5b95'],
  fitbit: ['Fb', '#1f8a8a'], withings: ['Wi', '#3b6ea8'], garmin: ['Ga', '#2f5d8a'], more: ['+', '#5a6270'],
  apple: ['AH', '#d0405a'], android: ['HC', '#3f8f4f'], gps: ['GPS', '#2c8c5a'], files: ['Da', '#7a6a3a']
};
const mark = k => { const [t, c] = MARKS[k] || ['?', '#666']; return `<span class="cx-mark" style="background:${c}" aria-hidden="true">${esc(t)}</span>`; };

const NAMES = { strava: 'Strava', polar: 'Polar', whoop: 'WHOOP', oura: 'Oura', fitbit: 'Fitbit', withings: 'Withings' };
const ERRORS = {
  abgebrochen: 'Verbindung abgebrochen – beim Anbieter wurde nicht zugestimmt.',
  anbieter: 'Der Anbieter hat die Verbindung abgelehnt. Bitte später erneut versuchen.',
  sitzung: 'Die Verbindung gehörte zu einer anderen Anmeldung. Bitte hier erneut auf „Verbinden“ tippen.',
  abgelaufen: 'Der Vorgang ist abgelaufen (10 Minuten). Bitte erneut verbinden.',
  'nicht-eingerichtet': 'Diese App ist auf dem Server noch nicht eingerichtet.',
  anmelden: 'Bitte zuerst anmelden.',
  'zu-oft': 'Zu viele Versuche. Bitte in einer Stunde erneut versuchen.',
  getrennt: 'Der Zugriff wurde beim Anbieter beendet. Bitte neu verbinden.',
  limit: 'Der Anbieter begrenzt gerade die Anfragen. Bitte später erneut versuchen.',
  netz: 'Der Anbieter ist gerade nicht erreichbar.'
};

function ensureStyle() {
  if (document.getElementById('cx-style')) return;
  const s = document.createElement('style');
  s.id = 'cx-style';
  s.textContent = `.cx-mark{flex:none;display:inline-grid;place-items:center;width:40px;height:40px;border-radius:12px;color:#fff;font:800 13px/1 var(--display,system-ui);letter-spacing:.02em}
.cx-row{display:flex;gap:12px;align-items:flex-start;padding:14px 16px}.cx-row+.cx-row{border-top:1px solid var(--line)}
.cx-body{flex:1;min-width:0}.cx-top{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.cx-top b{font-size:16px}
.cx-sub{color:var(--ink2);font-size:13px;margin-top:3px}.cx-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.cx-cmd{display:block;margin-top:8px;padding:8px 12px;border-radius:12px;background:var(--raised);font:600 12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;user-select:all;word-break:break-all}`;
  document.head.appendChild(s);
}

const ago = iso => {
  if (!iso) return '';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'gerade eben';
  if (m < 60) return `vor ${m} Min.`;
  if (m < 48 * 60) return `vor ${Math.round(m / 60)} Std.`;
  return new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
};
const resultText = r => {
  if (!r) return '';
  const parts = [];
  if (r.neu) parts.push(`${r.neu} ${r.neu === 1 ? 'neues Training' : 'neue Trainings'}`);
  if (r.tage) parts.push(`Werte für ${r.tage} ${r.tage === 1 ? 'Tag' : 'Tage'}`);
  if (r.doppelt) parts.push(`${r.doppelt} schon vorhanden`);
  return parts.length ? parts.join(' · ') : 'nichts Neues';
};

/** Ergebnis aus #verbindungen/ok-<app> bzw. #verbindungen/fehler-<code>-<app> (Rückweg vom Anbieter). */
export function parseResult(param) {
  const p = String(param || '');
  let m = /^ok-([a-z]+)$/.exec(p);
  if (m) return { ok: true, app: m[1] };
  m = /^fehler-([a-z-]+)-([a-z]+)$/.exec(p);
  return m ? { ok: false, code: m[1], app: m[2] } : null;
}

/** Beim Öffnen der App: verbundene Apps höchstens stündlich abrufen (still; meldet nur Neues). */
export async function autoSyncConnections() {
  if (!standalone() || !cap.uid || !(cap.server?.verbindungen || []).length) return null;
  let last = 0;
  try { last = Number(localStorage.getItem(AUTO_KEY)) || 0; } catch { /* */ }
  if (Date.now() - last < AUTO_MIN_MS) return null;
  try { localStorage.setItem(AUTO_KEY, String(Date.now())); } catch { /* */ }
  try {
    const { verbindungenAbrufen } = await import('../server.js');
    const r = await verbindungenAbrufen({ auto: true });
    const neu = Object.entries(r?.ergebnis || {}).filter(([, x]) => x.ok && (x.neu || x.tage));
    if (neu.length) toast(`Neu aus ${neu.map(([k]) => NAMES[k] || k).join(', ')}: ${neu.map(([, x]) => resultText(x)).join(' · ')}`, { type: 'ok', ms: 5000 });
    return r;
  } catch { return null; }
}

export function connectionsView(el, param) {
  ensureStyle();
  const res = parseResult(param);
  if (param) history.replaceState(null, '', `${location.pathname}${location.search}#verbindungen`);
  if (res?.ok) toast(`${NAMES[res.app] || res.app} ist verbunden. Die Daten der letzten 90 Tage sind übernommen.`, { type: 'ok', ms: 5000 });
  else if (res) toast(ERRORS[res.code] || 'Verbinden hat nicht geklappt.', { type: 'err', ms: 6000 });

  let list = null, error = null, busy = null, alive = true, loading = false;
  const server = () => standalone() && !!cap.server?.verfuegbar;

  const providerRow = a => {
    const getrennt = a.verbunden && a.fehler === 'getrennt';
    const pill = !a.eingerichtet ? '<span class="pill">nicht eingerichtet</span>'
      : getrennt ? '<span class="pill warn">getrennt</span>'
        : a.verbunden ? '<span class="pill acc">verbunden</span>' : '<span class="pill ok">verfügbar</span>';
    let sub = `Liefert: ${a.liefert.map(esc).join(', ')}.`;
    if (a.verbunden && !getrennt) sub += ` Zuletzt abgerufen ${a.letzter_abruf ? ago(a.letzter_abruf) : '–'}${a.ergebnis ? ` (${resultText(a.ergebnis)})` : ''}.`;
    if (a.verbunden && a.fehler && !getrennt) sub += ` Letzter Abruf: ${esc(ERRORS[a.fehler] || 'fehlgeschlagen')}`;
    if (getrennt) sub += ' Der Zugriff wurde beim Anbieter beendet – neu verbinden, um weiter Daten zu bekommen.';
    const acts = !a.eingerichtet ? `<p class="cx-sub">Der Betreiber richtet ${esc(a.name)} einmal auf dem Server ein (kostenloses Entwickler-Konto beim Anbieter):</p><code class="cx-cmd">${esc(a.befehl)}</code>`
      : `<div class="cx-acts">${!a.verbunden || getrennt ? `<button class="btn primary small" data-act="connect" data-app="${esc(a.id)}">${icon('link')} ${getrennt ? 'Neu verbinden' : 'Verbinden'}</button>` : ''}
          ${a.verbunden && !getrennt ? `<button class="btn small" data-act="sync" data-app="${esc(a.id)}" ${busy === a.id ? 'disabled' : ''}>${icon('refresh')} ${busy === a.id ? 'Wird abgerufen …' : 'Jetzt abrufen'}</button>` : ''}
          ${a.verbunden ? `<button class="btn ghost small" data-act="disconnect" data-app="${esc(a.id)}">Trennen</button>` : ''}</div>`;
    return `<div class="cx-row">${mark(a.id)}<div class="cx-body"><div class="cx-top"><b>${esc(a.name)}</b>${pill}</div>
      <p class="cx-sub">${sub}${a.hinweis ? ` ${esc(a.hinweis)}` : ''}</p>${acts}</div></div>`;
  };

  const otherRow = (k, name, pill, sub, link, label) => `<div class="cx-row">${mark(k)}<div class="cx-body"><div class="cx-top"><b>${esc(name)}</b>${pill}</div>
    <p class="cx-sub">${sub}</p>${link ? `<div class="cx-acts"><a class="btn small" href="#${link}">${esc(label)} ${icon('right')}</a></div>` : ''}</div></div>`;

  const others = () => {
    const strava = list?.find(a => a.id === 'strava');
    const viaStrava = strava?.verbunden && strava.fehler !== 'getrennt';
    const gps = native() || (standalone() && 'geolocation' in navigator);
    const health = !!cap.server?.health_import;
    return [
      otherRow('apple', 'Apple Health & Apple Watch', health ? '<span class="pill ok">verfügbar – verbinden</span>' : '<span class="pill">auf diesem Server aus</span>',
        health ? (native() ? 'Direkt aus Apple Health: einmal erlauben (du wählst in iOS die Werte), danach holt die App neue Werte beim Öffnen selbst – auch von der Apple Watch.' : 'Ein Kurzbefehl auf deinem iPhone liest die freigegebenen Werte aus Health (du bestätigst den Zugriff in iOS) und schickt sie täglich in dein Konto – auch von der Apple Watch. Oder: Health-Export als Datei importieren.')
          : native() ? 'Der Health-Import ist auf dem Server gerade ausgeschaltet. Alternative: Health-Export als Datei importieren.' : 'Direkt geht Apple Health nur in einer App aus dem App Store. Alternative: Health-Export als Datei importieren.',
        health ? 'applehealth' : 'datenimport', health ? 'Apple Health verbinden' : 'Datei importieren'),
      otherRow('garmin', 'Garmin Connect', viaStrava ? '<span class="pill acc">über Strava</span>' : '<span class="pill">über Strava</span>',
        `Garmin gibt seine Schnittstelle nur nach Freigabe im Partnerprogramm heraus. Der Weg ohne Freigabe: Garmin Connect lädt jedes Training automatisch zu Strava hoch${viaStrava ? ' – bei dir ist Strava verbunden, Garmin-Trainings kommen also an.' : ' – verbinde Strava (in Garmin Connect: Einstellungen › Verbundene Apps › Strava).'}`),
      otherRow('more', 'Suunto, Coros, Wahoo, Zwift', viaStrava ? '<span class="pill acc">über Strava</span>' : '<span class="pill">über Strava</span>',
        'Diese Apps laden Trainings automatisch zu Strava hoch – mit verbundenem Strava kommen sie in STRIVON an. Einzelne Dateien (FIT, GPX, TCX) gehen auch über den Datei-Import.'),
      native() ? '' : otherRow('android', 'Health Connect (Android)', '<span class="pill warn">nicht verfügbar</span>',
        'Health Connect lässt sich nur aus einer Android-App lesen, nicht aus einer Webseite. Wer eine Uhr von Fitbit, Withings, Oura, Polar oder WHOOP nutzt, verbindet diese oben direkt.'),
      otherRow('gps', 'Live-GPS-Aufzeichnung', gps ? '<span class="pill ok">verfügbar</span>' : '<span class="pill warn">nicht verfügbar</span>',
        gps ? (native() ? 'Läufe, Radfahrten und Spaziergänge direkt mit dem iPhone aufzeichnen – auch bei gesperrtem Bildschirm.' : 'Läufe, Radfahrten und Spaziergänge direkt mit dem Handy aufzeichnen. Der Bildschirm bleibt dabei an (Safari pausiert GPS bei gesperrtem Bildschirm).')
          : 'Standortzugriff ist im eingebetteten Fenster gesperrt. Auf der STRIVON-Webseite verfügbar.', gps ? 'aufzeichnen/run' : null, 'Aufzeichnen'),
      otherRow('files', 'Dateien importieren', '<span class="pill ok">verfügbar</span>',
        'Apple-Health-Export, FIT-, GPX- und TCX-Dateien aus Uhren und Apps (Garmin, Polar, Suunto, Coros, Wahoo, Strava-Export).', 'datenimport', 'Datei importieren')
    ].join('');
  };

  const draw = () => {
    if (!alive) return;
    let top;
    if (!standalone()) {
      top = `<div class="card"><p class="small">Verbundene Apps laufen über den STRIVON-Server: Auf der STRIVON-Webseite verbindest du Strava, Polar, WHOOP, Oura, Fitbit und Withings mit deinem Konto. Hier in Claude geht der Weg über Dateien.</p></div>`;
    } else if (!server()) {
      top = `<div class="card"><p class="small">Der STRIVON-Server ist gerade nicht erreichbar – Apps lassen sich nur mit Server verbinden.</p><div class="cx-acts"><button class="btn small" data-act="reload">${icon('refresh')} Erneut versuchen</button></div></div>`;
    } else if (error) {
      top = `<div class="card"><p class="small">${esc(error)}</p><div class="cx-acts"><button class="btn small" data-act="reload">${icon('refresh')} Erneut versuchen</button></div></div>`;
    } else if (!list) {
      top = '<div class="card" id="cx-load" style="min-height:120px"></div>';
    } else {
      top = `<div class="card" style="padding:0">${list.map(providerRow).join('')}</div>
        <p class="tiny" style="margin-top:8px">STRIVON liest nur, was du beim Anbieter freigibst, und schreibt nie zurück. Daten und Zugangsschlüssel liegen verschlüsselt in deinem Konto; Trennen beendet den Zugriff.</p>`;
    }
    el.innerHTML = `${pageHead('Verbundene Apps', 'Trainings und Tageswerte automatisch übernehmen', '', { r: 'profile', label: 'Profil' })}
      <h2 class="label" style="margin:16px 0 8px">Direkt verbinden</h2>${top}
      <h2 class="label" style="margin:20px 0 8px">Über andere Wege</h2><div class="card" style="padding:0">${others()}</div>`;
    const box = el.querySelector('#cx-load');
    if (box) loadingBar(box, { label: 'Verbindungen werden geladen …', expect: 1500 });
  };

  const load = async () => {
    if (!server()) { draw(); return; }
    if (loading) return;
    loading = true; error = null; list = null; draw();
    try {
      const { verbindungen } = await import('../server.js');
      const r = await verbindungen();
      list = r.anbieter || [];
    } catch (e) {
      error = e?.code === 'session_expired' ? 'Bitte melde dich an, um Apps zu verbinden.' : (e?.message || 'Verbindungen konnten nicht geladen werden.');
    }
    loading = false;
    draw();
  };

  const off = delegate(el, {
    reload: () => load(),
    connect: async b => {
      const app = b.dataset.app;
      const name = NAMES[app] || app;
      const ok = await confirmDialog(native() ? `Das Verbinden mit ${name} läuft auf der STRIVON-Webseite in Safari: dort mit deinem STRIVON-Konto anmelden und bei ${name} bestätigen, welche Daten STRIVON lesen darf. Danach erscheint die Verbindung auch hier in der App.` : `Du wirst zu ${name} weitergeleitet. Dort meldest du dich an und bestätigst, welche Daten STRIVON lesen darf. Danach kommst du hierher zurück.`, { ok: native() ? 'In Safari öffnen' : `Weiter zu ${name}`, title: `${name} verbinden` });
      if (!ok) return;
      (await import('../server.js')).verbinden(app);
    },
    sync: async b => {
      const app = b.dataset.app;
      busy = app; draw();
      try {
        const r = await (await import('../server.js')).verbindungAbrufen(app);
        toast(`${NAMES[app] || app}: ${resultText(r)}.`, { type: 'ok' });
      } catch (e) { toast(e?.message || 'Abruf fehlgeschlagen.', { type: 'err' }); }
      busy = null;
      await load();
    },
    disconnect: b => {
      const app = b.dataset.app;
      const name = NAMES[app] || app;
      const sh = openSheet(`<p class="muted">STRIVON beendet den Zugriff bei ${esc(name)} (soweit ${esc(name)} das erlaubt) und löscht die Zugangsschlüssel. Bereits übernommene Trainings und Werte bleiben in deinem Konto – außer du wählst es unten.</p>
        <label class="switch card" style="margin-top:14px"><span><b>Auch importierte Daten löschen</b><br><span class="small muted">Trainings und unveränderte Tageswerte aus ${esc(name)}</span></span><input type="checkbox" id="cx-del"></label>
        <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn ghost" data-close>Abbrechen</button><button class="btn danger" id="cx-go">Trennen</button></div>`, { title: `${name} trennen` });
      sh.el.querySelector('#cx-go').addEventListener('click', async () => {
        const loeschen = sh.el.querySelector('#cx-del').checked;
        sh.close?.();
        try {
          const r = await (await import('../server.js')).verbindungTrennen(app, { loeschen });
          const g = r.geloescht, del = g ? [g.trainings ? `${g.trainings} ${g.trainings === 1 ? 'Training' : 'Trainings'}` : '', g.tage ? `Werte von ${g.tage} ${g.tage === 1 ? 'Tag' : 'Tagen'}` : ''].filter(Boolean).join(' und ') : '';
          toast(`${name} getrennt${g ? (del ? ` – ${del} gelöscht` : ' – keine übernommenen Daten vorhanden') : ''}.${r.beim_anbieter_beendet ? '' : ` Den Zugriff kannst du zusätzlich in ${name} unter verbundenen Apps entfernen.`}`, { type: 'ok', ms: 6000 });
        } catch (e) { toast(e?.message || 'Trennen fehlgeschlagen.', { type: 'err' }); }
        load();
      });
    }
  });
  const onCap = () => { if (server() && !list && !error) load(); else if (!loading) draw(); };
  document.addEventListener('athvx:cap', onCap);
  load();
  return () => { alive = false; off?.(); document.removeEventListener('athvx:cap', onCap); };
}
