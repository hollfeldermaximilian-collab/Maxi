// Admin: Kennzahlen für den Betreiber (#admin). Nur für Konten mit Admin-Recht (cap.server.user.admin); der Server prüft
// das selbst noch einmal (GET /konto/admin/uebersicht → 403 sonst). Gezeigt werden nur zusammengefasste Zahlen und
// gekürzte E-Mail-Adressen, keine Inhalte. Fehlende Werte erscheinen als „–“ bzw. der Abschnitt entfällt.
import { icon, esc } from '../ui.js';
import { cap } from '../platform.js';
import { pageHead, delegate } from './common.js';
import { loadingBar } from '../loader.js';
import { fmtZahl, fmtAnteil, zahl, zeitRel, datum, datumZeit, standText, wegeListe, wegName, appName, reihe, hatWerte, balkenSVG, reiheText, reiheKurz } from '../core/adminstats.js';

const AUTO_MS = 60000; // „Aktiv jetzt“ frisch halten, solange die Seite offen und sichtbar ist
const istAdmin = () => !!cap.server?.user?.admin;

const kein = () => `${pageHead('Admin', '', '', { r: 'profile', label: 'Profil' })}
  <div class="card stack adm-none"><span class="adm-none-ic">${icon('lock')}</span><h3>Kein Zugriff</h3>
    <p class="small muted">Diese Seite ist nur für Admins. Admin-Rechte vergibt der Betreiber auf dem Server.</p>
    <a class="btn small" href="#profile" style="justify-self:start">Zum Profil</a></div>`;

function kachel(label, wert, sub = '', mod = '', tip = '') {
  return `<div class="adm-kpi${mod ? ` ${mod}` : ''}"${tip ? ` title="${esc(tip)}"` : ''}><span class="adm-kpi-l">${esc(label)}</span><b class="tnum">${fmtZahl(wert)}</b>${sub ? `<span class="adm-kpi-s">${sub}</span>` : ''}</div>`;
}

function kontenKarte(k) {
  if (!k) return '';
  return `<section class="card adm-card adm-konten"><h3 class="adm-h">${icon('users')}Konten</h3>
    <div class="adm-kpis">${kachel('Gesamt', k.gesamt, 'alle Konten', 'big')}${kachel('Heute', k.neu_heute, 'neu', '', 'Neue Konten heute')}${kachel('7 Tage', k.neu_7t, 'neu', '', 'Neue Konten in den letzten 7 Tagen')}${kachel('30 Tage', k.neu_30t, 'neu', '', 'Neue Konten in den letzten 30 Tagen')}</div></section>`;
}

function aktivKarte(a, gesamt) {
  if (!a) return '';
  const anteil = v => { const t = fmtAnteil(v, gesamt); return t ? `${t} aller` : 'aktiv'; };
  const tip = (v, wann) => { const t = fmtAnteil(v, gesamt); return `Aktive Konten ${wann}${t ? ` – ${t} aller Konten` : ''}`; };
  return `<section class="card adm-card adm-aktiv"><h3 class="adm-h">${icon('bolt')}Aktivität</h3>
    <div class="adm-kpis">${kachel('Aktiv jetzt', a.jetzt, '<span class="adm-live" aria-hidden="true"></span>letzte Minuten', 'big live')}${kachel('Heute', a.heute, anteil(a.heute), '', tip(a.heute, 'heute'))}${kachel('7 Tage', a['7t'], anteil(a['7t']), '', tip(a['7t'], 'in den letzten 7 Tagen'))}${kachel('30 Tage', a['30t'], anteil(a['30t']), '', tip(a['30t'], 'in den letzten 30 Tagen'))}</div></section>`;
}

function verlaufKarte(v) {
  const neu = reihe(v, 'neu'), akt = reihe(v, 'aktiv');
  const teile = [];
  if (hatWerte(neu)) teile.push(`<div class="adm-chart-box"><div class="adm-chart-h"><span>Neue Konten pro Tag</span><span class="tiny">${esc(reiheKurz(neu))}</span></div><div class="adm-chart" data-chart="neu" role="figure" aria-label="${esc(reiheText(neu, 'Neue Konten pro Tag'))}"></div></div>`);
  if (hatWerte(akt)) teile.push(`<div class="adm-chart-box"><div class="adm-chart-h"><span>Aktive Konten pro Tag</span><span class="tiny">${esc(reiheKurz(akt, { summe: false }))}</span></div><div class="adm-chart" data-chart="aktiv" role="figure" aria-label="${esc(reiheText(akt, 'Aktive Konten pro Tag', { summe: false }))}"></div></div>`);
  if (!teile.length) return '';
  return `<section class="card adm-card adm-verlauf"><h3 class="adm-h">${icon('calendar')}Letzte ${Math.max(neu.length, akt.length)} Tage</h3><div class="adm-charts">${teile.join('')}</div></section>`;
}

function wegeKarte(w) {
  const rows = wegeListe(w);
  if (!rows.length) return '';
  const max = Math.max(1, ...rows.map(r => r.n));
  return `<section class="card adm-card adm-wege"><h3 class="adm-h">${icon('lock')}Anmeldewege</h3>
    <ul class="adm-bars">${rows.map(r => `<li title="${esc(`${r.label}: ${fmtZahl(r.n)} Konten`)}"><span class="adm-bars-l">${esc(r.label)}</span><span class="adm-bars-t">${r.n > 0 ? `<span class="adm-bars-f" style="width:${((r.n / max) * 100).toFixed(1)}%"></span>` : ''}</span><b class="tnum">${fmtZahl(r.n)}</b><span class="adm-bars-p tnum">${esc(fmtAnteil(r.n, rows.reduce((s, x) => s + x.n, 0)))}</span></li>`).join('')}</ul></section>`;
}

function funktionenKarte(f) {
  if (!f || typeof f !== 'object') return '';
  const zeilen = [];
  const z = (label, v, { warn = false, sub = '' } = {}) => { if (v === undefined) return; zeilen.push(`<li class="${warn && zahl(v) > 0 ? 'warn' : ''}"><span class="grow">${esc(label)}${sub ? `<br><span class="tiny">${esc(sub)}</span>` : ''}</span><b class="tnum">${fmtZahl(v)}</b></li>`); };
  z('Apple Health verbunden', f.health_import);
  z('Geräte mit Mitteilungen', f.push_geraete);
  if (f.verbindungen && typeof f.verbindungen === 'object') for (const [k, v] of Object.entries(f.verbindungen)) z(`${appName(k)} verbunden`, v);
  z('Beiträge bei Freunde', f.freunde_beitraege);
  z('Offene Chat-Meldungen', f.chat_meldungen_offen, { warn: true, sub: zahl(f.chat_meldungen_offen) > 0 ? 'Binnen 24 Stunden prüfen' : '' });
  z('Gesperrte Konten', f.gesperrt);
  if (!zeilen.length) return '';
  return `<section class="card adm-card adm-funk"><h3 class="adm-h">${icon('grid')}Funktionen</h3><ul class="adm-list">${zeilen.join('')}</ul></section>`;
}

function letzteKarte(l) {
  if (!Array.isArray(l) || !l.length) return '';
  const jetzt = Date.now();
  const zeile = k => `<tr>
    <td data-l="Name">${k.name ? `<b>${esc(k.name)}</b>` : '<span class="muted">ohne Namen</span>'}</td>
    <td data-l="E-Mail" class="adm-mail">${k.email ? esc(k.email) : '–'}</td>
    <td data-l="Anmeldeweg">${k.weg ? esc(wegName(k.weg)) : '–'}</td>
    <td data-l="Erstellt" title="${esc(datumZeit(k.erstellt))}">${esc(datum(k.erstellt))}</td>
    <td data-l="Zuletzt aktiv" title="${esc(datumZeit(k.zuletzt_aktiv))}">${esc(zeitRel(k.zuletzt_aktiv, jetzt))}</td></tr>`;
  return `<section class="card adm-card adm-letzte"><h3 class="adm-h">${icon('user')}Neueste Konten</h3>
    <div class="adm-table-wrap"><table class="adm-table"><thead><tr><th scope="col">Name</th><th scope="col">E-Mail</th><th scope="col">Anmeldeweg</th><th scope="col">Erstellt</th><th scope="col">Zuletzt aktiv</th></tr></thead>
    <tbody>${l.map(zeile).join('')}</tbody></table></div></section>`;
}

function inhalt(d) {
  const teile = [kontenKarte(d.konten), aktivKarte(d.aktiv, d.konten?.gesamt), verlaufKarte(d.verlauf), wegeKarte(d.anmeldewege), funktionenKarte(d.funktionen), letzteKarte(d.letzte)].filter(Boolean);
  if (!teile.length) return '<div class="card"><p class="small muted">Der Server hat noch keine Kennzahlen geliefert.</p></div>';
  return `<div class="adm-grid">${teile.join('')}</div>`;
}

export function adminView(el) {
  if (!istAdmin()) { el.innerHTML = kein(); return; }
  let daten = null, laden = null, timer = 0, ro = null, weg = false;
  const head = () => `${pageHead('Admin', daten?.stand ? `Kennzahlen für den Betrieb · Stand ${esc(standText(daten.stand))}` : 'Kennzahlen für den Betrieb', `<button class="btn small" type="button" data-act="neu"${laden ? ' disabled' : ''}>${icon('refresh')}Aktualisieren</button>`, { r: 'profile', label: 'Profil' })}`;
  const fuss = () => {
    const sv = daten?.server || {};
    const mb = zahl(sv.datenbank_mb), schema = zahl(sv.schema);
    const extra = [mb != null ? `Datenbank ${mb < 10 ? mb.toLocaleString('de-DE', { maximumFractionDigits: 1 }) : fmtZahl(mb)} MB` : '', schema != null ? `Schema ${fmtZahl(schema)}` : '', sv.version ? `Server ${esc(String(sv.version))}` : ''].filter(Boolean);
    return `<p class="tiny adm-foot">Nur für Admins sichtbar · zusammengefasste Zahlen, E-Mail-Adressen gekürzt, keine Inhalte${extra.length ? ` · ${extra.join(' · ')}` : ''}</p>`;
  };

  const zeichnen = () => {
    if (!daten) return;
    for (const box of el.querySelectorAll('.adm-chart[data-chart]')) {
      const feld = box.dataset.chart, r = reihe(daten.verlauf, feld);
      const w = box.clientWidth; if (!w) continue;
      const einheit = feld === 'neu' ? n => `${fmtZahl(n)} ${n === 1 ? 'neues Konto' : 'neue Konten'}` : n => `${fmtZahl(n)} aktiv`;
      box.innerHTML = balkenSVG(r, { breite: w, hoehe: w < 420 ? 150 : 180, einheit, titel: reiheText(r, feld === 'neu' ? 'Neue Konten pro Tag' : 'Aktive Konten pro Tag', { summe: feld === 'neu' }) });
    }
  };
  const malen = () => {
    if (weg) return;
    el.innerHTML = `${head()}<div class="adm-body">${daten ? inhalt(daten) : ''}</div>${daten ? fuss() : ''}`;
    zeichnen();
    ro?.disconnect();
    if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(() => zeichnen()); el.querySelectorAll('.adm-chart').forEach(c => ro.observe(c)); }
  };

  const holen = async ({ still = false } = {}) => {
    if (laden || weg) return;
    const S = await import('../server.js');
    laden = new AbortController();
    let bar = null;
    if (!still) {
      el.querySelector('[data-act=neu]')?.setAttribute('disabled', '');
      let slot = el.querySelector('.adm-load');
      if (!slot) { slot = document.createElement('div'); slot.className = 'adm-load'; (el.querySelector('.adm-body') || el).prepend(slot); }
      slot.replaceChildren();
      bar = loadingBar(slot, { label: 'Kennzahlen werden geladen …', expect: 1500, compact: !!daten });
    }
    try {
      const d = await S.call('GET', 'admin/uebersicht', undefined, { signal: laden.signal });
      laden = null;
      if (weg) return;
      daten = d && typeof d === 'object' ? d : {};
      if (bar) await bar.done();
      if (!weg) malen();
    } catch (e) {
      laden = null;
      if (weg || e?.code === 'cancelled') return;
      if (e?.status === 403 || e?.code === 'kein_admin') { clearInterval(timer); el.innerHTML = kein(); return; }
      el.querySelector('[data-act=neu]')?.removeAttribute('disabled');
      if (still) return; // Hintergrund-Aktualisierung: alte Zahlen bleiben stehen
      const msg = e?.status === 404 || e?.code === 'unavailable' ? 'Die Admin-Übersicht ist auf diesem Server noch nicht verfügbar.' : (e?.message || 'Kennzahlen konnten nicht geladen werden.');
      if (bar) bar.fail(msg, { retry: () => { bar.remove(); holen(); } });
    }
  };

  el.innerHTML = `${head()}<div class="adm-body"></div>`;
  holen();
  const off = delegate(el, { neu: () => holen() });
  timer = setInterval(() => { if (document.visibilityState === 'visible') holen({ still: true }); }, AUTO_MS);
  return () => { weg = true; off(); clearInterval(timer); ro?.disconnect(); laden?.abort(); };
}
