// Körpermaße (Route #masse): Bauch, Taille, Hüfte, Brust, Oberarm, Oberschenkel, Wade, Nacken – eintragen, Verlauf als
// Kurve und Veränderung seit dem ersten Eintrag. Gleiche Felder wie im Körperwerte-Fenster (Tages-Dokument metrics).
import { icon, esc, openSheet, toast, lineChart } from '../ui.js';
import { store } from '../store.js';
import { localDate, parseLocalDate } from '../core/util.js';
import { fmtNum } from '../core/units.js';
import { MASSE, MESS_TIPP, verlauf, uebersicht, eingabenPruefen, diffText } from '../core/masse.js';
import { pageHead, delegate } from './common.js';

const kurz = d => parseLocalDate(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: '2-digit' });

export function masseView(el) {
  let sel = null, ro = null;
  const draw = () => {
    const all = store.all('metrics'), ue = uebersicht(all);
    if (!sel || !ue.some(x => x.k === sel)) sel = ue[0]?.k || null;
    const list = ue.length ? `<div class="list gs-masse">${ue.map(x => `<button class="li" data-act="sel" data-k="${x.k}" aria-pressed="${x.k === sel}">
        <span class="grow"><span class="ttl">${esc(x.name)}</span><br><span class="sub">${x.n} ${x.n === 1 ? 'Messung' : 'Messungen'} · zuletzt ${esc(x.last.date.slice(8, 10))}.${esc(x.last.date.slice(5, 7))}.</span></span>
        <span class="gs-mval"><b class="tnum">${fmtNum(x.last.v, 1)} cm</b>${x.diff != null ? `<span class="tiny tnum">${diffText(x.diff)} seit ${esc(kurz(x.first.date))}</span>` : '<span class="tiny">Startwert</span>'}</span></button>`).join('')}</div>`
      : `<div class="card"><p class="muted">Noch keine Maße eingetragen.</p><p class="small muted" style="margin-top:6px">${esc(MESS_TIPP)}</p></div>`;
    const name = MASSE.find(m => m[0] === sel)?.[1];
    el.innerHTML = `${pageHead('Körpermaße', 'Umfänge in cm – nur für dich', `<button class="btn primary" data-act="add">${icon('plus')}Eintragen</button>`, { r: 'health', label: 'Gesundheit' })}
      ${sel ? `<div class="card"><div class="row between"><h3>${esc(name)}</h3><span class="small muted">Verlauf</span></div><div id="ms-chart" style="margin-top:8px"></div></div>` : ''}
      <div style="margin-top:12px">${list}</div>
      <p class="tiny" style="margin-top:10px">${esc(MESS_TIPP)} Keine Bewertung – nur deine eigenen Zahlen.</p>`;
    ro?.disconnect(); ro = null;
    if (sel) {
      const pts = verlauf(all, sel).slice(-60).map(p => ({ label: kurz(p.date), v: p.v }));
      ro = lineChart(el.querySelector('#ms-chart'), pts, { unit: 'cm', fmt: v => fmtNum(v, 1) });
    }
  };
  draw();
  const off = delegate(el, { add: () => masseSheet(), sel: b => { sel = b.dataset.k; draw(); } });
  const offS = store.on(c => { if (c === 'metrics' || c === '*') draw(); });
  return () => { off(); offS(); ro?.disconnect(); };
}

/** Alle acht Maße für einen Tag eintragen; leere Felder bleiben unverändert. */
export function masseSheet(date = localDate()) {
  const m = store.get('metrics', date) || {};
  const sh = openSheet(`<form class="stack" id="ms-f">
    <label class="field"><span>Datum</span><input class="input" type="date" name="date" max="${localDate()}" value="${esc(date)}"></label>
    <div class="grid2">${MASSE.map(([k, n, wie]) => `<label class="field"><span>${esc(n)} (cm)</span><input class="input" name="${k}" inputmode="decimal" value="${m[k] != null ? fmtNum(m[k], 1) : ''}" title="${esc(wie)}" placeholder="–"></label>`).join('')}</div>
    <details class="small"><summary>Wo messen?</summary><ul style="padding-left:18px;margin-top:6px">${MASSE.map(([, n, wie]) => `<li><b>${esc(n)}:</b> ${esc(wie)}</li>`).join('')}</ul></details>
    <p class="tiny">${esc(MESS_TIPP)}</p>
    <button class="btn primary">${icon('check')}Speichern</button></form>`, { title: 'Körpermaße' });
  sh.el.querySelector('#ms-f').onsubmit = e => {
    e.preventDefault();
    const fd = new FormData(e.target), d = String(fd.get('date'));
    if (!d || d > localDate()) { toast('Datum prüfen.', { type: 'err' }); return; }
    const { ok, fehler } = eingabenPruefen(Object.fromEntries(MASSE.map(([k]) => [k, fd.get(k)])));
    if (fehler.length) { toast(fehler[0], { type: 'err' }); return; }
    if (!Object.keys(ok).length) { toast('Bitte mindestens ein Maß eintragen.', { type: 'err' }); return; }
    const cur = store.get('metrics', d) || { id: d, date: d, source: 'manuell' };
    store.put('metrics', { ...cur, ...ok });
    sh.close(); toast('Maße gespeichert.', { type: 'ok' });
  };
}
