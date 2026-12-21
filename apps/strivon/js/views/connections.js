// Verbundene Apps (#verbindungen).
// iOS-App: Apple Health ist die Sammelstelle – was Garmin Connect, Polar Flow, Oura, WHOOP, Withings, Suunto, COROS
// oder Strava dorthin schreiben, übernimmt STRIVON automatisch (zwei kurze Schritte, keine Webseite). Ist für eine Marke
// die direkte Server-Verbindung freigeschaltet, öffnet „Verbinden“ den Anbieter direkt in der App (server.verbinden:
// ASWebAuthenticationSession, Rückweg strivon://verbindung). Web: direkte Verbindungen über den Server, sonst
// „bald verfügbar“. Nie simulierte Verbindungen oder Werte.
import { icon, esc, toast, confirmDialog, openSheet } from '../ui.js';
import { cap, standalone, native } from '../platform.js';
import { pageHead, delegate } from './common.js';
import { loadingBar } from '../loader.js';
import { BRANDS, BRAND_ORDER, brandName, brandSeen, logo } from '../brands.js';
import { natState, nativeUsable, healthOn, healthEinschalten, healthFehlerText, nativeHealthSync, merkeQuellen, HEALTH_CONSENT } from './applehealth.js';

const AUTO_KEY = 'strivon.verbindungen.auto';
const AUTO_MIN_MS = 60 * 60 * 1000;
const VIA_KEY = 'strivon.verbindungen.health'; // Marken, die jemand über Apple Health eingerichtet hat (je Gerät)
const QUELLEN_MIN_MS = 20e3;

const ERRORS = {
  abgebrochen: 'Verbindung abgebrochen – beim Anbieter wurde nicht zugestimmt.',
  anbieter: 'Der Anbieter hat die Verbindung abgelehnt. Bitte später erneut versuchen.',
  sitzung: 'Die Verbindung gehörte zu einer anderen Anmeldung. Bitte hier erneut auf „Verbinden“ tippen.',
  abgelaufen: 'Der Vorgang ist abgelaufen (10 Minuten). Bitte erneut verbinden.',
  'nicht-eingerichtet': 'Diese Verbindung ist noch nicht freigeschaltet.',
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
  s.textContent = `.cx-logo{flex:none;display:inline-grid;place-items:center;width:64px;height:40px;border-radius:12px;background:#fff;border:1px solid var(--line);overflow:hidden}
.cx-word{font:800 10px/1 var(--display,system-ui);letter-spacing:.08em;text-transform:uppercase;color:#15171b}
.cx-row{display:flex;gap:12px;align-items:flex-start;padding:14px 16px}.cx-row+.cx-row{border-top:1px solid var(--line)}
.cx-body{flex:1;min-width:0}.cx-top{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.cx-top b{font-size:16px}
.cx-sub{color:var(--ink2);font-size:13px;margin-top:3px}.cx-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.cx-steps{list-style:none;margin:14px 0 0;padding:0;display:grid;gap:10px}
.cx-steps li{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border-radius:14px;background:var(--raised)}
.cx-n{flex:none;display:inline-grid;place-items:center;width:26px;height:26px;border-radius:50%;background:var(--accent);color:var(--accent-ink,#fff);font-weight:800;font-size:13px}
.cx-steps li.done .cx-n{background:var(--ok,#2e9e5b)}.cx-path{margin-top:6px;font-weight:700;font-size:14px;line-height:1.45}`;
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
  if (r.verknuepft) parts.push(`${r.verknuepft} an STRIVON-${r.verknuepft === 1 ? 'Einheit' : 'Einheiten'} angehängt`);
  if (r.doppelt) parts.push(`${r.doppelt} schon vorhanden`);
  return parts.length ? parts.join(' · ') : 'nichts Neues';
};
const via = () => { try { const v = JSON.parse(localStorage.getItem(VIA_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const setVia = (k, on) => { try { const v = via(); if (on) v[k] = new Date().toISOString(); else delete v[k]; localStorage.setItem(VIA_KEY, JSON.stringify(v)); } catch { /* */ } };

/** Ergebnis aus #verbindungen/ok-<app> bzw. #verbindungen/fehler-<code>-<app> (Rückweg vom Anbieter im Web). */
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
    if (neu.length) toast(`Neu aus ${neu.map(([k]) => brandName(k)).join(', ')}: ${neu.map(([, x]) => resultText(x)).join(' · ')}`, { type: 'ok', ms: 5000 });
    return r;
  } catch { return null; }
}

export function connectionsView(el, param) {
  ensureStyle();
  const res = parseResult(param);
  if (param) history.replaceState(null, '', `${location.pathname}${location.search}#verbindungen`);
  if (res?.ok) toast(`${brandName(res.app)} ist verbunden. Die Daten der letzten 90 Tage sind übernommen.`, { type: 'ok', ms: 5000 });
  else if (res) toast(ERRORS[res.code] || 'Verbinden hat nicht geklappt.', { type: 'err', ms: 6000 });

  let list = null, error = null, busy = null, alive = true, loading = false, quellenAm = 0;
  const app = native();
  const server = () => standalone() && !!cap.server?.verfuegbar;
  const direct = k => { const d = BRANDS[k]?.direkt; return d ? list?.find(a => a.id === d && a.eingerichtet) || null : null; };

  // ---------- Zeilen ----------
  const row = (k, name, pill, sub, acts = '') => `<div class="cx-row">${logo(k)}<div class="cx-body"><div class="cx-top"><b>${esc(name)}</b>${pill}</div>
    <p class="cx-sub">${sub}</p>${acts ? `<div class="cx-acts">${acts}</div>` : ''}</div></div>`;

  const directRow = (k, a) => {
    const getrennt = a.verbunden && a.fehler === 'getrennt';
    const pill = getrennt ? '<span class="pill warn">getrennt</span>' : a.verbunden ? '<span class="pill acc">verbunden</span>' : '';
    let sub = `Liefert: ${a.liefert.map(esc).join(', ')}.`;
    if (a.verbunden && !getrennt) sub += ` Zuletzt abgerufen ${a.letzter_abruf ? ago(a.letzter_abruf) : '–'}${a.ergebnis ? ` (${resultText(a.ergebnis)})` : ''}.`;
    if (a.verbunden && a.fehler && !getrennt) sub += ` Letzter Abruf: ${esc(ERRORS[a.fehler] || 'fehlgeschlagen')}`;
    if (getrennt) sub += ' Der Zugriff wurde beim Anbieter beendet – neu verbinden, um weiter Daten zu bekommen.';
    const on = busy === a.id;
    const acts = `${!a.verbunden || getrennt ? `<button class="btn primary small" data-act="connect" data-app="${esc(a.id)}" ${on ? 'disabled' : ''}>${icon('link')} ${on ? 'Verbinde …' : getrennt ? 'Neu verbinden' : 'Verbinden'}</button>` : ''}
      ${a.verbunden && !getrennt ? `<button class="btn small" data-act="sync" data-app="${esc(a.id)}" ${on ? 'disabled' : ''}>${icon('refresh')} ${on ? 'Wird abgerufen …' : 'Jetzt abrufen'}</button>` : ''}
      ${a.verbunden ? `<button class="btn ghost small" data-act="disconnect" data-app="${esc(a.id)}">Trennen</button>` : ''}`;
    return row(k, BRANDS[k].name, pill, sub, acts);
  };

  const soon = (k, sub) => row(k, BRANDS[k].name, '<span class="pill">bald verfügbar</span>', sub);

  // iOS-App: Marke über Apple Health
  const healthRow = k => {
    const b = BRANDS[k];
    const hub = healthOn();
    const seen = hub && brandSeen(natState().quellen, k);
    const set = hub && (seen || !!via()[k]);
    const pill = seen ? '<span class="pill acc">über Apple Health verbunden</span>' : set ? '<span class="pill warn">wartet auf Daten</span>' : '';
    const sub = seen ? `Daten von ${esc(b.name)} erhalten – neue kommen automatisch über Apple Health.`
      : set ? `Noch keine Daten von ${esc(b.name)} in Apple Health. In ${esc(b.app)}: ${b.pfad.map(esc).join(' › ')} einschalten.`
        : k === 'garmin' ? 'Garmin gibt seine Schnittstelle nur Partnern frei. Deine Garmin-Daten kommen deshalb über Apple Health – genauso automatisch.'
          : `Über Apple Health – zwei kurze Schritte, kein extra Konto.`;
    const acts = set ? `<button class="btn ghost small" data-act="via" data-k="${k}">${seen ? 'So funktioniert’s' : 'Anleitung'}</button>`
      : `<button class="btn primary small" data-act="via" data-k="${k}">${icon('link')} Verbinden</button>`;
    return row(k, b.name, pill, sub, acts);
  };

  const brandRow = k => {
    const b = BRANDS[k], a = direct(k);
    if (a) return directRow(k, a);
    if (app) return b.health ? healthRow(k) : soon(k, `${esc(b.name)} schreibt nicht nach Apple Health; die direkte Verbindung folgt.`);
    // Web
    const strava = direct('strava');
    if (!b.direkt && strava) {
      const ok = strava.verbunden && strava.fehler !== 'getrennt';
      return row(k, b.name, ok ? '<span class="pill acc">über Strava</span>' : '<span class="pill">über Strava</span>',
        `${esc(b.app)} lädt Trainings automatisch zu Strava hoch${ok ? ' – Strava ist verbunden, sie kommen also an.' : ' – verbinde dazu Strava.'}`);
    }
    return soon(k, 'Die direkte Verbindung folgt.');
  };

  const hubRow = () => {
    const S = cap.server, n = natState(), hub = healthOn();
    if (!S?.health_import) return row('apple', 'Apple Health', '<span class="pill">gerade aus</span>', 'Der Health-Import ist auf dem Server gerade ausgeschaltet.');
    const names = [...new Set((n.quellen || []).map(q => q.name).filter(Boolean))].slice(0, 5);
    const sub = hub
      ? `Sammelstelle für Uhr und Apps. Letzter Abgleich: ${n.letzte ? ago(n.letzte) : '–'}${names.length ? `. Daten von: ${names.map(esc).join(', ')}` : ''}.`
      : 'Die Sammelstelle für Uhr und Apps: Was Garmin, Polar, Oura & Co. nach Apple Health schreiben, übernimmt STRIVON automatisch – auch von der Apple Watch.';
    return row('apple', 'Apple Health', hub ? '<span class="pill acc">verbunden</span>' : '',
      sub, hub ? `<a class="btn small" href="#applehealth">Details ${icon('right')}</a>` : `<button class="btn primary small" data-act="hub">${icon('link')} Verbinden</button>`);
  };

  const others = () => [
    app ? row('mehr', 'Weitere Apps', '', 'Wahoo, Zwift, Komoot & Co.: Alles, was eine App nach Apple Health schreibt, übernimmt STRIVON automatisch.') : '',
    row('dateien', 'GPX- und TCX-Dateien', '', 'Aktivitäten aus Uhren und Apps als Datei importieren.', `<a class="btn small" href="#endurance">Zu Ausdauer ${icon('right')}</a>`)
  ].join('');

  const draw = () => {
    if (!alive) return;
    let body;
    if (!standalone()) {
      body = `<div class="card"><p class="small">Apps verbinden geht in der STRIVON-App und auf der STRIVON-Webseite. Hier in Claude geht der Weg über Dateien.</p></div>
        <h2 class="label" style="margin:20px 0 8px">Weitere Wege</h2><div class="card" style="padding:0">${row('dateien', 'GPX- und TCX-Dateien', '', 'Aktivitäten aus Uhren und Apps als Datei importieren.', `<a class="btn small" href="#endurance">Zu Ausdauer ${icon('right')}</a>`)}</div>`;
    } else if (!server()) {
      body = `<div class="card"><p class="small">Der STRIVON-Server ist gerade nicht erreichbar – Apps lassen sich nur mit Server verbinden.</p><div class="cx-acts"><button class="btn small" data-act="reload">${icon('refresh')} Erneut versuchen</button></div></div>`;
    } else if (!cap.uid) {
      body = '<div class="card"><p class="small">Bitte melde dich an, um Apps zu verbinden.</p><div class="cx-acts"><a class="btn primary small" href="#anmelden">Anmelden</a></div></div>';
    } else if (error) {
      body = `<div class="card"><p class="small">${esc(error)}</p><div class="cx-acts"><button class="btn small" data-act="reload">${icon('refresh')} Erneut versuchen</button></div></div>`;
    } else if (!list) {
      body = '<div class="card" id="cx-load" style="min-height:120px"></div>';
    } else {
      body = `${app ? `<div class="card" style="padding:0">${hubRow()}</div>` : ''}
        <h2 class="label" style="margin:20px 0 8px">Uhren &amp; Apps</h2><div class="card" style="padding:0">${BRAND_ORDER.map(brandRow).join('')}</div>
        <p class="tiny" style="margin-top:8px">STRIVON liest nur, was du freigibst, und schreibt nie zurück. Daten und Zugangsschlüssel liegen verschlüsselt in deinem Konto; Trennen beendet den Zugriff.${app ? ' Menünamen in den Hersteller-Apps können je nach Version leicht abweichen.' : ''}</p>
        <h2 class="label" style="margin:20px 0 8px">Weitere Wege</h2><div class="card" style="padding:0">${others()}</div>`;
    }
    el.innerHTML = `${pageHead('Verbundene Apps', 'Trainings, Schlaf und Tageswerte automatisch übernehmen', '', { r: 'profile', label: 'Profil' })}<div style="margin-top:16px">${body}</div>`;
    const box = el.querySelector('#cx-load');
    if (box) loadingBar(box, { label: 'Verbindungen werden geladen …', expect: 1500 });
  };

  const load = async () => {
    if (!server() || !cap.uid) { draw(); return; }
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

  // Welche Apps schreiben nach Apple Health? (beim Öffnen und bei Rückkehr aus einer Hersteller-App)
  const refreshQuellen = async () => {
    if (!app || !healthOn() || Date.now() - quellenAm < QUELLEN_MIN_MS) return;
    quellenAm = Date.now();
    try { const N = await import('../native.js'); merkeQuellen(await N.healthLesen(3)); } catch { /* ohne Quellen bleibt die Anzeige vorsichtig */ }
    draw();
  };

  const einschalten = async () => {
    try { await healthEinschalten(); return true; } catch (e) {
      const t = healthFehlerText(e); if (t) toast(t, { type: 'err', ms: 6500 });
      return false;
    }
  };
  const nachEinschalten = () => { quellenAm = 0; nativeHealthSync({ force: true }).catch(() => { }).finally(() => { refreshQuellen(); }); };

  // Zwei Schritte: in der Hersteller-App Apple Health einschalten, STRIVON Apple Health erlauben
  const viaSheet = k => {
    const b = BRANDS[k];
    if (!nativeUsable()) { toast('Bitte zuerst anmelden – die Werte landen in deinem Konto.', { type: 'err' }); return; }
    const on = healthOn();
    const intro = k === 'garmin' ? 'Garmin gibt seine Schnittstelle nur Partnern frei. Deshalb kommen deine Garmin-Daten über Apple Health zu STRIVON – genauso automatisch.'
      : `${esc(b.app)} schreibt deine Daten nach Apple Health. STRIVON übernimmt sie von dort – automatisch.`;
    const sh = openSheet(`<p class="small muted">${intro}</p>
      <ol class="cx-steps">
        <li><span class="cx-n">1</span><div><b>In ${esc(b.app)} Apple Health einschalten</b><p class="cx-path">${b.pfad.map(esc).join(' › ')}</p><p class="tiny" style="margin-top:4px">Dort alles erlauben, was du teilen willst – z. B. Trainings, Schlaf und Schritte.</p></div></li>
        <li class="${on ? 'done' : ''}"><span class="cx-n">${on ? icon('check', 'width="14" height="14"') : '2'}</span><div><b>STRIVON Apple Health erlauben</b>${on ? '<p class="small muted" style="margin-top:4px">Erledigt – STRIVON liest Apple Health bereits.</p>' : `<p class="tiny" style="margin-top:4px">${esc(HEALTH_CONSENT)}</p>`}</div></li>
      </ol>
      <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn ghost" data-close>Später</button><button class="btn primary" data-go>${on ? 'Fertig' : 'Zustimmen &amp; erlauben'}</button></div>`, { title: `${b.name} verbinden` });
    sh.el.querySelector('[data-go]').addEventListener('click', async e => {
      const btn = e.currentTarget;
      btn.disabled = true;
      if (!on && !await einschalten()) { btn.disabled = false; return; }
      setVia(k, true);
      sh.close();
      toast(`${b.name} ist über Apple Health verbunden. Neue Daten kommen automatisch.`, { type: 'ok', ms: 5000 });
      nachEinschalten();
      draw();
    });
  };

  const hubSheet = () => {
    if (!nativeUsable()) { toast('Bitte zuerst anmelden – die Werte landen in deinem Konto.', { type: 'err' }); return; }
    const sh = openSheet(`<p class="small muted">STRIVON liest die Werte, die du gleich in iOS freigibst (je Wert ein Schalter): Schritte, Energie, Schlaf, Puls, Gewicht und Trainings – auch von deiner Uhr.</p>
      <p class="tiny" style="margin-top:12px">${esc(HEALTH_CONSENT)}</p>
      <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn ghost" data-close>Später</button><button class="btn primary" data-go>Zustimmen &amp; erlauben</button></div>`, { title: 'Apple Health verbinden' });
    sh.el.querySelector('[data-go]').addEventListener('click', async e => {
      const btn = e.currentTarget;
      btn.disabled = true;
      if (!await einschalten()) { btn.disabled = false; return; }
      sh.close();
      toast('Apple Health ist verbunden.', { type: 'ok' });
      nachEinschalten();
      draw();
    });
  };

  const off = delegate(el, {
    reload: () => load(),
    hub: () => hubSheet(),
    via: b => viaSheet(b.dataset.k),
    connect: async b => {
      const id = b.dataset.app, name = brandName(id);
      if (!app) {
        if (await confirmDialog(`Du wirst zu ${name} weitergeleitet. Dort meldest du dich an und bestätigst, welche Daten STRIVON lesen darf. Danach kommst du hierher zurück.`, { ok: `Weiter zu ${name}`, title: `${name} verbinden` })) (await import('../server.js')).verbinden(id);
        return;
      }
      busy = id; draw();
      try {
        await (await import('../server.js')).verbinden(id);
        toast(`${name} ist verbunden. Die Daten der letzten 90 Tage sind übernommen.`, { type: 'ok', ms: 5000 });
      } catch (e) {
        if (e?.code !== 'abgebrochen') toast(ERRORS[e?.code] || e?.message || 'Verbinden hat nicht geklappt.', { type: 'err', ms: 6000 });
      }
      busy = null;
      await load();
    },
    sync: async b => {
      const id = b.dataset.app;
      busy = id; draw();
      try {
        const r = await (await import('../server.js')).verbindungAbrufen(id);
        toast(`${brandName(id)}: ${resultText(r)}.`, { type: 'ok' });
      } catch (e) { toast(ERRORS[e?.code] || e?.message || 'Abruf fehlgeschlagen.', { type: 'err' }); }
      busy = null;
      await load();
    },
    disconnect: b => {
      const id = b.dataset.app, name = brandName(id);
      const sh = openSheet(`<p class="muted">STRIVON beendet den Zugriff bei ${esc(name)} (soweit ${esc(name)} das erlaubt) und löscht die Zugangsschlüssel. Bereits übernommene Trainings und Werte bleiben in deinem Konto – außer du wählst es unten.</p>
        <label class="switch card" style="margin-top:14px"><span><b>Auch importierte Daten löschen</b><br><span class="small muted">Trainings und unveränderte Tageswerte aus ${esc(name)}</span></span><input type="checkbox" id="cx-del"></label>
        <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn ghost" data-close>Abbrechen</button><button class="btn danger" id="cx-go">Trennen</button></div>`, { title: `${name} trennen` });
      sh.el.querySelector('#cx-go').addEventListener('click', async () => {
        const loeschen = sh.el.querySelector('#cx-del').checked;
        sh.close?.();
        try {
          const r = await (await import('../server.js')).verbindungTrennen(id, { loeschen });
          const g = r.geloescht, del = g ? [g.trainings ? `${g.trainings} ${g.trainings === 1 ? 'Training' : 'Trainings'}` : '', g.tage ? `Werte von ${g.tage} ${g.tage === 1 ? 'Tag' : 'Tagen'}` : ''].filter(Boolean).join(' und ') : '';
          toast(`${name} getrennt${g ? (del ? ` – ${del} gelöscht` : ' – keine übernommenen Daten vorhanden') : ''}.${r.beim_anbieter_beendet ? '' : ` Den Zugriff kannst du zusätzlich in ${name} unter verbundenen Apps entfernen.`}`, { type: 'ok', ms: 6000 });
        } catch (e) { toast(e?.message || 'Trennen fehlgeschlagen.', { type: 'err' }); }
        load();
      });
    }
  });
  const onCap = () => { if (server() && cap.uid && !list && !error) load(); else if (!loading) draw(); };
  const onResume = () => refreshQuellen();
  const onVisible = () => { if (document.visibilityState === 'visible') refreshQuellen(); };
  const onSync = () => { if (!loading) draw(); };
  document.addEventListener('athvx:cap', onCap);
  document.addEventListener('strivon:resume', onResume);
  document.addEventListener('visibilitychange', onVisible);
  document.addEventListener('strivon:health-sync', onSync);
  load();
  refreshQuellen();
  return () => {
    alive = false; off?.();
    document.removeEventListener('athvx:cap', onCap);
    document.removeEventListener('strivon:resume', onResume);
    document.removeEventListener('visibilitychange', onVisible);
    document.removeEventListener('strivon:health-sync', onSync);
  };
}
