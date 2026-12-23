// Schlaf-Auswertung (Route #schlaf): letzte Nacht (mit Phasen aus Apple Health, falls vorhanden), 7- und 30-Tage-Schnitt,
// Regelmäßigkeit, Schlafdefizit zum eigenen Ziel, Verlauf, Schlaf nach Trainingstagen, Zusammenhänge mit der
// Trainingsleistung (core/correlate.js) und Tipps – ohne Diagnose. Eingabe von Hand im Web und in der App.
import { icon, esc, openSheet, toast, lineChart } from '../ui.js';
import { store } from '../store.js';
import { app, prefs, setPrefs, doneSessions, activities } from '../app.js';
import { native } from '../platform.js';
import { localDate, addDays, parseLocalDate } from '../core/util.js';
import { schlafAuswertung, schlafDetails, ausUhrzeiten, uhrzeit, dauer, SCHLAF_ZIEL_STANDARD, SCHLAF_HINWEIS } from '../core/schlaf.js';
import { pageHead, delegate } from './common.js';
import { metricsMap } from './gesundheitkarten.js';

const ZIELE = [420, 450, 480, 510, 540];
export const schlafZiel = () => { const z = Number(prefs().sleepGoal); return ZIELE.includes(z) ? z : SCHLAF_ZIEL_STANDARD; };
const kurz = d => parseLocalDate(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });

/** Nach dem Apple-Health-Abgleich: Einschlafzeit und Phasen (speichert der Server nicht) im Tages-Dokument ergänzen.
 *  Nur bestehende Tage (der Abgleich hat sie gerade angelegt) und nur, wenn sich etwas ändert. */
export function schlafMerken(res) {
  for (const [d, v] of Object.entries(schlafDetails(res))) {
    const cur = store.get('metrics', d);
    if (!cur || Object.entries(v).every(([k, x]) => cur[k] === x)) continue;
    store.put('metrics', { ...cur, ...v });
  }
}

/** Tage mit erledigtem Training (Kraft oder Ausdauer). */
const trainingsTage = () => new Set([...doneSessions().map(s => s.date), ...activities().map(a => a.date)].filter(Boolean));

export function schlafView(el) {
  let range = 30, korr = null;
  const draw = () => {
    const heute = localDate(), ziel = schlafZiel();
    const r = schlafAuswertung({ metricsByDate: metricsMap(), heute, ziel, trainingsTage: trainingsTage() });
    const l = r.letzte;
    const ph = r.phasen;
    const phasen = ph ? `<div class="gs-phasen" role="img" aria-label="Schlafphasen">${[['tief', 'Tief', '#5b6cff'], ['rem', 'REM', '#9d7bff'], ['kern', 'Kern', '#7fb2ff'], ['wach', 'Wach', '#f5b83d']]
      .filter(([k]) => ph[k] != null && ph[k] > 0).map(([k, n, c]) => `<span style="flex:${ph[k]};background:${c}" title="${n} ${dauer(ph[k])}"></span>`).join('')}</div>
      <p class="tiny" style="margin-top:6px">${[['tief', 'Tief'], ['rem', 'REM'], ['kern', 'Kern'], ['wach', 'Wach']].filter(([k]) => ph[k] != null).map(([k, n]) => `${n} ${dauer(ph[k])}`).join(' · ')} · Phasen schätzt deine Uhr.</p>` : '';
    const letzte = l ? `<div class="card"><p class="kicker">${l.datum === heute ? 'Letzte Nacht' : `Nacht zum ${esc(kurz(l.datum))}`}</p>
        <div class="row between" style="margin-top:4px;align-items:flex-end"><b class="gs-big tnum">${dauer(l.min)}</b>
        <span class="small muted">${l.start != null && l.ende != null ? `${uhrzeit(l.start)} – ${uhrzeit(l.ende)}` : ''}${l.q != null ? ` · Qualität ${l.q}/5` : ''}</span></div>${phasen}</div>`
      : `<div class="card"><p class="muted">Für letzte Nacht ist kein Schlaf erfasst.</p><button class="btn primary small" style="margin-top:10px" data-act="add">${icon('plus')}Schlaf eintragen</button></div>`;
    const tile = (v, lbl, sub = '') => `<div class="tile metric"><b class="tnum">${v}</b><span>${lbl}</span>${sub ? `<span class="tiny">${sub}</span>` : ''}</div>`;
    const tiles = `<div class="gs-2 gs-tiles" style="margin-top:12px">
      ${tile(r.schnitt7 != null ? dauer(r.schnitt7) : '–', '7-Tage-Schnitt', r.n7 ? `${r.n7} ${r.n7 === 1 ? 'Nacht' : 'Nächte'}` : 'keine Daten')}
      ${tile(r.schnitt30 != null ? dauer(r.schnitt30) : '–', '30-Tage-Schnitt', r.n30 ? `${r.n30} Nächte` : 'keine Daten')}
      ${tile(r.regel ? `± ${r.regel.streuung} min` : '–', 'Regelmäßigkeit', r.regel ? `${esc(r.regel.label)} · Einschlafen ≈ ${uhrzeit(r.regel.mitte)}` : 'ab 3 Nächten mit Uhrzeit')}
      ${tile(r.defizit != null ? dauer(r.defizit) : '–', 'Defizit (7 Tage)', `zum Ziel ${dauer(ziel)} · <button class="linkbtn tiny" data-act="ziel">ändern</button>`)}</div>`;
    const tr = r.training;
    const trCard = `<div class="card" style="margin-top:12px"><h3>Schlaf und Training</h3>${tr.zuWenig
      ? `<p class="small muted" style="margin-top:6px">Noch zu wenige Nächte für einen Vergleich (nach Training ${tr.n[0]}, nach Ruhetag ${tr.n[1]} – je mindestens 3 nötig).</p>`
      : `<div class="gs-2" style="margin-top:8px">${tile(dauer(tr.nachTraining), 'nach Trainingstagen', `${tr.n[0]} Nächte`)}${tile(dauer(tr.nachRuhe), 'nach Ruhetagen', `${tr.n[1]} Nächte`)}</div>
        <p class="small muted" style="margin-top:8px">${Math.abs(tr.diff) < 15 ? 'Kaum Unterschied.' : `Nach Trainingstagen schläfst du im Schnitt ${Math.abs(tr.diff)} min ${tr.diff > 0 ? 'länger' : 'kürzer'}.`} Beschreibung der letzten 30 Tage, kein Nachweis von Ursache und Wirkung.</p>`}
      <div id="sl-korr" style="margin-top:8px">${korrHTML()}</div></div>`;
    el.innerHTML = `${pageHead('Schlaf', 'Auswertung deiner Nächte – keine Diagnose', `<button class="btn primary" data-act="add">${icon('plus')}Eintragen</button>`, { r: 'health', label: 'Gesundheit' })}
      ${letzte}${tiles}
      <div class="card" style="margin-top:12px"><div class="row between"><h3>Verlauf</h3><div class="seg">${[14, 30, 90].map(d => `<button data-act="range" data-d="${d}" aria-pressed="${range === d}">${d} T</button>`).join('')}</div></div>
        <div id="sl-chart" style="margin-top:8px"></div><p class="tiny">Gestrichelt: dein Ziel ${dauer(ziel)}.</p></div>
      ${trCard}
      <div class="card" style="margin-top:12px"><h3>Tipps</h3><ul class="small stack" style="padding-left:18px;margin-top:8px">${r.tipps.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
        <p class="tiny" style="margin-top:8px">${esc(SCHLAF_HINWEIS)}${native() ? ' Einschlafzeit und Phasen kommen aus Apple Health.' : ''}</p></div>`;
    chart();
  };
  let ro = null;
  const chart = () => {
    const host = el.querySelector('#sl-chart'); if (!host) return;
    ro?.disconnect();
    const mm = metricsMap(), t = localDate(), pts = [];
    for (let i = range - 1; i >= 0; i--) { const d = addDays(t, -i), v = mm[d]?.sleep_min; pts.push({ label: kurz(d), v: v != null && v > 0 ? Math.round(v / 6) / 10 : null }); }
    ro = lineChart(host, pts, { unit: 'h', fmt: v => String(Math.round(v * 10) / 10).replace('.', ','), baseline: schlafZiel() / 60, color: '#7d8bff' });
  };
  /** Zusammenhänge Schlaf → Trainingsleistung (gleiche strenge Prüfung wie unter „Zusammenhänge“). */
  function korrHTML() {
    if (!korr) return `<button class="btn small ghost" data-act="korr">${icon('spark')}Zusammenhang mit Leistung prüfen</button>`;
    if (korr === 'laeuft') return '<p class="small muted">Prüfe …</p>';
    const f = korr.findings.filter(x => x.pred === 'sleep_min' || x.pred === 'sleep_q');
    if (f.length) return f.map(x => `<p class="small"><b>${esc(x.text.head)}</b><br><span class="muted">${esc(x.text.detail)} · ${esc(x.text.strength)}</span></p>`).join('');
    const tested = korr.tested.filter(x => x.pred === 'sleep_min' || x.pred === 'sleep_q');
    const fehlt = korr.insufficient.filter(x => x.pred === 'sleep_min');
    return `<p class="small muted">${tested.length ? `Geprüft (${tested.map(x => `${x.predName} → ${x.outcomeName}, n = ${x.n}`).join('; ')}): kein belastbarer Zusammenhang.` : fehlt.length ? `Zu wenige Tage mit Schlaf und gewertetem Training (${Math.max(...fehlt.map(x => x.n))} von ${fehlt[0].need}).` : 'Noch keine Trainings mit Leistungswert.'} <a href="#zusammenhaenge">Alle Zusammenhänge</a></p>`;
  }
  draw();
  const off = delegate(el, {
    add: () => schlafSheet(),
    ziel: () => zielSheet(),
    range: b => { range = Number(b.dataset.d); el.querySelectorAll('[data-act="range"]').forEach(x => x.setAttribute('aria-pressed', Number(x.dataset.d) === range)); chart(); },
    korr: async () => {
      korr = 'laeuft'; el.querySelector('#sl-korr').innerHTML = korrHTML();
      try {
        const { analyze } = await import('../core/correlate.js');
        korr = analyze({ sessions: store.all('sessions'), metrics: store.all('metrics'), foodlog: store.all('foodlog'), byId: app.byId, supplements: [] });
      } catch { korr = null; toast('Prüfung nicht möglich.', { type: 'err' }); }
      const h = el.querySelector('#sl-korr'); if (h) h.innerHTML = korrHTML();
    }
  });
  const offS = store.on(c => { if (['metrics', 'meta', 'sessions', 'activities', '*'].includes(c)) { korr = null; draw(); } });
  return () => { off(); offS(); ro?.disconnect(); };
}

/** Schlaf von Hand: Datum (Aufwach-Tag), Einschlaf- und Aufwachzeit oder nur die Dauer, Qualität 1–5. */
export function schlafSheet(date = localDate()) {
  const m = store.get('metrics', date) || {};
  const hhmm = v => (v == null ? '' : uhrzeit(v));
  const sh = openSheet(`<form class="stack" id="sl-f">
    <label class="field"><span>Aufgewacht am</span><input class="input" type="date" name="date" max="${localDate()}" value="${esc(date)}"></label>
    <div class="grid2"><label class="field"><span>Eingeschlafen</span><input class="input" type="time" name="ein" value="${hhmm(m.sleep_start_min)}"></label>
      <label class="field"><span>Aufgewacht</span><input class="input" type="time" name="auf" value="${hhmm(m.sleep_end_min)}"></label></div>
    <p class="tiny">Oder nur die Dauer:</p>
    <div class="grid2"><label class="field"><span>Stunden</span><input class="input" name="h" inputmode="numeric" value="${m.sleep_min != null && m.sleep_start_min == null ? Math.floor(m.sleep_min / 60) : ''}"></label>
      <label class="field"><span>Minuten</span><input class="input" name="min" inputmode="numeric" value="${m.sleep_min != null && m.sleep_start_min == null ? m.sleep_min % 60 : ''}"></label></div>
    <div class="field"><span>Wie gut hast du geschlafen?</span><div class="seg" role="radiogroup">${[1, 2, 3, 4, 5].map(v => `<button type="button" data-q="${v}" aria-pressed="${m.sleep_q === v}">${v}</button>`).join('')}</div></div>
    <p class="tiny">Der Schlaf zählt zum Tag des Aufwachens. Quelle wird als „manuell“ gespeichert.</p>
    <button class="btn primary">${icon('check')}Speichern</button></form>`, { title: 'Schlaf eintragen' });
  let q = m.sleep_q ?? null;
  sh.el.addEventListener('click', e => {
    const b = e.target.closest('[data-q]'); if (!b) return;
    const v = Number(b.dataset.q); q = q === v ? null : v;
    sh.el.querySelectorAll('[data-q]').forEach(x => x.setAttribute('aria-pressed', Number(x.dataset.q) === q));
  });
  sh.el.querySelector('#sl-f').onsubmit = e => {
    e.preventDefault();
    const fd = new FormData(e.target), d = String(fd.get('date'));
    if (!d || d > localDate()) { toast('Datum prüfen.', { type: 'err' }); return; }
    let vals;
    if (fd.get('ein') || fd.get('auf')) {
      const z = ausUhrzeiten(fd.get('ein'), fd.get('auf'));
      if (!z) { toast('Uhrzeiten prüfen (Schlaf zwischen 30 min und 18 h).', { type: 'err' }); return; }
      vals = z;
    } else {
      const h = Number(String(fd.get('h') || '0').replace(',', '.')), mi = Number(fd.get('min') || 0);
      const dmin = Math.round(h * 60 + mi);
      if (!(dmin >= 30 && dmin <= 1080)) { toast('Bitte eine Dauer zwischen 30 min und 18 h eintragen.', { type: 'err' }); return; }
      vals = { sleep_min: dmin, sleep_start_min: null, sleep_end_min: null };
    }
    const cur = store.get('metrics', d) || { id: d, date: d };
    store.put('metrics', { ...cur, ...vals, sleep_q: q, source: cur.source && cur.source !== 'manuell' ? cur.source : 'manuell' });
    sh.close(); toast('Schlaf gespeichert.', { type: 'ok' });
  };
}

function zielSheet() {
  const cur = schlafZiel();
  const sh = openSheet(`<p class="small muted">Wie viel Schlaf möchtest du pro Nacht? Für Erwachsene werden meist 7–9 Stunden empfohlen.</p>
    <div class="chips" style="margin-top:12px">${ZIELE.map(z => `<button class="chip" data-z="${z}" aria-pressed="${z === cur}">${dauer(z)}</button>`).join('')}</div>`, { title: 'Schlafziel' });
  sh.el.addEventListener('click', e => { const b = e.target.closest('[data-z]'); if (!b) return; setPrefs({ sleepGoal: Number(b.dataset.z) }); sh.close(); toast(`Schlafziel: ${dauer(Number(b.dataset.z))}.`, { type: 'ok' }); });
}
