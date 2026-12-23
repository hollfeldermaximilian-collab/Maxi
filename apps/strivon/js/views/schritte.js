// Schritte-Ziel (Route #schritte): Ring für heute, die letzten 7 Tage, Tagesziel (Standard 8.000) und die Erinnerung am
// Abend (lokale Mitteilung der iPhone-App, wenn das Ziel beim letzten Abgleich noch weit weg war).
import { icon, esc, ring, bars, openSheet, toast } from '../ui.js';
import { store } from '../store.js';
import { prefs, setPrefs } from '../app.js';
import { native } from '../platform.js';
import { localDate, parseLocalDate, parseNum } from '../core/util.js';
import { ZIELE, schritteVerlauf, schritteStats, erinnerungEinstellung } from '../core/schritte.js';
import { pageHead, delegate } from './common.js';
import { metricsMap, stepGoal } from './gesundheitkarten.js';

const fmtInt = n => Math.round(n).toLocaleString('de-DE');
const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

export function schritteView(el) {
  const draw = () => {
    const heute = localDate(), ziel = stepGoal(), mm = metricsMap();
    const s = mm[heute]?.steps, has = s != null && Number.isFinite(Number(s));
    const woche = schritteVerlauf(mm, heute, ziel, 7), st = schritteStats(woche), st30 = schritteStats(schritteVerlauf(mm, heute, ziel, 30));
    const er = erinnerungEinstellung(prefs().stepReminder);
    el.innerHTML = `${pageHead('Schritte', `Tagesziel ${fmtInt(ziel)}`, `<button class="btn primary" data-act="add">${icon('plus')}Eintragen</button>`, { r: 'health', label: 'Gesundheit' })}
      <div class="card gs-steps-top"><div class="row nowrap" style="gap:18px">
        ${ring(has ? s / ziel : null, { size: 112, stroke: 11, label: has ? `${Math.min(999, Math.round(s / ziel * 100))}%` : '–', title: has ? `${fmtInt(s)} von ${fmtInt(ziel)} Schritten` : 'Heute noch keine Schritte' })}
        <div class="grow"><p class="kicker">Heute</p><b class="gs-big tnum">${has ? fmtInt(s) : '–'}</b>
          <p class="small muted">${has ? (s >= ziel ? 'Ziel erreicht – stark!' : `Noch ${fmtInt(ziel - s)} bis zum Ziel.`) : native() ? 'Noch kein Abgleich mit Apple Health heute.' : 'Noch nichts erfasst.'}</p>
          <button class="btn small ghost" style="margin-top:8px" data-act="ziel">${icon('flag')}Ziel ändern</button></div></div></div>
      <div class="card" style="margin-top:12px"><div class="row between"><h3>Letzte 7 Tage</h3><span class="small muted">${st.tage ? `Ø ${fmtInt(st.schnitt)} · Ziel an ${st.erreicht} von ${st.tage} Tagen` : 'keine Daten'}</span></div>
        <div class="gs-stepbars" style="margin-top:10px">${bars(woche.map(x => ({ label: WT[parseLocalDate(x.date).getDay()], value: x.steps, cls: x.erreicht ? 'ok' : '', title: x.steps != null ? `${fmtInt(x.steps)} Schritte` : 'keine Daten' })), { max: Math.max(ziel, ...woche.map(x => x.steps || 0)) })}</div>
        <p class="tiny" style="margin-top:6px">Kräftig = Ziel erreicht, blass = darunter, schraffiert = kein Wert.</p>${st30.tage ? `<p class="tiny">30 Tage: Ø ${fmtInt(st30.schnitt)} Schritte an ${st30.tage} Tagen mit Wert, Ziel an ${st30.erreicht} Tagen erreicht.</p>` : ''}</div>
      <div class="card" style="margin-top:12px"><h3>Erinnerung am Abend</h3>
        <label class="switch" style="margin-top:4px"><span>Erinnern, wenn ich unter ${Math.round(er.schwelle * 100)} % meines Ziels bin</span><input type="checkbox" data-act="er" ${er.an ? 'checked' : ''}></label>
        <label class="field"><span>Uhrzeit</span><input class="input" type="time" data-act="erzeit" value="${esc(er.zeit)}" ${er.an ? '' : 'disabled'}></label>
        <p class="tiny">${native() ? 'Kommt als Mitteilung dieses iPhones. Geplant wird beim Öffnen der App mit dem Stand des letzten Abgleichs; Ruhezeiten aus „Mitteilungen“ gelten.' : 'Die Erinnerung gibt es in der iPhone-App (lokale Mitteilung).'}</p></div>`;
  };
  draw();
  const off = delegate(el, {
    add: () => schritteSheet(),
    ziel: () => zielSheet()
  });
  const onChange = e => {
    const t = e.target;
    if (t.dataset.act === 'er') setPrefs({ stepReminder: { ...erinnerungEinstellung(prefs().stepReminder), an: t.checked } });
    if (t.dataset.act === 'erzeit' && /^\d{2}:\d{2}$/.test(t.value)) setPrefs({ stepReminder: { ...erinnerungEinstellung(prefs().stepReminder), zeit: t.value } });
  };
  el.addEventListener('change', onChange);
  const offS = store.on(c => { if (['metrics', 'meta', '*'].includes(c)) draw(); });
  return () => { off(); offS(); el.removeEventListener('change', onChange); };
}

function schritteSheet(date = localDate()) {
  const m = store.get('metrics', date) || {};
  const sh = openSheet(`<form class="stack" id="st-f"><label class="field"><span>Datum</span><input class="input" type="date" name="date" max="${localDate()}" value="${esc(date)}"></label>
    <label class="field"><span>Schritte</span><input class="input" name="steps" inputmode="numeric" value="${m.steps ?? ''}"></label>
    <p class="tiny">Mit Apple Health kommen die Schritte automatisch; ein Wert von Hand bleibt dann stehen.</p>
    <button class="btn primary">${icon('check')}Speichern</button></form>`, { title: 'Schritte eintragen' });
  sh.el.querySelector('#st-f').onsubmit = e => {
    e.preventDefault();
    const fd = new FormData(e.target), d = String(fd.get('date')), v = parseNum(fd.get('steps'));
    if (!d || d > localDate()) { toast('Datum prüfen.', { type: 'err' }); return; }
    if (v == null || v < 0 || v > 150000) { toast('Bitte 0 bis 150.000 Schritte eintragen.', { type: 'err' }); return; }
    const cur = store.get('metrics', d) || { id: d, date: d, source: 'manuell' };
    store.put('metrics', { ...cur, steps: Math.round(v) });
    sh.close(); toast('Gespeichert.', { type: 'ok' });
  };
}

function zielSheet() {
  const cur = stepGoal();
  const sh = openSheet(`<div class="chips">${ZIELE.map(g => `<button class="chip" data-g="${g}" aria-pressed="${g === cur}">${fmtInt(g)}</button>`).join('')}</div>
    <label class="field" style="margin-top:14px"><span>Eigenes Ziel</span><input class="input" type="number" inputmode="numeric" min="1000" max="100000" step="500" id="st-g" value="${cur}"></label>
    <button class="btn primary" style="margin-top:10px" data-save>${icon('check')}Übernehmen</button>`, { title: 'Schrittziel' });
  const save = v => {
    const g = Math.round(Number(v));
    if (!Number.isFinite(g) || g < 1000 || g > 100000) { toast('Bitte ein Ziel zwischen 1.000 und 100.000 Schritten wählen.', { type: 'err' }); return; }
    setPrefs({ stepGoal: g }); sh.close(); toast(`Schrittziel: ${fmtInt(g)}.`, { type: 'ok' });
  };
  sh.el.addEventListener('click', e => {
    const b = e.target.closest('[data-g]'); if (b) save(b.dataset.g);
    if (e.target.closest('[data-save]')) save(sh.el.querySelector('#st-g').value);
  });
}
