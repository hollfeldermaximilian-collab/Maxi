// Erholungs-Wert (Route #erholung): Zahl 0–100, Empfehlung „hart / normal / locker“ und offen, wie der Wert entsteht –
// jeder Baustein mit Anteil und Begründung, fehlende Daten mit dem Weg, sie zu ergänzen. Schätzung, keine Diagnose.
import { icon, esc, ring, openSheet } from '../ui.js';
import { store } from '../store.js';
import { native } from '../platform.js';
import { mod } from '../app.js';
import { BAUSTEINE, ERHOLUNG_VERSION, RPE_STANDARD } from '../core/erholung.js';
import { MIN_BASELINE_DAYS } from '../core/recovery.js';
import { pageHead, delegate } from './common.js';
import { erholungHeute } from './gesundheitkarten.js';

const FARBE = { hart: 'var(--accent)', normal: '#f5b83d', locker: '#7d8bff' };
const EINGABEN = [['sleep_min', 'Schlaf'], ['hrv', 'HRV'], ['rhr', 'Ruhepuls'], ['readiness', 'Gefühlte Bereitschaft']];
const pct = v => `${Math.round(v * 100)} %`;

/** Kompakte Karte für die Gesundheit-Seite (Knopf „Eingaben“ nutzt das Fenster der Gesundheit-Seite: data-act="recset"). */
export function erholungBlock() {
  const r = erholungHeute();
  const head = `<div class="row between"><h3>Erholung</h3><div class="row" style="gap:6px"><button class="btn small ghost" data-act="recset">${icon('settings')}Eingaben</button><a class="btn small" href="#erholung">Details</a></div></div>`;
  if (r.status === 'off') return `<div class="card" style="margin-top:12px">${head}<p class="small muted" style="margin-top:6px">Erholungs-Wert ausgeschaltet.</p></div>`;
  if (r.status !== 'ok') return `<div class="card" style="margin-top:12px">${head}<p class="small muted" style="margin-top:6px">${esc(r.message)}</p>
    <ul class="small gs-fehlt">${r.fehlt.map(f => `<li><b>${esc(f.name)}:</b> ${esc(f.warum)}</li>`).join('')}</ul></div>`;
  const e = r.empfehlung;
  return `<div class="card" style="margin-top:12px">${head}<div class="row nowrap" style="gap:14px;margin-top:10px">
    ${ring(r.score / 100, { size: 72, stroke: 8, color: FARBE[e.k], label: String(r.score), title: `Erholung ${r.score} von 100` })}
    <div class="grow"><b>${esc(e.titel)}</b><p class="small muted" style="margin-top:2px">${esc(e.text)}</p></div></div>
    <p class="tiny" style="margin-top:8px">${r.teile.map(t => `${esc(t.name)} ${pct(t.anteil)}`).join(' · ')}${r.fehlt.length ? ` · fehlt: ${r.fehlt.map(f => esc(f.name)).join(', ')}` : ''}</p></div>`;
}

export function erholungView(el) {
  const draw = () => {
    if (!mod('health')) { el.innerHTML = `${pageHead('Erholung', '', '', { r: 'today', label: 'Start' })}<p class="note">Das Modul Gesundheit ist ausgeschaltet (Profil › Module).</p>`; return; }
    const r = erholungHeute();
    const head = pageHead('Erholung', 'Schätzung für heute – keine Diagnose', `<button class="btn ghost" data-act="eing">${icon('settings')}Eingaben</button>`, { r: 'health', label: 'Gesundheit' });
    if (r.status === 'off') {
      el.innerHTML = `${head}<div class="card"><p class="muted">Der Erholungs-Wert ist ausgeschaltet.</p><button class="btn primary" style="margin-top:10px" data-act="einschalten">Wieder anzeigen</button></div>`;
      return;
    }
    const e = r.empfehlung;
    const top = r.status === 'ok'
      ? `<div class="card gs-erh-top gs-erh-${e.k}"><div class="row nowrap" style="gap:16px">
          ${ring(r.score / 100, { size: 104, stroke: 10, color: FARBE[e.k], label: String(r.score), title: `Erholung ${r.score} von 100` })}
          <div class="grow"><p class="kicker">Empfehlung</p><h2 style="margin-top:2px">${esc(e.titel)}</h2><p class="small muted" style="margin-top:4px">${esc(e.text)}</p>
          <p class="tiny" style="margin-top:6px">Datenlage: ${r.teile.length} von ${BAUSTEINE.length} Bausteinen (${pct(r.abdeckung)} des Gewichts)</p></div></div></div>`
      : `<div class="card"><h3>Noch kein Wert</h3><p class="small muted" style="margin-top:6px">${esc(r.message)}</p></div>`;
    const teile = r.teile.length ? `<div class="card" style="margin-top:12px"><h3>So entsteht der Wert</h3><div class="stack" style="margin-top:10px">
      ${r.teile.map(t => `<div class="gs-teil"><div class="row between"><b>${esc(t.name)}</b><span class="small tnum">${Math.round(t.wert * 100)} / 100${t.anteil != null ? ` · zählt ${pct(t.anteil)}` : ''}</span></div>
        <div class="gs-bar" role="img" aria-label="${esc(t.name)} ${Math.round(t.wert * 100)} von 100"><i style="width:${Math.round(t.wert * 100)}%"></i></div><p class="small muted">${esc(t.text)}</p></div>`).join('')}</div></div>` : '';
    const fehlt = r.fehlt.length ? `<div class="card" style="margin-top:12px"><h3>Fehlt noch</h3><ul class="small gs-fehlt">${r.fehlt.map(f => `<li><b>${esc(f.name)}:</b> ${esc(f.warum)} <span class="muted">${esc(f.wie)}</span></li>`).join('')}</ul>
      <div class="row" style="margin-top:10px;flex-wrap:wrap;gap:8px"><a class="btn small" href="#health/add">${icon('plus')}Tageswerte eintragen</a>${native() ? `<a class="btn small ghost" href="#applehealth">${icon('heart')}Apple Health</a>` : `<a class="btn small ghost" href="#verbindungen">${icon('link')}Uhr verbinden</a>`}</div></div>` : '';
    const weg = `<div class="card" style="margin-top:12px"><h3>Rechenweg</h3><ul class="small stack" style="padding-left:18px;margin-top:8px">
      <li><b>Schlaf</b> (35 %): Dauer der letzten Nacht. 7–9 h = 100, linear bis 4 h auf 0, über 9 h leicht weniger.</li>
      <li><b>Herz</b> (35 %): HRV und Ruhepuls im Vergleich zu deinem 28-Tage-Mittel (ab ${MIN_BASELINE_DAYS} Tagen). Auf deiner Basis = 70, je Standardabweichung ±15.</li>
      <li><b>Trainingsbelastung</b> (30 %): Anstrengung × Minuten von gestern (voll), vorgestern (halb) und davor (ein Viertel) im Verhältnis zu deinem 4-Wochen-Schnitt. Ohne Angabe gilt Anstrengung ${RPE_STANDARD.kraft} (Kraft) bzw. ${RPE_STANDARD.ausdauer} (Ausdauer)${r.angenommen ? ` – bei ${r.angenommen} Einheiten angenommen` : ''}.</li>
      <li><b>Gefühlte Bereitschaft</b> (10 %, optional): dein Eintrag 1–5 von heute.</li>
      <li>Fehlt ein Baustein, werden die übrigen neu gewichtet; mindestens zwei der ersten drei sind nötig. ≥ 70 = hart, 45–69 = normal, unter 45 = locker.</li></ul>
      <p class="tiny" style="margin-top:8px">Methode ${ERHOLUNG_VERSION} · ${esc(r.hinweis)}</p></div>`;
    el.innerHTML = `${head}${top}${teile}${fehlt}${weg}`;
  };
  draw();
  const off = delegate(el, {
    eing: () => eingabenSheet(),
    einschalten: () => { const dis = new Set(store.meta('recoveryDisabled', []) || []); dis.delete('all'); store.setMeta('recoveryDisabled', [...dis]); }
  });
  const offS = store.on(c => { if (['metrics', 'meta', 'sessions', 'activities', '*'].includes(c)) draw(); });
  return () => { off(); offS(); };
}

export function eingabenSheet() {
  const dis = new Set(store.meta('recoveryDisabled', []) || []);
  const sh = openSheet(`<div class="stack"><p class="small muted">Wähle, welche Werte in den Erholungs-Wert einfließen. Die Trainingsbelastung zählt immer mit, sobald du Trainings erfasst.</p>
    <label class="switch"><span><b>Erholungs-Wert anzeigen</b></span><input type="checkbox" data-k="all" ${dis.has('all') ? '' : 'checked'}></label>
    ${EINGABEN.map(([k, n]) => `<label class="switch"><span>${esc(n)}</span><input type="checkbox" data-k="${k}" ${dis.has(k) ? '' : 'checked'}></label>`).join('')}
    <p class="tiny">Gilt auch für die Erholung auf der Startseite und der Gesundheit-Seite.</p></div>`, { title: 'Erholung – Eingaben' });
  sh.el.onchange = ev => { const k = ev.target.dataset.k; if (!k) return; ev.target.checked ? dis.delete(k) : dis.add(k); store.setMeta('recoveryDisabled', [...dis]); };
}
