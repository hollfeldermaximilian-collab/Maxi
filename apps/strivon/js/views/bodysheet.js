// Körperwerte: Basisdaten (Größe, Geburtsjahr, Geschlecht nur für Formeln), Messungen (Gewicht, Körperfett, Muskelmasse,
// Umfänge) und die Körper-Karte (BMI, Zusammensetzung, FFMI, geglätteter Gewichtstrend).
// Messungen liegen im Tages-Dokument `metrics` (id = Datum), Basisdaten in meta 'body'. Alles Schätzungen, keine Diagnose.
import { icon, esc, openSheet, toast } from '../ui.js';
import { store } from '../store.js';
import { prefs, plan } from '../app.js';
import { localDate, addDays, parseNum, parseLocalDate } from '../core/util.js';
import { fmtNum } from '../core/units.js';
import { bmi, bmiBand, BMI_NOTE, composition, ffmi, smoothWeights, trendPerWeek, ageFrom } from '../core/body.js';

export const MEASURES = [['belly_cm', 'Bauch'], ['waist_cm', 'Taille'], ['hip_cm', 'Hüfte'], ['chest_cm', 'Brust'], ['arm_cm', 'Oberarm'], ['thigh_cm', 'Oberschenkel'], ['calf_cm', 'Wade'], ['neck_cm', 'Hals']];
export const BODY_FIELDS = {
  weight: { name: 'Gewicht', unit: 'kg', lim: [25, 400], dec: 1 },
  body_fat_pct: { name: 'Körperfett', unit: '%', lim: [3, 70], dec: 1 },
  muscle_kg: { name: 'Muskelmasse', unit: 'kg', lim: [10, 150], dec: 1 },
  ...Object.fromEntries(MEASURES.map(([k, n]) => [k, { name: n, unit: 'cm', lim: [15, 250], dec: 1 }]))
};

export function bodyBase() { return { height_cm: null, birth_year: null, sex: null, ...store.meta('body', {}) }; }

/** Letzter Messwert eines Feldes bis einschließlich `before`. */
export function latest(key, before = localDate()) {
  let best = null;
  for (const m of store.all('metrics')) {
    const d = m.date || m.id;
    if (m[key] != null && d <= before && (!best || d > best.date)) best = { date: d, v: m[key] };
  }
  return best;
}

/** Tägliche Gewichtspunkte mit geglättetem Trend; der Trend läuft über bis zu 1 Jahr Vorgeschichte ein. */
export function weightSeries(days = 90, to = localDate()) {
  const mm = {};
  for (const m of store.all('metrics')) if (m.weight != null) mm[m.date || m.id] = m.weight;
  const ds = Object.keys(mm).sort();
  if (!ds.length) return [];
  let d = ds[0]; const min = addDays(to, -365); if (d < min) d = min;
  const pts = [];
  for (; d <= to; d = addDays(d, 1)) pts.push({ date: d, v: mm[d] ?? null });
  return smoothWeights(pts).slice(-days);
}

export function bodySnapshot() {
  const b = bodyBase();
  const w = latest('weight'), bf = latest('body_fat_pct'), mu = latest('muscle_kg');
  const weight = w?.v ?? null, height = b.height_cm || null, bodyFat = bf?.v ?? null;
  const ser = weightSeries(60);
  const last = ser.length ? ser[ser.length - 1] : null;
  const B = bmi(weight, height);
  return {
    base: b, weight, weightDate: w?.date || null, height, age: ageFrom(b.birth_year), sex: b.sex || null,
    bodyFat, bodyFatDate: bf?.date || null, muscle: mu?.v ?? null, muscleDate: mu?.date || null,
    bmi: B, band: bmiBand(B), comp: composition(weight, bodyFat), ffmi: ffmi(weight, height, bodyFat),
    trend: last?.trend ?? null, perWeek: trendPerWeek(ser),
    measures: MEASURES.map(([k, n]) => ({ k, name: n, last: latest(k) })).filter(x => x.last)
  };
}

/** Eingaben für Richtwerte: Körperdaten + Trainingstage laut Plan + Schritte der letzten 14 Tage. */
export function goalInputs() {
  const s = bodySnapshot();
  const pl = plan();
  const trainingDays = pl?.days?.length ?? 3;
  const t = localDate(); const steps = [];
  for (let i = 0; i < 14; i++) { const m = store.get('metrics', addDays(t, -i)); if (m?.steps != null) steps.push(m.steps); }
  const avgSteps = steps.length >= 5 ? Math.round(steps.reduce((a, b) => a + b, 0) / steps.length) : null;
  return { weight: s.weight, height: s.height, age: s.age, sex: s.sex, bodyFat: s.bodyFat, muscle: s.muscle, trainingDays, avgSteps, perWeek: s.perWeek };
}

const shortDate = d => d ? parseLocalDate(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }) : '';
const val = (v, dec = 1) => v == null ? '' : fmtNum(v, dec);

// ------------------------------------------------------------------ Eingabe
export function bodySheet(date = localDate(), { onSaved = null } = {}) {
  const m = store.get('metrics', date) || {};
  const b = bodyBase();
  const p = prefs();
  const field = (k, extra = '') => { const f = BODY_FIELDS[k]; return `<label class="field"><span>${f.name} (${f.unit})${extra}</span><input class="input" name="${k}" inputmode="decimal" value="${val(m[k], f.dec)}" placeholder="${esc(latest(k, addDays(date, -1)) ? `zuletzt ${fmtNum(latest(k, addDays(date, -1)).v, f.dec)}` : '')}"></label>`; };
  const anyMeasure = MEASURES.some(([k]) => m[k] != null);
  const sh = openSheet(`<form class="stack" id="bf">
    <label class="field"><span>Datum</span><input class="input" type="date" name="date" max="${localDate()}" value="${esc(date)}"></label>
    <div class="grid2">${p.showWeight ? field('weight') : ''}${field('body_fat_pct')}${field('muscle_kg')}</div>
    ${p.showWeight ? '' : '<p class="tiny">Gewicht ist in den Einstellungen ausgeblendet.</p>'}
    <p class="tiny">Körperfett und Muskelmasse z. B. von deiner Waage, Caliper oder DEXA. Geräte messen unterschiedlich – vergleiche am besten nur Werte desselben Geräts, gleiche Tageszeit (morgens, nüchtern).</p>
    <details class="card tight" ${anyMeasure ? 'open' : ''}><summary><b>Umfänge (cm)</b> <span class="tiny">optional</span></summary>
      <div class="grid2" style="margin-top:8px">${MEASURES.map(([k]) => field(k)).join('')}</div>
      <p class="tiny">Maßband waagerecht, locker anliegend; Taille auf Nabelhöhe, Oberarm/-schenkel an der dicksten Stelle.</p></details>
    <details class="card tight" ${b.height_cm ? '' : 'open'}><summary><b>Basisdaten</b> <span class="tiny">für BMI und Richtwerte</span></summary>
      <div class="grid2" style="margin-top:8px"><label class="field"><span>Größe (cm)</span><input class="input" name="height" inputmode="numeric" value="${b.height_cm ?? ''}"></label>
        <label class="field"><span>Geburtsjahr</span><input class="input" name="by" inputmode="numeric" value="${b.birth_year ?? ''}" placeholder="z. B. 1995"></label></div>
      <div class="field"><span>Geschlecht für die Formel</span><div class="seg" role="radiogroup" id="bf-sex">${[['m', 'Männlich'], ['f', 'Weiblich'], ['', 'Keine Angabe']].map(([k, l]) => `<button type="button" data-sex="${k}" aria-pressed="${(b.sex || '') === k}">${l}</button>`).join('')}</div></div>
      <p class="tiny">Nur für die Grundumsatz-Formel. Ohne Angabe rechnet STRIVON mit dem Mittelwert. Mit Körperfettanteil wird die Formel ohne Geschlecht genutzt.</p></details>
    <p class="tiny">${icon('lock', 'width="12" height="12"')} Bleibt in deinen Daten, wird nicht geteilt. Leere Felder bleiben leer.</p>
    <button class="btn primary">${icon('check')}Speichern</button></form>`, { title: 'Körperwerte' });
  let sex = b.sex || '';
  sh.el.querySelector('#bf-sex').onclick = e => { const x = e.target.closest('[data-sex]'); if (!x) return; sex = x.dataset.sex; sh.el.querySelectorAll('[data-sex]').forEach(y => y.setAttribute('aria-pressed', y === x)); };
  sh.el.querySelector('#bf').onsubmit = e => {
    e.preventDefault(); const fd = new FormData(e.target);
    const d = String(fd.get('date')); if (!d || d > localDate()) { toast('Datum prüfen.', { type: 'err' }); return; }
    const vals = {};
    for (const [k, f] of Object.entries(BODY_FIELDS)) {
      if (k === 'weight' && !p.showWeight) continue;
      const v = parseNum(fd.get(k));
      if (v != null && (v < f.lim[0] || v > f.lim[1])) { toast(`${f.name}: Wert außerhalb ${f.lim[0]}–${f.lim[1]} ${f.unit} – bitte prüfen.`, { type: 'err' }); return; }
      vals[k] = v == null ? null : Math.round(v * 10) / 10;
    }
    const h = parseNum(fd.get('height')), by = parseNum(fd.get('by'));
    if (h != null && (h < 120 || h > 230)) { toast('Größe: bitte in cm (120–230).', { type: 'err' }); return; }
    const yr = new Date().getFullYear();
    if (by != null && (by < yr - 100 || by > yr - 10)) { toast('Geburtsjahr prüfen.', { type: 'err' }); return; }
    store.setMeta('body', { ...b, height_cm: h == null ? null : Math.round(h), birth_year: by == null ? null : Math.round(by), sex: sex || null });
    const cur = store.get('metrics', d) || { id: d, date: d };
    store.put('metrics', { ...cur, ...vals, source: cur.source || 'manuell' });
    sh.close(); toast('Körperwerte gespeichert.', { type: 'ok' });
    onSaved?.();
  };
}

// ------------------------------------------------------------------ Karte
const BMI_SCALE = [[16, 18.5, 'under'], [18.5, 25, 'normal'], [25, 30, 'over'], [30, 40, 'obese']];
function bmiBar(v) {
  const lo = 16, hi = 40, pos = Math.max(0, Math.min(100, (v - lo) / (hi - lo) * 100));
  return `<div class="bmi-bar" aria-hidden="true">${BMI_SCALE.map(([a, z, k]) => `<i class="b-${k}" style="flex:${z - a}"></i>`).join('')}<b style="left:${pos.toFixed(1)}%"></b></div>
    <div class="bmi-ticks tiny" aria-hidden="true"><span style="left:${(2.5 / 24 * 100).toFixed(1)}%">18,5</span><span style="left:${(9 / 24 * 100).toFixed(1)}%">25</span><span style="left:${(14 / 24 * 100).toFixed(1)}%">30</span></div>`;
}

/** Körper-Karte für „Gesundheit“. Aktionen: data-act="body". */
export function bodyCard() {
  const p = prefs();
  const s = bodySnapshot();
  const showW = p.showWeight;
  const has = (showW && s.weight != null) || s.bodyFat != null || s.muscle != null || s.measures.length;
  const head = `<div class="row between"><h3>Körper</h3><div class="row" style="gap:6px"><a class="btn small ghost" href="#masse">${icon('body')}Maße</a><button class="btn small" data-act="body">${icon('edit')}Körperwerte</button></div></div>`;
  if (!has) return `<div class="card body-card" style="margin-top:12px">${head}<p class="small muted" style="margin-top:6px">Trag Gewicht, Größe, Körperfett und Muskelmasse ein – STRIVON zeigt dir BMI, Zusammensetzung, fettfreie Masse und deinen geglätteten Gewichtstrend.</p></div>`;
  const tiles = [];
  if (showW && s.weight != null) {
    const pw = s.perWeek;
    tiles.push(`<div class="tile metric"><b class="tnum">${fmtNum(s.weight, 1)} <small>kg</small></b><span>Gewicht · ${esc(shortDate(s.weightDate))}</span>${s.trend != null ? `<span class="tiny">Trend ${fmtNum(s.trend, 1)} kg${pw != null ? ` · ${pw > 0.05 ? '▲' : pw < -0.05 ? '▼' : '■'} ${fmtNum(Math.abs(pw), 2)} kg/Woche` : ''}</span>` : ''}</div>`);
  }
  if (s.bodyFat != null) tiles.push(`<div class="tile metric"><b class="tnum">${fmtNum(s.bodyFat, 1)} <small>%</small></b><span>Körperfett · ${esc(shortDate(s.bodyFatDate))}</span>${showW && s.comp ? `<span class="tiny">Fett ${fmtNum(s.comp.fat_kg, 1)} kg · fettfrei ${fmtNum(s.comp.lean_kg, 1)} kg</span>` : ''}</div>`);
  if (s.muscle != null) tiles.push(`<div class="tile metric"><b class="tnum">${fmtNum(s.muscle, 1)} <small>kg</small></b><span>Muskelmasse · ${esc(shortDate(s.muscleDate))}</span>${showW && s.weight ? `<span class="tiny">${fmtNum(s.muscle / s.weight * 100, 0)} % des Gewichts</span>` : ''}</div>`);
  if (s.height) tiles.push(`<div class="tile metric"><b class="tnum">${fmtNum(s.height, 0)} <small>cm</small></b><span>Größe</span>${s.age ? `<span class="tiny">${s.age} Jahre</span>` : ''}</div>`);
  if (showW && s.ffmi) tiles.push(`<div class="tile metric"><b class="tnum">${fmtNum(s.ffmi.ffmi, 1)}</b><span>FFMI</span><span class="tiny">normiert ${fmtNum(s.ffmi.normalized, 1)} · fettfreie Masse je m²</span></div>`);
  const bmiBlock = showW && s.bmi != null ? `<div class="bmi-box" style="margin-top:12px"><div class="row between"><span><b class="tnum" style="font:800 26px var(--display)">${fmtNum(s.bmi, 1)}</b> <span class="small">BMI · ${esc(s.band.label)}</span></span></div>${bmiBar(s.bmi)}<p class="tiny" style="margin-top:6px">${esc(BMI_NOTE)}${s.bodyFat != null ? ' Dein Körperfettanteil sagt mehr über deine Zusammensetzung.' : ''}</p></div>`
    : showW && s.weight != null && !s.height ? '<p class="small muted" style="margin-top:10px">Für den BMI fehlt deine Größe – unter „Körperwerte“ → Basisdaten.</p>' : '';
  const meas = s.measures.length ? `<div class="chips" style="margin-top:10px">${s.measures.map(x => `<span class="chip static">${esc(x.name)} <b class="tnum">${fmtNum(x.last.v, 1)} cm</b></span>`).join('')}</div>` : '';
  return `<div class="card body-card" style="margin-top:12px">${head}<div class="body-tiles" style="margin-top:10px">${tiles.join('')}</div>${bmiBlock}${meas}</div>`;
}
