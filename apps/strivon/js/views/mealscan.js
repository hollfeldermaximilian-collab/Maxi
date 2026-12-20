// KI-Mahlzeitenanalyse (mehrstufig). Grundsatz: Die KI erkennt, die Datenbank liefert, der Code rechnet.
// Stufe 1 KI: Zutaten, Zustand, Mengenspanne, Annahmen, Rückfragen – nie Nährwerte.
// Stufe 2 Datenbank: eigene Lebensmittel → STRIVON-Basiskatalog → USDA FoodData Central (SR Legacy).
// Stufe 3 Code: Rechnen (null statt 0), Bereich, Qualitätsstufen, Plausibilität. Stufe 4 KI: unabhängige Zweitprüfung bei komplexen Mahlzeiten.
// Das Foto wird nicht gespeichert; Lernen nur nach Zustimmung (lokal, store.meta 'mealMemory').
import { icon, esc, openSheet, toast, confirmDialog, shrinkImage } from '../ui.js';
import { store } from '../store.js';
import { prefs, setPrefs, loadFoods } from '../app.js';
import { localDate, uid, parseNum, round } from '../core/util.js';
import { fmtNum } from '../core/units.js';
import { MEALS, snapshot, normalize } from '../core/nutrition.js';
import { askClaudeJSON } from '../platform.js';
import { aiAvailable, aiImages, aiErrorText } from './common.js';
import { loadingBar } from '../loader.js';
import * as MC from '../core/mealcalc.js';

const MAX_PHOTOS = 3;
const LV_CLASS = { hoch: 'ok', mittel: 'mid', niedrig: 'low' };
const DB_LABEL = { usda: 'USDA', catalog: 'Basiskatalog', own: 'Eigenes Lebensmittel', ai: 'KI-Notfallschätzung', off: 'Open Food Facts', label: 'Etikett' };
const FIT_LABEL = { gut: 'passt gut', mittel: 'passt teilweise', schwach: 'unsicher' };
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const kc = v => v == null ? '–' : fmtNum(v, 0);
const gr = v => v == null ? '–' : fmtNum(v, 1);

let usdaP = null;
/** USDA-Datei (~0,9 MB) erst bei Bedarf laden; fehlt sie, geht es ohne weiter. */
export function loadUSDA() {
  usdaP ||= import('../data/usda.js').then(m => (m.USDA?.length ? { rows: m.USDA, fields: m.USDA_FIELDS, source: m.USDA_SOURCE } : null)).catch(() => { usdaP = null; return null; });
  return usdaP;
}
async function sources() {
  const foods = (await loadFoods()).map(f => ({ ...f, db: 'catalog' }));
  const own = store.all('foods').map(f => ({ ...f, db: 'own' }));
  return { own, foods, usda: await loadUSDA() };
}
const memory = () => store.meta('mealMemory', null) || MC.emptyMemory();
const learnOn = () => prefs().mealLearn === true;

const match = (it, src) => MC.matchItem(it, src);

// ------------------------------------------------------------------ Einstieg
/**
 * Foto(s) einer Mahlzeit analysieren, prüfen lassen und nach Bestätigung speichern.
 * opts.onBarcode(): Barcode-Scanner öffnen (verpackte Produkte), opts.onRetake(): neues Foto.
 */
export async function analyzeMeal(files, ctx = { date: localDate(), meal: 'lunch' }, opts = {}) {
  if (!aiAvailable() || !(await aiImages())) { toast('Die Foto-Analyse braucht die KI-Bildanalyse – hier gerade nicht verfügbar. Bitte manuell erfassen.', { type: 'err' }); return null; }
  let closed = false;
  const sh = openSheet('<div id="ms"></div>', { title: 'KI-Mahlzeitenanalyse', wide: true, onClose: () => { closed = true; } });
  sh.root.classList.add('ms-sheet');
  const S = { files: [...files].slice(0, MAX_PHOTOS), ctx, opts, sh, items: [], questions: [], answered: [], notes: [], meal: ctx.meal || 'lunch', weighed: false, closed: () => closed, picker: null, adding: false, timing: {} };
  await run(S);
  return S;
}

const STEPS = [
  ['img', 'Foto vorbereiten'],
  ['ai1', 'Zutaten, Zubereitung und Mengen erkennen (KI)'],
  ['db', 'Nährwerte aus der Datenbank zuordnen'],
  ['chk', 'Plausibilität prüfen'],
  ['ai2', 'Unabhängige Zweitprüfung (KI)'],
  ['res', 'Ergebnis berechnen']
];
function progressHtml(n) {
  return `<div class="ms-prog"><p class="small muted">${n > 1 ? `${n} Fotos derselben Mahlzeit` : 'Ein Foto'} · Das Foto wird nur für die Analyse verwendet und nicht gespeichert.</p>
    <div id="ms-bar"></div><ol class="ms-steps">${STEPS.map(([k, t]) => `<li data-s="${k}" data-st="wait"><span class="ms-dot" aria-hidden="true"></span><span>${t}</span><em></em></li>`).join('')}</ol></div>`;
}
function step(S, k, st, note = '') {
  const li = S.sh.el.querySelector(`.ms-steps [data-s="${k}"]`); if (!li) return;
  li.dataset.st = st; li.querySelector('em').textContent = note;
}

async function run(S) {
  const root = S.sh.el.querySelector('#ms');
  root.innerHTML = progressHtml(S.files.length);
  const bar = loadingBar(root.querySelector('#ms-bar'), { label: 'Analyse läuft …', expect: 30000 });
  const t0 = performance.now();
  const fail = (k, msg, retry = true) => {
    step(S, k, 'fail', '');
    bar.fail(msg, retry ? { retry: () => run(S), retryLabel: 'Erneut versuchen' } : {});
    root.insertAdjacentHTML('beforeend', `<div class="row ms-failrow"><button class="btn" data-retake>${icon('camera')}Neues Foto</button><button class="btn ghost" data-close>Manuell erfassen</button></div>`);
    root.querySelector('[data-retake]').onclick = () => { S.sh.close(); S.opts.onRetake?.(); };
  };
  try {
    step(S, 'img', 'run');
    const imgs = [];
    for (const f of S.files) imgs.push((await shrinkImage(f, 1280, 0.85)).blob);
    step(S, 'img', 'done'); bar.set(0.08, 'KI erkennt Zutaten und Mengen …');
    if (S.closed()) return;

    step(S, 'ai1', 'run');
    const srcP = sources(); // Datenbank lädt parallel zur KI
    let r1;
    const t1 = performance.now();
    try { r1 = await askClaudeJSON(MC.promptStage1(imgs.length, learnOn() ? MC.memoryHints(memory()) : ''), { images: imgs, cache: false }); }
    catch (e) { return fail('ai1', aiErrorText(e)); }
    S.timing.stage1 = Math.round(performance.now() - t1);
    if (S.closed()) return;
    const s1 = MC.sanitizeStage1(r1);
    S.quality = s1.quality; S.title = s1.title; S.references = s1.references; S.packaging = s1.packaging; S.aiNotes = s1.notes;
    S.plate_cm = isNum(r1?.plate_cm) && r1.plate_cm > 10 && r1.plate_cm < 50 ? r1.plate_cm : null;
    if (!s1.items.length) {
      step(S, 'ai1', 'fail');
      return fail('ai1', s1.quality.issues.length ? `Keine Mahlzeit sicher erkennbar (${s1.quality.issues.join(', ')}). Bitte heller, von schräg oben und mit ganzem Teller fotografieren.` : 'Keine Mahlzeit erkannt. Bitte ein anderes Foto versuchen oder manuell erfassen.', false);
    }
    step(S, 'ai1', 'done', `${s1.items.length} Zutaten`); bar.set(0.55, 'Nährwerte aus der Datenbank …');

    step(S, 'db', 'run');
    const src = await srcP; S.src = src;
    S.items = s1.items; S.questions = s1.questions; S.notes = [];
    for (const it of S.items) { const n = match(it, src); if (n) S.notes.push(n); }
    const nNone = S.items.filter(i => !i.food).length;
    step(S, 'db', 'done', `${src.usda ? 'USDA + ' : ''}Basiskatalog${src.own.length ? ' + eigene' : ''}${nNone ? ` · ${nNone} ohne Treffer` : ''}`);
    if (!src.usda) S.notes.push('USDA-Datenbank nicht geladen – nur Basiskatalog und eigene Lebensmittel.');
    bar.set(0.65, 'Plausibilität …');

    step(S, 'chk', 'run');
    const pre = MC.checkMeal(S.items);
    step(S, 'chk', 'done', pre.filter(c => c.level === 'warn').length ? `${pre.filter(c => c.level === 'warn').length} Hinweise` : 'unauffällig');

    const tot = MC.mealTotals(S.items);
    if (MC.needsReview(S.items, tot.kcal)) {
      step(S, 'ai2', 'run'); bar.set(0.7, 'Unabhängige Zweitprüfung …');
      const t2 = performance.now();
      try {
        const r2 = await askClaudeJSON(MC.promptStage2(S.items), { images: imgs, cache: false });
        if (S.closed()) return;
        const before = new Set(S.items.map(i => i.uid));
        const changes = MC.applyReview(S.items, r2);
        for (const it of S.items) if (!before.has(it.uid) || it.stateChanged) { it.stateChanged = false; const n = match(it, src); if (n) S.notes.push(n); }
        S.reviewNotes = changes;
        step(S, 'ai2', 'done', changes.length ? `${changes.length} Korrekturen` : 'bestätigt');
      } catch (e) { S.reviewNotes = [`Zweitprüfung nicht möglich: ${aiErrorText(e)}`]; step(S, 'ai2', 'fail', 'übersprungen'); }
      S.timing.stage2 = Math.round(performance.now() - t2);
    } else step(S, 'ai2', 'skip', 'nicht nötig – einfache Mahlzeit');

    step(S, 'res', 'run');
    for (const it of S.items) { it.g_typ0 ??= it.g; }
    S.timing.total = Math.round(performance.now() - t0);
    step(S, 'res', 'done');
    await bar.done();
    if (S.closed()) return;
    render(S);
  } catch (e) { console.error(e); fail('res', 'Analyse fehlgeschlagen. Bitte erneut versuchen.'); }
}

// ------------------------------------------------------------------ Ergebnis
function calib() {
  if (!learnOn()) return null;
  const c = MC.calibration(memory());
  return c.n >= 10 ? c : null;
}

function topHtml(S) {
  const t = MC.mealTotals(S.items, calib());
  const q = MC.qualities(S.items);
  const sum = t.sum, part = k => sum[k].partial && sum[k].value != null;
  const allWeighed = S.items.filter(i => !i.off).every(i => i.weighed || i.assumed) && S.items.some(i => !i.off && i.weighed);
  const rangeTxt = t.kcal == null ? 'Kein Wert – keiner Zutat ist ein Datenbankeintrag zugeordnet.'
    : allWeighed ? `Gewogen – Mengen aus deiner Waage, Nährwerte aus der Datenbank${t.range && t.range.hi > t.range.lo ? `; mit Annahmen ${kc(t.range.lo)}–${kc(t.range.hi)} kcal` : ''}.`
    : t.range ? `Geschätzter Bereich: ${kc(t.range.lo)}–${kc(t.range.hi)} kcal${t.range.missing.length ? ` (ohne ${t.range.missing.join(', ')})` : ''}` : 'Bereich nicht berechenbar (fehlende Werte).';
  const macro = (k, n) => `<div class="tile metric"><b>${part(k) ? '≥ ' : ''}${sum[k].value == null ? '?' : fmtNum(sum[k].value, 0)} g</b><span>${n}</span></div>`;
  const det = (k, n) => `<li><span>${n}</span><b>${sum[k].value == null ? 'unbekannt' : `${part(k) ? '≥ ' : ''}${gr(sum[k].value)} g`}</b></li>`;
  return `<div class="ms-hero"><h3 class="ms-title">${esc(S.title)}</h3>
      <p class="ms-kcal"><b>${part('kcal') ? '≥ ' : ''}${kc(t.kcal)}</b> kcal</p><p class="ms-range">${esc(rangeTxt)}</p></div>
    <div class="grid3 ms-macros">${macro('protein', 'Protein')}${macro('carbs', 'Kohlenhydrate')}${macro('fat', 'Fett')}</div>
    <details class="ms-details"><summary>Details</summary><ul class="ms-dl">${det('satfat', 'davon gesättigte Fettsäuren')}${det('sugar', 'Zucker')}${det('fiber', 'Ballaststoffe')}${det('salt', 'Salz')}</ul>
      ${Object.values(sum).some(x => x.partial) ? '<p class="tiny">„≥“ bzw. „unbekannt“: Für mindestens eine Zutat fehlt der Wert in der Datenbank – er wird nicht als 0 gezählt.</p>' : ''}</details>
    <div class="ms-qual" aria-label="Qualität der Schätzung">${[['Erkennung', q.recognition], ['Menge', q.portion], ['Datenquelle', q.source]].map(([n, l]) => `<span class="ms-chip" data-l="${LV_CLASS[l]}">${n}: <b>${MC.LEVEL_LABEL[l]}</b></span>`).join('')}</div>`;
}

function questionsHtml(S) {
  if (!S.questions.length && !S.answered.length) return '';
  return `<div class="card ms-card ms-qcard"><h4>${icon('help')}Rückfragen</h4>
    ${S.questions.map(q => `<div class="ms-q" data-q="${q.id}"><p>${esc(q.text)}</p><div class="chips">${q.options.map((o, i) => `<button class="chip" data-act="answer" data-q="${q.id}" data-o="${i}">${esc(o.label)}</button>`).join('')}</div></div>`).join('')}
    ${S.answered.length ? `<p class="tiny">Beantwortet: ${S.answered.map(a => `${esc(a.q)} → ${esc(a.a)}`).join(' · ')}</p>` : ''}</div>`;
}

function itemRow(S, it) {
  const v = MC.nutrientsFor(it);
  const f = it.food, db = f?.db || it.db;
  const pills = [
    it.assumed ? '<span class="pill warn">Annahme</span>' : '',
    it.review ? '<span class="pill acc">Zweitprüfung</span>' : '',
    it.inedible_g > 0 ? `<span class="pill">ohne ${fmtNum(it.inedible_g, 0)} g ${esc(it.inedible_what || 'Abfall')}</span>` : ''
  ].join('');
  const srcLine = f ? `${DB_LABEL[db] || 'Datenbank'}: ${esc(db === 'ai' ? 'Schätzwerte je 100 g' : f.name)}${db !== 'ai' && it.fit ? ` · ${FIT_LABEL[it.fit]}` : ''}${it.conv ? ` · ${esc(it.conv.note)}` : ''}` : '<b class="ms-nomatch">Kein Datenbankeintrag – zählt nicht mit</b>';
  return `<li class="ms-item${it.off ? ' off' : ''}" data-uid="${it.uid}">
    <div class="ms-irow"><div class="ms-iname"><b>${esc(it.name)}</b> ${pills}</div>
      ${it.off ? `<button class="btn small ghost" data-act="restore" data-uid="${it.uid}">${icon('refresh')}Wieder aufnehmen</button>` : `<label class="ms-g"><input class="input" data-g="${it.uid}" inputmode="decimal" value="${fmtNum(it.g, 0)}" aria-label="Gramm ${esc(it.name)}"><span>g</span></label>
      <span class="ms-ikcal" data-k="${it.uid}">${kc(v.kcal == null ? null : Math.round(v.kcal))} kcal</span>`}</div>
    ${it.off ? '' : `<div class="ms-isrc tiny">${srcLine}</div>
    <div class="ms-iact"><label class="ms-sel"><span class="sr-only">Zubereitung</span><select data-state="${it.uid}" aria-label="Zubereitung ${esc(it.name)}">${Object.entries(MC.STATES).map(([k, n]) => `<option value="${k}" ${k === it.state ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <button class="btn small ghost" data-act="pick" data-uid="${it.uid}">${icon('swap')}Eintrag wechseln</button>
      <button class="btn small ghost icon" data-act="remove" data-uid="${it.uid}" aria-label="${esc(it.name)} entfernen">${icon('trash')}</button></div>
    ${S.picker === it.uid ? pickerHtml(S, it) : ''}`}</li>`;
}

function pickerHtml(S, it) {
  const cands = S.pickCands || it.cands || [];
  return `<div class="ms-picker"><div class="row nowrap"><input class="input grow" id="ms-ps" placeholder="Lebensmittel suchen (deutsch oder englisch)" value="${esc(S.pickQ || '')}" aria-label="Datenbank durchsuchen"><button class="btn small" data-act="psearch">${icon('search')}</button></div>
    <ul class="ms-cands">${cands.length ? cands.map((c, i) => `<li><button class="ms-cand" data-act="choose" data-i="${i}"><span><b>${esc(c.food.name)}</b><span class="tiny">${DB_LABEL[c.db] || ''} · ${FIT_LABEL[c.fit]}</span></span><span class="tiny">${c.food.kcal == null ? '?' : fmtNum(c.food.kcal * 100 / (c.food.per || 100), 0)} kcal/100 g</span></button></li>`).join('') : '<li class="tiny muted">Keine Treffer.</li>'}</ul>
    <button class="btn small ghost" data-act="aiest" data-uid="${it.uid}">${icon('spark')}KI-Notfallschätzung (Datenquelle: niedrig)</button></div>`;
}

function uncertaintyHtml(S) {
  const act = S.items.filter(i => !i.off);
  const L = [];
  for (const it of act) {
    if (it.assumed && it.category === 'oil') L.push(`Die verwendete Ölmenge konnte anhand des Fotos nicht eindeutig bestimmt werden${it.reason ? ` (${it.reason})` : ''}.`);
    else if (it.assumed) L.push(`${it.name} ist angenommen, nicht sicher sichtbar${it.reason ? ` (${it.reason})` : ''}.`);
    else if (it.portion === 'niedrig' && !it.weighed) L.push(`${it.name}: Menge schwer zu schätzen (verdeckt, gestapelt oder ohne Größenbezug).`);
    if (it.rec === 'niedrig' && !it.assumed) L.push(`${it.name}: Zutat nicht sicher erkannt – bitte prüfen.`);
  }
  for (const c of MC.checkMeal(S.items, { calib: calib() })) L.push(c.text);
  for (const i of S.quality?.issues || []) L.push(`Bildqualität: ${i}.`);
  for (const n of [...S.notes, ...(S.reviewNotes || [])]) L.push(n);
  const uniq = [...new Set(L)];
  if (!uniq.length) return '';
  return `<div class="card ms-card ms-unc"><h4>${icon('warn')}Unsicherheit erkannt</h4><ul>${uniq.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
}

function honestHtml(S) {
  const mem = memory(), c = MC.calibration(mem);
  const cal = !learnOn() ? 'Lernen aus Korrekturen ist aus – der Bereich bleibt unkalibriert (in den Ernährungszielen einschaltbar).'
    : c.n < 10 ? `Bereich noch nicht kalibriert: ${c.n} von 10 eigenen Wiegungen. Mit „mit Waage gewogen“ gespeicherte Mahlzeiten verbessern ihn.`
    : `Kalibriert mit ${c.n} eigenen Wiegungen: Mengenschätzungen lagen im Mittel ${fmtNum(c.mape, 0)} % daneben (Tendenz ${c.bias > 0 ? '+' : ''}${fmtNum(c.bias, 0)} %).`;
  const dbs = new Set(S.items.filter(i => !i.off && i.food).map(i => i.food.db || i.db));
  const srcs = [
    dbs.has('usda') ? `USDA FoodData Central – SR Legacy (${esc(S.src?.usda?.source?.license || 'Public Domain')})` : '',
    dbs.has('catalog') ? 'STRIVON-Basiskatalog (generische Richtwerte, fachlich ungeprüft)' : '',
    dbs.has('own') ? 'Eigene Lebensmittel' : '',
    dbs.has('ai') ? 'KI-Notfallschätzung (unbestätigt)' : ''
  ].filter(Boolean);
  return `<div class="ms-honest tiny"><p>${icon('info')}Im Browser gibt es keine Tiefendaten (kein LiDAR) – Mengen werden aus dem Bild und Größenbezügen geschätzt${S.references?.length ? ` (${esc(S.references.join(', '))})` : ''}.</p>
    <p>${icon('info')}${esc(cal)}</p><p>${icon('lock')}Das Foto wird nicht gespeichert.</p>
    <p class="ms-srcline"><b>Quellen:</b> Erkennung: KI (Claude) · Nährwerte: ${srcs.join(' · ') || '–'} · Rechnung: STRIVON</p></div>`;
}

function render(S) {
  const root = S.sh.el.querySelector('#ms'); if (!root) return;
  const act = S.items.filter(i => !i.off);
  root.innerHTML = `<div class="ms-res">
    <div id="ms-top">${topHtml(S)}</div>
    ${questionsHtml(S)}
    <div class="card ms-card"><h4>${icon('list')}Erkannte Zutaten</h4>
      <ul class="ms-items">${S.items.map(it => itemRow(S, it)).join('')}</ul>
      ${S.adding ? `<div class="row nowrap ms-add"><input class="input grow" id="ms-an" placeholder="Zutat, z. B. Joghurtsoße" aria-label="Zutat"><input class="input" id="ms-ag" inputmode="decimal" placeholder="g" style="width:80px" aria-label="Gramm"><button class="btn small primary" data-act="addok">${icon('check')}</button></div>` : `<button class="btn small ms-addbtn" data-act="add">${icon('plus')}Zutat</button>`}
      <label class="switch ms-weigh"><span><b>Mit Waage gewogen</b><br><span class="tiny">Gewogene Gramm eintragen – zählt als genaue Menge${learnOn() ? ' und kalibriert deinen Bereich' : ''}.</span></span><input type="checkbox" data-weighed ${S.weighed ? 'checked' : ''}></label>
    </div>
    <div id="ms-unc">${uncertaintyHtml(S)}</div>
    ${S.packaging ? `<div class="card ms-card ms-pack"><p>${icon('barcode')}<span>Verpacktes Produkt erkannt${S.packaging.product ? `: <b>${esc(S.packaging.product)}</b>` : ''}${S.packaging.brand ? ` (${esc(S.packaging.brand)})` : ''}. Herstellerangaben sind genauer als jede Fotoschätzung.</span></p>${S.opts.onBarcode ? `<button class="btn small" data-act="barcode">${icon('barcode')}Barcode scannen</button>` : ''}</div>` : ''}
    ${honestHtml(S)}
    <div class="ms-foot">
      <div class="seg ms-meal" role="group" aria-label="Mahlzeit">${MEALS.map(m => `<button data-act="meal" data-m="${m.k}" aria-pressed="${m.k === S.meal}">${m.name}</button>`).join('')}</div>
      <div class="row ms-btns">${S.files.length < MAX_PHOTOS ? `<label class="btn ghost">${icon('camera')}Zweites Foto (anderer Winkel)<input type="file" accept="image/*" capture="environment" id="ms-f2" hidden></label>` : ''}
        <button class="btn primary" data-act="save" ${act.some(i => i.food && i.g > 0) ? '' : 'disabled'}>${icon('check')}Speichern</button></div>
    </div></div>`;
  wire(S, root);
}

/** Nur Zahlen aktualisieren (Fokus im Eingabefeld bleibt erhalten). */
function refresh(S) {
  const root = S.sh.el.querySelector('#ms'); if (!root) return;
  root.querySelector('#ms-top').innerHTML = topHtml(S);
  root.querySelector('#ms-unc').innerHTML = uncertaintyHtml(S);
  for (const it of S.items) {
    const el = root.querySelector(`[data-k="${it.uid}"]`); if (!el) continue;
    const v = MC.nutrientsFor(it).kcal; el.textContent = `${kc(v == null ? null : Math.round(v))} kcal`;
  }
  const save = root.querySelector('[data-act="save"]'); if (save) save.disabled = !S.items.some(i => !i.off && i.food && i.g > 0);
}

function wire(S, root) {
  const byUid = u => S.items.find(i => i.uid === u);
  root.oninput = e => {
    const g = e.target.closest('[data-g]');
    if (g) { const it = byUid(g.dataset.g), v = parseNum(g.value); if (it && v != null && v >= 0 && v <= 5000) { it.g = v; it.edited = true; refresh(S); } }
  };
  root.onchange = async e => {
    const s = e.target.closest('[data-state]');
    if (s) { const it = byUid(s.dataset.state); it.state = s.value; const n = match(it, S.src); if (n) S.notes.push(n); render(S); return; }
    // Annahmen (z. B. Bratöl) lassen sich nicht wiegen – sie bleiben Schätzungen
    if (e.target.matches('[data-weighed]')) { S.weighed = e.target.checked; for (const it of S.items) it.weighed = S.weighed && !it.assumed; render(S); return; }
    if (e.target.id === 'ms-f2' && e.target.files[0]) { S.files.push(e.target.files[0]); toast('Analyse läuft mit beiden Fotos neu – deine Änderungen werden ersetzt.'); await run(S); }
  };
  root.onkeydown = e => {
    if (e.key === 'Enter' && e.target.id === 'ms-ps') { e.preventDefault(); root.querySelector('[data-act="psearch"]').click(); }
    if (e.key === 'Enter' && (e.target.id === 'ms-an' || e.target.id === 'ms-ag')) { e.preventDefault(); root.querySelector('[data-act="addok"]').click(); }
  };
  root.onclick = async e => {
    const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
    const it = b.dataset.uid ? byUid(b.dataset.uid) : null;
    switch (b.dataset.act) {
      case 'answer': {
        const q = S.questions.find(x => x.id === b.dataset.q), o = q?.options[Number(b.dataset.o)]; if (!o) return;
        const before = new Set(S.items.map(i => i.uid));
        MC.applyAction(S.items, o.action);
        for (const x of S.items) if (!before.has(x.uid) || x.stateChanged) { x.stateChanged = false; x.g_typ0 ??= x.g; const n = match(x, S.src); if (n) S.notes.push(n); }
        S.questions = S.questions.filter(x => x !== q); S.answered.push({ q: q.text, a: o.label });
        render(S); break;
      }
      case 'remove': it.off = true; if (S.picker === it.uid) S.picker = null; render(S); break;
      case 'restore': it.off = false; render(S); break;
      case 'pick': S.picker = S.picker === it.uid ? null : it.uid; S.pickCands = null; S.pickQ = ''; render(S); root.querySelector('#ms-ps')?.focus(); break;
      case 'psearch': {
        const pit = byUid(S.picker); const q = root.querySelector('#ms-ps').value.trim(); if (!pit || !q) return;
        S.pickQ = q; S.pickCands = MC.rankMatches({ name: q, query_en: q, state: pit.state }, S.src, 10); render(S); break;
      }
      case 'choose': {
        const pit = byUid(S.picker), c = (S.pickCands || pit?.cands || [])[Number(b.dataset.i)]; if (!pit || !c) return;
        pit.food = c.food; pit.db = c.db; pit.fit = 'gut'; pit.userPick = true; pit.conv = null; // Nutzerwahl wird nicht automatisch umgestellt – Hinweis zeigt checkMeal
        S.picker = null; S.pickCands = null; render(S); break;
      }
      case 'aiest': {
        b.disabled = true; b.classList.add('loading');
        try {
          const r = await askClaudeJSON(`Notfallschätzung: Für „${it.name}“ (${MC.STATES[it.state]}) gibt es keinen passenden Datenbankeintrag. Schätze typische Nährwerte je 100 g essbarer Anteil. Antworte NUR mit JSON: {"kcal":number,"protein":number,"carbs":number,"fat":number,"satfat":number|null,"sugar":number|null,"fiber":number|null,"salt":number|null}. Unsicheres als null.`, { cache: false });
          const f = MC.aiFood(r, it.name);
          if (!f) throw { code: 'invalid_json' };
          it.food = f; it.db = 'ai'; it.fit = 'schwach'; it.conv = null; S.picker = null; render(S);
        } catch (err) { b.disabled = false; b.classList.remove('loading'); toast(aiErrorText(err), { type: 'err' }); }
        break;
      }
      case 'add': S.adding = true; render(S); root.querySelector('#ms-an')?.focus(); break;
      case 'addok': {
        const name = root.querySelector('#ms-an').value.trim(), g = parseNum(root.querySelector('#ms-ag').value);
        if (!name || !(g > 0 && g <= 5000)) { toast('Name und Gramm (1–5000) eingeben.', { type: 'err' }); return; }
        const x = MC.sanitizeItem({ name, query_en: name, g_typ: g, category: 'other', state: 'unknown', rec: 'hoch', portion: S.weighed ? 'hoch' : 'mittel' });
        x.user = true; x.weighed = S.weighed; match(x, S.src); S.items.push(x); S.adding = false;
        if (!x.food) { S.picker = x.uid; S.pickCands = null; }
        render(S); break;
      }
      case 'meal': S.meal = b.dataset.m; root.querySelectorAll('[data-act="meal"]').forEach(x => x.setAttribute('aria-pressed', x === b)); break;
      case 'barcode': S.sh.close(); S.opts.onBarcode?.(); break;
      case 'save': await save(S); break;
    }
  };
}

// ------------------------------------------------------------------ Speichern & Lernen
function entryFood(it) {
  const f = it.food, fac = it.conv?.factor || 1, per = f.per || 100;
  const st = MC.STATES[it.state];
  const name = it.state !== 'unknown' && !normalize(it.name).includes(normalize(st)) ? `${it.name} (${st})` : it.name;
  const db = f.db || it.db;
  const o = { id: f.id, name, per: 100, unit: 'g', gtin: f.gtin || null, brand: f.brand || null,
    source: `${db === 'ai' ? f.source : `${f.source || DB_LABEL[db] || 'Datenbank'} – ${f.name}`}${it.conv ? ` · ${it.conv.note}` : ''}` };
  for (const k of MC.KEYS) o[k] = isNum(f[k]) ? round(f[k] * 100 / per * fac, 3) : null;
  return snapshot(o);
}

async function save(S) {
  const act = S.items.filter(i => !i.off && i.food && i.g > 0);
  if (!act.length) return;
  const skipped = S.items.filter(i => !i.off && !i.food).length;
  const scan = uid('scan');
  for (const it of act) {
    const db = it.food.db || it.db;
    store.put('foodlog', { id: uid('fl'), date: S.ctx.date || localDate(), meal: S.meal, food: entryFood(it), servings: [], amount: round(it.g, 1), source: 'ai_photo', est: !(it.weighed && db !== 'ai'),
      scan: { id: scan, v: MC.MEALCALC_VERSION, title: S.title, db, assumed: !!it.assumed, weighed: !!it.weighed, rec: it.rec, portion: it.portion } });
  }
  const mealName = MEALS.find(m => m.k === S.meal)?.name || '';
  S.sh.close();
  toast(`${act.length} Zutaten als ${mealName} gespeichert.${skipped ? ` ${skipped} ohne Datenbankeintrag nicht gespeichert.` : ''}`, { type: 'ok' });
  // Lernen: einmalig fragen
  let p = prefs().mealLearn;
  if (p === undefined) {
    p = await confirmDialog('Soll STRIVON aus deinen Bestätigungen lernen? Gemerkt werden nur auf diesem Konto: typische Portionen, Marken, Tellergröße, wiederkehrende Mahlzeiten und – wenn du „mit Waage gewogen“ nutzt – wie gut die Schätzungen waren. Das dient der KI als Hinweis, das Foto hat immer Vorrang. Jederzeit in den Ernährungszielen abschaltbar.', { ok: 'Ja, lernen', title: 'Aus Korrekturen lernen?' });
    setPrefs({ mealLearn: !!p });
  }
  if (p) {
    const mem = MC.learn(memory(), S.items, { title: S.title });
    if (S.plate_cm && !mem.plate_cm) mem.plate_cm = Math.round(S.plate_cm);
    store.setMeta('mealMemory', mem);
  }
}

/** Gelerntes löschen (Ziele-Sheet). */
export function forgetMealMemory() { store.setMeta('mealMemory', null); }
export function mealMemoryStats() { const m = memory(); return { portions: Object.keys(m.portions || {}).length, meals: (m.meals || []).length, weighings: MC.calibration(m).n }; }
// für Tests im Browser
export const _internals = { entryFood };
