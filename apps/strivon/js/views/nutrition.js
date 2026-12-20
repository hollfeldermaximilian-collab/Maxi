// Ernährung (Kap. 24–28): Journal, Suche, Barcode, Etikett-/Foto-/Text-Erfassung, Rezepte, Einkaufsliste.
// Grundsatz: unbekannt ≠ 0, KI-Werte sind Schätzungen und werden vor dem Speichern bestätigt.
import { icon, esc, openSheet, toast, confirmDialog, shrinkImage } from '../ui.js';
import { store } from '../store.js';
import { app, prefs, setPrefs, loadFoods, mod } from '../app.js';
import { localDate, addDays, uid, parseNum, round, parseLocalDate } from '../core/util.js';
import { fmtNum } from '../core/units.js';
import { NUTRIENTS, MEALS, snapshot, scale, totals, recipeNutrition, recipeAsFood, shoppingList, validGTIN, plausibility, KJ_PER_KCAL, searchFoods, normalize, foodStreak } from '../core/nutrition.js';
import { cap, askClaudeJSON, saveFile, loadVendor, standalone, native, pushAvailable } from '../platform.js';
import { pageHead, delegate, aiAvailable, aiErrorText, aiImages } from './common.js';
import { go } from '../main.js';
import { dayStrip, goalsFor, arc } from './nutri-overview.js';
import { goalsSheet } from './goals.js';
import { openCamera } from './camera.js';
import { dictate } from '../dictation.js';
export { goalsSheet };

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
    <p class="tiny" style="margin-top:4px">${['satfat', 'fiber', 'sugar', 'salt'].map(k => `${N[k].name}: ${fmtV(vals[k], k)}`).join(' · ')}</p>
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
      <label class="field" style="width:160px"><span>Mahlzeit</span><select class="input" id="am-m">${MEALS.map(m => `<option value="${m.k}" ${m.k === (entry?.meal || meal) ? 'selected' : ''}>${esc(mealName(m.k))}</option>`).join('')}</select></label></div>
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

/** Produktdaten vom STRIVON-Server (/konto/produkt/{gtin}, Quelle Open Food Facts). Ohne Server/Treffer: null, still. */
async function serverProduct(code) {
  if (!standalone()) return null; // im Claude-Rahmen gibt es den Server nicht
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 6000);
  try {
    const r = await fetch(`/konto/produkt/${encodeURIComponent(code)}`, { signal: ac.signal, credentials: 'same-origin', headers: { accept: 'application/json' } });
    if (!r.ok || !/json/i.test(r.headers.get('content-type') || '')) return null;
    const j = await r.json();
    return j?.found && (j.name || typeof j.kcal === 'number') ? j : null;
  } catch { return null; } finally { clearTimeout(t); }
}

function barcodeSheet(ctx, initial = null, warn = '') {
  const sh = openSheet(`<div class="stack">
    <p class="small muted">Kamera auf den Strichcode richten oder ein Foto auswählen. Die Erkennung läuft lokal auf deinem Gerät.</p>
    ${warn ? `<p class="note warn">${esc(warn)}</p>` : ''}
    <div class="row nowrap"><button class="btn primary grow" data-scan>${icon('barcode')}Barcode scannen</button><label class="btn icon" aria-label="Foto vom Barcode auswählen">${icon('upload')}<input type="file" accept="image/*" id="bc-f" hidden></label></div>
    <div class="row nowrap"><input class="input" id="bc-n" inputmode="numeric" placeholder="oder Nummer eintippen" maxlength="14" aria-label="Barcode-Nummer"><button class="btn" data-go>Suchen</button></div>
    <div id="bc-out" aria-live="polite"></div></div>`, { title: 'Barcode' });
  const out = sh.el.querySelector('#bc-out');
  const lookup = async code => {
    code = String(code).replace(/\D/g, '');
    if (!validGTIN(code)) { out.innerHTML = `<p class="note warn">„${esc(code)}“ ist keine gültige GTIN/EAN (Prüfziffer). Bitte erneut scannen oder Nummer prüfen.</p>`; return; }
    const own = ownFoods().find(f => f.gtin === code) || app.foods.find(f => f.gtin === code);
    if (own) { sh.close(); amountSheet({ ...own, _src: 'own' }, { ...ctx, source: 'barcode' }); return; }
    out.innerHTML = '<p class="muted small">Suche Produkt …</p>';
    const off = await serverProduct(code);
    if (off) {
      sh.close();
      foodForm({ name: off.name || '', brand: off.brand || null, gtin: code, unit: /ml/i.test(String(off.per || '')) ? 'ml' : 'g', ...Object.fromEntries(NUTRIENTS.map(n => [n.k, typeof off[n.k] === 'number' && off[n.k] >= 0 ? off[n.k] : null])),
        servings: off.serving_g > 0 ? [{ label: 'Portion', g: off.serving_g }] : [], source: 'Open Food Facts (Herstellerangaben, ODbL)',
        _note: `Gefunden in Open Food Facts (von Freiwilligen erfasste Herstellerangaben, Lizenz ODbL${off.quantity ? `, Packung ${off.quantity}` : ''}). Bitte mit der Verpackung abgleichen – leere Felder sind dort nicht angegeben.` },
      { title: 'Produkt prüfen', onSaved: f => amountSheet(f, { ...ctx, source: 'barcode' }) });
      return;
    }
    const canImg = await aiImages();
    out.innerHTML = `<div class="card raised stack"><p><b>${esc(code)}</b> ist noch nicht in deinen Lebensmitteln.</p>
      <p class="small muted">STRIVON hat keine eigene Produktdatenbank und erfindet keine Nährwerte. Wähle, wie du das Produkt anlegst:</p>
      ${canImg ? `<button class="btn block" data-lab>${icon('camera')}Nährwerttabelle fotografieren (KI liest ab)</button>` : ''}
      <button class="btn block" data-man>${icon('edit')}Manuell eintragen</button>
      ${aiAvailable() ? `<button class="btn ghost block" data-web>${icon('search')}Im Web nachschlagen (unbestätigt)</button>` : ''}</div>`;
    out.querySelector('[data-man]').onclick = () => { sh.close(); foodForm({ gtin: code }, { onSaved: f => amountSheet(f, { ...ctx, source: 'barcode' }) }); };
    out.querySelector('[data-lab]')?.addEventListener('click', () => { sh.close(); cameraSheet(ctx, 'label', { gtin: code }); });
    out.querySelector('[data-web]')?.addEventListener('click', () => webLookup(code, out, ctx, sh));
  };
  sh.el.querySelector('#bc-f').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    out.innerHTML = '<p class="muted small">Erkenne Barcode …</p>';
    try { const code = await decodeBarcode(file); if (code) { sh.el.querySelector('#bc-n').value = code; lookup(code); } else out.innerHTML = '<p class="note warn">Kein Barcode erkannt. Näher heran, scharf und gut beleuchtet fotografieren – oder Nummer eintippen.</p>'; }
    catch { out.innerHTML = '<p class="note warn">Bild konnte nicht gelesen werden. Nummer bitte eintippen.</p>'; }
  };
  sh.el.querySelector('[data-go]').onclick = () => lookup(sh.el.querySelector('#bc-n').value);
  sh.el.querySelector('[data-scan]').onclick = () => { sh.close(); cameraSheet(ctx, 'barcode'); };
  if (initial) { sh.el.querySelector('#bc-n').value = initial; lookup(initial); }
}

// ------------------------------------------------------------------ Kamera: Barcode, Essen oder Nährwerttabelle
let lastCamMode = 'meal';
/** Eigene Kamera mit Rahmen. Nichts wird ohne deine Bestätigung eingetragen. opts.gtin: Etikett zu einem gescannten Barcode. */
export async function cameraSheet(ctx = { date: localDate(), meal: mealNow() }, startMode = null, { gtin = null } = {}) {
  const canImg = await aiImages();
  const asFile = b => b instanceof File ? b : new File([b], 'foto.jpg', { type: 'image/jpeg' });
  openCamera({
    mode: startMode || lastCamMode, ai: canImg,
    onShot: (blob, m) => {
      lastCamMode = m; const file = asFile(blob);
      if (m === 'meal') photoAI(file, ctx);
      else if (m === 'label') labelOCR(file, gtin, ctx);
      else barcodeFromPhoto(file, ctx, false);
    },
    onCode: code => { lastCamMode = 'barcode'; barcodeSheet(ctx, code); },
    onGallery: async (file, m) => {
      lastCamMode = m;
      if (m === 'label') return labelOCR(file, gtin, ctx);
      if (m === 'meal') { let code = null; try { code = await decodeBarcode(file); } catch { code = null; } return code ? barcodeSheet(ctx, code) : photoAI(file, ctx); }
      barcodeFromPhoto(file, ctx, m !== 'barcode');
    },
    onManual: () => barcodeSheet(ctx)
  });
}

/** Barcode lokal lesen; im Automatik-Modus sonst die KI fragen, was auf dem Bild ist. */
async function barcodeFromPhoto(file, ctx, auto) {
  const sh = openSheet(`<p class="muted" aria-live="polite">${auto ? 'Erkenne, was auf dem Foto ist …' : 'Erkenne Barcode …'}</p>`, { title: auto ? 'Automatisch erkennen' : 'Barcode' });
  let code = null;
  try { code = await decodeBarcode(file); } catch { code = null; }
  if (code) { sh.close(); barcodeSheet(ctx, code); return; }
  if (!auto) { sh.close(); barcodeSheet(ctx, null, 'Kein Barcode erkannt. Näher heran, scharf und gut beleuchtet fotografieren – oder Nummer eintippen.'); return; }
  if (!(await aiImages())) { sh.close(); barcodeSheet(ctx, null, 'Kein Barcode erkannt. Mahlzeiten und Nährwerttabellen erkennt nur die KI – die ist hier gerade nicht verfügbar.'); return; }
  try {
    const img = (await shrinkImage(file, 1024, 0.8)).blob;
    const r = await askClaudeJSON('Was zeigt dieses Foto? Antworte NUR mit JSON: {"kind":"meal"|"label"|"barcode"|"other","digits":string|null}. "meal" = Essen/Getränk/Lebensmittel zum Verzehr, "label" = Nährwerttabelle einer Verpackung, "barcode" = Strichcode (dann die Ziffern darunter in digits, sonst null), "other" = nichts davon.', { images: [img], cache: false });
    sh.close();
    const kind = r?.kind;
    if (kind === 'label') return labelOCR(file, null, ctx);
    if (kind === 'meal') return photoAI(file, ctx);
    if (kind === 'barcode') {
      const d = String(r.digits || '').replace(/\D/g, '');
      // Ziffern der KI nur mit gültiger Prüfziffer übernehmen
      if (validGTIN(d)) return barcodeSheet(ctx, d);
      return barcodeSheet(ctx, null, 'Barcode erkannt, aber die Nummer war nicht sicher lesbar. Bitte noch einmal näher fotografieren oder eintippen.');
    }
    toast('Auf dem Foto ist weder eine Mahlzeit noch ein Barcode oder eine Nährwerttabelle zu erkennen.', { type: 'err' });
  } catch (e) { sh.close(); toast(aiErrorText(e), { type: 'err' }); }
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
async function reviewItems(items, { ctx, source, title, preview = null, notes = '' }) {
  // items: [{name, grams, kcal, protein, carbs, fat, confidence, match?}] – Datenbank vor KI-Werten (KI erkennt, Datenbank liefert)
  try {
    const { rankMatches } = await import('../core/mealcalc.js');
    const own = ownFoods().map(f => ({ ...f, db: 'own' }));
    for (const it of items) { it._src = source; if (it.match) continue; const c = rankMatches({ name: it.name, state: 'unknown' }, { own, foods: app.foods })[0]; if (c?.fit === 'gut') it.match = c.food; }
  } catch { /* ohne Zuordnung weiter */ }
  const sh = openSheet(`<div class="stack"><p class="note">${source === 'ai_photo' ? 'Schätzung aus dem Foto. Portionsgrößen sind auf Bildern schwer zu erkennen – bitte Mengen prüfen.' : 'Erkannt aus deiner Beschreibung. Werte aus dem Basiskatalog, wo möglich; sonst KI-Schätzung.'}</p>
    ${preview ? `<img src="${preview}" alt="Dein Foto" style="width:100%;max-height:240px;object-fit:cover;border-radius:16px">` : ''}${notes ? `<p class="small muted">${esc(notes)}</p>` : ''}
    <div id="ri"></div><div id="ri-sum"></div>
    <div class="row" style="justify-content:flex-end"><button class="btn ghost" data-close>Verwerfen</button><button class="btn primary" data-ok>${icon('check')}Alle eintragen</button></div></div>`, { title });
  const drawItems = () => {
    sh.el.querySelector('#ri').innerHTML = items.map((it, i) => `<div class="card tight" data-i="${i}" style="margin-bottom:8px"><div class="row between nowrap"><div class="grow"><label class="switch" style="min-height:0"><span><b>${esc(it.name)}</b><br><span class="tiny">${it.match ? `${it.match.db === 'own' ? 'Eigenes Lebensmittel' : 'Basiskatalog'}: ${esc(it.match.name)}` : `KI-Notfallschätzung (kein Datenbanktreffer)${it.confidence ? ` · Sicherheit ${esc(it.confidence)}` : ''}`}</span></span><input type="checkbox" data-on ${it.off ? '' : 'checked'}></label></div></div>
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
    for (const it of chosen) store.put('foodlog', { id: uid('fl'), date: ctx.date, meal: ctx.meal, food: itemSnap(it), servings: [], amount: round(it.grams, 1), source: it.match ? (it.match.db === 'own' ? 'own' : 'catalog') : source, est: true });
    sh.close(); toast(`${chosen.length} Einträge gespeichert.`, { type: 'ok' });
  };
}
function itemSnap(it) {
  if (it.match) return snapshot(it.match);
  const per = it.grams > 0 ? 100 / it.grams : 0;
  const f = { id: uid('aif'), name: it.name, per: 100, unit: 'g', source: `${SRC[it._src] || SRC.ai_text} – KI-Notfallschätzung, keine Datenbank` };
  for (const k of ['kcal', 'protein', 'carbs', 'fat']) f[k] = typeof it[k] === 'number' && per ? round(it[k] * per, 2) : null;
  return snapshot(f);
}
function itemVals(it) { return scale(itemSnap(it), it.grams || 0); }

export function mealNow() { const h = new Date().getHours(); return h < 10 ? 'breakfast' : h < 14 ? 'lunch' : h < 20 ? 'dinner' : 'snack'; }
/** Fotomodus: mehrstufige Analyse (js/views/mealscan.js) – KI erkennt, Datenbank liefert, Code rechnet. Nichts wird ohne Bestätigung eingetragen. */
export async function photoAI(file, ctx = { date: localDate(), meal: mealNow() }) {
  if (!aiAvailable()) { toast(standalone() ? 'Die Foto-Analyse ist auf der Webseite noch nicht verfügbar.' : 'Die Foto-Analyse nutzt Claude und ist nur verfügbar, wenn STRIVON angemeldet in Claude geöffnet ist.', { type: 'err' }); return; }
  const { analyzeMeal } = await import('./mealscan.js');
  return analyzeMeal([file], ctx, { onBarcode: () => cameraSheet(ctx, 'barcode'), onRetake: () => cameraSheet(ctx, 'meal') });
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
      <button class="btn small primary" data-a="camera">${icon('camera')}Kamera</button>
      <button class="btn small" data-a="barcode">${icon('barcode')}Nummer</button>
      ${aiAvailable() ? `<button class="btn small" data-a="text">${icon('mic')}Beschreiben (KI)</button>` : ''}
      <button class="btn small" data-a="manual">${icon('edit')}Neu anlegen</button>
      <button class="btn small ghost" data-a="quick">kcal schnell</button></div>
    ${!aiAvailable() ? (standalone() ? '<p class="tiny">KI-Erfassung (Foto, Text, Etikett) ist auf dieser Webseite noch nicht eingerichtet. Barcode, Suche und manuelle Eingabe funktionieren.</p>' : '<p class="tiny">KI-Erfassung (Foto, Text, Etikett) ist verfügbar, wenn STRIVON angemeldet in Claude geöffnet ist.</p>') : ''}
    <div id="as-list"></div>
    <p class="tiny">Basiskatalog: ${esc(app.foodSource?.label || 'generische Durchschnittswerte')}${app.foodSource?.note ? ' – ' + esc(app.foodSource.note) : ''}</p></div>`, { title: `Hinzufügen · ${mealName(ctx.meal)}` });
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
    if (a === 'camera') { sh.close(); cameraSheet(ctx); }
    if (a === 'manual') { sh.close(); foodForm({ name: sh.el.querySelector('#as-q').value.trim() }, { onSaved: food => amountSheet(food, { ...ctx, source: 'own' }) }); }
    if (a === 'text') {
      sh.close();
      const t = openSheet(`<form class="stack"><label class="field"><span>Was hast du gegessen?</span><textarea class="input" id="tx" rows="3" placeholder="z. B. 2 Scheiben Vollkornbrot mit Frischkäse und ein Apfel"></textarea></label>
        ${cap.dictation && prefs().voice ? `<button type="button" class="btn small" data-mic>${icon('mic')}Diktieren</button>` : ''}<button class="btn primary">Auswerten</button></form>`, { title: 'Beschreiben' });
      t.el.querySelector('[data-mic]')?.addEventListener('click', () => {
        const ta = t.el.querySelector('#tx');
        dictate({ base: ta.value, maxMs: 60000, button: () => t.el.querySelector('[data-mic]'), onText: v => { ta.value = v; } });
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
  setTimeout(() => sh.el.querySelector('#as-q')?.focus(), 60);
}

// ------------------------------------------------------------------ Tagesansicht „Essen“
// Aufbau: Kopf mit Einstellungen · Tag wechseln · Kalorien-Karte · 6 Kacheln (Makros, Ballaststoffe, Zucker, Wasser)
// · Mahlzeiten-Karte (je Mahlzeit „+“, Antippen klappt Einträge auf) · Supplements · schwebender „+“-Knopf.
const MEAL_ICON = { breakfast: '☕', lunch: '🍝', dinner: '🥗', snack: '🍎' };
// Aufteilung des Tagesziels, solange keine eigenen Mahlzeit-Ziele gesetzt sind (in den Essen-Einstellungen änderbar).
const MEAL_SPLIT = { breakfast: 0.3, lunch: 0.4, dinner: 0.25, snack: 0.05 };
// Richtwerte, solange keine eigenen gesetzt sind: Ballaststoffe 30 g (DGE, Erwachsene); Zucker höchstens 10 % der Energie (WHO, freier Zucker).
const FIBER_REF = 30, SUGAR_REF_SHARE = 0.10;
const mealCfg = () => store.meta('mealSettings', {}) || {};
export function mealName(k) { return mealCfg()[k]?.name || MEALS.find(m => m.k === k)?.name || k; }
function mealTarget(k, goalKcal) {
  const own = mealCfg()[k]?.kcal;
  if (own > 0) return { v: own, own: true };
  return goalKcal ? { v: Math.round(goalKcal * MEAL_SPLIT[k] / 10) * 10, own: false } : null;
}
function extraGoals(goals) {
  const x = store.meta('nutritionExtraGoals', {}) || {};
  return {
    fiber: x.fiber > 0 ? { v: x.fiber, ref: false } : { v: FIBER_REF, ref: true },
    sugar: x.sugar > 0 ? { v: x.sugar, ref: false } : goals.kcal ? { v: Math.round(goals.kcal * SUGAR_REF_SHARE / 4), ref: true } : null
  };
}
function dayTitle(date) {
  const t = localDate();
  if (date === t) return 'Heute';
  if (date === addDays(t, -1)) return 'Gestern';
  return parseLocalDate(date).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
}
const plural = (n, one, many) => `${fmtNum(n, 0)} ${n === 1 ? one : many}`;

function kcalCardHTML(t, goals, es) {
  const eaten = t.kcal.value ?? 0, goal = goals.kcal || null, part = t.kcal.partial && es.length;
  const dayType = goals.dayType ? `<span class="es-daytype">${goals.dayType === 'rest' ? 'Ruhetag' : 'Trainingstag'}</span>` : '';
  if (!goal) {
    return `<div class="card es-kcal"><div class="es-kcal-l"><div class="es-kcal-big tnum">${part ? '≥ ' : ''}${fmtNum(eaten, 0)}</div><span class="es-kicker">Kalorien gegessen</span>${dayType}
      <button class="btn small" data-act="goals" style="margin-top:10px">${icon('flag')}Ziel festlegen</button></div>
      <span class="nring es-kring" role="img" aria-label="kein Kalorienziel">${arc(0, 112, 9, 'var(--accent)')}<span class="es-kring-in"><b class="tnum">–</b><small>kein Ziel</small></span></span></div>`;
  }
  const left = goal - eaten, over = left < 0;
  return `<div class="card es-kcal"><div class="es-kcal-l"><div class="es-kcal-big tnum">${part ? '≥' : ''}${fmtNum(eaten, 0)}<small>/${fmtNum(goal, 0)}</small></div><span class="es-kicker">Kalorien</span>${dayType}</div>
    <span class="nring es-kring${over ? ' over' : ''}" role="img" aria-label="${over ? `${fmtNum(-left, 0)} kcal über dem Ziel` : `${part ? 'höchstens ' : ''}${fmtNum(left, 0)} kcal übrig`}">${arc(eaten / goal, 112, 9, over ? 'var(--warn)' : 'var(--accent)')}<span class="es-kring-in"><b class="tnum">${over ? fmtNum(-left, 0) : `${part ? '≤' : ''}${fmtNum(left, 0)}`}</b><small>${over ? 'drüber' : 'übrig'}</small></span></span></div>`;
}

function tilesHTML(t, goals, es, water, p) {
  const xg = extraGoals(goals);
  const tile = ({ k, name, emoji, col, val, goal, sub, unit = 'g', dec = 0, max = false, act = '' }) => {
    const frac = goal ? val / goal : 0, over = max && goal && val > goal;
    const part = k !== 'water' && t[k]?.partial && es.length;
    const num = `${part ? '≥' : ''}${fmtNum(val, dec)}`;
    return `<${act ? `button type="button" data-act="${act}"` : 'div'} class="card es-tile${over ? ' over' : ''}" aria-label="${esc(name)}: ${num} ${unit}${goal ? `, ${max ? 'höchstens' : 'Ziel'} ${fmtNum(goal, dec)} ${unit}` : ', kein Ziel'}">
      <span class="nring es-tring" style="color:${over ? 'var(--warn)' : col}">${arc(Math.min(frac, 1), 62, 5, over ? 'var(--warn)' : col, { dashed: !goal })}<span class="es-tring-in"><span class="es-emoji" aria-hidden="true">${emoji}</span><b class="tnum">${num}</b></span></span>
      <b class="es-tname">${esc(name)}</b><span class="es-tsub">${sub}</span></${act ? 'button' : 'div'}>`;
  };
  const tiles = [];
  if (p.showMacros !== false) {
    const v = k => t[k]?.value ?? 0;
    tiles.push(tile({ k: 'protein', name: 'Eiweiß', emoji: '🍗', col: 'var(--m-protein)', val: v('protein'), goal: goals.protein, sub: goals.protein ? `von ${fmtNum(goals.protein, 0)} g` : 'kein Ziel' }));
    tiles.push(tile({ k: 'carbs', name: 'Kohlenhydrate', emoji: '🍚', col: 'var(--m-carbs)', val: v('carbs'), goal: goals.carbs, sub: goals.carbs ? `von ${fmtNum(goals.carbs, 0)} g` : 'kein Ziel' }));
    tiles.push(tile({ k: 'fat', name: 'Fett', emoji: '🥑', col: 'var(--m-fat)', val: v('fat'), goal: goals.fat, sub: goals.fat ? `von ${fmtNum(goals.fat, 0)} g` : 'kein Ziel' }));
    tiles.push(tile({ k: 'fiber', name: 'Ballaststoffe', emoji: '🥦', col: 'var(--es-fiber)', val: v('fiber'), goal: xg.fiber.v, sub: `${xg.fiber.ref ? 'Richtwert ' : 'von '}${fmtNum(xg.fiber.v, 0)} g` }));
    tiles.push(tile({ k: 'sugar', name: 'Zucker', emoji: '🍬', col: 'var(--es-sugar)', val: v('sugar'), goal: xg.sugar?.v, max: true, sub: xg.sugar ? `höchstens ${fmtNum(xg.sugar.v, 0)} g` : 'kein Richtwert' }));
  }
  if (p.water) {
    const wg = goals.water_ml || p.waterGoal || 2000;
    tiles.push(tile({ k: 'water', name: 'Wasser', emoji: '💧', col: 'var(--m-water)', val: water / 1000, goal: wg / 1000, unit: 'l', dec: water ? 1 : 0, act: 'waterq', sub: `von ${fmtNum(wg / 1000, 1)} l` }));
  }
  if (!tiles.length) return '';
  const refNote = p.showMacros !== false && (xg.fiber.ref || xg.sugar?.ref);
  return `<div class="es-tiles">${tiles.join('')}</div>${refNote ? `<p class="tiny es-refnote">Richtwerte: ${[xg.fiber.ref ? 'Ballaststoffe 30 g (DGE)' : '', xg.sugar?.ref ? 'Zucker ≤ 10 % der kcal (WHO, freier Zucker – gezählt wird aller Zucker)' : ''].filter(Boolean).join(' · ')}. <button class="linklike" data-act="mealset">Ändern</button></p>` : ''}`;
}

function entryRow(e, p) {
  const v = scale(e.food, e.amount);
  return `<button class="li" data-entry="${esc(e.id)}"><span class="grow"><span class="ttl">${esc(e.food.name)}</span><br><span class="sub">${fmtNum(e.amount, e.amount < 10 ? 1 : 0)} ${esc(e.food.unit || 'g')}${p.showEnergy ? ` · ${v.kcal == null ? '? kcal' : fmtNum(v.kcal, 0) + ' kcal'}` : ''}${e.est ? ' · Schätzung' : ''}${allergyHit(e.food.name) ? ` · <span style="color:var(--warn-text)">Allergie-Stichwort „${esc(allergyHit(e.food.name))}“?</span>` : ''}</span></span>${icon('edit')}</button>`;
}

function mealsHTML(date, es, goals, p, open) {
  const anyOwn = MEALS.some(m => mealCfg()[m.k]?.kcal > 0);
  const rows = MEALS.map(m => {
    const me = es.filter(e => e.meal === m.k), mt = totals(me), tg = p.showEnergy !== false ? mealTarget(m.k, goals.kcal) : null;
    const kc = mt.kcal.value ?? 0, isOpen = open.has(m.k);
    let sub;
    if (p.showEnergy !== false) sub = `${mt.kcal.partial && me.length ? '≥' : ''}${fmtNum(kc, 0)}${tg ? ` / ${fmtNum(tg.v, 0)}` : ''} kcal`;
    else sub = me.length ? plural(me.length, 'Eintrag', 'Einträge') : 'Noch nichts';
    if (p.showEnergy !== false && me.length) sub += ` · ${plural(me.length, 'Eintrag', 'Einträge')}`;
    const over = tg && kc > tg.v * 1.15;
    const yest = !me.length && entriesFor(addDays(date, -1)).some(e => e.meal === m.k);
    return `<div class="es-meal${isOpen ? ' open' : ''}">
      <div class="es-mrow" data-act="mtoggle" data-meal="${m.k}">
        <span class="es-mic" aria-hidden="true">${MEAL_ICON[m.k]}</span>
        <span class="es-mmain"><span class="es-mline"><button type="button" class="es-mname" data-act="mtoggle" data-meal="${m.k}" aria-expanded="${isOpen}">${esc(mealName(m.k))}</button><button type="button" class="es-pen" data-act="medit" data-meal="${m.k}" aria-label="${esc(mealName(m.k))} umbenennen oder Ziel setzen">${icon('edit')}</button></span>
          <span class="es-msub tnum${over ? ' over' : ''}">${sub}</span></span>
        <button type="button" class="es-plus" data-act="add" data-meal="${m.k}" aria-label="${esc(mealName(m.k))}: Essen hinzufügen">${icon('plus')}</button>
      </div>
      ${isOpen ? `<div class="es-mbody">${me.length ? `<div class="list">${me.map(e => entryRow(e, p)).join('')}</div>` : '<p class="small muted">Noch nichts eingetragen.</p>'}
        <div class="row" style="margin-top:6px;gap:6px"><button class="btn small ghost" data-act="add" data-meal="${m.k}">${icon('plus')}Hinzufügen</button>${yest ? `<button class="btn small ghost" data-act="copyy" data-meal="${m.k}">${icon('copy')}Wie gestern</button>` : ''}</div>
        ${me.length ? '<p class="tiny" style="margin-top:4px">Eintrag antippen: Menge ändern, in andere Mahlzeit verschieben, duplizieren oder löschen.</p>' : ''}</div>` : ''}
    </div>`;
  }).join('');
  return `<div class="card es-meals">${rows}</div>${p.showEnergy !== false && goals.kcal && !anyOwn ? '<p class="tiny es-refnote">Ziele je Mahlzeit: Aufteilung 30/40/25/5 % deines Tagesziels – mit dem Stift änderbar.</p>' : ''}`;
}

const supps = () => store.meta('supplements', []) || [];
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const TIME_OK = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Kurzbeschreibung einer Erinnerung, z. B. „08:00 · Mo–Fr“ oder „08:00, 20:00 · 3× pro Woche“. */
export function remindLabel(r) {
  if (!r?.on || !r.times?.length) return '';
  const days = [...new Set(r.days?.length ? r.days : [0, 1, 2, 3, 4, 5, 6])].sort();
  const d = days.length === 7 ? 'täglich' : days.join() === '0,1,2,3,4' ? 'Mo–Fr' : days.join() === '5,6' ? 'Sa + So' : days.length <= 3 ? days.map(i => WD[i]).join(', ') : `${days.length}× pro Woche`;
  return `${r.times.join(', ')} · ${d}`;
}
/** Text der Push-Nachricht – derselbe Satz, den der Server schickt (strivon_api/push.py → supp_message). */
export function remindText(s) { return `Hast du heute schon ${s.name}${s.dose ? ` (${s.dose})` : ''} genommen?`; }

function waterBarHTML(water, goals, p) {
  const goal = goals.water_ml || p.waterGoal || 2000;
  return `<div class="card es-water"><span class="es-wic" aria-hidden="true">${icon('drop')}</span>
    <button type="button" class="es-wtxt" data-act="waterq" aria-label="Wasser: ${fmtNum(water / 1000, 2)} von ${fmtNum(goal / 1000, 1)} Litern – Menge wählen"><b class="tnum">${fmtNum(water / 1000, water % 1000 ? 2 : 0)} l <small>/ ${fmtNum(goal / 1000, 1)} l</small></b><span>Wasser</span></button>
    <button type="button" class="es-wbtn" data-act="water" data-d="-250" aria-label="250 ml weniger" ${water ? '' : 'disabled'}>−</button>
    <button type="button" class="es-wbtn add" data-act="water" data-d="250">+250 ml</button></div>`;
}

function suppHTML(dm) {
  const list = supps();
  if (!list.length) {
    return `<div class="card es-supp empty"><span class="es-supp-ck" aria-hidden="true">${icon('check')}</span>
      <span class="grow"><b>Nahrungsergänzung abhaken</b><span class="muted">z. B. Kreatin, Vitamin D, Omega-3</span></span>
      <button class="btn small" data-act="suppedit">Einrichten</button><button class="es-rnd sm" data-act="suppoff" aria-label="Ausblenden">${icon('x')}</button></div>`;
  }
  const taken = new Set(dm.supps || []), n = list.filter(s => taken.has(s.id)).length;
  return `<div class="card es-supp"><div class="es-supp-h"><span class="grow"><b>Nahrungsergänzung</b><span class="muted tnum">${n} von ${list.length} abgehakt</span></span><button class="btn small ghost" data-act="suppedit">${icon('bell')}Einrichten</button></div>
    <div class="es-slist">${list.map(s => {
      const on = taken.has(s.id), rl = remindLabel(s.remind);
      return `<div class="es-sitem${on ? ' on' : ''}"><button type="button" class="es-scheck" data-act="supp" data-id="${esc(s.id)}" aria-pressed="${on}" aria-label="${esc(s.name)} ${on ? 'genommen – Haken entfernen' : 'abhaken'}">${on ? icon('check') : ''}</button>
        <button type="button" class="es-sname" data-act="supp" data-id="${esc(s.id)}" tabindex="-1" aria-hidden="true"><b>${esc(s.name)}</b>${s.dose ? `<span class="muted"> · ${esc(s.dose)}</span>` : ''}</button>
        <button type="button" class="es-sbell${rl ? ' set' : ''}" data-act="remind" data-id="${esc(s.id)}" aria-label="Erinnerung für ${esc(s.name)}: ${rl ? esc(rl) : 'aus'} – einstellen">${icon('bell')}${rl ? `<span class="tnum">${esc(s.remind.times[0])}</span>` : ''}</button></div>`;
    }).join('')}</div></div>`;
}

function suppSheet() {
  const draw = () => {
    const list = supps();
    sh.el.querySelector('#sp-list').innerHTML = list.length ? list.map(s => `<div class="li"><span class="grow"><span class="ttl">${esc(s.name)}</span><br><span class="sub">${[s.dose, remindLabel(s.remind) ? `🔔 ${remindLabel(s.remind)}` : 'keine Erinnerung'].filter(Boolean).map(esc).join(' · ')}</span></span><button class="btn small ghost" data-rem="${esc(s.id)}">${icon('bell')}Erinnerung</button><button class="btn icon ghost small" data-del="${esc(s.id)}" aria-label="${esc(s.name)} entfernen">${icon('trash')}</button></div>`).join('') : '<p class="small muted">Noch nichts eingetragen.</p>';
  };
  const sh = openSheet(`<div class="stack"><div class="list" id="sp-list"></div>
    <form class="stack" id="sp-f"><div class="grid2"><label class="field"><span>Name</span><input class="input" name="n" maxlength="40" placeholder="z. B. Kreatin" required></label><label class="field"><span>Menge (optional)</span><input class="input" name="d" maxlength="30" placeholder="z. B. 5 g"></label></div>
    <button class="btn">${icon('plus')}Hinzufügen</button></form>
    <p class="tiny">Deine Liste zum täglichen Abhaken (gespeichert im Konto; abgehakt wird je Tag). Für jeden Eintrag kannst du eine Erinnerung aufs Handy einstellen – Uhrzeit und Wochentage wählst du selbst. STRIVON empfiehlt keine Nahrungsergänzung und prüft keine Dosierungen oder Wechselwirkungen – Fragen dazu bitte an Ärztin/Arzt oder Apotheke.</p></div>`, { title: 'Nahrungsergänzung' });
  draw();
  sh.el.querySelector('#sp-f').onsubmit = e => {
    e.preventDefault(); const fd = new FormData(e.target); const n = String(fd.get('n') || '').trim(); if (!n) return;
    const list = supps(); if (list.length >= 15) { toast('Höchstens 15 Einträge.', { type: 'err' }); return; }
    const item = { id: uid('sp'), name: n.slice(0, 40), dose: String(fd.get('d') || '').trim().slice(0, 30) };
    store.setMeta('supplements', [...list, item]);
    if (prefs().supps === false) setPrefs({ supps: true });
    e.target.reset(); draw();
  };
  sh.el.querySelector('#sp-list').onclick = e => {
    const r = e.target.closest('[data-rem]'); if (r) { remindSheet(r.dataset.rem); return; }
    const b = e.target.closest('[data-del]'); if (!b) return; store.setMeta('supplements', supps().filter(s => s.id !== b.dataset.del)); draw();
  };
}

/** Erinnerung für einen Eintrag: an/aus, bis zu 3 Uhrzeiten, Wochentage. Verschickt wird sie vom Server als Push –
 *  nur an Tagen, an denen der Eintrag bis dahin noch nicht abgehakt ist. */
function remindSheet(id, { fresh = false } = {}) {
  const s0 = supps().find(s => s.id === id); if (!s0) return;
  const r0 = s0.remind || {};
  let times = (r0.times?.length ? r0.times : ['08:00']).slice(0, 3);
  let days = new Set(r0.days?.length ? r0.days : [0, 1, 2, 3, 4, 5, 6]);
  let on = fresh || !s0.remind ? true : !!r0.on;
  let dev = null; // Push-Stand dieses Geräts
  const pushOk = !!(cap.uid && pushAvailable());
  const sh = openSheet('<div id="rm"></div>', { title: `Erinnerung · ${s0.name}` });
  const box = sh.el.querySelector('#rm');
  const devNote = () => {
    if (!pushOk) return `<p class="note warn">Push-Nachrichten sind auf diesem Server gerade ausgeschaltet – die Einstellung wird gespeichert und greift, sobald Push verfügbar ist.</p>`;
    if (!dev) return '<p class="tiny">Prüfe Benachrichtigungen auf diesem Gerät …</p>';
    if (dev.error) return `<p class="note warn">${esc(dev.error)}</p>`;
    if (dev.server) return `<p class="tiny">${icon('check', 'width="14" height="14"')} Dieses Gerät bekommt Erinnerungen.</p>`;
    if (dev.erlaubnis === 'denied') return native() ? '<p class="note warn">Mitteilungen sind für STRIVON ausgeschaltet – bitte unter Einstellungen › Mitteilungen › STRIVON erlauben.</p>' : '<p class="note warn">Benachrichtigungen sind für STRIVON blockiert – bitte in den Einstellungen des Browsers bzw. iPhones erlauben.</p>';
    return native() ? '<p class="tiny">Beim Speichern fragt dein iPhone einmal, ob STRIVON Mitteilungen schicken darf.</p>' : '<p class="tiny">Beim Speichern fragt dein Gerät einmal, ob STRIVON Benachrichtigungen schicken darf. iPhone: STRIVON vorher zum Home-Bildschirm hinzufügen (ab iOS 16.4).</p>';
  };
  const draw = () => {
    const s = supps().find(x => x.id === id) || s0;
    box.innerHTML = `<form class="stack" id="rm-f">
      <label class="switch es-rtoggle"><span><b>Erinnerung aufs Handy</b><br><span class="small muted">„${esc(remindText(s))}“</span></span><input type="checkbox" id="rm-on" ${on ? 'checked' : ''}></label>
      <fieldset class="stack es-rbody" ${on ? '' : 'disabled'}><legend class="small"><b>Uhrzeit</b></legend>
        <div class="es-rtimes">${times.map((t, i) => `<span class="es-rtime"><input class="input" type="time" data-ti="${i}" value="${esc(t)}" required>${times.length > 1 ? `<button type="button" class="es-rnd sm" data-tdel="${i}" aria-label="Uhrzeit ${esc(t)} entfernen">${icon('x')}</button>` : ''}</span>`).join('')}
          ${times.length < 3 ? `<button type="button" class="btn small ghost" data-tadd>${icon('plus')}Weitere Uhrzeit</button>` : ''}</div>
        <div class="row between"><b class="small">Wie oft</b><span class="small muted tnum">${days.size === 7 ? 'täglich' : `${days.size}× pro Woche`}</span></div>
        <div class="es-rdays" role="group" aria-label="Wochentage">${WD.map((d, i) => `<button type="button" class="es-rday" data-day="${i}" aria-pressed="${days.has(i)}">${d}</button>`).join('')}</div>
        <div class="chips"><button type="button" class="chip" data-pre="all">Täglich</button><button type="button" class="chip" data-pre="wk">Mo–Fr</button><button type="button" class="chip" data-pre="we">Wochenende</button><button type="button" class="chip" data-pre="alt">Jeden 2. Tag</button></div>
      </fieldset>
      ${on ? devNote() : ''}
      <p class="tiny">Die Nachricht kommt nur, wenn ${esc(s.name)} an dem Tag noch nicht abgehakt ist. Antippen öffnet den Essen-Reiter zum Abhaken. Uhrzeit nach deiner Zeitzone (${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}).</p>
      <button class="btn primary" id="rm-save">Speichern</button></form>`;
  };
  const readTimes = () => { times = [...box.querySelectorAll('[data-ti]')].map(i => i.value).filter(v => TIME_OK.test(v)); };
  draw();
  if (pushOk) import('../server.js').then(S => S.pushStand()).then(st => { dev = st; }, e => { dev = { error: e?.message || 'Benachrichtigungen sind auf diesem Gerät nicht verfügbar.' }; }).finally(() => { if (box.isConnected) { readTimes(); draw(); } });
  box.addEventListener('change', e => { if (e.target.id === 'rm-on') { readTimes(); on = e.target.checked; draw(); } });
  box.addEventListener('click', e => {
    const d = e.target.closest('[data-day]'); if (d) { readTimes(); const i = +d.dataset.day; days.has(i) && days.size > 1 ? days.delete(i) : days.add(i); draw(); return; }
    const pre = e.target.closest('[data-pre]')?.dataset.pre;
    if (pre) { readTimes(); days = new Set({ all: [0, 1, 2, 3, 4, 5, 6], wk: [0, 1, 2, 3, 4], we: [5, 6], alt: [0, 2, 4, 6] }[pre]); draw(); return; }
    if (e.target.closest('[data-tadd]')) { readTimes(); if (times.length < 3) times.push(times.length ? '20:00' : '08:00'); draw(); return; }
    const td = e.target.closest('[data-tdel]'); if (td) { readTimes(); times.splice(+td.dataset.tdel, 1); draw(); }
  });
  box.addEventListener('submit', async e => {
    e.preventDefault(); readTimes();
    times = [...new Set(times)].sort();
    if (on && !times.length) { toast('Bitte eine Uhrzeit wählen.', { type: 'err' }); return; }
    const remind = { on, times, days: [...days].sort() };
    store.setMeta('supplements', supps().map(x => x.id === id ? { ...x, remind } : x));
    if (on && pushOk && !dev?.server) {
      const btn = box.querySelector('#rm-save'); btn.disabled = true; btn.textContent = 'Benachrichtigungen einschalten …';
      try { await (await import('../server.js')).pushAbonnieren({ coach: false }); }
      catch (er) { sh.close(); toast(`Gespeichert – aber dieses Gerät bekommt noch keine Nachrichten: ${er?.message || 'Benachrichtigungen nicht erlaubt.'}`, { type: 'err', ms: 8000 }); return; }
    }
    sh.close();
    toast(on ? `Erinnerung: ${remindLabel(remind)}.` : 'Erinnerung aus.', { type: 'ok' });
  });
}

/** Wasser schnell eintragen (Kachel „Wasser“). */
function waterSheet(date) {
  const cur = () => (store.get('metrics', date) || {}).water_ml || 0;
  const goal = () => goalsFor(date).water_ml || prefs().waterGoal || 2000;
  const sh = openSheet(`<div class="stack"><div class="es-wnow"><span aria-hidden="true">💧</span><b class="tnum" id="w-now"></b><span class="muted" id="w-goal"></span></div>
    <div class="es-wgrid">${[150, 250, 330, 500, 750, 1000].map(ml => `<button class="btn" data-ml="${ml}">+${ml >= 1000 ? `${fmtNum(ml / 1000, 1)} l` : `${ml} ml`}</button>`).join('')}</div>
    <form class="row nowrap" id="w-f"><label class="field grow"><span>Eigene Menge (ml)</span><input class="input" id="w-c" inputmode="numeric" placeholder="z. B. 400"></label><button class="btn" style="align-self:flex-end">Eintragen</button></form>
    <div class="row between"><button class="btn ghost small" data-ml="-250">−250 ml</button><button class="btn ghost small" data-zero>Auf 0 setzen</button></div></div>`, { title: `Wasser · ${dayTitle(date)}` });
  const show = () => { sh.el.querySelector('#w-now').textContent = `${fmtNum(cur() / 1000, cur() % 1000 ? 2 : 1)} l`; sh.el.querySelector('#w-goal').textContent = `von ${fmtNum(goal() / 1000, 1)} l`; };
  const add = d => { const m = store.get('metrics', date) || { id: date, date }; store.put('metrics', { ...m, water_ml: Math.max(0, Math.min(15000, (m.water_ml || 0) + d)) }); show(); };
  show();
  sh.el.addEventListener('click', e => {
    const b = e.target.closest('[data-ml]'); if (b) { add(Number(b.dataset.ml)); return; }
    if (e.target.closest('[data-zero]')) { const m = store.get('metrics', date) || { id: date, date }; store.put('metrics', { ...m, water_ml: 0 }); show(); }
  });
  sh.el.querySelector('#w-f').onsubmit = e => { e.preventDefault(); const v = parseNum(sh.el.querySelector('#w-c').value); if (!(v > 0 && v <= 5000)) { toast('Menge zwischen 1 und 5000 ml.', { type: 'err' }); return; } add(Math.round(v)); sh.el.querySelector('#w-c').value = ''; };
}

/** Mahlzeit umbenennen und eigenes kcal-Ziel setzen (leer = Aufteilung des Tagesziels). */
function mealEditSheet(k, date) {
  const cfg = mealCfg()[k] || {}, def = MEALS.find(m => m.k === k)?.name || k;
  const split = mealTarget(k, goalsFor(date).kcal && !cfg.kcal ? goalsFor(date).kcal : null);
  const sh = openSheet(`<form class="stack"><label class="field"><span>Name</span><input class="input" name="n" maxlength="24" value="${esc(cfg.name || '')}" placeholder="${esc(def)}"></label>
    <label class="field"><span>Ziel (kcal, optional)</span><input class="input" name="k" inputmode="numeric" value="${cfg.kcal || ''}" placeholder="${split ? `Aufteilung: ${fmtNum(split.v, 0)}` : 'kein Tagesziel gesetzt'}"></label>
    <p class="tiny">Leer lassen = ${Math.round(MEAL_SPLIT[k] * 100)} % deines Tagesziels.</p>
    <div class="row between"><button type="button" class="btn ghost small" data-reset>Zurücksetzen</button><button class="btn primary">Speichern</button></div></form>`, { title: `${MEAL_ICON[k]} ${mealName(k)}` });
  const save = (name, kcal) => { const all = { ...mealCfg() }; const o = {}; if (name) o.name = name; if (kcal) o.kcal = kcal; if (Object.keys(o).length) all[k] = o; else delete all[k]; store.setMeta('mealSettings', all); };
  sh.el.querySelector('form').onsubmit = e => {
    e.preventDefault(); const fd = new FormData(e.target);
    const name = String(fd.get('n') || '').trim().slice(0, 24); const kc = parseNum(fd.get('k'));
    if (kc != null && kc !== 0 && !(kc >= 20 && kc <= 5000)) { toast('Ziel zwischen 20 und 5000 kcal.', { type: 'err' }); return; }
    save(name && name !== def ? name : '', kc ? Math.round(kc) : 0); sh.close(); toast('Gespeichert.', { type: 'ok' });
  };
  sh.el.querySelector('[data-reset]').onclick = () => { save('', 0); sh.close(); toast('Zurückgesetzt.'); };
}

/** Mahlzeiten & Richtwerte: Namen, kcal je Mahlzeit, Ballaststoffe, Zucker. */
function mealSettingsSheet(date) {
  const x = store.meta('nutritionExtraGoals', {}) || {}, gk = goalsFor(date).kcal;
  const sh = openSheet(`<form class="stack">
    <p class="small muted">Name und Ziel je Mahlzeit. Leer = Aufteilung deines Tagesziels${gk ? ` (${fmtNum(gk, 0)} kcal)` : ''}.</p>
    ${MEALS.map(m => { const c = mealCfg()[m.k] || {}; const s = gk ? Math.round(gk * MEAL_SPLIT[m.k] / 10) * 10 : null; return `<div class="row nowrap" style="gap:8px"><span class="es-mic sm" aria-hidden="true">${MEAL_ICON[m.k]}</span><label class="field grow"><span>Name</span><input class="input" name="n_${m.k}" maxlength="24" value="${esc(c.name || '')}" placeholder="${esc(m.name)}"></label><label class="field" style="width:110px"><span>kcal</span><input class="input" name="k_${m.k}" inputmode="numeric" value="${c.kcal || ''}" placeholder="${s ? fmtNum(s, 0) : '–'}"></label></div>`; }).join('')}
    <h3 style="margin-top:6px">Richtwerte</h3>
    <div class="grid2"><label class="field"><span>Ballaststoffe mind. (g)</span><input class="input" name="fiber" inputmode="numeric" value="${x.fiber || ''}" placeholder="30 (DGE)"></label>
      <label class="field"><span>Zucker höchstens (g)</span><input class="input" name="sugar" inputmode="numeric" value="${x.sugar || ''}" placeholder="${gk ? `${Math.round(gk * SUGAR_REF_SHARE / 4)} (10 % der kcal)` : '10 % der kcal'}"></label></div>
    <p class="tiny">Richtwerte, keine Ernährungs- oder medizinische Beratung. Leer = Richtwert (Ballaststoffe 30 g laut DGE; Zucker höchstens 10 % der Energie laut WHO).</p>
    <button class="btn primary">Speichern</button></form>`, { title: 'Mahlzeiten & Richtwerte' });
  sh.el.querySelector('form').onsubmit = e => {
    e.preventDefault(); const fd = new FormData(e.target); const all = {};
    for (const m of MEALS) {
      const n = String(fd.get('n_' + m.k) || '').trim().slice(0, 24), k = parseNum(fd.get('k_' + m.k));
      if (k != null && k !== 0 && !(k >= 20 && k <= 5000)) { toast(`${m.name}: Ziel zwischen 20 und 5000 kcal.`, { type: 'err' }); return; }
      const o = {}; if (n && n !== m.name) o.name = n; if (k) o.kcal = Math.round(k); if (Object.keys(o).length) all[m.k] = o;
    }
    const fi = parseNum(fd.get('fiber')), su = parseNum(fd.get('sugar'));
    if (fi && !(fi >= 5 && fi <= 100)) { toast('Ballaststoffe: 5–100 g.', { type: 'err' }); return; }
    if (su && !(su >= 5 && su <= 300)) { toast('Zucker: 5–300 g.', { type: 'err' }); return; }
    store.setMeta('mealSettings', all);
    store.setMeta('nutritionExtraGoals', { ...(fi ? { fiber: Math.round(fi) } : {}), ...(su ? { sugar: Math.round(su) } : {}) });
    sh.close(); toast('Gespeichert.', { type: 'ok' });
  };
}

/** Zahnrad: alle Einstellungen rund ums Essen an einer Stelle. */
function settingsSheet(date) {
  const items = [['goals', 'flag', 'Ziele & Anzeige', 'Kalorien, Makros, Wasser, Trainings-/Ruhetage, Allergien'], ['meals', 'list', 'Mahlzeiten & Richtwerte', 'Namen, Ziel je Mahlzeit, Ballaststoffe, Zucker'], ['supps', 'check', 'Supplements', 'Liste zum täglichen Abhaken'], ['units', 'settings', 'Einheiten & Module', 'kg/lb, Module ein- und ausschalten']];
  const sh = openSheet(`<div class="list">${items.map(([k, ic, t, d]) => `<button class="li" data-s="${k}"><span class="thumb">${icon(ic)}</span><span class="grow"><span class="ttl">${t}</span><br><span class="sub">${d}</span></span>${icon('right')}</button>`).join('')}</div>`, { title: 'Essen · Einstellungen' });
  sh.el.addEventListener('click', e => {
    const k = e.target.closest('[data-s]')?.dataset.s; if (!k) return;
    sh.close();
    if (k === 'goals') goalsSheet(); else if (k === 'meals') mealSettingsSheet(date); else if (k === 'supps') suppSheet(); else go('einstellungen');
  });
}

function ideasSheet(date) {
  const sh = openSheet(`<div class="cx-idea-grid"><button class="tile link" data-k="left">${icon('spark')}<b>Was esse ich noch?</b><span>passend zu deinem Rest</span></button><button class="tile link" data-k="fridge">${icon('camera')}<b>Kühlschrank</b><span>Rezeptideen aus Zutaten</span></button><a class="tile link" href="#essensplan" data-close>${icon('calendar')}<b>Wochen-Essensplan</b><span>mit Einkaufsliste</span></a><button class="tile link" data-k="menu">${icon('list')}<b>Speisekarte</b><span>Auswahlhilfe</span></button></div>
    <p class="tiny" style="margin-top:10px">Basiskatalog${aiAvailable() ? ' + KI' : ''}. Vorschläge sind Ideen, keine Ernährungsberatung.</p>`, { title: 'Ideen' });
  sh.el.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) { sh.close(); return; }
    const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return;
    sh.close(); import('./nutri-ai.js').then(m => m.openIdea(k, { date }));
  });
}

export function nutrition(el, param) {
  let date = localDate();
  const open = new Set();
  const draw = () => {
    const p = prefs();
    const es = entriesFor(date);
    const t = totals(es);
    const goals = goalsFor(date);
    const dm = store.get('metrics', date) || {};
    const isToday = date === localDate();
    const streak = mod('gamification') ? foodStreak(new Set(store.all('foodlog').map(e => e.date)), localDate()) : null;
    el.innerHTML = `<h1 class="sr-only">Essen</h1>
      <div class="es-top">
        ${streak != null ? `<span class="pill n-streak" title="Tage in Folge mit mindestens einem Eintrag" aria-label="${streak} ${streak === 1 ? 'Tag' : 'Tage'} in Folge mit Einträgen">${icon('flame')}<b class="tnum">${streak}</b></span>` : ''}
        <div class="es-chips" role="group" aria-label="Mehr rund ums Essen"><button class="chip" data-act="camera">${icon('camera')}Kamera</button><a class="chip" href="#recipes">${icon('list')}Rezepte</a><a class="chip" href="#essensplan">${icon('food')}Essensplan</a><button class="chip" data-act="ideas">${icon('spark')}Ideen</button></div>
        <button class="es-rnd" data-act="settings" aria-label="Einstellungen: Ziele, Mahlzeiten, Anzeige">${icon('settings')}</button>
      </div>
      ${dayStrip(date)}
      <div class="es-day" role="group" aria-label="Tag wechseln">
        <button class="es-rnd" data-act="dprev" aria-label="Vorheriger Tag">${icon('left')}</button>
        <button class="es-dtitle" data-act="dtoday" aria-label="${esc(dayTitle(date))}, ${plural(es.length, 'Eintrag', 'Einträge')}${isToday ? '' : ' – zurück zu heute'}"><b>${esc(dayTitle(date))}</b><span>${plural(es.length, 'Eintrag', 'Einträge')}</span></button>
        <button class="es-rnd" data-act="dnext" ${isToday ? 'disabled aria-label="Nächster Tag – Tage in der Zukunft sind gesperrt"' : 'aria-label="Nächster Tag"'}>${icon('right')}${isToday ? `<span class="es-lock" aria-hidden="true">${icon('lock')}</span>` : ''}</button>
      </div>
      ${p.showEnergy !== false ? kcalCardHTML(t, goals, es) : ''}
      ${tilesHTML(t, goals, es, dm.water_ml || 0, p)}
      ${(() => { const partialN = es.filter(e => NUTRIENTS.slice(0, 4).some(n => e.food[n.k] == null)).length; return partialN ? `<p class="tiny" style="margin-top:8px">${plural(partialN, 'Eintrag', 'Einträge')} mit unbekannten Werten – Summen sind Mindestwerte (≥), Restwerte Höchstwerte (≤).</p>` : ''; })()}
      ${p.water ? waterBarHTML(dm.water_ml || 0, goals, p) : ''}
      ${p.supps !== false ? suppHTML(dm) : ''}
      ${mealsHTML(date, es, goals, p, open)}
      <p class="tiny" style="margin-top:14px">Keine Diät- oder medizinische Beratung. Energie- und Nährwerte sind Näherungen; die Quelle je Eintrag siehst du beim Bearbeiten.</p>
      <button type="button" class="es-fab" data-act="fab" aria-label="Essen hinzufügen (${esc(mealName(isToday ? mealNow() : 'snack'))})">${icon('plus')}</button>`;
  };
  if (!mod('nutrition')) { el.innerHTML = `${pageHead('Essen')}<div class="empty">${icon('food')}<p>Das Ernährungsmodul ist ausgeschaltet.</p><a class="btn" href="#einstellungen">In Einstellungen aktivieren</a></div>`; return; }
  loadFoods().then(draw);
  draw();
  if (param === 'add') setTimeout(() => { addSheet({ date, meal: mealNow() }); history.replaceState(null, '', '#nutrition'); }, 50);
  const off = delegate(el, {
    dprev: () => { date = addDays(date, -1); draw(); },
    dnext: () => { const d = addDays(date, 1); if (d <= localDate()) { date = d; draw(); } },
    dtoday: () => { if (date !== localDate()) { date = localDate(); draw(); } },
    water: b => { const cur = store.get('metrics', date) || { id: date, date }; store.put('metrics', { ...cur, water_ml: Math.max(0, Math.min(15000, (cur.water_ml || 0) + Number(b.dataset.d))) }); },
    suppoff: () => { setPrefs({ supps: false }); toast('Ausgeblendet – unter Einstellungen → Supplements wieder einschaltbar.'); draw(); },
    remind: b => remindSheet(b.dataset.id),
    day: b => { date = b.dataset.d; draw(); },
    pweek: () => { date = addDays(date, -7); draw(); },
    nweek: () => { const t = localDate(), d = addDays(date, 7); date = d > t ? t : d; draw(); },
    mtoggle: b => { const k = b.dataset.meal; open.has(k) ? open.delete(k) : open.add(k); draw(); el.querySelector(`.es-mname[data-meal="${k}"]`)?.focus({ preventScroll: true }); },
    medit: b => mealEditSheet(b.dataset.meal, date),
    add: b => addSheet({ date, meal: b.dataset.meal }),
    fab: () => addSheet({ date, meal: date === localDate() ? mealNow() : 'snack' }),
    copyy: b => { const src = entriesFor(addDays(date, -1)).filter(e => e.meal === b.dataset.meal); for (const e of src) store.put('foodlog', { ...e, id: uid('fl'), date, source: 'copy', created_at: undefined }); toast(`${src.length} ${src.length === 1 ? 'Eintrag' : 'Einträge'} kopiert.`, { type: 'ok' }); },
    waterq: () => waterSheet(date),
    goals: () => goalsSheet(),
    settings: () => settingsSheet(date),
    mealset: () => mealSettingsSheet(date),
    supp: b => { const cur = store.get('metrics', date) || { id: date, date }; const set = new Set(cur.supps || []); set.has(b.dataset.id) ? set.delete(b.dataset.id) : set.add(b.dataset.id); store.put('metrics', { ...cur, supps: [...set] }); },
    suppedit: () => suppSheet(),
    camera: () => cameraSheet({ date, meal: date === localDate() ? mealNow() : 'snack' }),
    ideas: () => ideasSheet(date),
    ngoals: () => goalsSheet()
  });
  el.addEventListener('click', e => { const b = e.target.closest('[data-entry]'); if (b) { const en = store.get('foodlog', b.dataset.entry); if (en) amountSheet(null, { entry: en }); } });
  let raf = 0;
  const redraw = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
  const offS = store.on(c => { if (c === 'foodlog' || c === 'metrics' || c === 'meta' || c === 'foods' || c === '*') redraw(); });
  const onCap = () => redraw();
  document.addEventListener('athvx:cap', onCap);
  return () => { off(); offS(); if (raf) cancelAnimationFrame(raf); document.removeEventListener('athvx:cap', onCap); };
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
