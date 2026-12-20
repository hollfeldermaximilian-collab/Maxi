// Zusammenhänge (Idee 28) und Zyklus-Tracking (Idee 29).
// Zusammenhänge: nur belastbare Befunde mit n und Stärke in Worten; zu wenig Daten wird offen gesagt.
// Zyklus: Opt-in mit Einwilligung, standardmäßig nur auf diesem Gerät, jederzeit löschbar.
import { icon, esc, openSheet, toast, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { cap } from '../platform.js';
import { app, loadCatalog, consent, setConsent } from '../app.js';
import { localDate, addDays, parseLocalDate, daysBetween } from '../core/util.js';
import { analyze, MIN_PAIRS, METHOD_TEXT, OUTCOMES, outcomeFmt, predFmt } from '../core/correlate.js';
import { normalize, emptyCycle, cycleStats, cycleLengths, phaseFor, nextStart, energyByPhase, symptomsByPhase, trainingHint, menstruationFn, PHASES, SYMPTOMS, FLOW, DISCLAIMER } from '../core/cycle.js';
import { pageHead, delegate } from './common.js';

const BACK = { r: 'health', label: 'Gesundheit' };
const fmtDate = (s, o = { day: 'numeric', month: 'short' }) => parseLocalDate(s).toLocaleDateString('de-DE', o);
const dec = (v, d = 1) => Number(v).toFixed(d).replace('.', ',');

// ------------------------------------------------------------------ Zyklus-Speicher
const LS_KEY = 'strivon.cycle';
/** 'account' (synchronisiert in meta), 'device' (nur dieser Browser) oder null (nicht eingerichtet). */
export function cycleWhere() {
  if (store.meta('cycle', null)) return 'account';
  try { return localStorage.getItem(LS_KEY) ? 'device' : null; } catch { return null; }
}
export function loadCycle() {
  const m = store.meta('cycle', null);
  if (m) return normalize(m);
  try { const r = localStorage.getItem(LS_KEY); return r ? normalize(JSON.parse(r)) : null; } catch { return null; }
}
function saveCycle(d, where = cycleWhere() || 'device') {
  const clean = normalize(d);
  if (where === 'account') { store.setMeta('cycle', clean); try { localStorage.removeItem(LS_KEY); } catch { /* */ } }
  else { localStorage.setItem(LS_KEY, JSON.stringify(clean)); if (store.meta('cycle', null)) store.del('meta', 'cycle'); }
  memo.sig = null;
  document.dispatchEvent(new CustomEvent('strivon:cycle'));
}
function deleteCycle() {
  try { localStorage.removeItem(LS_KEY); } catch { /* */ }
  if (store.get('meta', 'cycle')) store.del('meta', 'cycle');
  memo.sig = null;
  document.dispatchEvent(new CustomEvent('strivon:cycle'));
}
/** Zyklus aktiv = Daten vorhanden und Einwilligung erteilt. */
export function cycleOn() { return consent('cycle') && !!loadCycle(); }

// ------------------------------------------------------------------ Auswertung (gemerkt)
const memo = { sig: null, res: null };
function dataSig() {
  const last = c => store.all(c).reduce((m, d) => (d.updated_at || '') > m ? d.updated_at : m, '');
  return ['sessions', 'metrics', 'foodlog'].map(c => `${store.all(c).length}:${last(c)}`).join('|') + `|${JSON.stringify(store.meta('supplements', []) || [])}|${cycleOn() ? (localStorage.getItem(LS_KEY) || JSON.stringify(store.meta('cycle', null))).length : 0}|${app.catalogReady}`;
}
export function runAnalysis() {
  const sig = dataSig();
  if (memo.sig === sig) return memo.res;
  const cyc = cycleOn() ? loadCycle() : null;
  memo.res = analyze({ sessions: store.all('sessions'), metrics: store.all('metrics'), foodlog: store.all('foodlog'), byId: app.byId,
    supplements: store.meta('supplements', []) || [], cycleFn: cyc ? menstruationFn(cyc) : null });
  memo.sig = sig;
  return memo.res;
}

// ------------------------------------------------------------------ Heute: höchstens eine Karte
const dismissed = k => !!(store.meta('dismissedHints', {}) || {})[k];
/** Platzhalter für „Heute“; gefüllt wird im Leerlauf, damit die Startseite nicht wartet. */
export function insightHint() {
  const run = () => document.querySelectorAll('[data-ins-hint]').forEach(slot => { try { slot.innerHTML = hintHTML(); } catch (e) { console.warn('Zusammenhänge', e); } });
  (window.requestIdleCallback || (f => setTimeout(f, 200)))(run);
  return '<div data-ins-hint></div>';
}
function hintHTML() {
  const t = localDate();
  if (cycleOn()) {
    const d = loadCycle();
    if (d.settings.showToday !== false && !dismissed(`cyc_${t}`)) {
      const ph = phaseFor(d, t);
      if (ph.phase || ph.late || ph.ongoing) {
        const h = trainingHint(ph, d.days[t], energyByPhase(d));
        return card(`cyc_${t}`, 'body', `ZYKLUS · TAG ${ph.day}${ph.phase ? ' · ' + PHASES[ph.phase].short.toUpperCase() : ''}`, h.title, h.lines[0], ['#zyklus', 'Zyklus öffnen']);
      }
    }
  }
  if (!app.catalogReady) return '';
  const r = runAnalysis();
  const f = r.findings.find(x => !dismissed(`ins_${x.pred}_${x.outcome}`));
  if (!f) return '';
  return card(`ins_${f.pred}_${f.outcome}`, 'spark', 'ZUSAMMENHANG IN DEINEN DATEN', f.text.head, `${f.text.strength[0].toUpperCase() + f.text.strength.slice(1)}. Zusammenhang ist keine Ursache.`, ['#zusammenhaenge', 'Alle Zusammenhänge']);
}
const card = (k, ic, kicker, title, text, link) => `<article class="card xr-hint ins-hint"><div class="row between nowrap"><p class="kicker">${icon(ic, 'width="13" height="13" style="vertical-align:-2px"')} ${esc(kicker)}</p><button class="btn icon small ghost" data-act="hintx" data-k="${esc(k)}" aria-label="Hinweis ausblenden">${icon('x')}</button></div>
  <h3 style="margin-top:4px">${esc(title)}</h3><p class="small muted" style="margin-top:4px">${esc(text)}</p>
  <div class="row" style="margin-top:8px"><a class="btn small" href="${link[0]}">${esc(link[1])}</a></div></article>`;

// ------------------------------------------------------------------ Gesundheit: Einstieg
export function healthLinks() {
  let cyc = 'Optional · Phase, Symptome, Energie – nur mit Einwilligung';
  try {
    if (cycleOn()) { const ph = phaseFor(loadCycle(), localDate()); cyc = ph.day ? `Tag ${ph.day}${ph.phase ? ' · ' + PHASES[ph.phase].name : ph.late ? ' · später als üblich' : ''}` : 'Aktiv · noch kein Periodenbeginn eingetragen'; }
  } catch { /* */ }
  return `<div class="card list ins-links" style="margin-top:12px;padding:6px 8px">
    <a class="li" href="#zusammenhaenge"><span class="thumb">${icon('spark')}</span><span class="grow"><span class="ttl">Zusammenhänge</span><br><span class="sub">Schlaf, Ernährung &amp; Co. im Vergleich mit deinen Trainingstagen</span></span>${icon('right')}</a>
    <a class="li" href="#zyklus"><span class="thumb">${icon('calendar')}</span><span class="grow"><span class="ttl">Zyklus</span><br><span class="sub">${esc(cyc)}</span></span>${icon('right')}</a></div>`;
}

// ------------------------------------------------------------------ Ansicht: Zusammenhänge
export async function insightsView(el) {
  if (!app.catalogReady) await loadCatalog();
  const draw = () => {
    const r = runAnalysis();
    const perfN = r.scored, rpeN = r.rpeDays;
    const enoughDays = perfN >= MIN_PAIRS || rpeN >= MIN_PAIRS;
    const OUT = Object.fromEntries(OUTCOMES.map(o => [o.k, o]));
    const findings = r.findings.map(f => `<article class="card ins-find">
        <p class="kicker">${f.outcome === 'perf' ? 'LEISTUNG' : 'ANSTRENGUNG'} · ${esc(f.predName.toUpperCase())}</p>
        <h3 style="margin-top:4px">${esc(f.text.head)}</h3>
        ${f.groups ? groupBars(f) : ''}
        <p class="small" style="margin-top:8px"><b>${esc(f.text.strength[0].toUpperCase() + f.text.strength.slice(1))}</b></p>
        <p class="tiny" style="margin-top:4px">Zusammenhang ist keine Ursache – es kann auch ein dritter Faktor dahinterstecken (z. B. freie Tage, Stress, Tageszeit).</p></article>`).join('');
    const tested = r.tested.slice().sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho));
    const ins = r.insufficient.filter(x => x.reason === 'n').sort((a, b) => b.n - a.n);
    el.innerHTML = `${pageHead('Zusammenhänge', 'Was hängt bei dir mit guten Trainingstagen zusammen?', '', BACK)}
      <div class="card"><div class="grid2 ins-sum"><div class="metric"><b>${perfN}</b><span>Trainingstage mit Vergleichswert</span></div><div class="metric"><b>${rpeN}</b><span>Trainingstage mit RPE</span></div></div>
        <p class="tiny" style="margin-top:8px">Vergleichswert = deine Leistung gegenüber deinem eigenen Niveau in derselben Übung. Aussagen gibt es erst ab ${MIN_PAIRS} Tagen.</p></div>
      ${!enoughDays ? `<div class="card" style="margin-top:12px"><h3>Noch zu wenig Daten</h3>
          <p class="small muted" style="margin-top:6px">Für eine ehrliche Aussage braucht es mindestens ${MIN_PAIRS} Trainingstage mit Vergleichswert. Bisher: ${perfN}.</p>
          <div class="hbar" style="margin-top:10px" role="img" aria-label="${perfN} von ${MIN_PAIRS}"><i style="width:${Math.min(100, Math.round(perfN / MIN_PAIRS * 100))}%"></i></div>
          <ul class="small" style="margin-top:10px"><li>Sätze mit Gewicht und Wiederholungen erfassen – jede Übung braucht zwei frühere Einheiten als Basis.</li>
          <li>Tageswerte eintragen (Schlaf, Bereitschaft, HRV, Schritte) – automatisch per Uhr oder von Hand.</li>
          <li>Optional: Ernährung, Nahrungsergänzung und die Anstrengung (RPE) am Ende der Einheit.</li></ul></div>` : ''}
      ${findings ? `<h2 class="ins-h">Belastbare Zusammenhänge</h2><div class="stack">${findings}</div>`
        : enoughDays ? `<div class="card" style="margin-top:12px"><h3>Noch kein belastbarer Zusammenhang</h3><p class="small muted" style="margin-top:6px">Geprüft wurde alles, wofür genug Daten da sind (${r.tested.length} Vergleiche). Keiner war stark und eindeutig genug – das ist ein ehrliches Ergebnis, kein Fehler. Mit mehr Tagen wird die Auswertung genauer.</p></div>` : ''}
      ${tested.length ? `<details class="card" style="margin-top:12px"><summary><b>Geprüft, kein klarer Zusammenhang (${tested.length})</b></summary><div class="list" style="margin-top:6px">${tested.map(t => `<div class="li static"><span class="grow"><span class="ttl">${esc(t.predName)} → ${esc(OUT[t.outcome].name)}</span><br><span class="sub">ρ = ${dec(t.rho, 2)} · n = ${t.n}${Math.abs(t.rho) >= 0.3 ? ' · nicht eindeutig genug' : ''}</span></span></div>`).join('')}</div></details>` : ''}
      ${ins.length ? `<details class="card" style="margin-top:12px"><summary><b>Dafür fehlen noch Daten (${ins.length})</b></summary><div class="list" style="margin-top:6px">${ins.map(x => `<div class="li static"><span class="grow"><span class="ttl">${esc(x.predName)} → ${esc(OUT[x.outcome].name)}</span><br><span class="sub">${x.groups ? `${x.groups[0]} Tage mit / ${x.groups[1]} ohne – je mindestens 5 nötig` : `${x.n} von ${x.need} Tagen`}</span></span><span class="ins-mini"><i style="width:${Math.min(100, Math.round(x.n / x.need * 100))}%"></i></span></div>`).join('')}</div></details>` : ''}
      <details class="card" style="margin-top:12px"><summary><b>So wird gerechnet</b></summary>
        <p class="small" style="margin-top:6px">${esc(METHOD_TEXT)}</p>
        <p class="small" style="margin-top:6px">Schlaf, HRV, Ruhepuls und Bereitschaft zählen für denselben Tag (Nacht davor bzw. Morgen); Schritte, Trinkmenge und Ernährung für den Vortag. Nahrungsergänzung zählt nur an Tagen, an denen du überhaupt etwas abgehakt hast.</p>
        ${r.food.days || r.food.skipped ? `<p class="small" style="margin-top:6px">Ernährungstage unter ${r.food.minKcal} kcal gelten als unvollständig erfasst und zählen nicht (${r.food.skipped} ausgelassen, ${r.food.days} genutzt).</p>` : ''}
        <p class="small" style="margin-top:6px">Alles wird auf deinem Gerät berechnet – keine KI, kein Server.</p></details>
      <p class="tiny" style="margin-top:12px">Zusammenhang ist keine Ursache. Keine medizinische Aussage.</p>`;
  };
  draw();
  const offS = store.on(c => { if (['sessions', 'metrics', 'foodlog', 'meta', '*'].includes(c)) draw(); });
  return () => offS();
}

function groupBars(f) {
  const g = f.groups, p = f.p;
  const lab = p.binary ? [p.src === 'cycle' ? 'Während der Periode' : 'Genommen', p.src === 'cycle' ? 'Sonst' : 'Nicht genommen']
    : [`${g.ge ? 'Ab' : 'Über'} ${predFmt(p, g.cut)}`, `${g.ge ? 'Unter' : 'Bis'} ${predFmt(p, g.cut)}`];
  const rows = [[lab[0], g.hi], [lab[1], g.lo]];
  const max = Math.max(...rows.map(r => Math.abs(r[1].y)), f.outcome === 'perf' ? 1 : 10);
  return `<div class="ins-grp" style="margin-top:10px">${rows.map(([l, x]) => {
    const pct = Math.round(Math.abs(x.y) / max * 100);
    return `<div class="ins-row"><span class="small">${esc(l)}<span class="tiny"> · ${x.n} Tage</span></span><span class="ins-bar ${f.outcome === 'perf' ? (x.y >= 0 ? 'pos' : 'neg') : ''}"><i style="width:${pct}%"></i></span><b class="tnum small">${esc(outcomeFmt(f.outcome, x.y))}</b></div>`;
  }).join('')}</div>`;
}

// ------------------------------------------------------------------ Ansicht: Zyklus
export function cycleView(el) {
  let where = cap.uid ? 'account' : 'device', agreed = false; // Standard: im Konto, auf jedem Gerät
  const draw = () => {
    const d = loadCycle();
    if (!d) return drawIntro();
    if (!consent('cycle')) return drawPaused();
    drawMain(d);
  };
  const drawIntro = () => {
    el.innerHTML = `${pageHead('Zyklus', 'Optional · nur mit deiner Einwilligung', '', BACK)}
      <div class="card stack">
        <div><h3>Was du bekommst</h3><ul class="small" style="margin-top:6px"><li>Geschätzte Phase und nächster Periodenbeginn als Spanne – aus <b>deinem eigenen</b> Mittelwert.</li><li>Symptome und Energie in Sekunden eintragen.</li><li>Einen sanften Trainingshinweis passend zu Phase und Tagesform.</li><li>Optional: ob deine Trainingsleistung bei dir mit der Periode zusammenhängt.</li></ul></div>
        <div><h3>Was es nicht ist</h3><p class="small muted" style="margin-top:6px">${esc(DISCLAIMER)}</p></div>
        <div class="field"><span>Speicherort</span><div class="seg" role="radiogroup">
          <button type="button" data-act="where" data-w="account" aria-pressed="${where === 'account'}">In meinem Konto</button>
          <button type="button" data-act="where" data-w="device" aria-pressed="${where === 'device'}">Nur dieses Gerät</button></div>
          <p class="tiny" style="margin-top:6px">${where === 'device' ? 'Bleibt nur in diesem Browser, wird nicht synchronisiert und ist nicht im allgemeinen Export. Werden die Browserdaten gelöscht, sind auch die Zyklusdaten weg.' : 'Standard. Verschlüsselt in deinem Konto gespeichert und auf all deinen Geräten sichtbar. Wird nie an KI, Community oder Dritte weitergegeben.'}</p></div>
        <label class="ins-consent"><input type="checkbox" id="cy-ok" ${agreed ? 'checked' : ''}><span class="small">Ich willige ein, dass STRIVON meine Zyklusdaten (Gesundheitsdaten) für diese Auswertung speichert. Widerruf jederzeit unter Profil › Datenschutz, Löschen jederzeit hier.</span></label>
        <button class="btn primary" data-act="enable" ${agreed ? '' : 'disabled'}>${icon('check')}Zyklus-Tracking starten</button></div>`;
    const cb = el.querySelector('#cy-ok'), b = el.querySelector('[data-act=enable]');
    cb.onchange = () => { agreed = cb.checked; b.disabled = !cb.checked; };
  };
  const drawPaused = () => {
    el.innerHTML = `${pageHead('Zyklus', 'Pausiert', '', BACK)}
      <div class="card stack"><p class="small">Du hast die Einwilligung widerrufen. Es wird nichts mehr ausgewertet oder angezeigt. Deine bisherigen Einträge liegen noch ${cycleWhere() === 'account' ? 'in deinem Konto' : 'auf diesem Gerät'}.</p>
        <div class="row"><button class="btn" data-act="reconsent">Wieder aktivieren</button><button class="btn danger" data-act="wipe">${icon('trash')}Alle Zyklusdaten löschen</button></div></div>`;
  };
  const drawMain = d => {
    const t = localDate(), st = cycleStats(d), ph = phaseFor(d, t), ns = nextStart(d, t), log = d.days[t] || null;
    const energy = energyByPhase(d), syms = symptomsByPhase(d), hint = trainingHint(ph, log, energy);
    const lens = cycleLengths(d);
    const status = ph.unknown
      ? `<h2>${ph.reason === 'old' ? 'Kein aktueller Periodenbeginn' : 'Noch kein Periodenbeginn'}</h2><p class="small muted" style="margin-top:4px">${ph.reason === 'old' ? `Der letzte Eintrag ist vom ${esc(fmtDate(ph.start))}. Trage den letzten Beginn ein, damit die Schätzung wieder passt.` : 'Trage den Beginn deiner letzten Periode ein – dann geht es los.'}</p>`
      : `<p class="kicker">HEUTE · TAG ${ph.day}${ph.len ? ` VON ETWA ${Math.round(ph.len)}` : ''}</p><h2 style="margin-top:2px">${ph.phase ? esc(PHASES[ph.phase].name) : ph.late ? 'Später als üblich' : 'Phase noch unbekannt'}</h2>
         ${ph.len ? strip(ph) : `<p class="small muted" style="margin-top:6px">Für eine Phasenschätzung braucht es deine Zykluslänge: zwei Periodenbeginne eintragen oder unten eine eigene Angabe machen.</p>`}
         ${ns ? `<p class="small" style="margin-top:8px">Nächste Periode etwa <b>${esc(fmtDate(ns.from))} – ${esc(fmtDate(ns.to))}</b>${ns.overdue && !ph.inPeriod ? ' (erwarteter Tag vorbei)' : ''}</p><p class="tiny">${ns.basis ? `Aus ${ns.basis} ${ns.basis === 1 ? 'Zyklus' : 'Zyklen'}${ns.basis < 3 ? ' – noch unsicher' : ''}` : 'Nur aus deiner eigenen Angabe – unsicher'}. Sicherheit: ${esc(ph.confidence)}.</p>` : ''}`;
    el.innerHTML = `${pageHead('Zyklus', cycleWhere() === 'account' ? 'Mit Konto synchronisiert' : 'Nur auf diesem Gerät gespeichert', '', BACK)}
      <div class="card cyc-status">${status}
        <div class="row" style="margin-top:12px">${ph.ongoing ? `<button class="btn primary" data-act="end">${icon('check')}Periode beendet</button>` : `<button class="btn primary" data-act="start">${icon('plus')}Periode hat begonnen</button>`}
          <button class="btn" data-act="day">${icon('edit')}${log ? 'Heute ändern' : 'Heute eintragen'}</button></div>
        ${log ? `<div class="row" style="margin-top:10px;gap:6px">${log.energy ? `<span class="chip static on">Energie ${log.energy}/5</span>` : ''}${(log.sym || []).map(s => `<span class="chip static">${esc(SYMPTOMS.find(x => x.k === s)?.name || s)}</span>`).join('')}</div>` : ''}</div>
      <div class="card" style="margin-top:12px"><p class="kicker">${icon('dumbbell', 'width="13" height="13" style="vertical-align:-2px"')} TRAINING</p><h3 style="margin-top:4px">${esc(hint.title)}</h3>
        ${hint.lines.map((l, i) => `<p class="small ${i === hint.lines.length - 1 ? 'muted' : ''}" style="margin-top:6px">${esc(l)}</p>`).join('')}</div>
      <div class="card" style="margin-top:12px"><h3>Dein Muster</h3>
        ${st.n ? `<div class="grid2" style="margin-top:8px"><div class="metric"><b>${dec(st.mean)} Tage</b><span>Ø Zykluslänge (${st.n} ${st.n === 1 ? 'Zyklus' : 'Zyklen'}${st.n >= 2 ? `, ${st.min}–${st.max}` : ''})</span></div><div class="metric"><b>${st.periodLen ? dec(st.periodLen) + ' Tage' : '–'}</b><span>Ø Periodendauer${st.periodSource === 'own' ? ' (eigene Angabe)' : ''}</span></div></div>`
          : `<p class="small muted" style="margin-top:6px">${st.source === 'own' ? `Eigene Angabe: ${d.settings.typLen} Tage. ` : ''}Nach zwei eingetragenen Periodenbeginnen siehst du hier deine echte Zykluslänge.</p>`}
        ${st.skipped ? `<p class="tiny" style="margin-top:6px">${st.skipped} Abstand${st.skipped === 1 ? '' : 'e'} unter 15 oder über 60 Tagen zählt nicht (vermutlich fehlender Eintrag).</p>` : ''}
        ${Object.keys(energy).length ? `<div class="cyc-energy" style="margin-top:10px">${Object.keys(PHASES).map(k => `<div class="tile metric"><b>${energy[k] ? dec(energy[k].mean) : '–'}</b><span>Energie ${esc(PHASES[k].short)}${energy[k] ? ` · ${energy[k].n}×` : ''}</span></div>`).join('')}</div>` : '<p class="tiny" style="margin-top:8px">Energie je Phase erscheint, sobald es pro Phase mindestens 3 Einträge gibt.</p>'}
        ${Object.keys(syms).length ? `<div class="list" style="margin-top:8px">${Object.entries(syms).filter(([, v]) => v.length).map(([k, v]) => `<div class="li static"><span class="grow"><span class="ttl">${esc(PHASES[k].name)}</span><br><span class="sub">${v.map(s => `${esc(SYMPTOMS.find(x => x.k === s.k)?.name || s.k)} ${Math.round(s.share * 100)} %`).join(' · ')}</span></span></div>`).join('')}</div>` : ''}
        <a class="btn small ghost" href="#zusammenhaenge" style="margin-top:10px">${icon('spark')}Zusammenhang mit deinem Training</a></div>
      <div class="card" style="margin-top:12px"><div class="row between"><h3>Perioden</h3><button class="btn small" data-act="start">${icon('plus')}Eintragen</button></div>
        ${d.periods.length ? `<div class="list" style="margin-top:6px">${d.periods.slice().reverse().slice(0, 24).map(p => { const l = lens.find(c => c.start === p.start); return `<button class="li" data-act="period" data-s="${esc(p.start)}"><span class="grow"><span class="ttl">${esc(fmtDate(p.start, { day: 'numeric', month: 'long', year: 'numeric' }))}${p.end ? ` – ${esc(fmtDate(p.end))}` : ' · läuft'}</span><br><span class="sub">${p.end ? `${daysBetween(p.start, p.end) + 1} Tage` : 'Ende noch offen'}${p.flow ? ` · ${esc(FLOW[p.flow])}` : ''}${l ? ` · Zyklus ${l.len} Tage${l.plausible ? '' : ' (zählt nicht)'}` : ''}</span></span>${icon('right')}</button>`; }).join('')}</div>` : '<p class="small muted" style="margin-top:6px">Noch keine Einträge.</p>'}</div>
      <details class="card" style="margin-top:12px"><summary><b>Einstellungen &amp; Daten</b></summary><form class="stack" id="cy-set" style="margin-top:10px">
        <div class="grid2"><label class="field"><span>Eigene Zykluslänge (Tage, optional)</span><input class="input" name="typLen" inputmode="numeric" placeholder="z. B. 30" value="${d.settings.typLen ?? ''}"></label>
          <label class="field"><span>Eigene Periodendauer (Tage, optional)</span><input class="input" name="typPeriod" inputmode="numeric" placeholder="z. B. 5" value="${d.settings.typPeriod ?? ''}"></label></div>
        <p class="tiny">Wird nur genutzt, solange zu wenige eigene Einträge vorliegen.</p>
        <label class="switch"><span>Hinweis auf „Heute“ zeigen</span><input type="checkbox" name="showToday" ${d.settings.showToday !== false ? 'checked' : ''}></label>
        <button class="btn">${icon('check')}Speichern</button></form>
        <div class="field" style="margin-top:12px"><span>Speicherort</span><div class="seg" role="radiogroup">
          <button type="button" data-act="move" data-w="device" aria-pressed="${cycleWhere() === 'device'}">Nur dieses Gerät</button>
          <button type="button" data-act="move" data-w="account" aria-pressed="${cycleWhere() === 'account'}">Mit Konto synchronisieren</button></div></div>
        <div class="row" style="margin-top:12px"><button class="btn" data-act="export">${icon('download')}Exportieren</button><button class="btn danger" data-act="wipe">${icon('trash')}Alle Zyklusdaten löschen</button></div></details>
      <p class="tiny" style="margin-top:12px">${esc(DISCLAIMER)}</p>`;
    el.querySelector('#cy-set').onsubmit = e => {
      e.preventDefault(); const fd = new FormData(e.target);
      const n = k => { const v = parseInt(fd.get(k), 10); return Number.isFinite(v) ? v : null; };
      const typLen = n('typLen'), typPeriod = n('typPeriod');
      if (typLen != null && (typLen < 15 || typLen > 60)) { toast('Zykluslänge bitte zwischen 15 und 60 Tagen.', { type: 'err' }); return; }
      if (typPeriod != null && (typPeriod < 1 || typPeriod > 14)) { toast('Periodendauer bitte zwischen 1 und 14 Tagen.', { type: 'err' }); return; }
      saveCycle({ ...d, settings: { ...d.settings, typLen, typPeriod, showToday: !!fd.get('showToday') } });
      toast('Gespeichert.', { type: 'ok' });
    };
  };
  const strip = ph => {
    const L = Math.round(ph.len), P = Math.min(L, Math.max(0, Math.round(ph.periodLen || 0))), mid = Math.round(L - 14);
    const c = v => Math.max(0, Math.min(L, v));
    // gleiche Grenzen wie phaseFor: Tag d belegt [d−1, d)
    const seg = [['menstruation', 0, c(P)], ['follicular', c(P), c(Math.max(P, mid - 3))], ['mid', c(Math.max(P, mid - 3)), c(Math.max(P, mid + 2))], ['luteal', c(Math.max(P, mid + 2)), L]].filter(x => x[2] > x[1]);
    const pos = Math.min(100, ((ph.day - 0.5) / L) * 100);
    return `<div class="cyc-strip" role="img" aria-label="Tag ${ph.day} von etwa ${L}">${seg.map(([k, a, b]) => `<i class="c-${k}" style="left:${a / L * 100}%;width:${(b - a) / L * 100}%" title="${esc(PHASES[k].name)}"></i>`).join('')}<b style="left:${pos}%"></b></div>
      <div class="cyc-legend tiny">${seg.map(([k]) => `<span><i class="c-${k}"></i>${esc(PHASES[k].short)}</span>`).join('')}</div>`;
  };
  const periodSheet = (p = null) => {
    const d = loadCycle(); const t = localDate();
    const sh = openSheet(`<form class="stack" id="cy-p">
      <div class="grid2"><label class="field"><span>Beginn</span><input class="input" type="date" name="start" max="${t}" value="${esc(p?.start || t)}" required></label>
        <label class="field"><span>Ende (optional)</span><input class="input" type="date" name="end" max="${t}" value="${esc(p?.end || '')}"></label></div>
      <div class="field"><span>Stärke (optional)</span><div class="seg" role="radiogroup">${Object.entries(FLOW).map(([k, l]) => `<button type="button" data-f="${k}" aria-pressed="${p?.flow === k}">${l}</button>`).join('')}</div></div>
      <button class="btn primary">${icon('check')}Speichern</button>
      ${p ? `<button type="button" class="btn ghost danger" data-del>${icon('trash')}Eintrag löschen</button>` : ''}</form>`, { title: p ? 'Periode bearbeiten' : 'Periode eintragen' });
    let flow = p?.flow || null;
    sh.el.addEventListener('click', e => {
      const f = e.target.closest('[data-f]');
      if (f) { flow = flow === f.dataset.f ? null : f.dataset.f; sh.el.querySelectorAll('[data-f]').forEach(x => x.setAttribute('aria-pressed', x.dataset.f === flow)); }
      if (e.target.closest('[data-del]')) { saveCycle({ ...d, periods: d.periods.filter(x => x.start !== p.start) }); sh.close(); toast('Eintrag gelöscht.', { action: { label: 'Rückgängig', run: () => { const c = loadCycle(); saveCycle({ ...c, periods: [...c.periods, p] }); } } }); }
    });
    sh.el.querySelector('#cy-p').onsubmit = e => {
      e.preventDefault(); const fd = new FormData(e.target);
      const start = String(fd.get('start') || ''), end = String(fd.get('end') || '') || null;
      if (!start || start > t) { toast('Beginn prüfen – nicht in der Zukunft.', { type: 'err' }); return; }
      if (end && (end < start || end > t || daysBetween(start, end) > 14)) { toast('Ende prüfen: nach dem Beginn, höchstens 14 Tage, nicht in der Zukunft.', { type: 'err' }); return; }
      const others = d.periods.filter(x => x.start !== p?.start);
      if (others.some(x => x.start === start)) { toast('Für diesen Tag gibt es schon einen Beginn.', { type: 'err' }); return; }
      const clash = others.find(x => start > x.start && start <= (x.end || addDays(x.start, 9)) && x.end);
      if (clash) { toast(`Liegt in der Periode ab ${fmtDate(clash.start)} – bitte prüfen.`, { type: 'err' }); return; }
      // Eine offene, ältere Periode wird beim neuen Beginn nicht verändert; das Ende bleibt offen (zählt dann nach Ø-Dauer).
      saveCycle({ ...d, periods: [...others, { start, end, flow }] });
      sh.close(); toast('Gespeichert.', { type: 'ok' });
    };
  };
  const daySheet = (date = localDate()) => {
    const d = loadCycle(); const cur = d.days[date] || {};
    let energy = cur.energy || null; const sym = new Set(cur.sym || []);
    const sh = openSheet(`<form class="stack" id="cy-d">
      <label class="field"><span>Datum</span><input class="input" type="date" name="date" max="${localDate()}" value="${esc(date)}"></label>
      <div class="field"><span>Energie</span><div class="seg" role="radiogroup">${[1, 2, 3, 4, 5].map(v => `<button type="button" data-e="${v}" aria-pressed="${energy === v}">${v}</button>`).join('')}</div><p class="tiny" style="margin-top:4px">1 = sehr wenig · 5 = voller Energie</p></div>
      <div class="field"><span>Symptome (optional)</span><div class="row cyc-sym">${SYMPTOMS.map(s => `<button type="button" class="chip" data-s="${s.k}" aria-pressed="${sym.has(s.k)}">${esc(s.name)}</button>`).join('')}</div></div>
      <label class="field"><span>Notiz (optional)</span><input class="input" name="note" maxlength="200" value="${esc(cur.note || '')}"></label>
      <button class="btn primary">${icon('check')}Speichern</button>
      ${d.days[date] ? '<button type="button" class="btn ghost danger" data-del>Eintrag löschen</button>' : ''}</form>`, { title: 'Tag eintragen' });
    sh.el.addEventListener('click', e => {
      const b = e.target.closest('[data-e]'), s = e.target.closest('[data-s]');
      if (b) { const v = Number(b.dataset.e); energy = energy === v ? null : v; sh.el.querySelectorAll('[data-e]').forEach(x => x.setAttribute('aria-pressed', Number(x.dataset.e) === energy)); }
      if (s) { sym.has(s.dataset.s) ? sym.delete(s.dataset.s) : sym.add(s.dataset.s); s.setAttribute('aria-pressed', sym.has(s.dataset.s)); }
      if (e.target.closest('[data-del]')) { const days = { ...d.days }; delete days[date]; saveCycle({ ...d, days }); sh.close(); toast('Eintrag gelöscht.'); }
    });
    sh.el.querySelector('#cy-d').onsubmit = e => {
      e.preventDefault(); const fd = new FormData(e.target);
      const dt = String(fd.get('date') || ''); if (!dt || dt > localDate()) { toast('Datum prüfen.', { type: 'err' }); return; }
      const note = String(fd.get('note') || '').trim();
      const days = { ...loadCycle().days };
      if (!energy && !sym.size && !note) delete days[dt]; else days[dt] = { energy, sym: [...sym], note };
      saveCycle({ ...loadCycle(), days }); sh.close(); toast('Gespeichert.', { type: 'ok' });
    };
  };
  draw();
  const off = delegate(el, {
    where: b => { where = b.dataset.w; drawIntro(); },
    enable: () => { if (!el.querySelector('#cy-ok')?.checked) return; setConsent('cycle', true); saveCycle(emptyCycle(), where); toast('Zyklus-Tracking ist aktiv.', { type: 'ok' }); },
    reconsent: () => { setConsent('cycle', true); draw(); },
    start: () => periodSheet(),
    end: () => {
      const d = loadCycle(), t = localDate(), last = d.periods[d.periods.length - 1];
      if (!last || last.end) return periodSheet();
      saveCycle({ ...d, periods: d.periods.map(p => p.start === last.start ? { ...p, end: t } : p) });
      toast(`Periode beendet (${daysBetween(last.start, t) + 1} Tage).`, { type: 'ok', action: { label: 'Rückgängig', run: () => saveCycle({ ...loadCycle(), periods: loadCycle().periods.map(p => p.start === last.start ? { ...p, end: null } : p) }) } });
    },
    day: () => daySheet(),
    period: b => periodSheet(loadCycle().periods.find(p => p.start === b.dataset.s)),
    move: async b => {
      const to = b.dataset.w; if (to === cycleWhere()) return;
      const ok = await confirmDialog(to === 'account' ? 'Zyklusdaten in dein Konto verschieben? Sie werden dann privat gespeichert und auf deine Geräte synchronisiert.' : 'Zyklusdaten nur auf diesem Gerät speichern? Sie werden aus deinem Konto entfernt und nicht mehr synchronisiert.', { ok: 'Verschieben' });
      if (ok) { saveCycle(loadCycle(), to); toast('Speicherort geändert.', { type: 'ok' }); }
    },
    export: async () => {
      const { saveFile } = await import('../platform.js');
      const r = await saveFile(`strivon-zyklus-${localDate()}.json`, JSON.stringify({ version: 1, exported_at: new Date().toISOString(), cycle: loadCycle() }, null, 2));
      toast(r === 'saved' ? 'Export gespeichert.' : r === 'copied' ? 'In die Zwischenablage kopiert.' : 'Export nicht möglich.', { type: r === 'failed' ? 'err' : 'ok' });
    },
    wipe: async () => {
      if (!await confirmDialog('Alle Zyklusdaten endgültig löschen? Das lässt sich nicht rückgängig machen.', { ok: 'Endgültig löschen', danger: true })) return;
      deleteCycle(); setConsent('cycle', false); toast('Zyklusdaten gelöscht.', { type: 'ok' });
    }
  });
  const onCyc = () => draw();
  document.addEventListener('strivon:cycle', onCyc);
  const offS = store.on(c => { if (['meta', 'consents', '*'].includes(c)) draw(); });
  return () => { off(); offS(); document.removeEventListener('strivon:cycle', onCyc); };
}
