// Ernährung (Kap. 24–28): Journal, Suche, Barcode, Etikett-/Foto-/Text-Erfassung, Rezepte, Einkaufsliste.
// Grundsatz: unbekannt ≠ 0, KI-Werte sind Schätzungen und werden vor dem Speichern bestätigt.
import { icon, esc, openSheet, toast, confirmDialog, ring, shrinkImage } from '../ui.js';
import { store } from '../store.js';
import { app, prefs, setPrefs, loadFoods, mod } from '../app.js';
import { localDate, addDays, uid, parseNum, round, parseLocalDate } from '../core/util.js';
import { fmtNum } from '../core/units.js';
import { NUTRIENTS, MEALS, foodStreak, snapshot, scale, totals, recipeNutrition, recipeAsFood, shoppingList, validGTIN, plausibility, KJ_PER_KCAL, searchFoods, normalize } from '../core/nutrition.js';
import { cap, askClaudeJSON, saveFile, loadVendor, standalone } from '../platform.js';
import { pageHead, delegate, aiAvailable, aiMissingNote, aiErrorText, aiImages } from './common.js';
import { go } from '../main.js';
import { dayStrip, nutritionCards } from './nutri-overview.js';

const N = Object.fromEntries(NUTRIENTS.map(n => [n.k, n]));
const SRC = { manual: 'Manuell', catalog: 'Basiskatalog', own: 'Eigenes Lebensmittel', recipe: 'Rezept', barcode: 'Barcode', label: 'Etikett (KI gelesen, bestätigt)', ai_photo: 'KI-Foto (Schätzung)', ai_text: 'KI-Text (Schätzung)', web: 'Websuche (unbestätigt)', copy: 'Kopie' };
const fmtV = (v, k) => v == null ? '–' : `${fmtNum(v, k === 'kcal' ? 0 : 1)}${k === 'kcal' ? '' : ' g'}`;
const entriesFor = d => store.all('foodlog').filter(e => e.date === d);
/** Reiner Namensabgleich mit den eigenen Allergie-Stichwörtern – Hinweis, keine Garantie. */
function allergyHit(name) {
  const terms = String(store.meta('nutritionPrefs', {}).allergies || '').split(/[,;]/).map(x => x.trim().toLowerCase()).filter(x => x.length > 2);
  const n = String(name || '').toLowerCase();
  return terms.find(t => n.includes(t)) || null;
}
const ownFoods = () => store.all('foods');
const recipes = () => store.all('recipes').sort((a, b) => a.name.localeCompare(b.name, 'de'));

function allFoods() {
  return [...ownFoods().map(f => ({ ...f, _src: 'own' })), ...recipes().map(r => ({ ...recipeAsFood(r), _src: 'recipe', _rid: r.id })), ...app.foods.map(f => ({ ...f, _src: 'catalog' }))];
}
function recentFoods() {
  const seen = new Map();
  for (const e of store.all('foodlog').sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))) {
    if (!seen.has(e.food.id)) seen.set(e.food.id, e);
    if (seen.size >= 12) break;
  }
  return [...seen.values()];
}

// ------------------------------------------------------------------ Mengen-/Eintragsdialog
function nutrientTable(vals, { partialNote = true } = {}) {
  const unknown = NUTRIENTS.filter(n => vals[n.k] == null).map(n => n.name);
  return `<div class="grid4" style="margin-top:6px">${['kcal', 'protein', 'carbs', 'fat'].map(k => `<div class="tile metric"><b>${vals[k] == null ? '?' : fmtNum(vals[k], k === 'kcal' ? 0 : 1)}</b><span>${k === 'kcal' ? 'kcal' : N[k].name + ' g'}</span></div>`).join('')}</div>
    <p class="tiny" style="margin-top:4px">${['fiber', 'sugar', 'salt'].map(k => `${N[k].name}: ${fmtV(vals[k], k)}`).join(' · ')}</p>
    ${partialNote && unknown.length ? `<p class="tiny">Unbekannt: ${unknown.join(', ')} – wird nicht als 0 gezählt.</p>` : ''}`;
}

export function amountSheet(food, { meal = 'snack', date = localDate(), entry = null, source = null, onSaved = null } = {}) {
  const snap = entry ? entry.food : snapshot(food);
  const servings = (entry ? entry.servings : food.servings) || [];
  const unit = snap.unit || 'g';
  let amount = entry ? entry.amount : (servings[0]?.g || snap.per || 100);
  const sh = openSheet(`<div class="stack">
    <div><b>${esc(snap.name)}</b>${snap.brand ? ` <span class="muted small">${esc(snap.brand)}</span>` : ''}<br><span class="tiny">Quelle: ${esc(snap.source || SRC[source] || '–')}${entry?.est ? ' · Schätzung' : ''}</span></div>
    ${servings.length ? `<div class="chips">${servings.map(s => `<button class="chip" data-g="${s.g}">${esc(s.label)} (${fmtNum(s.g, 0)} ${unit})</button>`).join('')}</div>` : ''}
    <div class="row nowrap"><label class="field grow"><span>Menge (${unit})</span><input class="input" id="am-a" inputmode="decimal" value="${fmtNum(amount, 1)}"></label>
      <label class="field" style="width:160px"><span>Mahlzeit</span><select class="input" id="am-m">${MEALS.map(m => `<option value="${m.k}" ${m.k === (entry?.meal || meal) ? 'selected' : ''}>${m.name}</option>`).join('')}</select></label></div>
    <div id="am-n"></div>
    <div class="row" style="justify-content:space-between">${entry ? `<div class="row"><button class="btn ghost" data-del style="color:var(--err)">${icon('trash')}Löschen</button><button class="btn ghost" data-dup>${icon('copy')}Duplizieren</button></div>` : '<span></span>'}
      <button class="btn primary" data-ok>${icon('check')}${entry ? 'Speichern' : 'Eintragen'}</button></div></div>`, { title: entry ? 'Eintrag bearbeiten' : 'Menge' });
  const upd = () => {
    const a = parseNum(sh.el.querySelector('#am-a').value);
    amount = a;
    sh.el.querySelector('#am-n').innerHTML = a != null && a > 0 ? nutrientTable(scale(snap, a)) : '<p class="note warn">Bitte eine Menge größer 0 eingeben.</p>';
  };
  upd();
  sh.el.querySelector('#am-a').oninput = upd;
  sh.el.addEventListener('click', e => {
    const g = e.target.closest('[data-g]'); if (g) { sh.el.querySelector('#am-a').value = fmtNum(Number(g.dataset.g), 1); upd(); }
  });
  sh.el.querySelector('[data-ok]').onclick = () => {
    if (!(amount > 0) || amount > 5000) { toast('Menge zwischen 0 und 5000 eingeben.', { type: 'err' }); return; }
    const m = sh.el.querySelector('#am-m').value;
    const doc = entry ? { ...entry, amount: round(amount, 1), meal: m } : { id: uid('fl'), date, meal: m, food: snap, servings, amount: round(amount, 1), source: source || food._src || 'catalog', est: !!food._est };
    store.put('foodlog', doc); sh.close();
    toast(entry ? 'Gespeichert.' : `${snap.name} eingetragen.`, { type: 'ok' });
    onSaved?.(doc);
  };
  sh.el.querySelector('[data-del]')?.addEventListener('click', () => {
    const prev = store.del('foodlog', entry.id); sh.close();
    toast('Eintrag gelöscht.', { action: { label: 'Rückgängig', run: () => store.put('foodlog', prev, { keepTime: true }) } });
  });
  sh.el.querySelector('[data-dup]')?.addEventListener('click', () => { store.put('foodlog', { ...entry, id: uid('fl'), source: 'copy' }); sh.close(); toast('Dupliziert.', { type: 'ok' }); });
}

// ------------------------------------------------------------------ Eigenes Lebensmittel anlegen (manuell / Etikett)
export function foodForm(prefill = {}, { onSaved = null, title = 'Lebensmittel anlegen' } = {}) {
  const f = { name: '', brand: '', gtin: '', per: 100, unit: 'g', ...prefill };
  let energyUnit = 'kcal';
  const sh = openSheet(`<form class="stack" id="ff">
    ${prefill._note ? `<p class="note">${esc(prefill._note)}</p>` : ''}
    <label class="field"><span>Name *</span><input class="input" name="name" required maxlength="120" value="${esc(f.name)}"></label>
    <div class="grid2"><label class="field"><span>Marke</span><input class="input" name="brand" maxlength="80" value="${esc(f.brand || '')}"></label>
      <label class="field"><span>Barcode (GTIN/EAN)</span><input class="input" name="gtin" inputmode="numeric" maxlength="14" value="${esc(f.gtin || '')}"></label></div>
    <div class="row"><span class="small muted">Angaben pro 100</span><div class="seg"><button type="button" data-u="g" aria-pressed="${f.unit !== 'ml'}">g</button><button type="button" data-u="ml" aria-pressed="${f.unit === 'ml'}">ml</button></div>
      <div class="seg" aria-label="Energieeinheit"><button type="button" data-e="kcal" aria-pressed="true">kcal</button><button type="button" data-e="kj" aria-pressed="false">kJ</button></div></div>
    <div class="grid3">${NUTRIENTS.map(n => `<label class="field"><span>${n.name}${n.k === 'kcal' ? ' <span data-eu>(kcal)</span>' : ' (g)'}</span><input class="input" name="${n.k}" inputmode="decimal" placeholder="unbekannt" value="${f[n.k] != null ? fmtNum(f[n.k], 2) : ''}"></label>`).join('')}</div>
    <label class="field"><span>Portion (optional)</span><div class="row nowrap"><input class="input" name="sl" placeholder="z. B. 1 Riegel" value="${esc(f.servings?.[0]?.label || '')}"><input class="input" name="sg" inputmode="decimal" placeholder="g" style="width:90px" value="${f.servings?.[0]?.g ?? ''}"></div></label>
    <div id="ff-warn" aria-live="polite"></div>
    <p class="tiny">Leere Felder bleiben „unbekannt“ und werden nicht als 0 gezählt.</p>
    <button class="btn primary">${icon('check')}Speichern</button></form>`, { title });
  const form = sh.el.querySelector('#ff');
  const read = () => {
    const fd = new FormData(form);
    const out = { id: prefill.id || uid('food'), name: String(fd.get('name')).trim(), brand: String(fd.get('brand')).trim() || null, gtin: String(fd.get('gtin')).replace(/\D/g, '') || null, per: 100, unit: f.unit, source: prefill.source || 'Eigene Angabe' };
    for (const n of NUTRIENTS) { const v = parseNum(fd.get(n.k)); out[n.k] = v == null ? null : v; }
    if (energyUnit === 'kj' && out.kcal != null) out.kcal = round(out.kcal / KJ_PER_KCAL, 1);
    const sg = parseNum(fd.get('sg')); const sl = String(fd.get('sl')).trim();
    out.servings = sg > 0 ? [{ label: sl || 'Portion', g: sg }] : [];
    return out;
  };
  const check = () => {
    const x = read(); const w = plausibility(x);
    if (x.gtin && !validGTIN(x.gtin)) w.push('Barcode-Prüfziffer ungültig – bitte Nummer prüfen.');
    sh.el.querySelector('#ff-warn').innerHTML = w.map(m => `<p class="note warn">${esc(m)}</p>`).join('');
    return w;
  };
  form.addEventListener('input', check);
  form.addEventListener('click', e => {
    const u = e.target.closest('[data-u]'); if (u) { f.unit = u.dataset.u; form.querySelectorAll('[data-u]').forEach(b => b.setAttribute('aria-pressed', b === u)); }
    const en = e.target.closest('[data-e]'); if (en) { energyUnit = en.dataset.e; form.querySelectorAll('[data-e]').forEach(b => b.setAttribute('aria-pressed', b === en)); form.querySelector('[data-eu]').textContent = `(${energyUnit === 'kj' ? 'kJ' : 'kcal'})`; check(); }
  });
  check();
  form.onsubmit = async e => {
    e.preventDefault();
    const x = read();
    if (!x.name) { toast('Name fehlt.', { type: 'err' }); return; }
    if (x.gtin && !validGTIN(x.gtin)) { toast('Barcode ungültig – korrigieren oder leeren.', { type: 'err' }); return; }
    const w = check();
    if (w.length && !await confirmDialog(`Hinweise: ${w.join(' ')} Trotzdem speichern?`, { ok: 'Speichern' })) return;
    const saved = store.put('foods', x);
    toast('Lebensmittel gespeichert.', { type: 'ok' });
    onSaved ? onSaved({ ...saved, _src: 'own' }) : null;
  };
  return sh;
}

// ------------------------------------------------------------------ Barcode
const loadZXing = () => loadVendor('zxing');
async function decodeBarcode(file) {
  const bmp = await createImageBitmap(file);
  if ('BarcodeDetector' in window) {
    try {
      const det = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
      const r = await det.detect(bmp); if (r[0]?.rawValue) return r[0].rawValue;
    } catch { /* Fallback */ }
  }
  const Z = await loadZXing();
  const tryScale = async maxW => {
    const sc = Math.min(1, maxW / bmp.width);
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const hints = new Map(); hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E]); hints.set(Z.DecodeHintType.TRY_HARDER, true);
    const reader = new Z.MultiFormatReader(); reader.setHints(hints);
    return reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(c)))).getText();
  };
  for (const w of [1200, 800, 1800]) { try { return await tryScale(w); } catch { /* nächste Größe */ } }
  return null;
}

function barcodeSheet(ctx) {
  const sh = openSheet(`<div class="stack">
    <p class="small muted">Foto des Barcodes aufnehmen oder auswählen. Live-Kamera ist in dieser Umgebung nicht verfügbar; die Bilderkennung läuft lokal auf deinem Gerät.</p>
    <label class="btn primary block">${icon('camera')}Barcode fotografieren<input type="file" accept="image/*" capture="environment" id="bc-f" hidden></label>
    <div class="row nowrap"><input class="input" id="bc-n" inputmode="numeric" placeholder="oder Nummer eintippen" maxlength="14" aria-label="Barcode-Nummer"><button class="btn" data-go>Suchen</button></div>
    <div id="bc-out" aria-live="polite"></div></div>`, { title: 'Barcode' });
  const out = sh.el.querySelector('#bc-out');
  const lookup = async code => {
    code = String(code).replace(/\D/g, '');
    if (!validGTIN(code)) { out.innerHTML = `<p class="note warn">„${esc(code)}“ ist keine gültige GTIN/EAN (Prüfziffer). Bitte erneut scannen oder Nummer prüfen.</p>`; return; }
    const own = ownFoods().find(f => f.gtin === code) || app.foods.find(f => f.gtin === code);
    if (own) { sh.close(); amountSheet({ ...own, _src: 'own' }, { ...ctx, source: 'barcode' }); return; }
    const canImg = await aiImages();
    out.innerHTML = `<div class="card raised stack"><p><b>${esc(code)}</b> ist noch nicht in deinen Lebensmitteln.</p>
      <p class="small muted">STRIVON hat keine eigene Produktdatenbank und erfindet keine Nährwerte. Wähle, wie du das Produkt anlegst:</p>
      ${canImg ? `<label class="btn block">${icon('camera')}Nährwerttabelle fotografieren (KI liest ab)<input type="file" accept="image/*" capture="environment" id="bc-lab" hidden></label>` : ''}
      <button class="btn block" data-man>${icon('edit')}Manuell eintragen</button>
      ${aiAvailable() ? `<button class="btn ghost block" data-web>${icon('search')}Im Web nachschlagen (unbestätigt)</button>` : ''}</div>`;
    out.querySelector('[data-man]').onclick = () => { sh.close(); foodForm({ gtin: code }, { onSaved: f => amountSheet(f, { ...ctx, source: 'barcode' }) }); };
    out.querySelector('#bc-lab')?.addEventListener('change', e => { const file = e.target.files[0]; if (file) { sh.close(); labelOCR(file, code, ctx); } });
    out.querySelector('[data-web]')?.addEventListener('click', () => webLookup(code, out, ctx, sh));
  };
  sh.el.querySelector('#bc-f').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    out.innerHTML = '<p class="muted small">Erkenne Barcode …</p>';
    try { const code = await decodeBarcode(file); if (code) { sh.el.querySelector('#bc-n').value = code; lookup(code); } else out.innerHTML = '<p class="note warn">Kein Barcode erkannt. Näher heran, scharf und gut beleuchtet fotografieren – oder Nummer eintippen.</p>'; }
    catch { out.innerHTML = '<p class="note warn">Bild konnte nicht gelesen werden. Nummer bitte eintippen.</p>'; }
  };
  sh.el.querySelector('[data-go]').onclick = () => lookup(sh.el.querySelector('#bc-n').value);
}

async function webLookup(code, out, ctx, sh) {
  out.insertAdjacentHTML('beforeend', '<p class="muted small" id="wl-s">Suche im Web … (kann 30–60 s dauern)</p>');
  try {
    const r = await askClaudeJSON(`Finde die Nährwerte pro 100 g (oder 100 ml) für das Produkt mit GTIN/EAN ${code}. Nutze Websuche. Antworte NUR mit JSON: {"found":bool,"name":string,"brand":string|null,"unit":"g"|"ml","kcal":number|null,"protein":number|null,"carbs":number|null,"fat":number|null,"fiber":number|null,"sugar":number|null,"salt":number|null,"sources":[{"url":string,"title":string}]}. Unbekannte Werte als null, NIE raten. Wenn nicht eindeutig gefunden: found=false.`, { webSearch: true, cache: false });
    sh.el.querySelector('#wl-s')?.remove();
    if (!r?.found) { out.insertAdjacentHTML('beforeend', '<p class="note">Nichts Eindeutiges gefunden. Bitte Etikett fotografieren oder manuell eintragen.</p>'); return; }
    const srcs = (r.sources || []).filter(s => /^https:\/\//.test(s.url)).slice(0, 3);
    sh.close();
    foodForm({ name: r.name || '', brand: r.brand, gtin: code, unit: r.unit === 'ml' ? 'ml' : 'g', ...Object.fromEntries(NUTRIENTS.map(n => [n.k, typeof r[n.k] === 'number' ? r[n.k] : null])), source: 'Websuche (unbestätigt)', _note: `Aus Websuche, unbestätigt – bitte mit der Verpackung abgleichen. Quellen: ${srcs.map(s => s.title || s.url).join('; ') || 'keine angegeben'}` }, { title: 'Websuche prüfen', onSaved: f => amountSheet(f, { ...ctx, source: 'web' }) });
  } catch (e) { sh.el.querySelector('#wl-s')?.remove(); out.insertAdjacentHTML('beforeend', `<p class="note warn">${esc(aiErrorText(e))}</p>`); }
}

async function labelOCR(file, gtin, ctx) {
  const sh = openSheet('<p class="muted">Lese Nährwerttabelle … (meist 10–40 s)</p>', { title: 'Etikett' });
  try {
    const img = (await shrinkImage(file, 1600, 0.9)).blob;
    const r = await askClaudeJSON('Lies die Nährwerttabelle auf dem Foto ab (Spalte pro 100 g bzw. 100 ml, NICHT pro Portion). Antworte NUR mit JSON: {"readable":bool,"name":string|null,"brand":string|null,"unit":"g"|"ml","kcal":number|null,"kj":number|null,"protein":number|null,"carbs":number|null,"fat":number|null,"fiber":number|null,"sugar":number|null,"salt":number|null,"serving_g":number|null,"notes":string}. Nicht lesbare Werte = null, nichts schätzen.', { images: [img], cache: false });
    sh.close();
    if (!r?.readable) { toast('Tabelle nicht lesbar – bitte manuell eintragen.', { type: 'err' }); foodForm({ gtin }, { onSaved: f => amountSheet(f, { ...ctx, source: 'label' }) }); return; }
    const kcal = typeof r.kcal === 'number' ? r.kcal : typeof r.kj === 'number' ? round(r.kj / KJ_PER_KCAL, 1) : null;
    foodForm({ name: r.name || '', brand: r.brand, gtin, unit: r.unit === 'ml' ? 'ml' : 'g', kcal, ...Object.fromEntries(['protein', 'carbs', 'fat', 'fiber', 'sugar', 'salt'].map(k => [k, typeof r[k] === 'number' ? r[k] : null])), servings: r.serving_g > 0 ? [{ label: 'Portion', g: r.serving_g }] : [], source: 'Etikett (KI gelesen, bestätigt)', _note: `Von der KI abgelesen – bitte jede Zahl mit dem Etikett vergleichen.${r.notes ? ' Hinweis: ' + r.notes : ''}` }, { title: 'Etikett prüfen', onSaved: f => amountSheet(f, { ...ctx, source: 'label' }) });
  } catch (e) { sh.close(); toast(aiErrorText(e), { type: 'err' }); }
}

// ------------------------------------------------------------------ KI: Foto / Text
function reviewItems(items, { ctx, source, title, preview = null, notes = '' }) {
  // items: [{name, grams, kcal, protein, carbs, fat, confidence, match?}]
  const sh = openSheet(`<div class="stack"><p class="note">${source === 'ai_photo' ? 'Schätzung aus dem Foto. Portionsgrößen sind auf Bildern schwer zu erkennen – bitte Mengen prüfen.' : 'Erkannt aus deiner Beschreibung. Werte aus dem Basiskatalog, wo möglich; sonst KI-Schätzung.'}</p>
    ${preview ? `<img src="${preview}" alt="Dein Foto" style="width:100%;max-height:240px;object-fit:cover;border-radius:16px">` : ''}${notes ? `<p class="small muted">${esc(notes)}</p>` : ''}
    <div id="ri"></div><div id="ri-sum"></div>
    <div class="row" style="justify-content:flex-end"><button class="btn ghost" data-close>Verwerfen</button><button class="btn primary" data-ok>${icon('check')}Alle eintragen</button></div></div>`, { title });
  const drawItems = () => {
    sh.el.querySelector('#ri').innerHTML = items.map((it, i) => `<div class="card tight" data-i="${i}" style="margin-bottom:8px"><div class="row between nowrap"><div class="grow"><label class="switch" style="min-height:0"><span><b>${esc(it.name)}</b><br><span class="tiny">${it.match ? `Basiskatalog: ${esc(it.match.name)}` : `KI-Schätzung${it.confidence ? ` · Sicherheit ${esc(it.confidence)}` : ''}`}</span></span><input type="checkbox" data-on ${it.off ? '' : 'checked'}></label></div></div>
      <div class="row nowrap" style="margin-top:6px"><input class="input" data-g inputmode="decimal" value="${fmtNum(it.grams || 0, 0)}" aria-label="Menge in Gramm" style="width:100px"><span class="small muted">g · ${fmtV(itemVals(it).kcal, 'kcal')} kcal · P ${fmtV(itemVals(it).protein, 'protein')}</span></div></div>`).join('');
    const tot = totals(items.filter(x => !x.off).map(x => ({ food: itemSnap(x), amount: x.grams || 0 })));
    sh.el.querySelector('#ri-sum').innerHTML = `<p class="small"><b>Summe:</b> ${fmtV(tot.kcal.value, 'kcal')} kcal · P ${fmtV(tot.protein.value, 'protein')} · KH ${fmtV(tot.carbs.value, 'carbs')} · F ${fmtV(tot.fat.value, 'fat')}</p>`;
  };
  sh.el.addEventListener('change', e => {
    const card = e.target.closest('[data-i]'); if (!card) return; const it = items[card.dataset.i];
    if (e.target.matches('[data-on]')) it.off = !e.target.checked;
    if (e.target.matches('[data-g]')) { const g = parseNum(e.target.value); if (g >= 0 && g < 5000) it.grams = g; }
    drawItems();
  });
  drawItems();
  sh.el.querySelector('[data-ok]').onclick = () => {
    const chosen = items.filter(x => !x.off && x.grams > 0);
    for (const it of chosen) store.put('foodlog', { id: uid('fl'), date: ctx.date, meal: ctx.meal, food: itemSnap(it), servings: [], amount: round(it.grams, 1), source: it.match ? 'catalog' : source, est: !it.match });
    sh.close(); toast(`${chosen.length} Einträge gespeichert.`, { type: 'ok' });
  };
}
function itemSnap(it) {
  if (it.match) return snapshot(it.match);
  const per = it.grams > 0 ? 100 / it.grams : 0;
  const f = { id: uid('aif'), name: it.name, per: 100, unit: 'g', source: SRC.ai_photo };
  for (const k of ['kcal', 'protein', 'carbs', 'fat']) f[k] = typeof it[k] === 'number' && per ? round(it[k] * per, 2) : null;
  return snapshot(f);
}
function itemVals(it) { return scale(itemSnap(it), it.grams || 0); }

export function mealNow() { const h = new Date().getHours(); return h < 10 ? 'breakfast' : h < 14 ? 'lunch' : h < 20 ? 'dinner' : 'snack'; }
/** Fotomodus: Bild → KI-Schätzung → Prüfen → Speichern. Nichts wird ohne Bestätigung eingetragen. */
export async function photoAI(file, ctx = { date: localDate(), meal: mealNow() }) {
  if (!aiAvailable()) { toast(standalone() ? 'Die Foto-Analyse ist auf der Webseite noch nicht verfügbar.' : 'Die Foto-Analyse nutzt Claude und ist nur verfügbar, wenn STRIVON angemeldet in Claude geöffnet ist.', { type: 'err' }); return; }
  let preview = null;
  try { preview = URL.createObjectURL(file); } catch { /* */ }
  const sh = openSheet(`${preview ? `<img src="${preview}" alt="" style="width:100%;max-height:220px;object-fit:cover;border-radius:16px;margin-bottom:12px">` : ''}<p class="muted" aria-live="polite"><span class="btn loading" style="background:none;width:24px;min-height:24px;padding:0;vertical-align:middle"></span> Foto wird analysiert … (meist 10–40 s)</p>`, { title: 'Mahlzeit erkennen' });
  try {
    const img = (await shrinkImage(file, 1280, 0.85)).blob;
    const r = await askClaudeJSON('Schätze die Bestandteile dieser Mahlzeit. Antworte NUR mit JSON: {"items":[{"name":string (deutsch),"grams":number,"kcal":number,"protein":number,"carbs":number,"fat":number,"confidence":"niedrig"|"mittel"|"hoch"}],"notes":string}. Werte gelten für die geschätzte Menge. Wenn keine Mahlzeit erkennbar: {"items":[],"notes":"…"}.', { images: [img], cache: false });
    sh.close();
    const items = (r?.items || []).filter(x => x && x.name).slice(0, 12).map(x => ({ name: String(x.name).slice(0, 80), grams: Number(x.grams) || 100, kcal: num(x.kcal), protein: num(x.protein), carbs: num(x.carbs), fat: num(x.fat), confidence: x.confidence }));
    if (!items.length) { toast(r?.notes ? `Keine Mahlzeit erkannt: ${String(r.notes).slice(0, 120)}` : 'Keine Mahlzeit erkannt.', { type: 'err' }); return; }
    reviewItems(items, { ctx, source: 'ai_photo', title: 'Erkannt – bitte prüfen', preview, notes: typeof r?.notes === 'string' ? r.notes.slice(0, 240) : '' });
  } catch (e) { sh.close(); toast(aiErrorText(e), { type: 'err' }); }
}
const num = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

async function textAI(text, ctx) {
  const sh = openSheet('<p class="muted">Werte aus …</p>', { title: 'Beschreibung' });
  try {
    const r = await askClaudeJSON(`Zerlege diese Essensbeschreibung in Lebensmittel mit Menge in Gramm (ml≈g). Antworte NUR mit JSON: {"items":[{"query":string (einfacher deutscher Lebensmittelname, z. B. "Haferflocken"),"grams":number,"kcal":number,"protein":number,"carbs":number,"fat":number,"confidence":"niedrig"|"mittel"|"hoch"}]}. Nährwerte für die angegebene Menge schätzen. Beschreibung: """${text.slice(0, 1500)}"""`, { cache: false });
    sh.close();
    await loadFoods();
    const items = (r?.items || []).filter(x => x?.query).slice(0, 15).map(x => {
      const m = searchFoods(String(x.query), app.foods, 1)[0];
      const good = m && normalize(m.name).split(' ')[0] === normalize(String(x.query)).split(' ')[0];
      return { name: String(x.query).slice(0, 80), grams: Number(x.grams) || 100, kcal: num(x.kcal), protein: num(x.protein), carbs: num(x.carbs), fat: num(x.fat), confidence: x.confidence, match: good ? m : null };
    });
    if (!items.length) { toast('Nichts erkannt.', { type: 'err' }); return; }
    reviewItems(items, { ctx, source: 'ai_text', title: 'Erkannt – bitte prüfen' });
  } catch (e) { sh.close(); toast(aiErrorText(e), { type: 'err' }); }
}

// ------------------------------------------------------------------ Hinzufügen-Sheet
export async function addSheet(ctx) {
  await loadFoods();
  const canImg = await aiImages();
  const favs = new Set(prefs().foodFavorites || []);
  const sh = openSheet(`<div class="stack">
    <input class="input" type="search" id="as-q" placeholder="Lebensmittel suchen" aria-label="Lebensmittel suchen" autocomplete="off">
    <div class="row" style="gap:6px">
      <button class="btn small" data-a="barcode">${icon('barcode')}Barcode</button>
      ${canImg ? `<label class="btn small">${icon('camera')}Foto (KI)<input type="file" accept="image/*" capture="environment" id="as-photo" hidden></label>` : ''}
      ${aiAvailable() ? `<button class="btn small" data-a="text">${icon('mic')}Beschreiben (KI)</button>` : ''}
      <button class="btn small" data-a="manual">${icon('edit')}Neu anlegen</button>
      <button class="btn small ghost" data-a="quick">kcal schnell</button></div>
    ${!aiAvailable() ? (standalone() ? '<p class="tiny">KI-Erfassung (Foto, Text, Etikett) ist auf der Webseite noch nicht verfügbar.</p>' : '<p class="tiny">KI-Erfassung (Foto, Text, Etikett) ist verfügbar, wenn STRIVON angemeldet in Claude geöffnet ist.</p>') : ''}
    <div id="as-list"></div>
    <p class="tiny">Basiskatalog: ${esc(app.foodSource?.label || 'generische Durchschnittswerte')}${app.foodSource?.note ? ' – ' + esc(app.foodSource.note) : ''}</p></div>`, { title: `Hinzufügen · ${MEALS.find(m => m.k === ctx.meal)?.name || ''}` });
  const list = sh.el.querySelector('#as-list');
  const rowF = (f, extra = '') => `<button class="li" data-fid="${esc(f.id)}" data-src="${esc(f._src || 'catalog')}"><span class="grow"><span class="ttl">${esc(f.name)}</span>${favs.has(f.id) ? ' ★' : ''}<br><span class="sub">${f.kcal != null ? `${fmtNum(f.kcal, 0)} kcal` : 'kcal ?'} / ${f.per || 100} ${f.unit || 'g'}${f.brand ? ' · ' + esc(f.brand) : ''} · ${esc(f._src === 'own' ? 'Eigenes' : f._src === 'recipe' ? 'Rezept' : 'Basiskatalog')}${extra}</span></span>${icon('plus')}</button>`;
  const pool = allFoods();
  const draw = () => {
    const q = sh.el.querySelector('#as-q').value.trim();
    if (!q) {
      const rec = recentFoods();
      const fav = pool.filter(f => favs.has(f.id));
      list.innerHTML = `${fav.length ? `<p class="label">Favoriten</p><div class="list">${fav.map(f => rowF(f)).join('')}</div>` : ''}
        ${rec.length ? `<p class="label" style="margin-top:8px">Zuletzt</p><div class="list">${rec.map(e => `<button class="li" data-recent="${esc(e.id)}"><span class="grow"><span class="ttl">${esc(e.food.name)}</span><br><span class="sub">zuletzt ${fmtNum(e.amount, 0)} ${e.food.unit || 'g'}</span></span>${icon('plus')}</button>`).join('')}</div>` : '<p class="muted small">Suche oben, z. B. „Haferflocken“, „Banane“, „Skyr“.</p>'}`;
      return;
    }
    const res = searchFoods(q, pool, 40);
    list.innerHTML = res.length ? `<div class="list">${res.map(f => rowF(f)).join('')}</div>` : `<p class="muted small">Kein Treffer für „${esc(q)}“. Lege das Lebensmittel neu an${aiAvailable() ? ' oder beschreibe es der KI' : ''}.</p>`;
  };
  draw();
  sh.el.querySelector('#as-q').oninput = draw;
  sh.el.addEventListener('click', async e => {
    const f = e.target.closest('[data-fid]');
    if (f) { const food = pool.find(x => x.id === f.dataset.fid); sh.close(); amountSheet(food, { ...ctx, source: food._src }); return; }
    const r = e.target.closest('[data-recent]');
    if (r) { const en = store.get('foodlog', r.dataset.recent); sh.close(); amountSheet({ ...en.food, servings: en.servings, _src: en.source }, { ...ctx, source: en.source }); return; }
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'barcode') { sh.close(); barcodeSheet(ctx); }
    if (a === 'manual') { sh.close(); foodForm({ name: sh.el.querySelector('#as-q').value.trim() }, { onSaved: food => amountSheet(food, { ...ctx, source: 'own' }) }); }
    if (a === 'text') {
      sh.close();
      const t = openSheet(`<form class="stack"><label class="field"><span>Was hast du gegessen?</span><textarea class="input" id="tx" rows="3" placeholder="z. B. 2 Scheiben Vollkornbrot mit Frischkäse und ein Apfel"></textarea></label>
        ${cap.dictation && prefs().voice ? `<button type="button" class="btn small" data-mic>${icon('mic')}Diktieren</button>` : ''}<button class="btn primary">Auswerten</button></form>`, { title: 'Beschreiben' });
      t.el.querySelector('[data-mic]')?.addEventListener('click', async ev => {
        try { const d = cap.dictation; const ta = t.el.querySelector('#tx'); d.onPartial(({ text }) => { ta.value = text; }); d.onFinal(({ text }) => { ta.value = text; d.stop(); }); await d.start(); ev.target.closest('button').classList.add('primary'); }
        catch { toast('Diktat nicht verfügbar.', { type: 'err' }); }
      });
      t.el.querySelector('form').onsubmit = ev => { ev.preventDefault(); const v = t.el.querySelector('#tx').value.trim(); if (!v) return; t.close(); textAI(v, ctx); };
    }
    if (a === 'quick') {
      sh.close();
      const t = openSheet(`<form class="stack"><label class="field"><span>Bezeichnung</span><input class="input" id="qk-n" value="Schnelleintrag"></label><label class="field"><span>kcal</span><input class="input" id="qk-k" inputmode="decimal" required></label><label class="field"><span>Protein g (optional)</span><input class="input" id="qk-p" inputmode="decimal"></label><button class="btn primary">Eintragen</button></form>`, { title: 'Schnell eintragen' });
      t.el.querySelector('form').onsubmit = ev => {
        ev.preventDefault(); const k = parseNum(t.el.querySelector('#qk-k').value); if (!(k >= 0 && k < 10000)) { toast('kcal prüfen.', { type: 'err' }); return; }
        const p = parseNum(t.el.querySelector('#qk-p').value);
        store.put('foodlog', { id: uid('fl'), date: ctx.date, meal: ctx.meal, food: snapshot({ id: uid('q'), name: t.el.querySelector('#qk-n').value.trim() || 'Schnelleintrag', per: 1, unit: 'Portion', kcal: k, protein: p }), servings: [], amount: 1, source: 'manual' });
        t.close(); toast('Eingetragen.', { type: 'ok' });
      };
    }
  });
  sh.el.querySelector('#as-photo')?.addEventListener('change', e => { const file = e.target.files[0]; if (file) { sh.close(); photoAI(file, ctx); } });
  setTimeout(() => sh.el.querySelector('#as-q')?.focus(), 60);
}

// ------------------------------------------------------------------ Tagesansicht
export function nutrition(el, param) {
  let date = localDate();
  const p0 = prefs();
  const draw = () => {
    const p = prefs();
    const es = entriesFor(date);
    const t = totals(es);
    const goals = store.meta('nutritionGoals', {});
    const water = store.get('metrics', date)?.water_ml || 0;
    const n = mod('gamification') ? foodStreak(new Set(store.all('foodlog').map(e => e.date)), localDate()) : null;
    el.innerHTML = `${pageHead('Ernährung', 'Journal · freiwillig, ohne Bewertung', `${n != null ? `<span class="pill n-streak" title="Tage in Folge mit mindestens einem Eintrag" aria-label="${n} ${n === 1 ? 'Tag' : 'Tage'} in Folge mit Einträgen">${icon('flame')}<b class="tnum">${n}</b></span>` : ''}<button class="btn icon ghost" data-act="goals" aria-label="Ziele und Anzeige">${icon('settings')}</button><a class="btn ghost small" href="#recipes">${icon('list')}Rezepte</a>`)}
      ${dayStrip(date)}${nutritionCards(date, es, t, goals, p)}
      <div class="card photo-cta" style="margin-top:12px"><div class="row nowrap"><span class="thumb big">${icon('camera')}</span><div class="grow"><h3>Essen fotografieren</h3><p class="small muted">Die KI erkennt Bestandteile und schätzt Mengen und Nährwerte. Du prüfst alles, bevor es gespeichert wird.</p></div></div>
        ${aiAvailable() ? `<div class="row" style="margin-top:12px"><label class="btn primary grow">${icon('camera')}Foto aufnehmen<input type="file" accept="image/*" capture="environment" data-photo hidden></label><label class="btn grow">${icon('upload')}Aus Galerie<input type="file" accept="image/*" data-photo hidden></label></div>`
          : `<p class="note" style="margin-top:12px">${standalone() ? 'Die Foto-Analyse ist auf der Webseite noch nicht verfügbar.' : 'Die Foto-Analyse nutzt Claude und ist nur verfügbar, wenn STRIVON angemeldet in Claude geöffnet ist.'} Suche, Barcode und manuelle Eingabe funktionieren immer.</p>`}</div>
      ${p.water ? `<div class="card tight row between" style="margin-top:12px">${icon('drop', 'style="color:var(--m-water)"')}<span class="grow"><b class="tnum">${fmtNum(water / 1000, 2)} l</b> <span class="small muted">/ ${fmtNum((p.waterGoal || 2000) / 1000, 1)} l Wasser</span></span><button class="btn small ghost" data-act="water" data-d="-250" aria-label="250 ml weniger">−</button><button class="btn small" data-act="water" data-d="250">+250 ml</button></div>` : ''}
      <div class="stack" style="margin-top:12px">${MEALS.map(m => {
        const me = es.filter(e => e.meal === m.k);
        const mt = totals(me);
        return `<div class="card"><div class="row between"><h3>${m.name}</h3><span class="small muted tnum">${me.length && p.showEnergy ? (mt.kcal.value == null ? '? kcal' : `${mt.kcal.partial ? '≥' : ''}${fmtNum(mt.kcal.value, 0)} kcal`) : ''}</span></div>
          ${me.length ? `<div class="list" style="margin-top:4px">${me.map(e => { const v = scale(e.food, e.amount); return `<button class="li" data-entry="${esc(e.id)}"><span class="grow"><span class="ttl">${esc(e.food.name)}</span><br><span class="sub">${fmtNum(e.amount, e.amount < 10 ? 1 : 0)} ${esc(e.food.unit || 'g')}${p.showEnergy ? ` · ${v.kcal == null ? '? kcal' : fmtNum(v.kcal, 0) + ' kcal'}` : ''}${e.est ? ' · Schätzung' : ''}${allergyHit(e.food.name) ? ` · <span style="color:var(--warning)">Allergie-Stichwort „${esc(allergyHit(e.food.name))}“?</span>` : ''}</span></span>${icon('edit')}</button>`; }).join('')}</div>` : ''}
          <div class="row" style="margin-top:6px"><button class="btn small ghost" data-act="add" data-meal="${m.k}">${icon('plus')}Hinzufügen</button>${!me.length && entriesFor(addDays(date, -1)).some(e => e.meal === m.k) ? `<button class="btn small ghost" data-act="copyy" data-meal="${m.k}">${icon('copy')}Wie gestern</button>` : ''}</div></div>`;
      }).join('')}</div>
      <p class="tiny" style="margin-top:14px">Keine Diät- oder medizinische Beratung. Energie- und Nährwerte sind Näherungen; Quelle je Eintrag sichtbar beim Bearbeiten.</p>`;
  };
  if (!mod('nutrition')) { el.innerHTML = `${pageHead('Ernährung')}<div class="empty">${icon('food')}<p>Das Ernährungsmodul ist ausgeschaltet.</p><a class="btn" href="#einstellungen">In Einstellungen aktivieren</a></div>`; return; }
  loadFoods().then(draw);
  draw();
  if (param === 'add') setTimeout(() => { const h = new Date().getHours(); addSheet({ date, meal: h < 10 ? 'breakfast' : h < 14 ? 'lunch' : h < 20 ? 'dinner' : 'snack' }); history.replaceState(null, '', '#nutrition'); }, 50);
  const off = delegate(el, {
    day: b => { date = b.dataset.d; draw(); },
    pweek: () => { date = addDays(date, -7); draw(); },
    nweek: () => { const t = localDate(), d = addDays(date, 7); date = d > t ? t : d; draw(); },
    nview: () => { setPrefs({ nutriView: prefs().nutriView === 'eaten' ? 'left' : 'eaten' }); draw(); },
    add: b => addSheet({ date, meal: b.dataset.meal }),
    copyy: b => { const src = entriesFor(addDays(date, -1)).filter(e => e.meal === b.dataset.meal); for (const e of src) store.put('foodlog', { ...e, id: uid('fl'), date, source: 'copy', created_at: undefined }); toast(`${src.length} Einträge kopiert.`, { type: 'ok' }); },
    water: b => { const cur = store.get('metrics', date) || { id: date, date }; const v = Math.max(0, (cur.water_ml || 0) + Number(b.dataset.d)); store.put('metrics', { ...cur, water_ml: v }); },
    goals: () => goalsSheet(),
    ngoals: () => goalsSheet()
  });
  el.addEventListener('change', e => { if (e.target.matches('[data-photo]')) { const f = e.target.files?.[0]; e.target.value = ''; if (f) photoAI(f, { date, meal: date === localDate() ? mealNow() : 'snack' }); } });
  el.addEventListener('click', e => { const b = e.target.closest('[data-entry]'); if (b) { const en = store.get('foodlog', b.dataset.entry); if (en) amountSheet(null, { entry: en }); } });
  const offS = store.on(c => { if (c === 'foodlog' || c === 'metrics' || c === 'meta' || c === 'foods') draw(); });
  const onCap = () => draw();
  document.addEventListener('athvx:cap', onCap);
  return () => { off(); offS(); document.removeEventListener('athvx:cap', onCap); };
}

export function goalsSheet() {
  const g = store.meta('nutritionGoals', {});
  const np = store.meta('nutritionPrefs', {});
  const p = prefs();
  const sh = openSheet(`<form class="stack"><p class="small muted">Ziele sind optional. STRIVON berechnet keine Diätziele für dich; trage Werte ein, die du z. B. mit Fachleuten festgelegt hast.</p>
    <div class="grid2">${[['kcal', 'Energie (kcal)'], ['protein', 'Protein (g)'], ['carbs', 'Kohlenhydrate (g)'], ['fat', 'Fett (g)']].map(([k, l]) => `<label class="field"><span>${l}</span><input class="input" name="${k}" inputmode="numeric" value="${g[k] ?? ''}" placeholder="kein Ziel"></label>`).join('')}</div>
    <label class="field"><span>Wasserziel (ml)</span><input class="input" name="water" inputmode="numeric" value="${p.waterGoal || 2000}"></label>
    <label class="switch"><span>Kalorien anzeigen</span><input type="checkbox" name="se" ${p.showEnergy ? 'checked' : ''}></label>
    <label class="switch"><span>Makros anzeigen</span><input type="checkbox" name="sm" ${p.showMacros ? 'checked' : ''}></label>
    <label class="switch"><span>Wasser-Tracker</span><input type="checkbox" name="sw" ${p.water ? 'checked' : ''}></label>
    <label class="field"><span>Ernährungsweise</span><select class="input" name="diet">${[['omni', 'Alles'], ['vegetarian', 'Vegetarisch'], ['vegan', 'Vegan']].map(([k, l]) => `<option value="${k}" ${np.diet === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="field"><span>Allergie-Stichwörter (kommagetrennt)</span><input class="input" name="all" value="${esc(np.allergies || '')}" placeholder="z. B. Erdnuss, Laktose"></label>
    <p class="tiny">Stichwörter werden nur mit Lebensmittelnamen abgeglichen. Das ersetzt keine Prüfung der Zutatenliste.</p>
    <button class="btn primary">Speichern</button></form>`, { title: 'Ziele & Anzeige' });
  sh.el.querySelector('form').onsubmit = e => {
    e.preventDefault(); const fd = new FormData(e.target);
    const ng = {}; for (const k of ['kcal', 'protein', 'carbs', 'fat']) { const v = parseNum(fd.get(k)); if (v > 0 && v < 20000) ng[k] = Math.round(v); }
    store.setMeta('nutritionGoals', ng);
    store.setMeta('nutritionPrefs', { diet: fd.get('diet') || 'omni', allergies: String(fd.get('all') || '').slice(0, 300) });
    setPrefs({ waterGoal: Math.max(250, Math.min(8000, parseNum(fd.get('water')) || 2000)), showEnergy: !!fd.get('se'), showMacros: !!fd.get('sm'), water: !!fd.get('sw') });
    sh.close(); toast('Gespeichert.', { type: 'ok' });
  };
}

// ------------------------------------------------------------------ Rezepte & Einkaufsliste
export function recipesView(el) {
  const draw = () => {
    const rs = recipes();
    el.innerHTML = `${pageHead('Rezepte', 'Eigene Rezepte, Nährwerte pro Portion, Einkaufsliste', `<button class="btn primary" data-act="new">${icon('plus')}Neu</button>`, { r: 'nutrition', label: 'Ernährung' })}
      ${rs.length ? `<div class="list">${rs.map(r => { const n = recipeNutrition(r); return `<div class="li static"><span class="grow"><span class="ttl">${esc(r.name)}</span><br><span class="sub">${r.portions} Portion(en) · ${n.perPortion.kcal == null ? '? kcal' : `${n.partial ? '≥' : ''}${fmtNum(n.perPortion.kcal, 0)} kcal`} · P ${fmtV(n.perPortion.protein, 'protein')} pro Portion</span></span>
        <button class="btn icon small" data-act="log" data-id="${esc(r.id)}" aria-label="${esc(r.name)} eintragen">${icon('plus')}</button><button class="btn icon small ghost" data-act="edit" data-id="${esc(r.id)}" aria-label="Bearbeiten">${icon('edit')}</button></div>`; }).join('')}</div>
        <button class="btn" style="margin-top:14px" data-act="shop">${icon('list')}Einkaufsliste erstellen</button>` : `<div class="empty">${icon('food')}<p>Noch keine Rezepte. Lege dein erstes an – Nährwerte werden aus den Zutaten berechnet.</p></div>`}`;
  };
  draw();
  const off = delegate(el, {
    new: () => recipeEditor(null),
    edit: b => recipeEditor(store.get('recipes', b.dataset.id)),
    log: b => { const r = store.get('recipes', b.dataset.id); const f = recipeAsFood(r); const h = new Date().getHours(); amountSheet({ ...f, _src: 'recipe' }, { meal: h < 10 ? 'breakfast' : h < 14 ? 'lunch' : h < 20 ? 'dinner' : 'snack', source: 'recipe' }); },
    shop: () => shopSheet()
  });
  const offS = store.on(c => { if (c === 'recipes') draw(); });
  return () => { off(); offS(); };
}

async function recipeEditor(recipe) {
  await loadFoods();
  const r = recipe ? JSON.parse(JSON.stringify(recipe)) : { id: uid('rc'), name: '', portions: 2, final_weight_g: null, ingredients: [], steps: '' };
  const sh = openSheet(`<div class="stack">
    <label class="field"><span>Name</span><input class="input" id="rc-n" value="${esc(r.name)}" maxlength="100"></label>
    <div class="grid2"><label class="field"><span>Portionen</span><input class="input" id="rc-p" type="number" min="1" max="50" value="${r.portions}"></label>
      <label class="field"><span>Endgewicht gekocht (g, optional)</span><input class="input" id="rc-w" inputmode="numeric" value="${r.final_weight_g ?? ''}" placeholder="Summe der Zutaten"></label></div>
    <div><p class="label">Zutaten</p><div class="list" id="rc-i"></div>
      <div class="row nowrap" style="margin-top:6px"><input class="input" id="rc-q" placeholder="Zutat suchen" autocomplete="off"></div><div class="list" id="rc-res"></div></div>
    <div id="rc-sum"></div>
    <label class="field"><span>Zubereitung (optional)</span><textarea class="input" id="rc-s" rows="3">${esc(r.steps || '')}</textarea></label>
    <div class="row" style="justify-content:space-between">${recipe ? `<button class="btn ghost" data-del style="color:var(--err)">${icon('trash')}Löschen</button>` : '<span></span>'}<button class="btn primary" data-ok>Speichern</button></div></div>`, { title: recipe ? 'Rezept bearbeiten' : 'Neues Rezept' });
  const pool = [...ownFoods().map(f => ({ ...f, _src: 'own' })), ...app.foods];
  const drawI = () => {
    sh.el.querySelector('#rc-i').innerHTML = r.ingredients.map((ing, i) => `<div class="li static" data-i="${i}"><span class="grow small">${esc(ing.food.name)}</span><input class="input" data-amt inputmode="decimal" value="${fmtNum(ing.amount, 0)}" style="width:86px" aria-label="Menge ${esc(ing.food.name)}"><span class="small muted">${esc(ing.food.unit || 'g')}</span><button class="btn icon small ghost" data-rm aria-label="Entfernen">${icon('x')}</button></div>`).join('') || '<p class="muted small">Noch keine Zutaten.</p>';
    r.portions = Math.max(1, parseInt(sh.el.querySelector('#rc-p').value) || 1);
    r.final_weight_g = parseNum(sh.el.querySelector('#rc-w').value) || null;
    const n = recipeNutrition(r);
    sh.el.querySelector('#rc-sum').innerHTML = r.ingredients.length ? `<div class="card raised"><b>Pro Portion (≈ ${fmtNum(n.portionWeight, 0)} g)</b>${nutrientTable(n.perPortion)}</div>` : '';
  };
  drawI();
  sh.el.querySelector('#rc-q').oninput = e => {
    const res = searchFoods(e.target.value, pool, 8);
    sh.el.querySelector('#rc-res').innerHTML = res.map(f => `<button class="li" data-add="${esc(f.id)}"><span class="grow small">${esc(f.name)}</span>${icon('plus')}</button>`).join('');
  };
  sh.el.addEventListener('click', e => {
    const a = e.target.closest('[data-add]');
    if (a) { const f = pool.find(x => x.id === a.dataset.add); r.ingredients.push({ food: snapshot(f), amount: f.servings?.[0]?.g || 100 }); sh.el.querySelector('#rc-q').value = ''; sh.el.querySelector('#rc-res').innerHTML = ''; drawI(); }
    const rm = e.target.closest('[data-rm]'); if (rm) { r.ingredients.splice(Number(rm.closest('[data-i]').dataset.i), 1); drawI(); }
  });
  sh.el.addEventListener('change', e => {
    if (e.target.matches('[data-amt]')) { const v = parseNum(e.target.value); if (v > 0) r.ingredients[e.target.closest('[data-i]').dataset.i].amount = v; drawI(); }
    if (e.target.id === 'rc-p' || e.target.id === 'rc-w') drawI();
  });
  sh.el.querySelector('[data-ok]').onclick = () => {
    r.name = sh.el.querySelector('#rc-n').value.trim(); r.steps = sh.el.querySelector('#rc-s').value.trim();
    if (!r.name) { toast('Name fehlt.', { type: 'err' }); return; }
    if (!r.ingredients.length) { toast('Mindestens eine Zutat.', { type: 'err' }); return; }
    store.put('recipes', r); sh.close(); toast('Rezept gespeichert.', { type: 'ok' });
  };
  sh.el.querySelector('[data-del]')?.addEventListener('click', async () => {
    if (!await confirmDialog(`Rezept „${r.name}“ löschen? Bereits eingetragene Mahlzeiten bleiben unverändert (Snapshot).`, { ok: 'Löschen', danger: true })) return;
    store.del('recipes', r.id); toast('Gelöscht.');
  });
}

function shopSheet() {
  const rs = recipes();
  const sel = Object.fromEntries(rs.map(r => [r.id, 0]));
  const sh = openSheet(`<p class="small muted">Wähle Rezepte und Portionen. Gleiche Zutaten werden zusammengefasst und auf 5 g/ml aufgerundet.</p>
    <div class="list" id="sp-r">${rs.map(r => `<div class="li static"><span class="grow">${esc(r.name)}</span><input class="input" type="number" min="0" max="50" data-rid="${esc(r.id)}" value="0" style="width:80px" aria-label="Portionen ${esc(r.name)}"><span class="small muted">Port.</span></div>`).join('')}</div>
    <div id="sp-out" style="margin-top:12px"></div>`, { title: 'Einkaufsliste' });
  const draw = () => {
    const items = rs.filter(r => sel[r.id] > 0).map(r => ({ recipe: r, portions: sel[r.id] }));
    const list = shoppingList(items);
    const txt = list.map(x => `- ${fmtNum(x.amount, 0)} ${x.unit} ${x.name}`).join('\n');
    sh.el.querySelector('#sp-out').innerHTML = list.length ? `<div class="list">${list.map(x => `<label class="li static"><input type="checkbox" style="width:22px;height:22px"><span class="grow">${esc(x.name)}<br><span class="sub">für ${x.from.map(esc).join(', ')}</span></span><b class="tnum">${fmtNum(x.amount, 0)} ${esc(x.unit)}</b></label>`).join('')}</div>
      <div class="row" style="margin-top:10px"><button class="btn" data-copy>${icon('copy')}Kopieren</button><button class="btn ghost" data-dl>${icon('download')}Als Text speichern</button></div>` : '<p class="muted small">Noch nichts ausgewählt.</p>';
    sh.el.querySelector('[data-copy]')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(txt); toast('Kopiert.', { type: 'ok' }); } catch { toast('Kopieren nicht erlaubt – „Als Text speichern“ nutzen.', { type: 'err' }); } });
    sh.el.querySelector('[data-dl]')?.addEventListener('click', async () => { const r = await saveFile('einkaufsliste.txt', txt, 'text/plain'); toast(r === 'saved' ? 'Gespeichert.' : r === 'copied' ? 'In Zwischenablage kopiert.' : 'Nicht möglich.', { type: r === 'failed' ? 'err' : 'ok' }); });
  };
  sh.el.addEventListener('change', e => { const i = e.target.closest('[data-rid]'); if (i) { sel[i.dataset.rid] = Math.max(0, parseInt(i.value) || 0); draw(); } });
  draw();
}
