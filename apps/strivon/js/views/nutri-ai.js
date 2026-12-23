// Essensideen: 21 „Was esse ich noch?“, 22 Kühlschrank-Foto → Rezeptideen, 23 Wochen-Essensplan + Einkaufsliste,
// 25 Speisekarte → Auswahlhilfe. Grundsatz: Die KI erkennt und schlägt vor, der Basiskatalog liefert die Werte,
// der Programmcode rechnet. KI-Zahlen sind immer als Schätzung gekennzeichnet; ohne KI gibt es ehrliche lokale Wege.
import { icon, esc, openSheet, toast, shrinkImage, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { app, loadFoods, mod } from '../app.js';
import { localDate, addDays, uid, parseLocalDate, startOfWeek, isoWeek, round, hash } from '../core/util.js';
import { fmtNum } from '../core/units.js';
import { totals, recipeNutrition, recipeAsFood, shoppingList, searchFoods, normalize } from '../core/nutrition.js';
import { remainingMacros, suggestFoods, allergyTerms, foodAllowed, recipeAllowed, planWeek, planShoppingItems, mealEntry, mapIngredients, MEAL_TEMPLATES, templateRecipe, portionsFor, SLOT_SHARE, stylePrompt } from '../core/weekly.js';
import { askClaudeJSON, saveFile } from '../platform.js';
import { loadingBar } from '../loader.js';
import { pageHead, delegate, aiAvailable, aiImages, aiMissingNote, aiErrorText } from './common.js';
import { goalsFor, entriesFor } from './nutri-overview.js';
import { amountSheet, mealNow } from './nutrition.js';
import { coachStyle } from './coachx.js';

const DIETS = { omni: 'Alles', vegetarian: 'Vegetarisch', vegan: 'Vegan' };
const SLOTS = { breakfast: 'Frühstück', lunch: 'Mittagessen', dinner: 'Abendessen', snack: 'Snack' };
const MACRO_L = [['kcal', 'Kalorien', ''], ['protein', 'Protein', ' g'], ['carbs', 'Kohlenh.', ' g'], ['fat', 'Fett', ' g']];
const CATALOG_NOTE = 'STRIVON-Basiskatalog · generische Richtwerte, fachlich ungeprüft';

function nprefs() {
  const np = store.meta('nutritionPrefs', {}) || {};
  return { diet: DIETS[np.diet] ? np.diet : 'omni', allergies: allergyTerms(np.allergies), raw: np.allergies || '' };
}
const prefLine = np => `Berücksichtigt: ${DIETS[np.diet]}${np.allergies.length ? ` · Allergie-Stichwörter: ${np.allergies.join(', ')}` : ' · keine Allergie-Stichwörter'}`;
const v0 = (v, d = 0) => v == null ? '?' : fmtNum(v, d);
const nutLine = n => `${v0(n.kcal)} kcal · P ${v0(n.protein)} g · K ${v0(n.carbs)} g · F ${v0(n.fat)} g`;

/** KI-Zutat → Lebensmittel aus Basiskatalog/eigenen Lebensmitteln (nur bei eindeutigem Namensbezug). */
function findFood(name) {
  const nq = normalize(name); if (!nq) return null;
  const pool = [...store.all('foods'), ...app.foods];
  const first = nq.split(' ')[0];
  for (const f of searchFoods(name, pool, 5)) {
    const nn = normalize(f.name);
    if (nn === nq || nn.startsWith(nq) || nn.split(' ')[0] === first || (f.synonyms || []).some(s => normalize(s) === nq)) return f;
  }
  // Fallback: nur das erste Wort (z. B. „Hähnchenbrust gebraten“ → „Hähnchenbrust“)
  const f = searchFoods(first, pool, 1)[0];
  return f && normalize(f.name).split(' ')[0] === first ? f : null;
}

/** KI-Gericht → Rezept-Objekt; Nährwerte nur aus dem Katalog, Unbekanntes bleibt unbekannt. */
function aiRecipe(d, np, i = 0) {
  const ings = mapIngredients(d?.ingredients, findFood);
  const name = String(d?.name || `Idee ${i + 1}`).slice(0, 80);
  const recipe = { id: `ai_${hash(name + JSON.stringify(ings.map(x => [x.asked, x.amount])))}`, name, portions: 1, final_weight_g: null, ingredients: ings.map(x => ({ food: x.food, amount: x.amount })), steps: (Array.isArray(d?.steps) ? d.steps : []).slice(0, 6).map(s => String(s).slice(0, 200)).join('\n'), source: 'ai' };
  const conflict = ings.map(x => foodAllowed(x.mapped ? x.food : { name: x.asked }, np)).find(r => !r.ok) || foodAllowed({ name }, np);
  const est = Number(d?.est_kcal);
  return { recipe, ings, minutes: Number(d?.minutes) > 0 ? Math.round(Number(d.minutes)) : null, tip: d?.tip ? String(d.tip).slice(0, 160) : null, est_kcal: est > 0 && est < 5000 ? Math.round(est) : null, conflict: conflict.ok ? null : conflict.why, unmapped: ings.filter(x => !x.mapped).map(x => x.asked) };
}

function recipeCardHTML(x, i, { saveAct = 'save' } = {}) {
  const n = recipeNutrition(x.recipe).perPortion;
  return `<div class="card raised cx-rec"><div class="row between nowrap"><b class="grow">${esc(x.recipe.name)}</b>${x.minutes ? `<span class="pill">${icon('clock', 'width="12" height="12"')} ${x.minutes} min</span>` : ''}</div>
    ${x.conflict ? `<p class="note warn" style="margin-top:6px">Achtung: ${esc(x.conflict)} – bitte prüfen oder ersetzen.</p>` : ''}
    <ul class="cx-ings">${x.ings.map(g => `<li><span class="tnum">${fmtNum(g.amount, 0)} g</span> ${esc(g.mapped ? g.food.name : g.asked)}${g.mapped ? '' : ' <span class="tiny">(nicht im Katalog)</span>'}</li>`).join('')}</ul>
    ${x.recipe.steps ? `<details><summary class="small">Zubereitung</summary><p class="small" style="white-space:pre-line;margin-top:4px">${esc(x.recipe.steps)}</p></details>` : ''}
    <p class="small tnum" style="margin-top:6px"><b>${x.unmapped.length ? '≥ ' : ''}${nutLine(n)}</b></p>
    <p class="tiny">Pro Portion aus dem Basiskatalog berechnet · Mengen von der KI vorgeschlagen (Schätzung)${x.unmapped.length ? ` · ohne Werte: ${esc(x.unmapped.join(', '))}` : ''}${x.est_kcal ? ` · KI-Schätzung gesamt ≈ ${fmtNum(x.est_kcal, 0)} kcal` : ''}</p>
    ${x.tip ? `<p class="small muted" style="margin-top:4px">${icon('spark', 'width="13" height="13"')} ${esc(x.tip)}</p>` : ''}
    <div class="row" style="margin-top:8px"><button class="btn small" data-${saveAct}="${i}">${icon('plus')}Als Rezept speichern</button></div></div>`;
}

function saveAsRecipe(x) {
  const r = { ...x.recipe, id: uid('rc'), name: x.recipe.name, portions: 1, note: 'KI-Idee: Mengen geschätzt, Werte aus Basiskatalog', created_at: new Date().toISOString() };
  store.put('recipes', r);
  toast('Als Rezept gespeichert – unter „Rezepte“ anpassbar.', { type: 'ok' });
}

/** Ladebalken in einem Slot; Fehler bleiben mit Grund stehen. */
async function withBar(slot, label, expect, fn) {
  const bar = loadingBar(slot, { label, expect });
  try { const r = await fn(); await bar.done(); return r; }
  catch (e) { bar.fail(aiErrorText(e)); return undefined; }
}

function remTiles(rem, goals) {
  return `<div class="cx-rem">${MACRO_L.map(([k, l, u]) => {
    const r = rem[k];
    const txt = goals?.[k] > 0 ? (r >= 0 ? `${fmtNum(r, 0)}${u}` : `${fmtNum(-r, 0)}${u}`) : '–';
    const sub = goals?.[k] > 0 ? (r >= 0 ? 'noch übrig' : 'über Ziel') : 'kein Ziel';
    return `<div class="tile"><span class="small muted">${l}</span><b class="tnum ${r < 0 ? 'cx-over' : ''}">${txt}</b><span class="tiny">${sub}</span></div>`;
  }).join('')}</div>`;
}

export function openIdea(k, { date = localDate() } = {}) {
  if (k === 'left') return leftSheet(date);
  if (k === 'fridge') return fridgeSheet();
  if (k === 'menu') return menuSheet(date);
  location.hash = 'essensplan';
}

// ------------------------------------------------------------------ 21: Was esse ich noch?
export async function leftSheet(date = localDate()) {
  await loadFoods();
  let offS = null;
  const sh = openSheet('<div class="cx-left stack"></div>', { title: 'Was esse ich noch?', onClose: () => offS?.() });
  const root = sh.el.querySelector('.cx-left');
  let dishes = null, busy = false;
  const state = () => {
    const goals = goalsFor(date), t = totals(entriesFor(date)), rem = remainingMacros(goals, t), np = nprefs();
    const sug = suggestFoods(rem, { foods: app.foods, recipes: store.all('recipes'), diet: np.diet, allergies: np.allergies });
    return { goals, rem, np, sug };
  };
  const draw = () => {
    const { goals, rem, np, sug } = state();
    root.innerHTML = `<p class="small muted">${date === localDate() ? 'Heute' : parseLocalDate(date).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}${goals.dayType ? ` · ${goals.dayType === 'rest' ? 'Ruhetag' : 'Trainingstag'}` : ''}</p>
      ${remTiles(rem, goals)}
      ${rem.partial ? '<p class="note">Einige Einträge haben keine vollständigen Nährwerte – der echte Rest kann kleiner sein.</p>' : ''}
      ${sug.status === 'no_goal' ? `<div class="note">Ohne Kalorienziel lässt sich kein Rest berechnen.<div class="row" style="margin-top:8px"><button class="btn small primary" data-goals>${icon('flag')}Ziele festlegen</button></div></div>` : ''}
      ${sug.status === 'kcal_reached' ? '<p class="note ok">Dein Kalorienziel für diesen Tag ist erreicht. Wasser, Tee oder etwas Gemüse gehen natürlich immer.</p>' : ''}
      ${sug.items.length ? `<div><p class="label">Passt rechnerisch zu deinem Rest</p><div class="list" style="margin-top:4px">${sug.items.map((s, i) => `<div class="li static"><span class="grow"><span class="ttl">${esc(s.name)}</span><br><span class="sub tnum">${fmtNum(s.amount, 0)} ${esc(s.unit)} · ${nutLine(s.vals)}</span>${s.why ? `<br><span class="tiny">${esc(s.why)}</span>` : ''}</span><button class="btn icon small" data-add="${i}" aria-label="${esc(s.name)} eintragen">${icon('plus')}</button></div>`).join('')}</div>
        <p class="tiny" style="margin-top:6px">Werte: ${CATALOG_NOTE} bzw. deine Rezepte. Kein KI-Einsatz für diese Liste.</p></div>` : ''}
      <p class="tiny">${esc(prefLine(np))} · <a href="#" data-goals>ändern</a>. Abgleich nur über Namen und Kategorien – Zutaten auf der Verpackung prüfen.</p>
      <div class="card cx-ai-box"><div class="row between"><h3>${icon('spark')}Gerichte-Ideen</h3><span class="pill">KI</span></div>
        ${aiAvailable() ? `<p class="small muted" style="margin-top:4px">Claude schlägt 3 einfache Gerichte vor; die Nährwerte berechnet STRIVON aus dem Basiskatalog.</p><div data-slot></div>${dishes ? dishes.map((d, i) => recipeCardHTML(d, i)).join('') : ''}
          <button class="btn ${dishes ? '' : 'primary'}" data-ai style="margin-top:10px" ${busy || sug.status === 'no_goal' ? 'disabled' : ''}>${icon('spark')}${dishes ? 'Andere Ideen' : 'Gerichte vorschlagen'}</button>`
        : `${aiMissingNote('Die KI-Gerichtideen')}<p class="small muted" style="margin-top:6px">Die Vorschläge oben kommen ohne KI direkt aus dem Basiskatalog und deinen Rezepten.</p>`}</div>
      <p class="tiny">Vorschläge sind rechnerische Hilfen, keine Ernährungsberatung.</p>`;
  };
  async function ai() {
    if (busy) return; busy = true; draw();
    const { rem, np } = state();
    const res = await withBar(root.querySelector('[data-slot]'), 'Claude sucht Ideen …', 12000, () => askClaudeJSON(`Schlage 3 einfache Gerichte (eine Portion) vor, die zum restlichen Tagesbedarf passen.
Rest heute: ${JSON.stringify({ kcal: rem.kcal, protein_g: rem.protein, kohlenhydrate_g: rem.carbs, fett_g: rem.fat })} (null = kein Ziel, negativ = schon über dem Ziel).
Ernährungsweise: ${DIETS[np.diet]}. Allergie-Stichwörter, strikt meiden: ${np.allergies.join(', ') || 'keine'}.
${stylePrompt(coachStyle())}
Regeln: Alltagszutaten aus dem deutschen Supermarkt, einfache deutsche Lebensmittelnamen (z. B. "Haferflocken", "Hähnchenbrust", "Reis gekocht"), Mengen in Gramm für EINE Portion, höchstens 6 Zutaten. Erfinde keine Nährwerte – die App berechnet sie selbst; gib nur est_kcal als grobe Schätzung.
Antworte NUR mit JSON: {"dishes":[{"name":string,"minutes":number,"ingredients":[{"name":string,"grams":number}],"steps":[string] (max. 4),"est_kcal":number,"tip":string|null (max. 15 Wörter)}]}`, { cache: false }));
    busy = false;
    if (res) { dishes = (Array.isArray(res.dishes) ? res.dishes : []).slice(0, 3).map((d, i) => aiRecipe(d, np, i)).filter(d => d.ings.length); if (!dishes.length) { dishes = null; toast('Keine verwertbaren Ideen erhalten.', { type: 'err' }); } }
    const keep = res ? null : root.querySelector('[data-slot]')?.firstElementChild; // Fehlerbalken behalten
    draw(); if (keep) root.querySelector('[data-slot]')?.appendChild(keep);
  }
  draw();
  root.addEventListener('click', e => {
    const a = e.target.closest('[data-add]');
    if (a) {
      const s = state().sug.items[Number(a.dataset.add)]; if (!s) return;
      if (s.kind === 'recipe') { const r = store.get('recipes', s.id); const f = recipeAsFood(r); amountSheet({ ...f, _src: 'recipe', servings: [{ label: '1 Portion', g: s.amount }, ...(f.servings || [])] }, { meal: mealNow(), date, source: 'recipe', onSaved: draw }); }
      else { const f = app.foods.find(x => x.id === s.id); if (f) amountSheet({ ...f, _src: 'catalog', servings: [{ label: '1 Portion (Vorschlag)', g: s.amount }, ...(f.servings || [])] }, { meal: mealNow(), date, source: 'catalog', onSaved: draw }); }
      return;
    }
    if (e.target.closest('[data-goals]')) { e.preventDefault(); sh.close(); import('./goals.js').then(m => m.goalsSheet()); return; }
    if (e.target.closest('[data-ai]')) { ai(); return; }
    const sv = e.target.closest('[data-save]'); if (sv && dishes?.[Number(sv.dataset.save)]) { saveAsRecipe(dishes[Number(sv.dataset.save)]); sv.disabled = true; }
  });
  offS = store.on(c => { if (!busy && (c === 'foodlog' || c === 'meta')) draw(); });
}

// ------------------------------------------------------------------ 22: Kühlschrank-Foto → Rezeptideen
function localMatches(terms, np) {
  const nt = terms.map(normalize).filter(Boolean);
  const catOf = id => app.foods.find(f => f.id === id)?.cat || null;
  const pool = [...store.all('recipes').map(r => ({ r, own: true })), ...MEAL_TEMPLATES.map(t => ({ r: templateRecipe(t, id => app.foods.find(f => f.id === id)) })).filter(x => x.r)];
  const out = [];
  for (const { r, own } of pool) {
    if (!recipeAllowed(r, np, catOf).ok) continue;
    const names = (r.ingredients || []).map(i => normalize(i.food.name));
    const hit = nt.filter(t => names.some(n => n.includes(t) || t.includes(n.split(' ')[0])));
    if (!hit.length) continue;
    const missing = (r.ingredients || []).filter(i => !nt.some(t => normalize(i.food.name).includes(t) || t.includes(normalize(i.food.name).split(' ')[0]))).map(i => i.food.name);
    out.push({ r, own, hit: hit.length, missing, score: hit.length - missing.length * 0.3 + (own ? 0.2 : 0) });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 6);
}

export async function fridgeSheet() {
  await loadFoods();
  let preview = null;
  const sh = openSheet('<div class="cx-fridge stack"></div>', { title: 'Kühlschrank → Rezeptideen', onClose: () => { if (preview) URL.revokeObjectURL(preview); preview = null; } });
  const root = sh.el.querySelector('.cx-fridge');
  let items = [], recipes = null, local = null, busy = false, imgs = null;
  const np = nprefs();
  const draw = () => {
    const ai = aiAvailable();
    root.innerHTML = `${ai ? (imgs === false ? '<p class="note">Bildanalyse ist hier nicht verfügbar – tippe deine Zutaten unten ein.</p>' : `<label class="btn primary block ${busy || imgs !== true ? 'disabled' : ''}" aria-disabled="${busy || imgs !== true}">${icon('camera')}Kühlschrank fotografieren<input type="file" accept="image/*" data-photo hidden ${busy || imgs !== true ? 'disabled' : ''}></label>`) : aiMissingNote('Die Foto-Erkennung')}
      ${preview ? `<img class="cx-prev" src="${preview}" alt="Dein Foto">` : ''}<div data-slot="photo"></div>
      <div><p class="label">Zutaten${items.length ? ` (${items.length})` : ''}</p>
        <div class="chips" style="margin-top:6px">${items.map((x, i) => `<button class="chip on" data-rm="${i}" aria-label="${esc(x)} entfernen">${esc(x)} ${icon('x', 'width="14" height="14"')}</button>`).join('') || '<span class="small muted">Noch keine – Foto machen oder eintippen.</span>'}</div>
        <form class="row nowrap" data-addf style="margin-top:8px"><input class="input grow" type="search" name="z" placeholder="z. B. Eier, Spinat, Reis" autocomplete="off" aria-label="Zutaten eintippen"><button class="btn">Hinzufügen</button></form></div>
      <div data-slot="rec"></div>
      ${ai ? `<button class="btn ${items.length ? 'primary' : ''} block" data-ai ${!items.length || busy ? 'disabled' : ''}>${icon('spark')}${recipes ? 'Andere Rezeptideen' : 'Rezeptideen (KI)'}</button>` : ''}
      <button class="btn block ${ai ? 'ghost' : ''}" data-local ${!items.length ? 'disabled' : ''}>${icon('list')}In meinen Rezepten &amp; Vorlagen suchen</button>
      ${recipes ? recipes.map((d, i) => recipeCardHTML(d, i)).join('') : ''}
      ${local ? (local.length ? `<div><p class="label">Passende Rezepte ohne KI</p>${local.map(m => { const n = recipeNutrition(m.r).perPortion; return `<div class="card raised cx-rec"><b>${esc(m.r.name)}</b> ${m.own ? '<span class="pill acc">Eigenes Rezept</span>' : '<span class="pill">Vorlage</span>'}<p class="small" style="margin-top:4px">${m.hit} deiner Zutaten passen${m.missing.length ? ` · fehlt evtl.: ${esc(m.missing.join(', '))}` : ''}</p><p class="small tnum" style="margin-top:4px">${nutLine(n)} pro Portion</p></div>`; }).join('')}<p class="tiny">Werte: ${CATALOG_NOTE} bzw. deine Rezepte.</p></div>` : '<p class="note">Keine passenden Rezepte oder Vorlagen gefunden.</p>') : ''}
      <p class="tiny">${esc(prefLine(np))}. ${icon('lock', 'width="12" height="12"')} Das Foto wird nur zur Erkennung an Claude gesendet und nicht gespeichert.</p>`;
  };
  async function recognize(file) {
    if (preview) URL.revokeObjectURL(preview);
    busy = true; recipes = null; local = null;
    let img; try { img = (await shrinkImage(file, 1280, 0.85)).blob; preview = URL.createObjectURL(img); } catch { busy = false; toast('Foto konnte nicht gelesen werden.', { type: 'err' }); draw(); return; }
    draw();
    const res = await withBar(root.querySelector('[data-slot="photo"]'), 'Zutaten werden erkannt …', 15000, () => askClaudeJSON('Welche Lebensmittel sind auf diesem Foto (Kühlschrank, Vorratsschrank oder Tisch) eindeutig zu erkennen? Nur sichtbare Dinge, nichts raten. Antworte NUR mit JSON: {"items":[{"name":string (einfacher deutscher Lebensmittelname),"sure":boolean}],"notes":string|null}. Wenn nichts erkennbar: {"items":[],"notes":"…"}.', { images: [img], cache: false }));
    busy = false;
    if (res) {
      const found = (Array.isArray(res.items) ? res.items : []).map(x => String(x?.name || '').trim().slice(0, 40)).filter(Boolean);
      for (const f of found) if (!items.some(i => normalize(i) === normalize(f))) items.push(f);
      items = items.slice(0, 25);
      if (!found.length) toast(res.notes ? `Nichts erkannt: ${String(res.notes).slice(0, 100)}` : 'Keine Lebensmittel erkannt.', { type: 'err' });
      else toast(`${found.length} Zutaten erkannt – bitte prüfen.`, { type: 'ok' });
      draw();
    } else { const keep = root.querySelector('[data-slot="photo"]')?.firstElementChild; draw(); if (keep) root.querySelector('[data-slot="photo"]').appendChild(keep); }
  }
  async function ideas() {
    if (busy || !items.length) return; busy = true; draw();
    const res = await withBar(root.querySelector('[data-slot="rec"]'), 'Claude sucht Rezepte …', 14000, () => askClaudeJSON(`Schlage 3 einfache Rezepte (je EINE Portion) vor, die vor allem diese vorhandenen Zutaten nutzen: ${items.join(', ')}.
Basics wie Salz, Pfeffer, Gewürze, etwas Öl darfst du annehmen; nenne zusätzliche Zutaten nur, wenn nötig.
Ernährungsweise: ${DIETS[np.diet]}. Allergie-Stichwörter, strikt meiden: ${np.allergies.join(', ') || 'keine'}.
${stylePrompt(coachStyle())}
Regeln: einfache deutsche Lebensmittelnamen, Mengen in Gramm, höchstens 7 Zutaten. Erfinde keine Nährwerte – die App berechnet sie aus ihrer Datenbank; gib nur est_kcal als grobe Schätzung.
Antworte NUR mit JSON: {"dishes":[{"name":string,"minutes":number,"ingredients":[{"name":string,"grams":number}],"steps":[string] (max. 5),"est_kcal":number,"tip":string|null}]}`, { cache: false }));
    busy = false;
    if (res) { recipes = (Array.isArray(res.dishes) ? res.dishes : []).slice(0, 3).map((d, i) => aiRecipe(d, np, i)).filter(d => d.ings.length); if (!recipes.length) recipes = null; draw(); }
    else { const keep = root.querySelector('[data-slot="rec"]')?.firstElementChild; draw(); if (keep) root.querySelector('[data-slot="rec"]').appendChild(keep); }
  }
  draw();
  if (aiAvailable()) aiImages().then(ok => { imgs = ok; draw(); });
  root.addEventListener('change', e => { if (e.target.matches('[data-photo]')) { const f = e.target.files?.[0]; e.target.value = ''; if (f) recognize(f); } });
  root.addEventListener('submit', e => {
    if (!e.target.matches('[data-addf]')) return; e.preventDefault();
    const v = e.target.z.value; e.target.z.value = '';
    for (const x of v.split(/[,;\n]/).map(s => s.trim()).filter(Boolean)) if (!items.some(i => normalize(i) === normalize(x))) items.push(x.slice(0, 40));
    local = null; draw(); root.querySelector('[data-addf] input')?.focus();
  });
  root.addEventListener('click', e => {
    const rm = e.target.closest('[data-rm]'); if (rm) { items.splice(Number(rm.dataset.rm), 1); local = null; draw(); return; }
    if (e.target.closest('[data-ai]')) { ideas(); return; }
    if (e.target.closest('[data-local]')) { local = localMatches(items, np); draw(); return; }
    const sv = e.target.closest('[data-save]'); if (sv && recipes?.[Number(sv.dataset.save)]) { saveAsRecipe(recipes[Number(sv.dataset.save)]); sv.disabled = true; }
  });
}

// ------------------------------------------------------------------ 25: Speisekarte → Auswahlhilfe
/** Gerichte (KI-Schätzbereich) nach Passung zum Rest ordnen – reine Rechnung. */
function rankDishes(dishes, rem, np) {
  const target = rem.kcal == null ? null : Math.min(900, Math.max(300, rem.kcal * 0.6));
  return dishes.map(d => {
    const mid = d.kcal_min != null && d.kcal_max != null ? (d.kcal_min + d.kcal_max) / 2 : null;
    const allowed = foodAllowed({ name: [d.name, d.desc, ...(d.contains || [])].join(' ') }, np);
    let score = 0;
    if (target && mid) score += (1 - Math.min(1, Math.abs(mid - target) / target)) * 0.7;
    if (mid && d.protein != null) score += Math.min(1, d.protein * 4 / mid / 0.3) * 0.8;
    if (rem.kcal != null && d.kcal_max != null && d.kcal_max > rem.kcal) score -= 0.4;
    if (!allowed.ok) score -= 2;
    return { ...d, mid, allowed, score };
  }).sort((a, b) => b.score - a.score);
}

export async function menuSheet(date = localDate()) {
  await loadFoods();
  let preview = null;
  const sh = openSheet('<div class="cx-menu stack"></div>', { title: 'Speisekarte → Auswahlhilfe', onClose: () => { if (preview) URL.revokeObjectURL(preview); preview = null; } });
  const root = sh.el.querySelector('.cx-menu');
  let dishes = null, busy = false, imgs = null, q = '';
  const np = nprefs();
  const rem = () => remainingMacros(goalsFor(date), totals(entriesFor(date)));
  const draw = () => {
    const ai = aiAvailable(), r = rem(), goals = goalsFor(date);
    const ranked = dishes ? rankDishes(dishes, r, np) : null;
    const catHits = !ai && q ? searchFoods(q, app.foods.filter(f => f.cat === 'Gerichte' || f.cat === 'Süßes & Snacks'), 6) : [];
    root.innerHTML = `${remTiles(r, goals)}
      ${ai ? (imgs === false ? '<p class="note">Bildanalyse ist hier nicht verfügbar.</p>' : `<label class="btn primary block ${busy || imgs !== true ? 'disabled' : ''}" aria-disabled="${busy || imgs !== true}">${icon('camera')}Speisekarte fotografieren<input type="file" accept="image/*" data-photo hidden ${busy || imgs !== true ? 'disabled' : ''}></label>`) : aiMissingNote('Das Lesen von Speisekarten')}
      ${preview ? `<img class="cx-prev" src="${preview}" alt="Deine Speisekarte">` : ''}<div data-slot></div>
      ${ranked ? (ranked.length ? `<div><p class="label">Passt am besten zu deinem Rest</p><div class="list" style="margin-top:4px">${ranked.map((d, i) => `<div class="li static cx-dish${i < 3 && d.allowed.ok ? ' top' : ''}"><span class="grow"><span class="ttl">${i < 3 && d.allowed.ok ? `${icon('check', 'width="14" height="14"')} ` : ''}${esc(d.name)}</span>${d.desc ? `<br><span class="sub">${esc(d.desc)}</span>` : ''}
          <br><span class="small tnum">${d.kcal_min != null ? `≈ ${fmtNum(d.kcal_min, 0)}–${fmtNum(d.kcal_max, 0)} kcal` : 'kcal unklar'}${d.protein != null ? ` · ~${fmtNum(d.protein, 0)} g Protein` : ''} <span class="tiny">(KI-Schätzung)</span></span>
          ${d.allowed.ok ? '' : `<br><span class="small" style="color:var(--warn)">${esc(d.allowed.why)}</span>`}${d.tip ? `<br><span class="tiny">${icon('spark', 'width="12" height="12"')} ${esc(d.tip)}</span>` : ''}</span></div>`).join('')}</div>
          <p class="tiny" style="margin-top:6px">Restaurantportionen schwanken stark – die Bereiche sind grobe KI-Schätzungen, keine Messwerte. Die Reihenfolge berechnet STRIVON aus deinem Rest.</p></div>` : '<p class="note">Keine Gerichte erkannt.</p>') : ''}
      ${!ai ? `<div class="card cx-ai-box"><h3>Ohne KI</h3><p class="small muted" style="margin-top:4px">Tippe ein Gericht ein – STRIVON zeigt Richtwerte aus dem Basiskatalog, falls vorhanden.</p>
          <input class="input" type="search" id="mq" placeholder="z. B. Pizza, Lasagne, Falafel" value="${esc(q)}" autocomplete="off" aria-label="Gericht suchen" style="margin-top:8px">
          ${catHits.length ? `<div class="list" style="margin-top:6px">${catHits.map(f => { const g = f.servings?.[0]?.g || 100, k = f.kcal == null ? null : f.kcal * g / 100, p = f.protein == null ? null : f.protein * g / 100; return `<div class="li static"><span class="grow"><span class="ttl">${esc(f.name)}</span><br><span class="sub tnum">${esc(f.servings?.[0]?.label || '100 g')} (${fmtNum(g, 0)} g) · ${v0(k)} kcal · P ${v0(p)} g</span>${r.kcal != null && k != null ? `<br><span class="tiny">${k <= r.kcal ? 'passt in deinen Kalorien-Rest' : `${fmtNum(k - r.kcal, 0)} kcal über dem Rest`}</span>` : ''}</span></div>`; }).join('')}</div><p class="tiny" style="margin-top:6px">${CATALOG_NOTE}. Restaurant-Portionen können deutlich abweichen.</p>` : q ? '<p class="small muted" style="margin-top:6px">Kein passendes Gericht im Basiskatalog.</p>' : ''}
          <ul class="cx-tips"><li>Eine klare Proteinquelle wählen (Fisch, Fleisch, Hülsenfrüchte, Tofu, Ei).</li><li>Sauce oder Dressing separat bestellen.</li><li>Beilage tauschen, z. B. Salat oder Gemüse statt Pommes.</li><li>Gegrillt, gedünstet oder gekocht statt frittiert oder paniert.</li></ul></div>` : ''}
      <p class="tiny">${esc(prefLine(np))}. ${icon('lock', 'width="12" height="12"')} Das Foto wird nur zum Lesen an Claude gesendet und nicht gespeichert.</p>`;
  };
  async function read(file) {
    if (preview) URL.revokeObjectURL(preview);
    busy = true; dishes = null;
    let img; try { img = (await shrinkImage(file, 1600, 0.85)).blob; preview = URL.createObjectURL(img); } catch { busy = false; toast('Foto konnte nicht gelesen werden.', { type: 'err' }); draw(); return; }
    draw();
    const res = await withBar(root.querySelector('[data-slot]'), 'Speisekarte wird gelesen …', 18000, () => askClaudeJSON(`Lies die Gerichte auf dieser Speisekarte (höchstens 20). Schätze für eine übliche Restaurantportion grob die Kalorien als Bereich und das Protein. Markiere Inhaltsstoffe, die laut Karte oder üblicherweise enthalten sind (z. B. Fleisch, Fisch, Milch, Käse, Ei, Nüsse, Gluten, Soja).
Ernährungsweise der Person: ${DIETS[np.diet]}. Allergie-Stichwörter: ${np.allergies.join(', ') || 'keine'}.
${stylePrompt(coachStyle())}
Antworte NUR mit JSON: {"readable":boolean,"dishes":[{"name":string,"desc":string|null (max. 12 Wörter),"kcal_min":number|null,"kcal_max":number|null,"protein_g":number|null,"contains":[string],"tip":string|null (wie man es passender bestellen kann, max. 12 Wörter)}]}. Nicht lesbar: {"readable":false,"dishes":[]}.`, { images: [img], cache: false }));
    busy = false;
    if (res) {
      const num = x => (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x < 5000 ? x : null);
      dishes = (Array.isArray(res.dishes) ? res.dishes : []).slice(0, 20).map(d => {
        let a = num(d?.kcal_min), b = num(d?.kcal_max); if (a != null && b != null && a > b) [a, b] = [b, a]; if (a == null || b == null) a = b = null;
        return { name: String(d?.name || '').slice(0, 80), desc: d?.desc ? String(d.desc).slice(0, 120) : '', kcal_min: a, kcal_max: b, protein: num(d?.protein_g), contains: (Array.isArray(d?.contains) ? d.contains : []).map(x => String(x).slice(0, 20)).slice(0, 8), tip: d?.tip ? String(d.tip).slice(0, 120) : null };
      }).filter(d => d.name);
      if (res.readable === false && !dishes.length) toast('Speisekarte nicht lesbar – näher ran, gerades Foto, gutes Licht.', { type: 'err' });
      draw();
    } else { const keep = root.querySelector('[data-slot]')?.firstElementChild; draw(); if (keep) root.querySelector('[data-slot]').appendChild(keep); }
  }
  draw();
  if (aiAvailable()) aiImages().then(ok => { imgs = ok; draw(); });
  root.addEventListener('change', e => { if (e.target.matches('[data-photo]')) { const f = e.target.files?.[0]; e.target.value = ''; if (f) read(f); } });
  root.addEventListener('input', e => { if (e.target.id === 'mq') { q = e.target.value; draw(); const i = root.querySelector('#mq'); i.focus(); i.setSelectionRange(q.length, q.length); } });
}

// ------------------------------------------------------------------ 23: Wochen-Essensplan (meta „mealPlan“)
const foodById = id => app.foods.find(f => f.id === id) || null;
const catOf = id => foodById(id)?.cat || null;

/** Rezepte im Plan einmal ablegen, Mahlzeiten verweisen per rid (spart Speicher). */
function compact(p) {
  const recipes = {};
  const days = p.days.map(d => ({ date: d.date, meals: d.meals.map(m => { const rid = m.recipe.id; recipes[rid] = m.recipe; return { slot: m.slot, kind: m.kind, rid, name: m.name, portions: m.portions, nut: m.nut, partial: m.partial }; }) }));
  return { version: p.version, start: p.start, source: p.source, slots: p.slots, created_at: new Date().toISOString(), recipes, days, checked: {} };
}
const expand = p => ({ ...p, days: p.days.map(d => ({ ...d, meals: d.meals.map(m => ({ ...m, recipe: p.recipes[m.rid] })) })) });
const kcalFor = d => goalsFor(d).kcal || null;

function slotPool(slot, np) {
  const key = slot === 'lunch' || slot === 'dinner' ? 'main' : slot;
  const tpl = MEAL_TEMPLATES.filter(t => t.slot === key).map(t => ({ kind: 'template', recipe: templateRecipe(t, foodById) })).filter(x => x.recipe && recipeAllowed(x.recipe, np, catOf).ok);
  const own = key === 'main' ? store.all('recipes').filter(r => (r.ingredients || []).length && recipeAllowed(r, np, catOf).ok).map(r => ({ kind: 'recipe', recipe: r })) : [];
  return [...own, ...tpl];
}

export async function mealPlanView(el) {
  if (!mod('nutrition')) { el.innerHTML = `${pageHead('Wochen-Essensplan')}<div class="empty">${icon('food')}<p>Das Ernährungsmodul ist ausgeschaltet.</p><a class="btn" href="#einstellungen">In Einstellungen aktivieren</a></div>`; return; }
  await loadFoods();
  const thisWs = startOfWeek(localDate());
  let setup = { ws: thisWs, slots: ['breakfast', 'lunch', 'dinner'] }, busy = false;
  const get = () => { const p = store.meta('mealPlan', null); return p?.days?.length && p.recipes ? p : null; };

  const draw = () => {
    const raw = get(), np = nprefs(), ai = aiAvailable();
    if (!raw) {
      el.innerHTML = `${pageHead('Wochen-Essensplan', 'Mit Einkaufsliste', '', { r: 'nutrition', label: 'Essen' })}
        <div class="card stack"><div><p class="label">Woche</p><div class="seg" style="margin-top:6px">${[[thisWs, 'Diese Woche'], [addDays(thisWs, 7), 'Nächste Woche']].map(([d, l]) => `<button data-act="ws" data-d="${d}" aria-pressed="${setup.ws === d}" aria-label="${l}, KW ${isoWeek(d)}">${l}</button>`).join('')}</div></div>
          <div><p class="label">Mahlzeiten</p><div class="chips" style="margin-top:6px">${Object.entries(SLOTS).map(([k, l]) => `<button class="chip" data-act="slot" data-k="${k}" aria-pressed="${setup.slots.includes(k)}">${l}</button>`).join('')}</div></div>
          <p class="tiny">${esc(prefLine(np))} · Portionen ${goalsFor(setup.ws).kcal ? 'passend zu deinem Kalorienziel' : 'je 1 (noch kein Kalorienziel)'}.</p>
          <div data-slot></div>
          <button class="btn primary block" data-act="make" ${busy || !setup.slots.length ? 'disabled' : ''}>${icon('calendar')}Plan erstellen (ohne KI)</button>
          ${ai ? `<button class="btn block" data-act="makeai" ${busy || !setup.slots.length ? 'disabled' : ''}>${icon('spark')}Mit KI planen</button><p class="tiny">KI-Plan: Claude wählt Gerichte und Mengen, STRIVON berechnet die Nährwerte aus dem Basiskatalog.</p>` : aiMissingNote('Die KI-Planung')}
          <p class="tiny">Ohne KI: deine Rezepte und ${MEAL_TEMPLATES.length} Vorlagen aus dem Basiskatalog. Mengen sind Vorschläge.</p></div>`;
      return;
    }
    const p = expand(raw);
    el.innerHTML = `${pageHead('Wochen-Essensplan', `KW ${isoWeek(p.start)} · ${p.source === 'ai' ? 'KI-Plan, Werte aus Basiskatalog' : 'eigene Rezepte + Vorlagen'}`, `<button class="btn icon ghost" data-act="del" aria-label="Plan löschen">${icon('trash')}</button>`, { r: 'nutrition', label: 'Essen' })}
      <div class="row" style="margin-bottom:12px"><button class="btn primary grow" data-act="shop">${icon('list')}Einkaufsliste</button><button class="btn grow" data-act="redo">${icon('refresh')}Neu planen</button></div>
      <div class="stack">${p.days.map((d, di) => {
        const sum = d.meals.reduce((a, m) => a + (m.nut.kcal || 0), 0), part = d.meals.some(m => m.partial || m.nut.kcal == null), g = kcalFor(d.date);
        return `<div class="card cx-day${d.date === localDate() ? ' today' : ''}"><div class="row between"><h3>${parseLocalDate(d.date).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'numeric' })}</h3><span class="small muted tnum">${part ? '≥ ' : '≈ '}${fmtNum(sum, 0)}${g ? ` / ${fmtNum(g, 0)}` : ''} kcal</span></div>
          <div class="list" style="margin-top:4px">${d.meals.map((m, mi) => `<div class="li static"><span class="grow"><span class="sub">${SLOTS[m.slot]}${m.kind === 'recipe' ? ' · eigenes Rezept' : m.kind === 'ai' ? ' · KI-Idee' : ''}</span><br><span class="ttl">${esc(m.name)}</span>${m.portions !== 1 ? ` <span class="pill">× ${fmtNum(m.portions, 1)}</span>` : ''}<br><span class="sub tnum">${m.partial ? '≥ ' : ''}${nutLine(m.nut)}</span></span>
            ${p.source !== 'ai' ? `<button class="btn icon small ghost" data-act="swap" data-d="${di}" data-m="${mi}" aria-label="Andere Mahlzeit">${icon('swap')}</button>` : ''}${d.date <= localDate() ? `<button class="btn icon small" data-act="log" data-d="${di}" data-m="${mi}" aria-label="${esc(m.name)} eintragen">${icon('plus')}</button>` : ''}</div>`).join('')}</div></div>`;
      }).join('')}</div>
      <p class="tiny" style="margin-top:12px">${esc(prefLine(np))}. Portionen nach Kalorienziel des Tages (0,5er-Schritte). Werte: ${CATALOG_NOTE}${p.source === 'ai' ? '; Gerichte und Mengen von der KI vorgeschlagen (Schätzung), Zutaten ohne Katalog-Treffer haben keine Werte (≥)' : ''}. Keine Ernährungsberatung.</p>`;
  };

  const save = p => store.setMeta('mealPlan', compact(p));
  function make() { const np = nprefs(); save({ ...planWeek({ start: setup.ws, kcalFor, recipes: store.all('recipes'), foodById, diet: np.diet, allergies: np.allergies, slots: setup.slots }), slots: setup.slots }); toast('Plan erstellt.', { type: 'ok' }); }

  async function makeAI() {
    if (busy) return; busy = true; draw();
    const np = nprefs(), slots = setup.slots;
    const goals = [...Array(7)].map((_, i) => kcalFor(addDays(setup.ws, i)));
    const res = await withBar(el.querySelector('[data-slot]'), 'Claude plant die Woche …', 30000, () => askClaudeJSON(`Erstelle einen einfachen Wochen-Essensplan (Montag bis Sonntag) für die Mahlzeiten: ${slots.map(s => SLOTS[s]).join(', ')}.
Kalorienziel pro Tag (Mo–So, null = keins): ${JSON.stringify(goals)}. Ernährungsweise: ${DIETS[np.diet]}. Allergie-Stichwörter, strikt meiden: ${np.allergies.join(', ') || 'keine'}.
${stylePrompt(coachStyle())}
Regeln: alltagstaugliche Gerichte, Reste und Meal-Prep sind erwünscht (gleiches Gericht an 2 Tagen ist ok), einfache deutsche Lebensmittelnamen, je Gericht höchstens 5 Zutaten mit Gramm für EINE Portion passend zum Tagesziel. Erfinde keine Nährwerte – die App berechnet sie aus ihrer Datenbank.
Antworte NUR mit JSON: {"days":[{"meals":[{"slot":${JSON.stringify(slots)}[i],"name":string,"ingredients":[{"name":string,"grams":number}]}]}] (genau 7 Tage)}`, { cache: false }));
    busy = false;
    if (!res) { const keep = el.querySelector('[data-slot]')?.firstElementChild; draw(); if (keep) el.querySelector('[data-slot]').appendChild(keep); return; }
    const days = [];
    for (let i = 0; i < 7; i++) {
      const src = Array.isArray(res.days?.[i]?.meals) ? res.days[i].meals : [];
      const meals = [];
      for (const slot of slots) {
        const m = src.find(x => x?.slot === slot) || null;
        if (!m) continue;
        const r = aiRecipe(m, np);
        if (!r.ings.length) continue;
        meals.push(mealEntry(slot, 'ai', r.recipe, 1));
      }
      days.push({ date: addDays(setup.ws, i), meals });
    }
    if (!days.some(d => d.meals.length)) { toast('Kein verwertbarer Plan erhalten – bitte erneut versuchen oder ohne KI planen.', { type: 'err' }); draw(); return; }
    save({ version: 'weekly-1.0', start: setup.ws, source: 'ai', days, slots });
    toast('KI-Plan erstellt – Mengen sind Schätzungen, bitte prüfen.', { type: 'ok' });
  }

  function swap(di, mi) {
    const raw = get(); if (!raw) return; const p = expand(raw), m = p.days[di].meals[mi], np = nprefs();
    const pool = slotPool(m.slot, np); if (pool.length < 2) { toast('Keine Alternative für diese Mahlzeit vorhanden.'); return; }
    const used = new Set(p.days[di].meals.map(x => x.recipe.id));
    const start = pool.findIndex(x => x.recipe.id === m.recipe.id);
    let pick = null;
    for (let k = 1; k <= pool.length; k++) { const c = pool[(start + k) % pool.length]; if (!used.has(c.recipe.id)) { pick = c; break; } }
    if (!pick) return;
    const n = recipeNutrition(pick.recipe), g = kcalFor(p.days[di].date);
    p.days[di].meals[mi] = mealEntry(m.slot, pick.kind, pick.recipe, portionsFor(n.perPortion.kcal, g ? g * SLOT_SHARE[m.slot] : null));
    const checked = raw.checked || {};
    store.setMeta('mealPlan', { ...compact(p), created_at: raw.created_at, checked });
  }

  function log(di, mi) {
    const p = expand(get()); const d = p.days[di], m = d.meals[mi];
    const f = recipeAsFood(m.recipe), n = recipeNutrition(m.recipe);
    const g = round(n.portionWeight * m.portions, 0);
    amountSheet({ ...f, _src: 'recipe', source: m.kind === 'ai' ? 'Essensplan (KI-Idee, Werte aus Basiskatalog)' : m.kind === 'recipe' ? 'Eigenes Rezept' : 'Essensplan-Vorlage (Basiskatalog)', servings: [{ label: m.portions === 1 ? '1 Portion' : `1 Planmenge (${fmtNum(m.portions, 1)} Portionen)`, g }, ...(f.servings || [])] }, { meal: m.slot, date: d.date, source: 'recipe' });
  }

  function shop() {
    const raw = get(); if (!raw) return;
    const list = shoppingList(planShoppingItems(expand(raw)));
    const key = x => `${x.food_id}|${x.unit}`;
    const txt = () => list.map(x => `${raw.checked?.[key(x)] ? '[x]' : '[ ]'} ${fmtNum(x.amount, 0)} ${x.unit} ${x.name}`).join('\n');
    const sh = openSheet(`<p class="small muted">Alle Zutaten der Woche zusammengefasst, auf 5 g/ml aufgerundet. Abhaken wird gespeichert.</p>
      <div class="list" style="margin-top:8px">${list.map(x => `<label class="li static"><input type="checkbox" data-k="${esc(key(x))}" ${raw.checked?.[key(x)] ? 'checked' : ''} style="width:22px;height:22px"><span class="grow">${esc(x.name)}<br><span class="sub">für ${esc(x.from.slice(0, 3).join(', '))}${x.from.length > 3 ? ` +${x.from.length - 3}` : ''}</span></span><b class="tnum">${fmtNum(x.amount, 0)} ${esc(x.unit)}</b></label>`).join('')}</div>
      <div class="row" style="margin-top:12px"><button class="btn primary" data-ek>${icon('plus')}Zur Einkaufsliste</button><button class="btn" data-copy>${icon('copy')}Kopieren</button><button class="btn ghost" data-dl>${icon('download')}Als Text speichern</button></div>
      <p class="tiny" style="margin-top:8px">Mengen aus Rezepten × Portionen. Vorlagen- und KI-Mengen sind Vorschläge – Vorräte selbst abziehen.</p>`, { title: `Einkaufsliste · KW ${isoWeek(raw.start)}` });
    sh.el.addEventListener('change', e => { const c = e.target.closest('[data-k]'); if (!c) return; const cur = get(); if (!cur) return; store.setMeta('mealPlan', { ...cur, checked: { ...(cur.checked || {}), [c.dataset.k]: c.checked } }); raw.checked = { ...(raw.checked || {}), [c.dataset.k]: c.checked }; });
    sh.el.querySelector('[data-ek]').onclick = async () => { const { zurEinkaufsliste } = await import('./einkauf.js'); zurEinkaufsliste(list.filter(x => !raw.checked?.[key(x)]), { quelle: `Essensplan KW ${isoWeek(raw.start)}` }); sh.close(); };
    sh.el.querySelector('[data-copy]').onclick = async () => { try { await navigator.clipboard.writeText(txt()); toast('Kopiert.', { type: 'ok' }); } catch { toast('Kopieren nicht erlaubt – „Als Text speichern“ nutzen.', { type: 'err' }); } };
    sh.el.querySelector('[data-dl]').onclick = async () => { const r = await saveFile(`einkaufsliste-kw${isoWeek(raw.start)}.txt`, txt(), 'text/plain'); toast(r === 'saved' ? 'Gespeichert.' : r === 'copied' ? 'In Zwischenablage kopiert.' : 'Nicht möglich.', { type: r === 'failed' ? 'err' : 'ok' }); };
  }

  draw();
  const off = delegate(el, {
    ws: b => { setup.ws = b.dataset.d; draw(); },
    slot: b => { const k = b.dataset.k; setup.slots = setup.slots.includes(k) ? setup.slots.filter(x => x !== k) : Object.keys(SLOTS).filter(x => x === k || setup.slots.includes(x)); draw(); },
    make: () => make(),
    makeai: () => makeAI(),
    swap: b => swap(Number(b.dataset.d), Number(b.dataset.m)),
    log: b => log(Number(b.dataset.d), Number(b.dataset.m)),
    shop: () => shop(),
    redo: async () => { if (await confirmDialog('Neuen Plan erstellen? Der aktuelle Plan und die Häkchen der Einkaufsliste werden ersetzt.', { ok: 'Neu planen' })) { const cur = get(); setup.slots = cur?.slots || setup.slots; setup.ws = cur && cur.start >= thisWs ? cur.start : thisWs; store.setMeta('mealPlan', null); } },
    del: async () => { if (await confirmDialog('Essensplan löschen?', { ok: 'Löschen', danger: true })) { store.setMeta('mealPlan', null); toast('Gelöscht.'); } }
  });
  const offS = store.on(c => { if (!busy && (c === 'meta' || c === 'recipes')) draw(); });
  return () => { off(); offS(); };
}
