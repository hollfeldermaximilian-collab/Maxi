// Ernährung (Kap. 24–28): Journal, Suche, Barcode, Etikett-/Foto-/Text-Erfassung, Rezepte, Einkaufsliste.
// Grundsatz: unbekannt ≠ 0, KI-Werte sind Schätzungen und werden vor dem Speichern bestätigt.
import { icon, esc, openSheet, toast, confirmDialog, shrinkImage } from '../ui.js';
import { store } from '../store.js';
import { app, prefs, setPrefs, loadFoods, mod } from '../app.js';
import { localDate, addDays, uid, parseNum, round, parseLocalDate } from '../core/util.js';
import { fmtNum } from '../core/units.js';
import { NUTRIENTS, MEALS, snapshot, scale, totals, portionOf, portionNoun, recipeNutrition, recipeAsFood, shoppingList, validGTIN, plausibility, KJ_PER_KCAL, searchFoods, normalize, foodStreak, budgetFrac, eveningGap, DEFICIT_RANGE, parseFoodQuery, pickServing, isPackUnit, offServings, portionHints } from '../core/nutrition.js';
import { cap, askClaudeJSON, saveFile, standalone, native, pushAvailable } from '../platform.js';
import { pageHead, delegate, aiAvailable, aiErrorText, aiImages } from './common.js';
import { go } from '../main.js';
import { weekBars, goalsFor, budgetFor, ampel } from './nutri-overview.js';
import { goalsSheet } from './goals.js';
import { openCamera, decodeBarcodeFile } from './camera.js';
import { canonicalGTIN, sameGTIN } from '../core/barcode.js';
import { remindLabel, remindText, erinnerungStand, erinnerungErlauben, planeJetzt } from '../core/erinnerungen.js';
import { essenVorschlaege, naehrwerteLesen } from '../core/erkennen.js';
import { haeufig, gesternFuer } from '../core/schnell.js';
import { fastenKarteHTML, fastenAktionen, fastenSichtbar } from './fasten.js';
import { zurEinkaufsliste, einkaufListe } from './einkauf.js';

const N = Object.fromEntries(NUTRIENTS.map(n => [n.k, n]));
const SRC = { manual: 'Manuell', catalog: 'Basiskatalog', own: 'Eigenes Lebensmittel', recipe: 'Rezept', barcode: 'Barcode', label: 'Etikett (KI gelesen, bestätigt)', device_photo: 'Foto (auf dem iPhone erkannt, von dir gewählt)', device_label: 'Etikett (auf dem iPhone gelesen, von dir geprüft)', ai_photo: 'KI-Foto (Schätzung)', ai_text: 'KI-Text (Schätzung)', web: 'Websuche (unbestätigt)', copy: 'Kopie' };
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
  return `<div class="grid4" style="margin-top:6px">${['kcal', 'protein', 'carbs', 'fat'].map(k => `<div class="tile metric"><b>${vals[k] == null ? '?' : fmtNum(vals[k], k === 'kcal' ? 0 : 1)}</b><span>${{ kcal: 'kcal', protein: 'Eiweiß g', carbs: 'KH g', fat: 'Fett g' }[k]}</span></div>`).join('')}</div>
    <p class="tiny" style="margin-top:4px">${['satfat', 'fiber', 'sugar', 'salt'].map(k => `${N[k].name}: ${fmtV(vals[k], k)}`).join(' · ')}</p>
    ${partialNote && unknown.length ? `<p class="tiny">Unbekannt (nicht als 0 gezählt): ${unknown.join(', ')}</p>` : ''}`;
}

/** Zahl fürs Eingabefeld: höchstens 2 Nachkommastellen, Komma, ohne Tausenderpunkt (wird so wieder eingelesen). */
const inNum = v => String(round(v, 2)).replace('.', ',');

/** Menge eintragen bzw. Eintrag bearbeiten. Zuerst in Portionen („1 Portion = 100 g“), umschaltbar auf Gramm;
 *  gespeichert wird immer die Menge in g bzw. ml, dazu die gewählte Portion (entry.portion), damit sie beim Bearbeiten bleibt. */
/** Trinkmenge eines Tages um d ml ändern (Getränke, die zum Wasser zählen). */
function trinkmenge(date, d) {
  if (!d) return;
  const m = store.get('metrics', date) || { id: date, date };
  store.put('metrics', { ...m, water_ml: Math.max(0, Math.min(15000, (m.water_ml || 0) + d)) });
}
export function amountSheet(food, { meal = 'snack', date = localDate(), entry = null, source = null, onSaved = null, prefer = null } = {}) {
  const snap = entry ? entry.food : snapshot(food);
  const servings = (entry ? entry.servings : food.servings) || [];
  const unit = snap.unit || 'g';
  const byWeight = unit === 'g' || unit === 'ml'; // alte Schnelleinträge zählen in „Portion“ ohne Grammangabe
  const opts = servings.filter((s, i, all) => s && Number(s.g) > 0 && all.findIndex(x => x?.g === s.g && x?.label === s.label) === i);
  let basis = entry?.portion?.g > 0 ? entry.portion : portionOf(opts);
  // Mengenwörter aus der Suche („1 Packung Schokolade“, „100 g …“): passende Portion vorwählen, nie eine Packungsgröße erfinden
  const want = !entry && prefer ? prefer : null;
  const hit = want?.unit ? pickServing(opts, want.unit) : null;
  if (hit) basis = hit;
  let mode = byWeight && (!entry || entry.portion) ? 'portion' : 'g';
  let amount = entry ? entry.amount : basis.g * (want?.count > 0 ? want.count : 1); // immer in g bzw. ml (bzw. der Einheit alter Einträge)
  if (want?.grams > 0 && byWeight) { mode = 'g'; amount = want.grams; }
  const packUnknown = !!(want?.unit && !hit && !want.grams && isPackUnit(want.unit));
  const gName = unit === 'ml' ? 'Milliliter' : 'Gramm';
  const sh = openSheet(`<div class="stack am">
    <div><b>${esc(snap.name)}</b>${snap.brand ? ` <span class="muted small">${esc(snap.brand)}</span>` : ''}<br><span class="tiny">Quelle: ${esc(snap.source || SRC[source] || '–')}${entry?.est ? ' · Schätzung' : ''}</span></div>
    ${byWeight ? `<div class="seg am-seg" role="group" aria-label="Menge angeben in"><button type="button" data-mode="portion">Portionen</button><button type="button" data-mode="g">${gName}</button></div>` : ''}
    <div class="am-qty"><button type="button" class="es-rnd" data-step="-1" aria-label="Weniger"><span class="am-minus" aria-hidden="true">−</span></button>
      <label class="am-field"><input class="input am-in" id="am-a" inputmode="decimal" autocomplete="off"><span id="am-u"></span></label>
      <button type="button" class="es-rnd" data-step="1" aria-label="Mehr">${icon('plus')}</button></div>
    ${byWeight ? '<p class="am-eq tnum" id="am-eq" aria-live="polite"></p>' : ''}
    ${opts.length > 1 ? `<div class="chips am-basis" role="group" aria-label="Portion wählen">${opts.map((s, i) => `<button type="button" class="chip" data-basis="${i}">${esc(s.label)} · ${fmtNum(s.g, 0)} ${unit}</button>`).join('')}</div>` : ''}
    <label class="field"><span>Mahlzeit</span><select class="input" id="am-m">${MEALS.map(m => `<option value="${m.k}" ${m.k === (entry?.meal || meal) ? 'selected' : ''}>${esc(mealName(m.k))}</option>`).join('')}</select></label>
    ${unit === 'ml' && !entry ? `<label class="switch"><span>Zur Trinkmenge zählen<br><span class="tiny">Wird zum Wasser von heute addiert</span></span><input type="checkbox" id="am-w" ${snap.kcal != null && snap.kcal * 100 / (snap.per || 100) <= 5 ? 'checked' : ''}></label>` : ''}
    <div id="am-n"></div>
    <div class="row" style="justify-content:space-between">${entry ? `<div class="row"><button class="btn ghost" data-del style="color:var(--err)">${icon('trash')}Löschen</button><button class="btn ghost" data-dup>${icon('copy')}Duplizieren</button></div>` : '<span></span>'}
      <button class="btn primary" data-ok>${icon('check')}${entry ? 'Speichern' : 'Eintragen'}</button></div></div>`, { title: entry ? 'Eintrag bearbeiten' : 'Menge' });
  const $ = q => sh.el.querySelector(q);
  const count = () => amount / basis.g;
  // Feld, Einheit und „1 Portion = 100 g“ aus amount/mode/basis schreiben
  const show = ({ field = true } = {}) => {
    if (field) $('#am-a').value = amount > 0 ? inNum(mode === 'portion' ? count() : amount) : '';
    const n = count();
    $('#am-u').textContent = mode === 'portion' ? portionNoun(basis.label, n) : unit;
    $('#am-a').setAttribute('aria-label', mode === 'portion' ? `Anzahl ${portionNoun(basis.label, 2)}` : `Menge in ${gName}`);
    sh.el.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode));
    sh.el.querySelectorAll('[data-basis]').forEach(b => { const s = opts[b.dataset.basis]; b.setAttribute('aria-pressed', s.g === basis.g && s.label === basis.label); });
    const one = `1 ${portionNoun(basis.label)} = ${fmtNum(basis.g, 1)} ${unit}`;
    if ($('#am-eq')) $('#am-eq').innerHTML = !(amount > 0) ? esc(one) : mode === 'portion' ? `= <b>${fmtNum(amount, 1)} ${unit}</b> <span class="muted">· ${esc(one)}</span>` : `= <b>${fmtNum(n, 2)} ${esc(portionNoun(basis.label, n))}</b> <span class="muted">· ${esc(one)}</span>`;
    const hints = [...(packUnknown && mode === 'portion' && basis.g === portionOf(opts).g ? ['Packungsgröße unbekannt – auf Gramm wechseln und das Gewicht von der Packung eingeben.'] : []), ...portionHints(snap, opts, amount, mode === 'portion' ? basis : null)];
    $('#am-n').innerHTML = amount > 0 ? hints.map(h => `<p class="note warn">${esc(h)}</p>`).join('') + nutrientTable(scale(snap, amount)) : '<p class="note warn">Bitte eine Menge größer 0 eingeben.</p>';
  };
  show();
  $('#am-a').oninput = () => { const v = parseNum($('#am-a').value); amount = v == null ? 0 : mode === 'portion' ? v * basis.g : v; show({ field: false }); };
  sh.el.addEventListener('click', e => {
    const m = e.target.closest('[data-mode]'); if (m) { mode = m.dataset.mode; show(); return; }
    const st = e.target.closest('[data-step]');
    if (st) { // Portionen in halben Schritten, Gramm in 10ern
      const d = Number(st.dataset.step), stp = mode === 'portion' ? 0.5 : byWeight ? 10 : 1;
      const cur = mode === 'portion' ? count() : amount, next = Math.max(stp, Math.round((cur + d * stp) / stp) * stp);
      amount = mode === 'portion' ? next * basis.g : next; show(); return;
    }
    const b = e.target.closest('[data-basis]'); if (b) { basis = opts[b.dataset.basis]; mode = 'portion'; amount = basis.g; show(); }
  });
  $('[data-ok]').onclick = () => {
    if (!(amount > 0) || amount > 5000) { toast(`Menge zwischen 0 und 5000 ${unit} eingeben.`, { type: 'err' }); return; }
    const m = $('#am-m').value;
    const portion = mode === 'portion' ? { label: basis.label, g: basis.g } : undefined;
    const doc = entry ? { ...entry, amount: round(amount, 1), meal: m, portion } : { id: uid('fl'), date, meal: m, food: snap, servings, amount: round(amount, 1), portion, source: source || food._src || 'catalog', est: !!food._est };
    if (!portion) delete doc.portion;
    // Getränke zur Trinkmenge: beim Eintragen auf Wunsch, beim Bearbeiten die Änderung nachziehen
    const wNeu = entry ? (entry.water_ml ? Math.round(amount) : 0) : $('#am-w')?.checked ? Math.round(amount) : 0;
    if (wNeu) doc.water_ml = wNeu; else delete doc.water_ml;
    trinkmenge(date, wNeu - (entry?.water_ml || 0));
    store.put('foodlog', doc); sh.close();
    toast(entry ? 'Gespeichert.' : `${snap.name} eingetragen.`, { type: 'ok' });
    onSaved?.(doc);
  };
  sh.el.querySelector('[data-del]')?.addEventListener('click', () => {
    const prev = store.del('foodlog', entry.id); sh.close();
    trinkmenge(entry.date || date, -(entry.water_ml || 0));
    toast('Eintrag gelöscht.', { action: { label: 'Rückgängig', run: () => { store.put('foodlog', prev, { keepTime: true }); trinkmenge(entry.date || date, entry.water_ml || 0); } } });
  });
  sh.el.querySelector('[data-dup]')?.addEventListener('click', () => { store.put('foodlog', { ...entry, id: uid('fl'), source: 'copy' }); trinkmenge(entry.date || date, entry.water_ml || 0); sh.close(); toast('Dupliziert.', { type: 'ok' }); });
}

// ------------------------------------------------------------------ Eigenes Lebensmittel anlegen (manuell / Etikett)
function foodForm(prefill = {}, { onSaved = null, title = 'Lebensmittel anlegen' } = {}) {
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
    // Feld = erste Portion; weitere vorgegebene (z. B. „1 Packung“ aus dem Barcode) bleiben erhalten
    out.servings = [...(sg > 0 ? [{ label: sl || 'Portion', g: sg }] : []), ...(prefill.servings || []).slice(1)]
      .filter((s, i, all) => s && Number(s.g) > 0 && all.findIndex(x => Math.abs(x.g - s.g) < 0.5) === i);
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
// Foto: mehrere Größen, Ausschnitte, gedreht und invertiert (camera.js); Ergebnis ist schon eine geprüfte GTIN
const decodeBarcode = file => decodeBarcodeFile(file);

/** Produktdaten vom STRIVON-Server (/konto/produkt/{gtin}, Quelle Open Food Facts) → Produkt, null (nicht gefunden)
 *  oder { error } (Server/Open Food Facts gerade nicht erreichbar). Geht über server.js: in der iOS-App also an die
 *  Server-Adresse mit Sitzung – ein relativer Abruf landete dort im App-Paket und fand nie etwas. */
async function serverProduct(code) {
  if (!standalone()) return null; // im Claude-Rahmen gibt es den Server nicht
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 15000);
  try {
    const { produkt } = await import('../server.js');
    const j = await produkt(code, { signal: ac.signal });
    return j?.found && (j.name || typeof j.kcal === 'number') ? j : null;
  } catch (e) {
    if (e?.code === 'gtin') return null;
    return { error: e?.code === 'rate_limited' ? 'rate_limited' : 'unavailable' };
  } finally { clearTimeout(t); }
}

let nativeScanner = true; // false, sobald die App-Version keinen nativen Scanner hat
/** iOS-App: nativer Scanner (AVFoundation). true = erledigt (Code, Eintippen, Abbruch); false = Web-Kamera nutzen. */
async function nativeScan(ctx) {
  let r;
  try { r = await (await import('../native.js')).barcodeScannen(); }
  catch (e) {
    if (e?.code === 'abgebrochen') return true;
    if (e?.code === 'kamera_verweigert') { barcodeSheet(ctx, null, 'Kamera nicht freigegeben. Erlaube sie unter iPhone-Einstellungen › STRIVON › Kamera – oder tippe die Nummer ein.'); return true; }
    if (e?.code === 'belegt') return true;
    if (e?.code === 'unavailable') nativeScanner = false;
    return false; // alles andere: still auf die Web-Kamera ausweichen
  }
  lastCamMode = 'barcode';
  if (r?.manuell) { barcodeSheet(ctx); return true; }
  const code = canonicalGTIN(r?.code, r?.typ);
  if (code) barcodeSheet(ctx, code);
  else barcodeSheet(ctx, null, `„${String(r?.code || '')}“ hat keine gültige Prüfziffer – bitte noch einmal scannen oder eintippen.`);
  return true;
}

function barcodeSheet(ctx, initial = null, warn = '') {
  const sh = openSheet(`<div class="stack">
    <p class="small muted">Kamera auf den Strichcode richten oder ein Foto auswählen. Die Erkennung läuft lokal auf deinem Gerät.</p>
    ${warn ? `<p class="note warn">${esc(warn)}</p>` : ''}
    <div class="row nowrap"><button class="btn primary grow" data-scan>${icon('barcode')}Barcode scannen</button><label class="btn icon" aria-label="Foto vom Barcode auswählen">${icon('upload')}<input type="file" accept="image/*" id="bc-f" hidden></label></div>
    <div class="row nowrap"><input class="input" id="bc-n" inputmode="numeric" placeholder="oder Nummer eintippen" maxlength="14" aria-label="Barcode-Nummer"><button class="btn" data-go>Suchen</button></div>
    <div id="bc-out" aria-live="polite"></div></div>`, { title: 'Barcode' });
  const out = sh.el.querySelector('#bc-out');
  const lookup = async raw => {
    const typed = String(raw).replace(/\D/g, '');
    const code = canonicalGTIN(typed); // UPC-E → UPC-A, GTIN-14 → EAN-13
    if (!code) { out.innerHTML = `<p class="note warn">„${esc(typed)}“ ist keine gültige GTIN/EAN (Prüfziffer). Bitte erneut scannen oder Nummer prüfen.</p>`; return; }
    // schon einmal angelegt (auch als UPC-A/EAN-13-Variante derselben Ware) → sofort Menge wählen
    const own = ownFoods().find(f => sameGTIN(f.gtin, code)) || (app.foods || []).find(f => sameGTIN(f.gtin, code));
    if (own) { sh.close(); amountSheet({ ...own, _src: 'own' }, { ...ctx, source: 'barcode' }); return; }
    out.innerHTML = '<p class="muted small">Suche Produkt in Open Food Facts …</p>';
    const res = await serverProduct(code);
    const off = res && !res.error ? res : null;
    if (off) {
      sh.close();
      foodForm({ name: off.name || '', brand: off.brand || null, gtin: code, unit: /ml/i.test(String(off.per || '')) ? 'ml' : 'g', ...Object.fromEntries(NUTRIENTS.map(n => [n.k, typeof off[n.k] === 'number' && off[n.k] >= 0 ? off[n.k] : null])),
        servings: offServings(off), source: 'Open Food Facts (Herstellerangaben, ODbL)',
        _note: `Gefunden in Open Food Facts (von Freiwilligen erfasste Herstellerangaben, Lizenz ODbL${off.quantity ? `, Packung ${off.quantity}` : ''}). Bitte mit der Verpackung abgleichen – leere Felder sind dort nicht angegeben.` },
      { title: 'Produkt prüfen', onSaved: f => amountSheet(f, { ...ctx, source: 'barcode' }) });
      return;
    }
    const canImg = native() || await aiImages();
    const why = res?.error === 'rate_limited' ? 'Gerade wurden sehr viele Produkte abgefragt – bitte gleich noch einmal versuchen oder das Produkt jetzt selbst anlegen.'
      : res?.error ? 'Die Produktdatenbank (Open Food Facts) war gerade nicht erreichbar. Erneut versuchen – oder das Produkt jetzt selbst anlegen:'
        : 'In Open Food Facts gibt es dazu noch keine Nährwerte. STRIVON erfindet keine Werte – leg es einmal an, danach erkennt der Scan es sofort:';
    out.innerHTML = `<div class="card raised stack"><p><b>${esc(code)}</b> ${res?.error ? 'konnte gerade nicht nachgeschlagen werden.' : 'ist noch nicht in deinen Lebensmitteln.'}</p>
      <p class="small muted">${esc(why)}</p>
      ${res?.error ? `<button class="btn block" data-again>${icon('refresh')}Erneut versuchen</button>` : ''}
      ${canImg ? `<button class="btn ${res?.error ? '' : 'primary '}block" data-lab>${icon('camera')}Nährwerttabelle fotografieren</button>` : ''}
      <button class="btn block" data-man>${icon('edit')}Manuell eintragen</button>
      ${aiAvailable() ? `<button class="btn ghost block" data-web>${icon('search')}Im Web nachschlagen (unbestätigt)</button>` : ''}</div>`;
    out.querySelector('[data-again]')?.addEventListener('click', () => lookup(code));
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
  const mode = startMode || lastCamMode;
  // iOS-App: Barcodes mit dem nativen Scanner (viel zuverlässiger als Einzelbilder in der Web-Ansicht)
  if (mode === 'barcode' && native() && nativeScanner && await nativeScan(ctx)) return;
  const canImg = native() || await aiImages(); // App: Erkennung auf dem iPhone; Web: nur mit Server-KI
  const asFile = b => b instanceof File ? b : new File([b], 'foto.jpg', { type: 'image/jpeg' });
  openCamera({
    mode, ai: canImg,
    onBarcodeMode: native() && nativeScanner ? () => nativeScan(ctx).then(ok => { if (!ok) cameraSheet(ctx, 'barcode', { gtin }); }) : undefined,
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
  if (native()) { sh.close(); return photoDevice(file, ctx); }
  if (!(await aiImages())) { sh.close(); barcodeSheet(ctx, null, 'Kein Barcode erkannt. Nummer eintippen – oder oben nach dem Lebensmittel suchen.'); return; }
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
      const g = canonicalGTIN(d);
      if (g) return barcodeSheet(ctx, g);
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
  if (native()) return labelDevice(file, gtin, ctx);
  if (!(await kiFoto())) { toast(WEB_FOTO); foodForm({ gtin }, { onSaved: f => amountSheet(f, { ...ctx, source: 'own' }) }); return; }
  return labelServer(file, gtin, ctx);
}
/** Etikett mit der Server-KI lesen (nur wenn eingerichtet; in der App „Genauer mit KI“). */
async function labelServer(file, gtin, ctx) {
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
    for (const it of items) { it._src = source; it.g0 ??= it.grams; if (it.match) continue; const c = rankMatches({ name: it.name, state: 'unknown' }, { own, foods: app.foods })[0]; if (c?.fit === 'gut') it.match = c.food; }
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
  // KI-Werte gelten für die ursprünglich geschätzte Menge (g0): geänderte Gramm skalieren die Werte mit
  const base = it.g0 > 0 ? it.g0 : it.grams;
  const per = base > 0 ? 100 / base : 0;
  const f = { id: uid('aif'), name: it.name, per: 100, unit: 'g', source: `${SRC[it._src] || SRC.ai_text} – KI-Notfallschätzung, keine Datenbank` };
  for (const k of ['kcal', 'protein', 'carbs', 'fat']) f[k] = typeof it[k] === 'number' && per ? round(it[k] * per, 2) : null;
  return snapshot(f);
}
function itemVals(it) { return scale(itemSnap(it), it.grams || 0); }

export function mealNow() { const h = new Date().getHours(); return h < 10 ? 'breakfast' : h < 14 ? 'lunch' : h < 20 ? 'dinner' : 'snack'; }
/** Fotomodus: mehrstufige Analyse (js/views/mealscan.js) – KI erkennt, Datenbank liefert, Code rechnet. Nichts wird ohne Bestätigung eingetragen. */
async function photoAI(file, ctx = { date: localDate(), meal: mealNow() }) {
  if (native()) return photoDevice(file, ctx); // App: kostenlos auf dem iPhone, Server-KI nur auf Wunsch
  if (!(await kiFoto())) { toast(WEB_FOTO); return; }
  return photoServer(file, ctx);
}
/** Mehrstufige Server-Analyse (KI erkennt, Datenbank liefert, Code rechnet). */
async function photoServer(file, ctx) {
  const { analyzeMeal } = await import('./mealscan.js');
  return analyzeMeal([file], ctx, { onBarcode: () => cameraSheet(ctx, 'barcode'), onRetake: () => cameraSheet(ctx, 'meal') });
}
// ------------------------------------------------------------------ Erkennung auf dem iPhone (Apple Vision): kostenlos, ohne Server, das Foto bleibt auf dem Gerät
const DEVICE_NOTE = 'Erkennung auf deinem iPhone · Vorschlag, bitte prüfen';
const WEB_FOTO = 'Essen und Nährwerttabellen per Foto gehen hier noch nicht – Barcode und Suche gehen sofort.';
const UPDATE_APP = 'Diese App-Version kann das noch nicht – bitte STRIVON aktualisieren. Suche und Barcode gehen sofort.';
/** Server-KI mit Bildern erreichbar? Nur dann gibt es „Genauer mit KI“. */
const kiFoto = async () => aiAvailable() && await aiImages();
async function bildBase64(file, max) {
  const b = new Uint8Array(await (await shrinkImage(file, max, 0.85)).blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
const deviceFehler = e => (e?.code === 'unavailable' ? UPDATE_APP : e?.message || 'Das Foto konnte nicht ausgewertet werden.');

/** Vorschläge → Lebensmittel: Katalog-ID direkt, sonst eigene/Katalog/USDA über den Datenbank-Abgleich. */
async function vorschlagFoods(vs) {
  await loadFoods();
  const pool = allFoods();
  let usda = null;
  if (vs.some(v => !v.id && v.en)) { try { usda = await (await import('./mealscan.js')).loadUSDA(); } catch { usda = null; } }
  const { rankMatches } = await import('../core/mealcalc.js');
  const src = { own: ownFoods().map(f => ({ ...f, db: 'own' })), foods: app.foods, usda };
  return vs.map(v => {
    let food = v.id ? pool.find(f => f.id === v.id && f._src === 'catalog') : null;
    if (!food) {
      const c = rankMatches({ name: v.de, query_en: v.en || '', state: v.state }, src, 1)[0];
      if (c && c.fit !== 'schwach') food = c.db === 'usda' ? { ...c.food, name: v.de, source: `${c.food.source} – ${c.food.name}`, _src: 'catalog' } : { ...c.food, _src: c.db === 'own' ? 'own' : 'catalog' };
    }
    return { ...v, food: food || null };
  });
}

/** Essensfoto in der App: Vision schlägt vor, du wählst, dann die gewohnte Mengenauswahl. */
async function photoDevice(file, ctx = { date: localDate(), meal: mealNow() }) {
  let closed = false;
  const sh = openSheet('<div class="stack ed" id="ed"><p class="muted" aria-live="polite">Erkenne das Essen …</p></div>', { title: 'Essen erkennen', onClose: () => { closed = true; } });
  const root = sh.el.querySelector('#ed');
  let r;
  try {
    const { essenErkennen } = await import('../native.js');
    r = essenVorschlaege((await essenErkennen(await bildBase64(file, 1024)))?.labels);
  } catch (e) {
    sh.close();
    if (e?.code === 'unavailable' && await kiFoto()) return photoServer(file, ctx);
    toast(deviceFehler(e), { type: 'err' }); return;
  }
  const [items, ki] = await Promise.all([vorschlagFoods(r.vorschlaege), kiFoto()]);
  if (closed) return;
  const sub = it => {
    const f = it.food; if (!f) return 'antippen zum Suchen';
    const p = portionOf(f.servings), same = normalize(f.name).startsWith(normalize(it.de));
    return `${same ? '' : `${esc(f.name)} · `}${f.kcal != null ? `${fmtNum(f.kcal * p.g / (f.per || 100), 0)} kcal` : 'kcal ?'} · 1 ${esc(portionNoun(p.label))} = ${fmtNum(p.g, 0)} ${f.unit || 'g'}`;
  };
  const leer = !items.length;
  root.innerHTML = `${leer ? `<p>${r.essen ? 'Essen erkannt – aber nicht sicher, was genau. Such es kurz:' : 'Auf dem Foto ist kein Essen zu erkennen. Das ganze Gericht von oben und hell fotografieren.'}</p>`
      : `<p class="label">Erkannt:</p><div class="list">${items.map((it, i) => `<button class="li" data-i="${i}"><span class="grow"><span class="ttl">${esc(it.de)}</span><br><span class="sub">${sub(it)}</span></span>${icon(it.food ? 'plus' : 'search')}</button>`).join('')}</div>`}
    <button class="btn block" data-a="search">${icon('search')}${leer ? (r.suchbegriff ? `„${esc(r.suchbegriff)}“ suchen` : 'Suchen') : 'Nichts davon – suchen'}</button>
    ${leer && !r.essen ? `<button class="btn ghost block" data-a="retake">${icon('camera')}Neues Foto</button>` : ''}
    ${ki ? `<button class="btn ghost block" data-a="ki">${icon('spark')}Genauer mit KI</button>` : ''}
    <p class="tiny muted">${icon('lock')}${DEVICE_NOTE}</p>`;
  root.onclick = e => {
    const b = e.target.closest('[data-i]');
    if (b) {
      const it = items[Number(b.dataset.i)]; sh.close();
      if (it.food) amountSheet(it.food, { ...ctx, source: 'device_photo' }); else addSheet(ctx, { q: it.de });
      return;
    }
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    sh.close();
    if (a === 'search') addSheet(ctx, { q: r.suchbegriff });
    else if (a === 'retake') cameraSheet(ctx, 'meal');
    else if (a === 'ki') photoServer(file, ctx);
  };
}

/** Nährwerttabelle in der App: Texterkennung auf dem iPhone → kurzes Formular → eigenes Lebensmittel → Menge. */
async function labelDevice(file, gtin, ctx) {
  const sh = openSheet('<p class="muted" aria-live="polite">Lese die Nährwerttabelle …</p>', { title: 'Nährwerttabelle' });
  let r;
  try {
    const { textErkennen } = await import('../native.js');
    r = naehrwerteLesen((await textErkennen(await bildBase64(file, 2048)))?.zeilen);
  } catch (e) {
    sh.close();
    if (e?.code === 'unavailable' && await kiFoto()) return labelServer(file, gtin, ctx);
    toast(deviceFehler(e), { type: 'err' }); return;
  }
  sh.close();
  labelForm(r, { gtin, ctx, ki: await kiFoto(), onKI: () => labelServer(file, gtin, ctx) });
}

const LF_KEYS = ['kcal', 'fat', 'satfat', 'carbs', 'sugar', 'fiber', 'protein', 'salt'];
function labelForm(r, { gtin = null, ctx, ki = false, onKI = null }) {
  const unit = r.einheit === 'ml' ? 'ml' : 'g';
  const gelesen = LF_KEYS.filter(k => r.je100[k] != null).length;
  const sicher = new Set(r.sicher), kleiner = new Set(r.kleiner);
  const feld = k => {
    const v = r.je100[k], pruefen = v != null && !sicher.has(k);
    const name = k === 'kcal' ? 'Kalorien (kcal)' : k === 'satfat' ? 'davon gesättigt (g)' : k === 'sugar' ? 'davon Zucker (g)' : `${N[k].name} (g)`;
    return `<label class="field${pruefen || v == null ? ' lf-check' : ''}"><span>${esc(name)}${pruefen ? ' <b class="lf-q">prüfen</b>' : ''}${kleiner.has(k) ? ` <span class="muted">(Etikett: &lt; ${fmtNum(v, 2)})</span>` : ''}</span>
      <input class="input" name="${k}" inputmode="decimal" placeholder="${v == null ? 'nicht gelesen' : ''}" value="${v == null ? '' : fmtNum(v, 2)}"></label>`;
  };
  const sh = openSheet(`<form class="stack lf" id="lf" novalidate>
    <p class="tiny muted">${icon('lock')}${gelesen ? `${DEVICE_NOTE} – ${gelesen} von 8 Werten gelesen.` : 'Keine Werte sicher erkannt – Tabelle gerade, nah und hell fotografieren oder Werte abtippen.'}</p>
    ${r.hinweise.length ? `<div class="note warn">${r.hinweise.map(h => `<p>${esc(h)}</p>`).join('')}</div>` : ''}
    <label class="field"><span>Name *</span><input class="input" name="name" required maxlength="120" placeholder="z. B. Haferriegel Schoko" autocomplete="off"></label>
    <p class="label">Je 100 ${unit}</p>
    <div class="lf-grid">${LF_KEYS.map(feld).join('')}</div>
    <label class="field"><span>Portion in ${unit} (optional)</span><input class="input" name="sg" inputmode="decimal" placeholder="z. B. 30" value="${r.portion_g ? fmtNum(r.portion_g, 0) : ''}"></label>
    <div id="lf-warn" aria-live="polite"></div>
    <button class="btn primary">${icon('check')}Speichern und Menge wählen</button>
    ${ki && onKI ? `<button type="button" class="btn ghost" data-ki>${icon('spark')}Genauer mit KI</button>` : ''}</form>`, { title: 'Nährwerte prüfen' });
  const form = sh.el.querySelector('#lf');
  const read = () => {
    const fd = new FormData(form);
    const out = { id: uid('food'), name: String(fd.get('name') || '').trim(), brand: null, gtin: gtin && validGTIN(gtin) ? gtin : null, per: 100, unit, source: SRC.device_label };
    for (const k of LF_KEYS) { const v = parseNum(fd.get(k)); out[k] = v == null || v < 0 ? null : v; }
    const sg = parseNum(fd.get('sg'));
    out.servings = sg > 0 && sg <= 2000 ? [{ label: 'Portion', g: sg }] : [];
    return out;
  };
  // Nur ein Sheet gleichzeitig: Rückfragen stehen darum direkt im Formular statt in einem Dialog
  const warnEl = sh.el.querySelector('#lf-warn');
  let ohneKcal = false, gewarnt = '';
  const zeigeHinweise = () => { warnEl.innerHTML = plausibility(read()).map(m => `<p class="note warn">${esc(m)}</p>`).join(''); };
  form.addEventListener('input', () => { gewarnt = ''; zeigeHinweise(); });
  sh.el.querySelector('[data-ki]')?.addEventListener('click', () => { sh.close(); onKI(); });
  form.addEventListener('click', e => {
    const est = e.target.closest('[data-est]');
    if (est) { form.querySelector('[name="kcal"]').value = est.dataset.est; zeigeHinweise(); return; }
    if (e.target.closest('[data-nokcal]')) { ohneKcal = true; form.requestSubmit(); }
  });
  form.onsubmit = e => {
    e.preventDefault();
    const x = read();
    if (!x.name) { toast('Bitte einen Namen eingeben.', { type: 'err' }); form.querySelector('[name="name"]').focus(); return; }
    if (x.kcal == null && !ohneKcal) {
      // Kalorien fehlen: nachfragen und aus Fett/Kohlenhydraten/Eiweiß vorschlagen – nie still 0
      const est = x.fat != null && x.carbs != null && x.protein != null ? Math.round(9 * x.fat + 4 * x.carbs + 4 * x.protein + 2 * (x.fiber || 0)) : null;
      warnEl.innerHTML = `<div class="note warn lf-ask"><p><b>Die Kalorien fehlen.</b> Bitte vom Etikett abtippen${est != null ? ` – aus Fett, Kohlenhydraten und Eiweiß ergeben sich etwa ${est} kcal je 100 ${unit}` : ''}.</p>
        <div class="row" style="gap:6px;margin-top:6px">${est != null ? `<button type="button" class="btn small" data-est="${est}">${est} kcal übernehmen</button>` : ''}<button type="button" class="btn small ghost" data-nokcal>Ohne kcal speichern</button></div></div>`;
      form.querySelector('[name="kcal"]').focus();
      return;
    }
    const w = plausibility(x), key = w.join('|');
    if (w.length && gewarnt !== key) { gewarnt = key; zeigeHinweise(); warnEl.insertAdjacentHTML('beforeend', '<p class="tiny">Bitte prüfen – noch einmal tippen speichert trotzdem.</p>'); return; }
    const saved = store.put('foods', x);
    sh.close();
    toast('Lebensmittel gespeichert.', { type: 'ok' });
    amountSheet({ ...saved, _src: 'own' }, { ...ctx, source: 'device_label' });
  };
  return sh;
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

// ------------------------------------------------------------------ Hinzufügen-Sheet: oben Suche, darunter Kamera – sonst nichts
async function addSheet(ctx, { q: start = '' } = {}) {
  await loadFoods();
  const favs = new Set(prefs().foodFavorites || []);
  const sh = openSheet(`<div class="stack es-add">
    <input class="input" type="search" id="as-q" placeholder="Lebensmittel suchen" aria-label="Lebensmittel suchen" autocomplete="off" enterkeyhint="search">
    <button class="es-cam" data-a="camera">${icon('camera')}<span><b>Kamera</b><small>Barcode · Nährwerttabelle · Essen</small></span>${icon('right')}</button>
    <div id="as-list"></div></div>`, { title: `Hinzufügen · ${mealName(ctx.meal)}` });
  const list = sh.el.querySelector('#as-list');
  // „1 Packung Schokolade“: Zeile zeigt die passende Portion (Tafel/Packung) statt der kleinsten
  const wantOf = () => parseFoodQuery(sh.el.querySelector('#as-q')?.value || '');
  const rowF = f => { const p = pickServing(f.servings, wantOf().unit) || portionOf(f.servings); return `<button class="li" data-fid="${esc(f.id)}"><span class="grow"><span class="ttl">${esc(f.name)}</span>${favs.has(f.id) ? ' ★' : ''}<br><span class="sub">${f.kcal != null ? `${fmtNum(f.kcal * p.g / (f.per || 100), 0)} kcal` : 'kcal ?'} · 1 ${esc(portionNoun(p.label))} = ${fmtNum(p.g, 0)} ${f.unit || 'g'}${f.brand ? ' · ' + esc(f.brand) : ''}${f._src === 'own' ? ' · Eigenes' : f._src === 'recipe' ? ' · Rezept' : ''}</span></span>${icon('plus')}</button>`; };
  const pool = allFoods();
  const draw = () => {
    const q = sh.el.querySelector('#as-q').value.trim();
    if (!q) {
      const rec = recentFoods();
      const fav = pool.filter(f => favs.has(f.id));
      list.innerHTML = `${fav.length ? `<p class="label">Favoriten</p><div class="list">${fav.map(rowF).join('')}</div>` : ''}
        ${rec.length ? `<p class="label" style="margin-top:8px">Zuletzt</p><div class="list">${rec.map(e => `<button class="li" data-recent="${esc(e.id)}"><span class="grow"><span class="ttl">${esc(e.food.name)}</span><br><span class="sub">zuletzt ${e.portion ? `${fmtNum(e.amount / e.portion.g, 2)} ${esc(portionNoun(e.portion.label, e.amount / e.portion.g))} · ` : ''}${fmtNum(e.amount, 0)} ${e.food.unit || 'g'}</span></span>${icon('plus')}</button>`).join('')}</div>` : ''}`;
      return;
    }
    const res = searchFoods(q, pool, 40);
    list.innerHTML = res.length ? `<div class="list">${res.map(rowF).join('')}</div><p class="tiny" style="margin-top:8px">${esc(app.foodSource?.label || 'Basiskatalog: generische Durchschnittswerte')}</p>`
      : `<p class="muted small">Kein Treffer für „${esc(q)}“.</p><div class="row" style="gap:6px;margin-top:8px"><button class="btn small" data-a="manual">${icon('edit')}Selbst anlegen</button>${aiAvailable() ? `<button class="btn small" data-a="text">${icon('spark')}Von der KI auswerten</button>` : ''}</div>`;
  };
  if (start) sh.el.querySelector('#as-q').value = start;
  draw();
  sh.el.querySelector('#as-q').oninput = draw;
  sh.el.addEventListener('click', e => {
    const f = e.target.closest('[data-fid]');
    if (f) { const food = pool.find(x => x.id === f.dataset.fid), want = wantOf(); sh.close(); amountSheet(food, { ...ctx, source: food._src, prefer: want }); return; }
    const r = e.target.closest('[data-recent]');
    if (r) { const en = store.get('foodlog', r.dataset.recent); sh.close(); amountSheet({ ...en.food, servings: en.portion ? [en.portion, ...(en.servings || [])] : en.servings, _src: en.source }, { ...ctx, source: en.source }); return; }
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    const q = sh.el.querySelector('#as-q').value.trim();
    sh.close();
    if (a === 'camera') cameraSheet(ctx);
    else if (a === 'manual') foodForm({ name: q }, { onSaved: food => amountSheet(food, { ...ctx, source: 'own' }) });
    else if (a === 'text') textAI(q, ctx);
  });
  setTimeout(() => sh.el.querySelector('#as-q')?.focus(), 60);
}

// ------------------------------------------------------------------ Tagesansicht „Essen“
// Gestaltung „Tagesprotokoll“: typografisch wie Training – Werkzeugzeile · Tag als große Überschrift · Wochensäulen ·
// große Restzahl mit Tagesband (Mahlzeiten als Abschnitte, Bewegung schraffiert) · Nährwerte als Zahlenspalten mit Linien ·
// Wasser-Pegel · Nahrungsergänzung · Mahlzeiten als Zeitleiste mit allen Einträgen · schwebender „+“-Knopf.
// Aufteilung des Tagesziels, solange keine eigenen Mahlzeit-Ziele gesetzt sind (in den Essen-Einstellungen änderbar).
const MEAL_SPLIT = { breakfast: 0.3, lunch: 0.4, dinner: 0.25, snack: 0.05 };
// Richtwerte, solange keine eigenen gesetzt sind: Ballaststoffe 30 g (DGE, Erwachsene); Zucker höchstens 10 % der Energie (WHO, freier Zucker).
const FIBER_REF = 30, SUGAR_REF_SHARE = 0.10;
const mealCfg = () => store.meta('mealSettings', {}) || {};
function mealName(k) { return mealCfg()[k]?.name || MEALS.find(m => m.k === k)?.name || k; }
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
/** Große Überschrift: Heute · Gestern · Wochentag (diese Woche) · sonst „14. Dez.“ (das volle Datum steht darüber). */
function bigDay(date) {
  const t = localDate();
  if (date === t || date === addDays(t, -1)) return dayTitle(date);
  return parseLocalDate(date).toLocaleDateString('de-DE', date >= addDays(t, -6) ? { weekday: 'long' } : { day: 'numeric', month: 'short' });
}
const plural = (n, one, many) => `${fmtNum(n, 0)} ${n === 1 ? one : many}`;

/** Im Defizit der kurze, ehrliche Hinweis (das Budget selbst steht in der Zahlenzeile darüber). Nichts wird gesperrt. */
function budgetFootHTML(b, eaten, es, date) {
  if (!b?.goal) return '';
  const isToday = date === localDate(), parts = [];
  if (b.deficit) {
    parts.push(`<p class="es-defnote">Gesundes Defizit: ${DEFICIT_RANGE[0]}–${DEFICIT_RANGE[1]} kcal unter deinem Bedarf – so kommst du ans Ziel ohne Heißhunger-Attacken.${b.credited > 0 ? '' : ` <button type="button" class="linklike" data-act="budget">Mehr</button>`}</p>`);
    if (b.deficit.big) parts.push(`<p class="es-defnote big">Großes Defizit: Dein Ziel liegt rund ${fmtNum(Math.round(b.deficit.planned / 50) * 50, 0)} kcal unter deinem geschätzten Bedarf.</p>`);
    const gap = isToday ? eveningGap(b, eaten, { entries: es.length }) : null;
    if (gap) parts.push(`<p class="es-defnote big">Noch ${fmtNum(gap, 0)} kcal offen – falls das alles war, wird dein Defizit heute sehr groß. Eine kleine, eiweißreiche Mahlzeit passt noch.</p>`);
  }
  return parts.length ? `<div class="es-kfoot">${parts.join('')}</div>` : '';
}

/**
 * Tagesband: ein waagrechtes Band über das Budget, jede Mahlzeit ein eigener Abschnitt (durch Fugen getrennt), Farbe als
 * Ampel relativ zum Budget. Der Teil des Budgets, der aus Bewegung stammt, ist schraffiert; was über das Budget geht, ragt
 * rot schraffiert hinaus. Ohne Ziel füllen die Mahlzeiten das Band anteilig.
 */
function bandHTML(es, eaten, { goal = null, budget = null, credited = 0 } = {}) {
  const max = Math.max(budget || 0, eaten, 1), pct = v => `${(Math.max(0, v) / max * 100).toFixed(2)}%`;
  const frac = budget ? budgetFrac(eaten, budget) : 0, parts = [], said = [];
  let x = 0;
  for (const m of MEALS) {
    const k = totals(es.filter(e => e.meal === m.k)).kcal.value ?? 0;
    if (k <= 0) continue;
    said.push(`${mealName(m.k)} ${fmtNum(k, 0)}`);
    const inside = budget ? Math.max(0, Math.min(k, budget - x)) : k;
    if (inside > 0) parts.push(`<i class="es-seg" style="left:${pct(x)};width:${pct(inside)}"></i>`);
    if (k - inside > 0) parts.push(`<i class="es-seg over" style="left:${pct(x + inside)};width:${pct(k - inside)}"></i>`);
    x += k;
  }
  const move = budget && credited > 0 && goal ? `<span class="es-move" style="left:${pct(goal)};width:${pct(budget - goal)}"></span><span class="es-tick" style="left:${pct(goal)}"></span>` : '';
  const end = budget && eaten > budget ? `<span class="es-tick end" style="left:${pct(budget)}"></span>` : '';
  const label = `${said.length ? `Mahlzeiten: ${said.join(', ')} kcal` : 'Noch nichts gegessen'}${budget ? `; Budget ${fmtNum(budget, 0)} kcal${credited > 0 ? `, davon ${fmtNum(credited, 0)} durch Bewegung` : ''}` : ''}`;
  return `<div class="es-band" role="img" aria-label="${esc(label)}" style="--seg:${budget ? ampel(frac) : 'var(--ink)'}">${move}${parts.join('')}${end}</div>`;
}

function kcalCardHTML(t, goals, es, b, date) {
  const eaten = t.kcal.value ?? 0, goal = goals.kcal || null, part = t.kcal.partial && es.length;
  if (!goal) {
    return `<section class="es-sum" aria-label="Kalorien">
      <div class="es-big"><b class="tnum">${part ? '≥' : ''}${fmtNum(eaten, 0)}</b><span class="es-unit">kcal<br>gegessen</span></div>
      ${bandHTML(es, eaten)}
      <div class="es-sumrow"><span class="es-stat"><span class="es-ml">Ziel</span><b>noch keins</b></span>
        <button class="btn small" data-act="goals">${icon('flag')}Ziel festlegen</button></div></section>`;
  }
  // Budget = Ziel + Bewegung: Ampel relativ zum Budget, drüber rot – gesperrt wird nichts.
  const budget = b?.budget || goal, left = budget - eaten, over = left < 0, what = b?.credited > 0 ? 'Budget' : 'Ziel';
  const big = over ? fmtNum(-left, 0) : `${part ? '≤' : ''}${fmtNum(left, 0)}`;
  const budgetBtn = `<button type="button" class="es-stat es-budget" data-act="budget" aria-label="${b?.credited > 0 ? `Budget erklärt: ${fmtNum(b.goal, 0)} Ziel plus ${fmtNum(b.credited, 0)} Bewegung gleich ${fmtNum(budget, 0)} kcal` : `Kalorienziel ${fmtNum(budget, 0)} kcal – erklärt`}">
      <span class="es-ml">${b?.credited > 0 ? (date === localDate() ? 'Budget heute' : 'Budget') : 'Ziel'}${icon('info', 'width="13" height="13"')}</span><b class="tnum">${fmtNum(budget, 0)}</b>
      <small class="tnum">${b?.credited > 0 ? `${fmtNum(b.goal, 0)} Ziel + ${fmtNum(b.credited, 0)} Bewegung` : b?.on === false ? 'Bewegung nicht angerechnet' : 'plus Bewegung, sobald welche da ist'}</small></button>`;
  return `<section class="es-sum${over ? ' over' : ''}" aria-label="Kalorien">
    <div class="es-big" role="img" aria-label="${over ? `${fmtNum(-left, 0)} kcal über dem ${what}` : `${part ? 'höchstens ' : ''}${fmtNum(left, 0)} kcal übrig`}"><b class="tnum">${big}</b><span class="es-unit">kcal<br>${over ? 'über' : 'übrig'}</span></div>
    ${bandHTML(es, eaten, { goal: b?.goal || goal, budget, credited: b?.credited || 0 })}
    <div class="es-sumrow"><span class="es-stat"><span class="es-ml">Gegessen</span><b class="tnum">${part ? '≥' : ''}${fmtNum(eaten, 0)}</b><small>${plural(es.length, 'Eintrag', 'Einträge')}</small></span>${budgetBtn}</div>
    ${budgetFootHTML(b, eaten, es, date)}</section>`;
}

/** Erklärung zum Budget: Ziel, Bewegung (Quelle), Budget, Regeln – ehrlich, ohne Diagnose. */
function budgetSheet(date) {
  const goals = goalsFor(date), b = budgetFor(date, goals), eaten = totals(entriesFor(date)).kcal.value ?? 0;
  if (!b.goal) return;
  const src = b.source === 'health' ? `aktive Energie${native() ? ' aus Apple Health' : ''}` : b.source === 'training' ? `${b.trainings} ${b.trainings === 1 ? 'Training' : 'Trainings'} mit Verbrauch` : 'noch nichts';
  const row = (l, v, sub = '') => `<li class="row between nowrap" style="gap:12px;padding:8px 0;border-bottom:1px solid var(--line)"><span>${l}${sub ? `<br><span class="tiny">${sub}</span>` : ''}</span><b class="tnum" style="white-space:nowrap">${v}</b></li>`;
  const left = (b.budget || b.goal) - eaten;
  openSheet(`<ul style="list-style:none;margin:0;padding:0">
      ${row('Kalorienziel', `${fmtNum(b.goal, 0)} kcal`, goals.dayType ? (goals.dayType === 'rest' ? 'Ruhetag' : 'Trainingstag') : '')}
      ${row('+ Bewegung', b.on ? `${fmtNum(b.credited, 0)} kcal` : 'aus', b.on ? `Quelle: ${src}` : 'Anrechnen ist ausgeschaltet')}
      ${row(`= Budget ${date === localDate() ? 'heute' : 'an dem Tag'}`, `${fmtNum(b.budget, 0)} kcal`)}
      ${row('Gegessen', `${fmtNum(eaten, 0)} kcal`)}
      ${row(left < 0 ? 'Drüber' : 'Übrig', `${fmtNum(Math.abs(left), 0)} kcal`)}
    </ul>
    <p class="small" style="margin-top:12px">Was du dich bewegst, darfst du zusätzlich essen. Gezählt wird die aktive Energie des Tages oder – wenn sie größer ist – die Summe deiner Trainings mit Verbrauch, <b>nie beides</b>: Trainings von Uhr oder Garmin stecken in der aktiven Energie schon drin.</p>
    <p class="small muted" style="margin-top:8px">Das Tagesband wird ab 80 % deines Budgets rot, der schraffierte Teil ist das, was Bewegung dazugibt; drüber ist nicht gesperrt. Verbrauchswerte von Uhren und Apps sind selbst Schätzungen und eher zu hoch – stockt das Abnehmen, iss nicht jede verbrannte Kalorie wieder auf.</p>
    ${b.deficit ? `<p class="note" style="margin-top:10px"><b>Gesundes Defizit: ${DEFICIT_RANGE[0]}–${DEFICIT_RANGE[1]} kcal</b> unter deinem Bedarf – so kommst du ans Ziel ohne Heißhunger-Attacken. ${b.deficit.planned ? `Dein Ziel liegt rund ${fmtNum(Math.round(b.deficit.planned / 50) * 50, 0)} kcal unter deinem geschätzten Bedarf${b.deficit.big ? ' – das ist ein großes Defizit' : ''}.` : ''}</p>` : ''}
    <p class="tiny" style="margin-top:10px">Allgemeine Faustregeln, keine Ernährungs- oder medizinische Beratung. Ein- und ausschalten: Zahnrad → Ziele &amp; Anzeige → „Verbrannte Kalorien anrechnen“.</p>`, { title: 'Dein Kalorienbudget' });
}

/** Nährwerte als Zahlenspalten: oben Eiweiß · Kohlenhydrate · Fett groß, darunter Ballaststoffe · Zucker kleiner; je eine
 *  dünne Linie in der Farbe des Nährstoffs (ohne Ziel gestrichelt, Zucker über dem Richtwert rot). */
function tilesHTML(t, goals, es, p) {
  if (p.showMacros === false) return '';
  const xg = extraGoals(goals), v = k => t[k]?.value ?? 0;
  const col = ({ k, name, c, goal, max = false, ref = false, minor = false }) => {
    // Hauptzahl = was noch fehlt (bzw. bis zur Obergrenze noch geht); darüber „X g über“ – rot nur bei Obergrenzen (Zucker)
    const val = v(k), part = t[k]?.partial && es.length, frac = goal ? Math.min(1, val / goal) : 0;
    const left = goal ? goal - val : null, past = goal && left < 0, over = max && past;
    const num = `${part ? '≥' : ''}${fmtNum(val, 0)}`;
    const big = !goal ? `${num}<small> g</small>` : past ? `${fmtNum(-left, 0)}<small> g über</small>` : `<small>noch </small>${part ? '≤' : ''}${fmtNum(left, 0)}<small> g</small>`;
    const kind = max ? 'höchstens' : ref ? 'Richtwert' : 'Ziel';
    const say = !goal ? `${num} g gegessen, kein Ziel` : past ? `${fmtNum(-left, 0)} g über ${max ? 'der Obergrenze' : 'dem Ziel'} (${num} von ${fmtNum(goal, 0)} g)` : `noch ${part ? 'höchstens ' : ''}${fmtNum(left, 0)} g bis ${max ? 'zur Obergrenze' : 'zum Ziel'} (${num} von ${kind} ${fmtNum(goal, 0)} g)`;
    return `<div class="es-mac${minor ? ' minor' : ''}${past ? ' past' : ''}${over ? ' over' : ''}${goal ? '' : ' nogoal'}" style="--c:${c}" role="group" aria-label="${esc(name)}: ${say}">
      <span class="es-ml">${esc(name)}</span><b class="tnum">${big}</b><span class="es-line" aria-hidden="true"><i style="width:${(frac * 100).toFixed(1)}%"></i></span><span class="es-of tnum">${goal ? `${num} von ${max ? '≤ ' : ''}${fmtNum(goal, 0)} g` : 'kein Ziel'}</span></div>`;
  };
  const refNote = xg.fiber.ref || xg.sugar?.ref;
  return `<section class="es-nutr" aria-label="Nährwerte">
    <div class="es-macros">${col({ k: 'protein', name: 'Eiweiß', c: 'var(--m-protein)', goal: goals.protein })}${col({ k: 'carbs', name: 'Kohlenhydrate', c: 'var(--m-carbs)', goal: goals.carbs })}${col({ k: 'fat', name: 'Fett', c: 'var(--m-fat)', goal: goals.fat })}</div>
    <div class="es-macros two">${col({ k: 'fiber', name: 'Ballaststoffe', c: 'var(--es-fiber)', goal: xg.fiber.v, ref: xg.fiber.ref, minor: true })}${col({ k: 'sugar', name: 'Zucker', c: 'var(--es-sugar)', goal: xg.sugar?.v, max: true, ref: xg.sugar?.ref, minor: true })}</div>
    ${refNote ? `<p class="tiny es-refnote">Richtwerte: ${[xg.fiber.ref ? 'Ballaststoffe 30 g (DGE)' : '', xg.sugar?.ref ? 'Zucker ≤ 10 % der kcal (WHO)' : ''].filter(Boolean).join(' · ')}. <button class="linklike" data-act="mealset">Ändern</button></p>` : ''}</section>`;
}

function entryRow(e, p) {
  const v = scale(e.food, e.amount), energy = p.showEnergy !== false, hit = allergyHit(e.food.name);
  const amount = `${e.portion?.g > 0 ? `${fmtNum(e.amount / e.portion.g, 2)} ${esc(portionNoun(e.portion.label, e.amount / e.portion.g))} · ` : ''}${fmtNum(e.amount, e.amount < 10 ? 1 : 0)} ${esc(e.food.unit || 'g')}`;
  const kcal = v.kcal == null ? '?' : fmtNum(v.kcal, 0);
  return `<button type="button" class="es-item" data-entry="${esc(e.id)}" aria-label="${esc(e.food.name)}, ${amount.replace(/<[^>]+>/g, '')}${energy ? `, ${kcal} kcal` : ''}${e.est ? ', Schätzung' : ''} – bearbeiten">
    <span class="es-iname">${esc(e.food.name)}</span><span class="es-isub">${amount}${e.est ? ' · Schätzung' : ''}${hit ? ` · <span class="es-warn">Allergie-Stichwort „${esc(hit)}“?</span>` : ''}</span>
    ${energy ? `<b class="es-ik tnum">${kcal}</b>` : ''}</button>`;
}

/** Mahlzeiten als Zeitleiste: Punkt (gefüllt = schon gegessen), Name, kcal (/ Mahlzeit-Ziel), „+“; darunter alle Einträge. */
function mealsHTML(date, es, goals, p) {
  const energy = p.showEnergy !== false;
  const rows = MEALS.map(m => {
    const me = es.filter(e => e.meal === m.k), mt = totals(me), tg = energy ? mealTarget(m.k, goals.budget || goals.kcal) : null;
    const kc = mt.kcal.value ?? 0, over = tg && kc > tg.v * 1.15, name = esc(mealName(m.k));
    const pk = `${mt.kcal.partial && me.length ? '≥' : ''}${fmtNum(kc, 0)}`, ml = tg ? tg.v - kc : null;
    const sub = !energy ? `<small>${me.length ? plural(me.length, 'Eintrag', 'Einträge') : 'noch nichts'}</small>`
      : !tg ? `${pk}<small> kcal</small>`
      : `<span class="es-mleft">${ml < 0 ? `${fmtNum(-ml, 0)}<small> über</small>` : `<small>noch </small>${fmtNum(ml, 0)}`}</span><span class="es-mof">${pk} von ${fmtNum(tg.v, 0)} kcal</span>`;
    const yest = !me.length && entriesFor(addDays(date, -1)).some(e => e.meal === m.k);
    return `<div class="es-meal${me.length ? ' has' : ''}">
      <div class="es-mhead"><span class="es-dot" aria-hidden="true"></span>
        <h3 class="es-mname">${name}</h3><button type="button" class="es-pen" data-act="medit" data-meal="${m.k}" aria-label="${name} umbenennen oder Ziel setzen">${icon('edit')}</button>
        <span class="es-mk tnum${over ? ' over' : ''}${tg ? ' two' : ''}"${over ? ` title="deutlich über dem Mahlzeit-Ziel"` : ''}>${sub}</span>
        <button type="button" class="es-plus" data-act="add" data-meal="${m.k}" aria-label="${name}: Essen hinzufügen">${icon('plus')}</button></div>
      ${me.length ? `<div class="es-items">${me.map(e => entryRow(e, p)).join('')}</div>`
        : `<div class="es-mempty"><span>Noch leer</span>${yest ? `<button type="button" class="linklike" data-act="copyy" data-meal="${m.k}">${icon('copy', 'width="14" height="14"')}Wie gestern</button>` : ''}</div>`}
    </div>`;
  }).join('');
  return `<section class="es-log" aria-labelledby="es-log-h"><div class="es-sechead"><h2 class="es-sec" id="es-log-h">Mahlzeiten</h2><span class="es-ml tnum">${plural(es.length, 'Eintrag', 'Einträge')}</span></div>${rows}</section>`;
}

const supps = () => store.meta('supplements', []) || [];
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const TIME_OK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Wasser als Pegel: ein Strich je 250 ml bis zum Ziel (4–16 Striche), gefüllte Striche = getrunken. */
function waterBarHTML(water, goals, p) {
  const goal = goals.water_ml || p.waterGoal || 2000, n = Math.max(4, Math.min(16, Math.round(goal / 250)));
  const full = Math.min(n, Math.floor(water / (goal / n) + 1e-9)), wl = goal - water;
  return `<div class="card es-water">
    <button type="button" class="es-wtxt" data-act="waterq" aria-label="Wasser: ${wl > 0 ? `noch ${fmtNum(wl / 1000, 2)} Liter bis zum Ziel` : 'Ziel erreicht'}, ${fmtNum(water / 1000, 2)} von ${fmtNum(goal / 1000, 1)} Litern getrunken – Menge wählen"><span class="es-ml">${icon('drop', 'width="13" height="13"')}Wasser</span><b class="tnum">${wl > 0 ? `<small>noch </small>${fmtNum(wl / 1000, wl % 1000 ? 2 : 0)}<small> l</small>` : 'Ziel erreicht'}</b><span class="es-of tnum">${fmtNum(water / 1000, water % 1000 ? 2 : 0)} von ${fmtNum(goal / 1000, 1)} l getrunken</span></button>
    <span class="es-wlevel" aria-hidden="true">${[...Array(n)].map((_, i) => `<i${i < full ? ' class="on"' : ''}></i>`).join('')}</span>
    <span class="es-wbtns"><button type="button" class="es-wbtn" data-act="water" data-d="-250" aria-label="250 ml weniger" ${water ? '' : 'disabled'}>−</button><button type="button" class="es-wbtn add" data-act="water" data-d="250">+250 ml</button></span></div>`;
}

function suppHTML(dm) {
  const list = supps();
  if (!list.length) {
    return `<div class="card es-supp empty"><span class="es-supp-ck" aria-hidden="true">${icon('check')}</span>
      <span class="grow"><b>Nahrungsergänzung abhaken</b><span class="muted">z. B. Kreatin, Vitamin D, Omega-3</span></span>
      <button class="btn small" data-act="suppedit">Einrichten</button><button class="es-rnd sm" data-act="suppoff" aria-label="Ausblenden">${icon('x')}</button></div>`;
  }
  const taken = new Set(dm.supps || []), n = list.filter(s => taken.has(s.id)).length;
  return `<div class="card es-supp"><div class="es-supp-h"><span class="grow"><span class="es-ml">Nahrungsergänzung</span><b class="tnum">${n < list.length ? `<small>noch </small>${list.length - n}<small> offen</small>` : 'Alle genommen'}</b><span class="es-of tnum">${n} von ${list.length} genommen</span></span><button class="btn small ghost" data-act="suppedit">${icon('bell')}Einrichten</button></div>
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

/** Erinnerung für einen Eintrag: an/aus, bis zu 3 Uhrzeiten, Wochentage. In der iPhone-App plant STRIVON sie als
 *  lokale Mitteilung (core/erinnerungen.js), im Web verschickt sie der Server als Push – jeweils nur, solange der
 *  Eintrag an dem Tag noch nicht abgehakt ist. */
function remindSheet(id, { fresh = false } = {}) {
  const s0 = supps().find(s => s.id === id); if (!s0) return;
  const r0 = s0.remind || {};
  let times = (r0.times?.length ? r0.times : ['08:00']).slice(0, 3);
  let days = new Set(r0.days?.length ? r0.days : [0, 1, 2, 3, 4, 5, 6]);
  let on = fresh || !s0.remind ? true : !!r0.on;
  let dev = null; // Stand dieses Geräts: {lokal, erlaubnis} (iPhone-App) bzw. Push-Stand vom Server (Web)
  const pushOk = !!(cap.uid && pushAvailable());
  const ladeStand = async () => {
    const lokal = native() ? await erinnerungStand() : null;
    if (lokal) return { lokal: true, ...lokal };
    if (!pushOk) return { keins: true };
    try { return await (await import('../server.js')).pushStand(); } catch (e) { return { error: e?.message || 'Benachrichtigungen sind auf diesem Gerät nicht verfügbar.' }; }
  };
  const sh = openSheet('<div id="rm"></div>', { title: `Erinnerung · ${s0.name}` });
  const box = sh.el.querySelector('#rm');
  const devNote = () => {
    if (!dev) return '<p class="tiny">Prüfe Mitteilungen auf diesem Gerät …</p>';
    if (dev.lokal) {
      if (dev.erlaubnis === 'granted') return `<p class="tiny">${icon('check', 'width="14" height="14"')} Kommt als Mitteilung auf dieses iPhone – auch ohne Internet.</p>`;
      if (dev.erlaubnis === 'denied') return '<p class="note warn">Mitteilungen sind für STRIVON ausgeschaltet – bitte unter Einstellungen › Mitteilungen › STRIVON erlauben.</p>';
      return '<p class="tiny">Beim Speichern fragt dein iPhone einmal, ob STRIVON Mitteilungen schicken darf.</p>';
    }
    if (dev.keins) return native() ? '<p class="note warn">Diese Version der STRIVON-App kann noch keine Erinnerungen schicken – bitte die App aktualisieren. Die Einstellung wird schon gespeichert.</p>' : '<p class="note warn">Push-Nachrichten sind auf diesem Server gerade ausgeschaltet – die Einstellung wird gespeichert und greift, sobald Push verfügbar ist.</p>';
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
      <p class="tiny">Ist ${esc(s.name)} an dem Tag schon abgehakt, bleibt die Erinnerung aus. Antippen öffnet den Essen-Reiter zum Abhaken. Uhrzeit nach deiner Zeitzone (${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}). Die Einnahmen stehen auch im Kalender.</p>
      <button class="btn primary" id="rm-save">Speichern</button></form>`;
  };
  const readTimes = () => { times = [...box.querySelectorAll('[data-ti]')].map(i => i.value).filter(v => TIME_OK.test(v)); };
  draw();
  ladeStand().then(st => { dev = st; if (box.isConnected) { readTimes(); draw(); } });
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
    const btn = box.querySelector('#rm-save');
    let lokal = null;
    if (dev?.lokal) {
      btn.disabled = true; btn.textContent = on && dev.erlaubnis !== 'granted' ? 'Mitteilungen einschalten …' : 'Wird geplant …';
      try { lokal = on && dev.erlaubnis !== 'granted' ? await erinnerungErlauben() : await planeJetzt({ erzwingen: true }); }
      catch (er) { sh.close(); toast(`Gespeichert – aber die Mitteilung konnte nicht eingerichtet werden: ${er?.message || 'unbekannter Fehler.'}`, { type: 'err', ms: 8000 }); return; }
      if (on && lokal?.erlaubnis && lokal.erlaubnis !== 'granted') { sh.close(); toast('Gespeichert – aber Mitteilungen sind für STRIVON nicht erlaubt (Einstellungen › Mitteilungen › STRIVON).', { type: 'err', ms: 8000 }); return; }
    } else if (on && pushOk && !dev?.server) {
      btn.disabled = true; btn.textContent = 'Benachrichtigungen einschalten …';
      try { await (await import('../server.js')).pushAbonnieren({ coach: false }); }
      catch (er) { sh.close(); toast(`Gespeichert – aber dieses Gerät bekommt noch keine Nachrichten: ${er?.message || 'Benachrichtigungen nicht erlaubt.'}`, { type: 'err', ms: 8000 }); return; }
    }
    sh.close();
    if (lokal?.gekuerzt) { toast('Gespeichert – aber iOS erlaubt höchstens 64 geplante Mitteilungen. Nicht alle Erinnerungen passen: bitte weniger Uhrzeiten oder Tage wählen.', { type: 'err', ms: 8000 }); return; }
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
    <div class="row between"><button type="button" class="btn ghost small" data-reset>Zurücksetzen</button><button class="btn primary">Speichern</button></div></form>`, { title: mealName(k) });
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
    ${MEALS.map(m => { const c = mealCfg()[m.k] || {}; const s = gk ? Math.round(gk * MEAL_SPLIT[m.k] / 10) * 10 : null; return `<div class="row nowrap" style="gap:8px"><label class="field grow"><span>Name</span><input class="input" name="n_${m.k}" maxlength="24" value="${esc(c.name || '')}" placeholder="${esc(m.name)}"></label><label class="field" style="width:110px"><span>kcal</span><input class="input" name="k_${m.k}" inputmode="numeric" value="${c.kcal || ''}" placeholder="${s ? fmtNum(s, 0) : '–'}"></label></div>`; }).join('')}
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
  const items = [['goals', 'flag', 'Ziele & Anzeige', 'Kalorien, Bewegung anrechnen, Makros, Wasser, Allergien'], ['meals', 'list', 'Mahlzeiten & Richtwerte', 'Namen, Ziel je Mahlzeit, Ballaststoffe, Zucker'], ['supps', 'bell', 'Nahrungsergänzung', 'Abhaken und Erinnerungen'], ['units', 'settings', 'Einheiten & Module', 'kg/lb, Module ein- und ausschalten']];
  const sh = openSheet(`<div class="list">${items.map(([k, ic, t, d]) => `<button class="li" data-s="${k}"><span class="thumb">${icon(ic)}</span><span class="grow"><span class="ttl">${t}</span><br><span class="sub">${d}</span></span>${icon('right')}</button>`).join('')}</div>`, { title: 'Einstellungen' });
  sh.el.addEventListener('click', e => {
    const k = e.target.closest('[data-s]')?.dataset.s; if (!k) return;
    sh.close();
    if (k === 'goals') goalsSheet(); else if (k === 'meals') mealSettingsSheet(date); else if (k === 'supps') suppSheet(); else go('einstellungen');
  });
}

/** „Ideen“: Vorschläge passend zum Rest des Tages, aus dem Kühlschrank oder von der Speisekarte. */
function ideasSheet(date) {
  const items = [['left', 'spark', 'Was esse ich noch?', 'Passend zu deinem Rest'], ['fridge', 'camera', 'Kühlschrank', 'Rezeptideen aus Zutaten'], ['menu', 'food', 'Speisekarte', 'Hilfe bei der Auswahl']];
  const sh = openSheet(`<div class="list">${items.map(([k, ic, t, d]) => `<button class="li" data-k="${k}"><span class="thumb">${icon(ic)}</span><span class="grow"><span class="ttl">${t}</span><br><span class="sub">${d}</span></span>${icon('right')}</button>`).join('')}</div>
    <p class="tiny" style="margin-top:10px">Vorschläge sind Ideen, keine Ernährungsberatung.</p>`, { title: 'Ideen' });
  sh.el.addEventListener('click', e => {
    const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return;
    sh.close(); import('./nutri-ai.js').then(m => m.openIdea(k, { date }));
  });
}

/** „Schnell nochmal“ für die aktuelle Mahlzeit: wie gestern + häufige Einträge/Kombinationen der letzten 30 Tage. */
function quickList(date) {
  const all = store.all('foodlog'), meal = mealNow();
  const gestern = gesternFuer(all, date, meal);
  const heuteSchon = all.some(e => e.date === date && e.meal === meal);
  const out = [];
  if (gestern.length && !heuteSchon) out.push({ art: 'gestern', titel: `${mealName(meal)} wie gestern`, sub: gestern.map(e => e.food.name).join(', '), kcal: Math.round(gestern.reduce((s, e) => s + (e.food.kcal == null ? 0 : e.food.kcal * e.amount / (e.food.per || 100)), 0)), items: gestern });
  const gk = new Set(gestern.map(e => e.food.id || e.food.name));
  for (const v of haeufig(all, { date, meal, max: 8 })) {
    if (out[0]?.art === 'gestern' && v.items.every(it => gk.has(it.food.id || it.food.name))) continue; // steckt schon in „wie gestern“
    out.push({ ...v, sub: v.art === 'kombi' ? `zusammen an ${v.tage} Tagen` : `an ${v.tage} Tagen` });
  }
  return out.slice(0, 4);
}
function quickHTML(date) {
  const vs = quickList(date);
  if (!vs.length) return '';
  return `<section class="es-quick" aria-labelledby="es-q-h"><div class="es-sechead"><h2 class="es-sec" id="es-q-h">Schnell nochmal</h2><span class="es-ml">${esc(mealName(mealNow()))}</span></div>
    <div class="es-qrow">${vs.map((v, i) => `<button type="button" class="es-qcard" data-act="quick" data-i="${i}" aria-label="${esc(v.titel)} eintragen${v.kcal != null ? `, etwa ${fmtNum(v.kcal, 0)} kcal` : ''}">
      <span class="es-qic" aria-hidden="true">${icon(v.art === 'gestern' ? 'history' : v.art === 'kombi' ? 'list' : 'refresh', 'width="15" height="15"')}</span>
      <span class="es-qt">${esc(v.titel)}</span><span class="es-qs">${esc(v.sub || '')}</span>
      <span class="es-qk tnum">${v.kcal != null ? `${fmtNum(v.kcal, 0)} kcal` : ''}${icon('plus', 'width="15" height="15"')}</span></button>`).join('')}</div></section>`;
}
/** Einträge als Kopie eintragen (gleiche Mengen), mit „Rückgängig“. */
function schnellEintragen(items, date, meal, titel) {
  const ids = [];
  for (const e of items || []) {
    if (!e?.food || !(e.amount > 0)) continue;
    const doc = { id: uid('fl'), date, meal, food: e.food, servings: e.servings || [], amount: e.amount, source: 'quick' };
    if (e.portion) doc.portion = e.portion;
    store.put('foodlog', doc); ids.push(doc.id);
  }
  if (!ids.length) return;
  toast(`${titel} eingetragen.`, { type: 'ok', action: { label: 'Rückgängig', run: () => ids.forEach(id => store.del('foodlog', id)) } });
}

export function nutrition(el, param) {
  let date = localDate();
  // Nach dem Neuzeichnen den Fokus auf denselben Knopf zurücksetzen (Tastatur, VoiceOver)
  const focusKey = () => {
    const a = document.activeElement;
    if (!a || !el.contains(a) || !a.dataset) return null;
    const keys = ['act', 'meal', 'd', 'id', 'entry'].filter(k => a.dataset[k] != null);
    return keys.length ? keys.map(k => `[data-${k}="${CSS.escape(a.dataset[k])}"]`).join('') : null;
  };
  const draw = () => {
    const fk = focusKey();
    render();
    if (fk) el.querySelector(fk)?.focus({ preventScroll: true });
  };
  const render = () => {
    const p = prefs();
    const es = entriesFor(date);
    const t = totals(es);
    const goals = goalsFor(date);
    const b = goals.kcal ? budgetFor(date, goals) : null;
    if (b?.budget) goals.budget = b.budget;
    const dm = store.get('metrics', date) || {};
    const isToday = date === localDate();
    const streak = mod('gamification') ? foodStreak(new Set(store.all('foodlog').map(e => e.date)), localDate()) : null;
    el.innerHTML = `<h1 class="sr-only">Essen</h1>
      <div class="es-top">
        ${streak != null ? `<span class="pill n-streak" title="Tage in Folge mit mindestens einem Eintrag" aria-label="${streak} ${streak === 1 ? 'Tag' : 'Tage'} in Folge mit Einträgen">${icon('flame')}<b class="tnum">${streak}</b></span>` : ''}
        <div class="es-chips" role="group" aria-label="Mehr rund ums Essen"><button class="chip" data-act="camera">${icon('camera')}Kamera</button><a class="chip" href="#recipes">${icon('list')}Rezepte</a><a class="chip" href="#essensplan">${icon('food')}Essensplan</a><a class="chip" href="#einkauf">${icon('list')}Einkauf${(() => { const n = einkaufListe().filter(x => !x.erledigt).length; return n ? ` <b class="tnum">${n}</b>` : ''; })()}</a><button class="chip" data-act="fasten">${icon('clock')}Fasten</button><button class="chip" data-act="ideas">${icon('spark')}Ideen</button></div>
        <button class="es-rnd" data-act="settings" aria-label="Einstellungen: Ziele, Mahlzeiten, Nahrungsergänzung">${icon('settings')}</button>
      </div>
      <div class="es-head">
        <div class="es-htxt"><span class="es-kick">${esc(parseLocalDate(date).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }))}${goals.dayType ? ` · ${goals.dayType === 'rest' ? 'Ruhetag' : 'Trainingstag'}` : ''}</span>
          <h2 class="es-h"><button type="button" class="es-dtitle" data-act="dtoday" ${isToday ? 'aria-current="date"' : `aria-label="${esc(bigDay(date))} – zurück zu heute"`}>${esc(bigDay(date))}.</button></h2></div>
        <div class="es-dnav" role="group" aria-label="Tag wechseln">
          <button class="es-rnd" data-act="dprev" aria-label="Vorheriger Tag">${icon('left')}</button>
          <button class="es-rnd" data-act="dnext" ${isToday ? 'disabled aria-label="Nächster Tag – Tage in der Zukunft sind gesperrt"' : 'aria-label="Nächster Tag"'}>${icon('right')}</button>
        </div>
      </div>
      ${weekBars(date)}
      ${p.showEnergy !== false ? kcalCardHTML(t, goals, es, b, date) : ''}
      ${tilesHTML(t, goals, es, p)}
      ${es.some(e => NUTRIENTS.slice(0, 4).some(n => e.food[n.k] == null)) ? '<p class="tiny es-min">≥ = Mindestwert: Einträge ohne vollständige Angaben.</p>' : ''}
      ${isToday ? quickHTML(date) : ''}
      <div class="es-col">${mealsHTML(date, es, goals, p)}
        <div class="es-side">${fastenSichtbar() ? fastenKarteHTML() : ''}${p.water ? waterBarHTML(dm.water_ml || 0, goals, p) : ''}${p.supps !== false ? suppHTML(dm) : ''}</div></div>
      <p class="tiny es-foot">Keine Ernährungsberatung · Werte sind Näherungen.</p>
      <button type="button" class="es-fab" data-act="fab" aria-label="Essen hinzufügen (${esc(mealName(isToday ? mealNow() : 'snack'))})">${icon('plus')}</button>`;
  };
  if (!mod('nutrition')) { el.innerHTML = `${pageHead('Essen')}<div class="empty">${icon('food')}<p>Das Ernährungsmodul ist ausgeschaltet.</p><a class="btn" href="#einstellungen-bereiche">In Einstellungen aktivieren</a></div>`; return; }
  loadFoods().then(draw);
  draw();
  if (param === 'add') setTimeout(() => { addSheet({ date, meal: mealNow() }); history.replaceState(null, '', '#nutrition'); }, 50);
  const off = delegate(el, {
    dprev: () => { date = addDays(date, -1); draw(); },
    dnext: () => { const d = addDays(date, 1); if (d <= localDate()) { date = d; draw(); } },
    dtoday: () => { if (date !== localDate()) { date = localDate(); draw(); } },
    water: b => { const cur = store.get('metrics', date) || { id: date, date }; store.put('metrics', { ...cur, water_ml: Math.max(0, Math.min(15000, (cur.water_ml || 0) + Number(b.dataset.d))) }); },
    remind: b => remindSheet(b.dataset.id),
    day: b => { date = b.dataset.d; draw(); },
    pweek: () => { date = addDays(date, -7); draw(); },
    nweek: () => { const t = localDate(), d = addDays(date, 7); date = d > t ? t : d; draw(); },
    medit: b => mealEditSheet(b.dataset.meal, date),
    add: b => addSheet({ date, meal: b.dataset.meal }),
    fab: () => addSheet({ date, meal: date === localDate() ? mealNow() : 'snack' }),
    copyy: b => schnellEintragen(gesternFuer(store.all('foodlog'), date, b.dataset.meal), date, b.dataset.meal, `${mealName(b.dataset.meal)} wie gestern`),
    quick: b => { const v = quickList(date)[Number(b.dataset.i)]; if (v) schnellEintragen(v.items, date, mealNow(), v.titel); },
    ...fastenAktionen,
    waterq: () => waterSheet(date),
    goals: () => goalsSheet(),
    budget: () => budgetSheet(date),
    settings: () => settingsSheet(date),
    mealset: () => mealSettingsSheet(date),
    supp: b => { const cur = store.get('metrics', date) || { id: date, date }; const set = new Set(cur.supps || []); set.has(b.dataset.id) ? set.delete(b.dataset.id) : set.add(b.dataset.id); store.put('metrics', { ...cur, supps: [...set] }); },
    suppedit: () => suppSheet(),
    suppoff: () => { setPrefs({ supps: false }); toast('Ausgeblendet – unter Einstellungen wieder einschaltbar.'); draw(); },
    camera: () => cameraSheet({ date, meal: date === localDate() ? mealNow() : 'snack' }),
    ideas: () => ideasSheet(date)
  });
  el.addEventListener('click', e => { const b = e.target.closest('[data-entry]'); if (b) { const en = store.get('foodlog', b.dataset.entry); if (en) amountSheet(null, { entry: en }); } });
  let raf = 0;
  const redraw = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
  const offS = store.on(c => { if (['foodlog', 'metrics', 'meta', 'foods', 'sessions', 'activities', '*'].includes(c)) redraw(); });
  const onCap = () => redraw();
  document.addEventListener('athvx:cap', onCap);
  document.addEventListener('strivon:bewegung', onCap);
  const tick = setInterval(() => { if (fastenSichtbar() && !el.querySelector('input:focus')) redraw(); }, 60e3); // Fasten-Countdown
  return () => { off(); offS(); clearInterval(tick); if (raf) cancelAnimationFrame(raf); document.removeEventListener('athvx:cap', onCap); document.removeEventListener('strivon:bewegung', onCap); };
}

// ------------------------------------------------------------------ Rezepte & Einkaufsliste
export function recipesView(el) {
  const draw = () => {
    const rs = recipes();
    el.innerHTML = `${pageHead('Rezepte', 'Nährwerte pro Portion · Einkaufsliste', `<button class="btn primary" data-act="new">${icon('plus')}Neu</button>`, { r: 'nutrition', label: 'Essen' })}
      ${rs.length ? `<div class="list">${rs.map(r => { const n = recipeNutrition(r); return `<div class="li static"><span class="grow"><span class="ttl">${esc(r.name)}</span><br><span class="sub">${r.portions} Portion(en) · ${n.perPortion.kcal == null ? '? kcal' : `${n.partial ? '≥' : ''}${fmtNum(n.perPortion.kcal, 0)} kcal`} · P ${fmtV(n.perPortion.protein, 'protein')} pro Portion</span></span>
        <button class="btn icon small" data-act="log" data-id="${esc(r.id)}" aria-label="${esc(r.name)} eintragen">${icon('plus')}</button><button class="btn icon small ghost" data-act="edit" data-id="${esc(r.id)}" aria-label="Bearbeiten">${icon('edit')}</button></div>`; }).join('')}</div>
        <button class="btn" style="margin-top:14px" data-act="shop">${icon('list')}Einkaufsliste erstellen</button>` : `<div class="empty">${icon('food')}<p>Noch keine Rezepte. Lege dein erstes an – Nährwerte werden aus den Zutaten berechnet.</p></div>`}`;
  };
  draw();
  const off = delegate(el, {
    new: () => recipeEditor(null),
    edit: b => recipeEditor(store.get('recipes', b.dataset.id)),
    log: b => { const f = recipeAsFood(store.get('recipes', b.dataset.id)); amountSheet({ ...f, _src: 'recipe' }, { meal: mealNow(), source: 'recipe' }); },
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
      <div class="row" style="margin-top:10px"><button class="btn primary" data-ek>${icon('plus')}Zur Einkaufsliste</button><button class="btn" data-copy>${icon('copy')}Kopieren</button><button class="btn ghost" data-dl>${icon('download')}Als Text speichern</button></div>` : '<p class="muted small">Noch nichts ausgewählt.</p>';
    sh.el.querySelector('[data-ek]')?.addEventListener('click', () => { zurEinkaufsliste(list); sh.close(); });
    sh.el.querySelector('[data-copy]')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(txt); toast('Kopiert.', { type: 'ok' }); } catch { toast('Kopieren nicht erlaubt – „Als Text speichern“ nutzen.', { type: 'err' }); } });
    sh.el.querySelector('[data-dl]')?.addEventListener('click', async () => { const r = await saveFile('einkaufsliste.txt', txt, 'text/plain'); toast(r === 'saved' ? 'Gespeichert.' : r === 'copied' ? 'In Zwischenablage kopiert.' : 'Nicht möglich.', { type: r === 'failed' ? 'err' : 'ok' }); });
  };
  sh.el.addEventListener('change', e => { const i = e.target.closest('[data-rid]'); if (i) { sel[i.dataset.rid] = Math.max(0, parseInt(i.value) || 0); draw(); } });
  draw();
}
