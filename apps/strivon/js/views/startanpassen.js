// Startseite anpassen – wie Widgets: Bearbeiten-Modus (langes Drücken oder „Startseite anpassen“), Karten ziehen
// (Touch und Maus, die anderen weichen aus), Größe per Eckgriff oder Menü (Klein 1×1, Hoch 1×2, Mittel 2×1, Groß 2×2),
// „−“ entfernt, „Karte hinzufügen“ mit Vorschau, Vorlagen, Zurücksetzen und ein eigenes Hintergrundbild (nur auf
// diesem Gerät). Layout-Logik: core/startlayout.js (getestet), Bild: core/startbild.js. Layout wird über die
// Einstellungen synchronisiert (prefs.startLayout), das Bild nicht.
import { icon, esc, openSheet, toast, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { prefs, setPrefs } from '../app.js';
import { SIZES, startCards, startCard, resolveLayout, migrateDashboard, defaultLayout, moveItem, packGrid, colsFor, sizeForCells, toSaved } from '../core/startlayout.js';
import { bgLesen, bgSpeichern, bgLoeschen, bildVerkleinern, bgEinstellungen, BG_STANDARD } from '../core/startbild.js';

/** Karten, die es vor dem Raster gab (gelten beim Umstieg als „gesehen“). */
const LEGACY = ['today', 'nutrition', 'week', 'quick', 'recovery', 'trend', 'streak'];
export const PRESETS = {
  gym: { label: 'Gym', keys: ['today', 'week', 'quick'] },
  endurance: { label: 'Ausdauer', keys: ['today', 'wetter', 'week', 'recovery', 'quick'] },
  hybrid: { label: 'Hybrid', keys: ['today', 'nutrition', 'week', 'wetter', 'quick'] },
  wellbeing: { label: 'Wellbeing', keys: ['today', 'nutrition', 'recovery', 'quick'] }
};

const st = { editing: false, busy: false, eigen: false, later: null, redraw: null, items: [], el: null, cleanups: [], bg: { scope: null, url: null, rec: null, loading: null } };
const reduced = () => document.documentElement.classList.contains('reduce-motion') || matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

function savedLayout() {
  const p = prefs();
  return p.startLayout && Array.isArray(p.startLayout.items) ? p.startLayout : migrateDashboard(p.dashboard, LEGACY);
}
/** Speichern. Das eigene Speichern zeichnet die Startseite nicht neu (das Raster zeigt es schon) – außer neu: true. */
function persist(items, { neu = false } = {}) {
  const lay = toSaved(items, savedLayout());
  st.eigen = !neu;
  try { setPrefs({ startLayout: lay, dashboard: lay.items.map(x => x.k) }); } finally { st.eigen = false; }
}

/** Während Ziehen/Größe ändern nicht neu zeichnen (sonst reißt die Geste ab); danach einmal nachholen. */
export function wennFrei(fn) { if (st.eigen) return; if (st.busy) st.later = fn; else fn(); }

const cellHtml = (it, html) => {
  const c = it.card, sz = SIZES[it.s];
  return `<div class="sl-cell${html ? '' : ' sl-empty'}" role="listitem" data-k="${esc(it.k)}" data-s="${it.s}">
    <div class="sl-body">${html || `<div class="card sl-ph"><span class="thumb">${icon(c.icon)}</span><b>${esc(c.title)}</b><span class="tiny">Gerade nichts anzuzeigen – erscheint, sobald es Daten gibt.</span></div>`}</div>
    <button class="sl-ctl sl-rm" data-sl-rm aria-label="${esc(c.title)} entfernen">${icon('x', 'width="14" height="14"')}</button>
    <button class="sl-ctl sl-sz" data-sl-sz aria-label="Größe und Position: ${esc(c.title)}, ${sz.label}">${sz.dim.replace(/ /g, '')}</button>
    ${c.sizes.length > 1 ? '<span class="sl-ctl sl-grip" data-sl-grip aria-hidden="true"></span>' : ''}</div>`;
};
function renderCard(it) {
  try { return it.card.available() ? (it.card.render(it.s) || '') : ''; } catch (e) { console.warn('Startkarte', it.k, e); return ''; }
}

/** HTML des Rasters (+ Bearbeiten-Leiste, „Startseite anpassen“). */
export function startGrid() {
  const r = resolveLayout(savedLayout());
  if (r.added || !prefs().startLayout) setTimeout(() => persist(r.items), 0); // neue Karten einsortiert bzw. Umstieg
  st.items = r.items.map(x => ({ k: x.k, s: x.s, card: x.card }));
  return `<div class="sl-bar" role="toolbar" aria-label="Startseite bearbeiten">
      <button class="btn small" data-sl-add>${icon('plus')}Karte</button><button class="btn small ghost" data-sl-bg>${icon('camera')}Hintergrund</button>
      <button class="btn small ghost" data-sl-reset>Zurücksetzen</button><button class="btn small primary" data-sl-done>Fertig</button></div>
    <p class="sl-hint tiny" aria-live="polite">Ziehen zum Ordnen · Ecke ziehen oder ${'2×1'} antippen für die Größe · ✕ entfernt</p>
    <div class="sl-grid" role="list" aria-label="Startseiten-Karten">${st.items.map(it => cellHtml(it, renderCard(it))).join('')}</div>
    <button class="linkbtn small sl-open" data-sl-edit style="justify-self:center">${icon('edit', 'width="14" height="14"')} Startseite anpassen</button>`;
}

// ------------------------------------------------------------------ Raster anordnen
const gridOf = el => el.querySelector('.sl-grid');
function applyPositions(el) {
  const g = gridOf(el); if (!g) return;
  const cols = colsFor(g.clientWidth || (document.getElementById('main')?.clientWidth || innerWidth) - 32);
  g.style.setProperty('--sl-cols', cols);
  const cells = new Map([...g.children].map(c => [c.dataset.k, c]));
  const vis = st.items.filter(it => cells.has(it.k) && (st.editing || !cells.get(it.k).classList.contains('sl-empty')));
  const { cells: pos } = packGrid(vis, cols);
  for (const p of pos) {
    const c = cells.get(p.k);
    c.style.gridColumn = `${p.x + 1} / span ${p.w}`;
    c.style.gridRow = `${p.y + 1} / span ${p.h}`;
    c.dataset.s = p.s;
  }
}
function relayout(el, skip) {
  const g = gridOf(el); if (!g) return;
  const cells = [...g.children];
  const before = reduced() ? null : new Map(cells.map(c => [c, c.getBoundingClientRect()]));
  applyPositions(el);
  if (!before) return;
  for (const c of cells) {
    if (c === skip) continue;
    const a = before.get(c), b = c.getBoundingClientRect();
    const dx = a.left - b.left, dy = a.top - b.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    c.animate?.([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}

/** Nach jedem Zeichnen der Startseite: Positionen, Bearbeiten-Zustand, Hintergrund, Karten-mount. */
export function startGridNachZeichnen(el) {
  st.el = el;
  applyPositions(el);
  setEditing(el, st.editing, false);
  bgAnwenden(el);
  for (const f of st.cleanups.splice(0)) { try { f(); } catch { /* */ } }
  for (const c of el.querySelectorAll('.sl-cell:not(.sl-empty)')) {
    const card = startCard(c.dataset.k);
    if (card?.mount) { try { const off = card.mount(c.querySelector('.sl-body'), c.dataset.s); if (typeof off === 'function') st.cleanups.push(off); } catch (e) { console.warn('Startkarte', card.key, e); } }
  }
}

function setEditing(el, on, anim = true) {
  st.editing = on;
  el.classList.toggle('sl-editing', on);
  for (const b of el.querySelectorAll('.sl-body')) b.inert = on;
  if (anim) relayout(el);
}
export function startBearbeiten(el = st.el) {
  if (!el) return;
  setEditing(el, true);
  import('../native.js').then(N => N.haptic?.('MEDIUM')).catch(() => {}); // Leiste ist „sticky“ – kein Scrollen, der Finger bleibt auf der Karte
}
function fertig(el) { setEditing(el, false); persist(st.items); }

// ------------------------------------------------------------------ Gesten
function itemIndex(k) { return st.items.findIndex(x => x.k === k); }

function dragStart(el, cell, e) {
  const g = gridOf(el), gr = g.getBoundingClientRect();
  const d = { cell, k: cell.dataset.k, id: e.pointerId, gx: e.clientX - gr.left - cell.offsetLeft, gy: e.clientY - gr.top - cell.offsetTop, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, raf: 0 };
  st.busy = true;
  cell.classList.add('sl-drag');
  const place = () => {
    const r = g.getBoundingClientRect();
    cell.style.transform = `translate(${d.x - r.left - d.gx - cell.offsetLeft}px, ${d.y - r.top - d.gy - cell.offsetTop}px) scale(1.03)`;
  };
  const target = () => {
    if (Math.hypot(d.x - d.lastX, d.y - d.lastY) < 12) return;
    const r = g.getBoundingClientRect(), px = d.x - r.left, py = d.y - r.top;
    let to = -1;
    for (const c of g.children) {
      if (c === cell || c.offsetParent === null) continue;
      if (px >= c.offsetLeft && px <= c.offsetLeft + c.offsetWidth && py >= c.offsetTop && py <= c.offsetTop + c.offsetHeight) { to = itemIndex(c.dataset.k); break; }
    }
    if (to < 0 && py > g.offsetHeight - 4) to = st.items.length - 1;
    const from = itemIndex(d.k);
    if (to < 0 || to === from) return;
    st.items = moveItem(st.items, from, to);
    d.lastX = d.x; d.lastY = d.y;
    relayout(el, cell);
    place();
  };
  const tick = () => { // Rand-Scrollen
    const edge = 80, h = innerHeight;
    const v = d.y < edge ? -Math.ceil((edge - d.y) / 6) : d.y > h - edge - 40 ? Math.ceil((d.y - (h - edge - 40)) / 6) : 0;
    if (v) { scrollBy(0, v); place(); target(); }
    d.raf = requestAnimationFrame(tick);
  };
  d.raf = requestAnimationFrame(tick);
  place();
  return {
    move(ev) { d.x = ev.clientX; d.y = ev.clientY; place(); target(); },
    end() {
      cancelAnimationFrame(d.raf);
      const r0 = cell.getBoundingClientRect();
      cell.classList.remove('sl-drag'); cell.style.transform = '';
      const r1 = cell.getBoundingClientRect();
      if (!reduced()) cell.animate?.([{ transform: `translate(${r0.left - r1.left}px, ${r0.top - r1.top}px)` }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
      // DOM-Reihenfolge = Lese-/Tab-Reihenfolge
      const map = new Map([...g.children].map(c => [c.dataset.k, c]));
      for (const it of st.items) { const c = map.get(it.k); if (c) g.appendChild(c); }
      st.busy = false;
      persist(st.items);
      if (st.later) { const f = st.later; st.later = null; f(); }
    }
  };
}

function resizeStart(el, cell, e) {
  const g = gridOf(el), it = st.items[itemIndex(cell.dataset.k)];
  if (!it) return null;
  const cols = Number(getComputedStyle(g).getPropertyValue('--sl-cols')) || 2;
  const gap = parseFloat(getComputedStyle(g).columnGap) || 12;
  const colW = (g.clientWidth - gap * (cols - 1)) / cols + gap;
  const rowH = (parseFloat(getComputedStyle(g).getPropertyValue('--sl-row')) || 150) + gap;
  const s0 = SIZES[it.s], x0 = e.clientX, y0 = e.clientY;
  st.busy = true;
  cell.classList.add('sl-resizing');
  return {
    move(ev) {
      const s = sizeForCells(it.card, s0.w + (ev.clientX - x0) / colW, s0.h + (ev.clientY - y0) / rowH);
      if (s !== it.s) { setSize(el, cell, it, s); import('../native.js').then(N => N.haptic?.('LIGHT')).catch(() => {}); }
    },
    end() {
      cell.classList.remove('sl-resizing');
      st.busy = false; persist(st.items);
      if (st.later) { const f = st.later; st.later = null; f(); }
    }
  };
}

function setSize(el, cell, it, s) {
  it.s = s;
  const html = renderCard(it);
  const neu = document.createElement('div');
  neu.innerHTML = cellHtml(it, html);
  const fresh = neu.firstElementChild;
  cell.querySelector('.sl-body').replaceWith(fresh.querySelector('.sl-body'));
  cell.querySelector('.sl-sz').replaceWith(fresh.querySelector('.sl-sz'));
  cell.classList.toggle('sl-empty', !html);
  cell.dataset.s = s;
  cell.querySelector('.sl-body').inert = st.editing;
  relayout(el);
}

/** Langes Drücken (außerhalb), Ziehen und Eckgriff (im Bearbeiten-Modus).
 *  Maus: Ziehen ab 5 px. Finger: erst kurz halten (180 ms), damit schnelles Wischen weiter scrollt –
 *  nach dem langen Drücken kann man direkt weiterziehen, ohne loszulassen (wie am Home-Bildschirm). */
function bindGesten(el) {
  let lp = null, act = null, pend = null, hold = null, eatClick = false;
  const clearLp = () => { if (lp) { clearTimeout(lp.t); lp = null; } };
  const clearHold = () => { if (hold) { clearTimeout(hold.t); hold = null; } };
  const arm = (cell, e, x, y) => { pend = { cell, e, x, y }; cell.classList.add('sl-lift'); };
  const disarm = () => { if (pend) pend.cell.classList.remove('sl-lift'); pend = null; };
  const down = e => {
    if (e.button > 0 || act) return;
    const cell = e.target.closest('.sl-cell'); if (!cell || !el.contains(cell)) return;
    if (!st.editing) {
      if (e.target.closest('input,textarea,select,[contenteditable]')) return;
      lp = { x: e.clientX, y: e.clientY, t: setTimeout(() => { const p = lp; lp = null; eatClick = true; startBearbeiten(el); arm(cell, e, p.x, p.y); }, 520) };
      return;
    }
    if (e.target.closest('[data-sl-grip]')) { e.preventDefault(); act = resizeStart(el, cell, e); try { cell.setPointerCapture(e.pointerId); } catch { /* */ } return; }
    if (e.target.closest('button')) return;
    if (e.pointerType === 'touch') { hold = { x: e.clientX, y: e.clientY, t: setTimeout(() => { const h = hold; hold = null; arm(cell, e, h.x, h.y); }, 180) }; return; }
    arm(cell, e, e.clientX, e.clientY);
  };
  const move = e => {
    if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) clearLp();
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 8) clearHold(); // Wischen = Scrollen
    if (pend && !act && Math.hypot(e.clientX - pend.x, e.clientY - pend.y) > 5) {
      const p = pend; disarm();
      act = dragStart(el, p.cell, p.e); try { p.cell.setPointerCapture(e.pointerId); } catch { /* */ }
    }
    if (act) { e.preventDefault(); act.move(e); }
  };
  const up = () => { clearLp(); clearHold(); disarm(); if (act) { const a = act; act = null; a.end(); eatClick = true; setTimeout(() => { eatClick = false; }, 60); } };
  const click = e => { if (eatClick) { eatClick = false; e.preventDefault(); e.stopPropagation(); } };
  const ctx = e => { if (e.target.closest('.sl-cell') && (lp || st.editing)) e.preventDefault(); };
  const tm = e => { if (act || pend) e.preventDefault(); }; // Finger hält/zieht eine Karte: Seite nicht mitscrollen
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('click', click, true);
  el.addEventListener('contextmenu', ctx);
  el.addEventListener('touchmove', tm, { passive: false });
  return () => { clearLp(); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.removeEventListener('click', click, true); el.removeEventListener('contextmenu', ctx); el.removeEventListener('touchmove', tm); };
}

/** In today() einmal aufrufen; gibt die Abmeldefunktion zurück. */
export function mountStartGrid(el, redraw) {
  st.el = el; st.redraw = redraw;
  const offG = bindGesten(el);
  const onClick = e => {
    const b = e.target.closest('[data-sl-edit],[data-sl-done],[data-sl-add],[data-sl-bg],[data-sl-reset],[data-sl-rm],[data-sl-sz]');
    if (!b || !el.contains(b)) return;
    const cell = b.closest('.sl-cell');
    if (b.dataset.slEdit != null) startBearbeiten(el);
    else if (b.dataset.slDone != null) fertig(el);
    else if (b.dataset.slAdd != null) galerie(el, redraw);
    else if (b.dataset.slBg != null) hintergrundSheet(el);
    else if (b.dataset.slReset != null) zuruecksetzen(redraw);
    else if (b.dataset.slRm != null && cell) entfernen(el, cell);
    else if (b.dataset.slSz != null && cell) groesseSheet(el, cell);
  };
  const onKey = e => { if (e.key === 'Escape' && st.editing && !document.querySelector('#overlay:not([hidden])')) fertig(el); };
  el.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);
  let w = 0;
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { const g = gridOf(el); if (g && g.clientWidth !== w) { w = g.clientWidth; applyPositions(el); } }) : null;
  ro?.observe(el);
  return () => {
    offG(); el.removeEventListener('click', onClick); document.removeEventListener('keydown', onKey); ro?.disconnect();
    for (const f of st.cleanups.splice(0)) { try { f(); } catch { /* */ } }
    if (st.editing) persist(st.items);
    st.editing = false; st.busy = false; st.later = null; st.el = null; st.redraw = null;
  };
}

function entfernen(el, cell) {
  const i = itemIndex(cell.dataset.k); if (i < 0) return;
  const [it] = st.items.splice(i, 1);
  const before = [...st.items];
  cell.remove();
  relayout(el);
  persist(st.items);
  toast(`„${it.card.title}“ entfernt.`, { action: { label: 'Rückgängig', run: () => { st.items = [...before.slice(0, i), it, ...before.slice(i)]; persist(st.items, { neu: true }); } } });
}

function groesseSheet(el, cell) {
  const it = st.items[itemIndex(cell.dataset.k)]; if (!it) return;
  const c = it.card;
  const s = openSheet('', { title: c.title });
  const draw = () => {
    const i = itemIndex(it.k);
    s.el.innerHTML = `<p class="label">Größe</p>
      <div class="sl-sizes" role="radiogroup" aria-label="Größe">${Object.entries(SIZES).map(([k, z]) => `<button class="sl-size" role="radio" aria-checked="${it.s === k}" data-size="${k}" ${c.sizes.includes(k) ? '' : 'disabled'}>
        <span class="sl-size-ic" style="--w:${z.w};--h:${z.h}"><i></i></span><b>${z.label}</b><span class="tiny">${z.dim}</span></button>`).join('')}</div>
      ${c.sizes.length < 4 ? `<p class="tiny" style="margin-top:6px">Diese Karte gibt es in: ${c.sizes.map(k => SIZES[k].label).join(', ')}.</p>` : ''}
      <p class="label" style="margin-top:16px">Position</p>
      <div class="row"><button class="btn small" data-mv="-1" ${i <= 0 ? 'disabled' : ''}>${icon('up')}Nach vorne</button><button class="btn small" data-mv="1" ${i >= st.items.length - 1 ? 'disabled' : ''}>${icon('down')}Nach hinten</button></div>
      <div class="row" style="margin-top:18px;justify-content:space-between"><button class="btn small ghost" data-rm>${icon('trash')}Entfernen</button><button class="btn small primary" data-close>Fertig</button></div>`;
  };
  draw();
  s.el.onclick = e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    const cur = el.querySelector(`.sl-cell[data-k="${CSS.escape(it.k)}"]`);
    if (b.dataset.size && cur) { setSize(el, cur, it, b.dataset.size); persist(st.items); draw(); }
    else if (b.dataset.mv) { const i = itemIndex(it.k); st.items = moveItem(st.items, i, i + Number(b.dataset.mv)); const g = gridOf(el); const map = new Map([...g.children].map(x => [x.dataset.k, x])); for (const x of st.items) { const n = map.get(x.k); if (n) g.appendChild(n); } relayout(el); persist(st.items); draw(); }
    else if (b.dataset.rm != null && cur) { s.close(); entfernen(el, cur); }
  };
}

function galerie(el, redraw) {
  const s = openSheet('', { title: 'Karte hinzufügen', wide: true });
  const draw = () => {
    const shown = new Set(st.items.map(x => x.k));
    const cards = startCards();
    s.el.innerHTML = `<p class="small muted">Tippe auf „Hinzufügen“ – die Karte kommt ans Ende und lässt sich dann verschieben und in der Größe ändern.</p>
      <div class="sl-gal">${cards.map(c => {
        let prev = '';
        try { prev = c.available() ? c.render(c.size) : ''; } catch { prev = ''; }
        const on = shown.has(c.key);
        return `<div class="sl-gal-item${on ? ' on' : ''}"><div class="sl-prev" inert aria-hidden="true" data-s="${c.size}"><div class="sl-prev-in">${prev || `<div class="card sl-ph"><span class="thumb">${icon(c.icon)}</span><b>${esc(c.title)}</b></div>`}</div></div>
          <div class="sl-gal-txt"><b>${esc(c.title)}</b>${c.desc ? `<span class="tiny">${esc(c.desc)}</span>` : ''}<span class="tiny">Größen: ${c.sizes.map(k => SIZES[k].label).join(' · ')}</span></div>
          ${on ? `<span class="pill">${icon('check', 'width="13" height="13"')} auf der Startseite</span>` : `<button class="btn small primary" data-add="${esc(c.key)}">${icon('plus')}Hinzufügen</button>`}</div>`;
      }).join('')}</div>
      <p class="label" style="margin-top:16px">Vorlagen</p><div class="chips" style="margin-top:8px">${Object.entries(PRESETS).map(([k, p]) => `<button class="chip" data-preset="${k}">${esc(p.label)}</button>`).join('')}</div>`;
  };
  draw();
  s.el.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.add) {
      const c = startCard(b.dataset.add); if (!c) return;
      st.items = [...st.items, { k: c.key, s: c.size, card: c }];
      persist(st.items, { neu: true }); draw();
      toast(`„${c.title}“ hinzugefügt.`, { type: 'ok' });
    } else if (b.dataset.preset) {
      if (!await confirmDialog('Die Startseite nach dieser Vorlage neu ordnen? Deine Größen werden zurückgesetzt.', { ok: 'Übernehmen' })) return;
      persist(defaultLayout(startCards(), PRESETS[b.dataset.preset].keys).items, { neu: true }); s.close();
    }
  };
}

async function zuruecksetzen(redraw) {
  if (!await confirmDialog('Startseite auf den Standard zurücksetzen? Reihenfolge, Größen und ausgeblendete Karten werden zurückgesetzt – dein Hintergrundbild bleibt.', { ok: 'Zurücksetzen' })) return;
  persist(defaultLayout().items, { neu: true });
  toast('Startseite zurückgesetzt.', { type: 'ok' });
}

// ------------------------------------------------------------------ Hintergrundbild (nur auf diesem Gerät)
const bgScope = () => store.scope || 'local';
async function bgLaden() {
  const scope = bgScope();
  if (st.bg.scope === scope) return st.bg;
  if (st.bg.loading) return st.bg.loading;
  st.bg.loading = (async () => {
    const rec = typeof indexedDB === 'undefined' ? null : await bgLesen(scope);
    if (st.bg.url) URL.revokeObjectURL(st.bg.url);
    st.bg = { scope, rec: rec?.blob ? rec : null, url: rec?.blob ? URL.createObjectURL(rec.blob) : null, loading: null };
    return st.bg;
  })();
  return st.bg.loading;
}
const bgStyle = (e, scale = 1) => { const b = bgEinstellungen(e); return { img: `object-position:${b.x}% ${b.y}%;transform-origin:${b.x}% ${b.y}%;transform:scale(${(b.zoom * (b.blur ? 1.06 : 1)).toFixed(3)});${b.blur ? `filter:blur(${(b.blur * scale).toFixed(1)}px)` : ''}`, dim: `opacity:${b.dim}` }; };

function bgAnwenden(el) {
  const show = () => {
    if (!el.isConnected) return;
    let layer = el.querySelector(':scope > .sl-bg');
    const b = st.bg;
    el.classList.toggle('sl-hasbg', !!b.url);
    if (!b.url) { layer?.remove(); return; }
    const s = bgStyle(b.rec);
    if (!layer) { layer = document.createElement('div'); layer.className = 'sl-bg'; layer.setAttribute('aria-hidden', 'true'); layer.innerHTML = '<img alt="" decoding="async"><i></i>'; el.prepend(layer); }
    const img = layer.querySelector('img');
    if (img.getAttribute('src') !== b.url) img.src = b.url;
    img.style.cssText = s.img; layer.querySelector('i').style.cssText = s.dim;
  };
  if (st.bg.scope === bgScope() && !st.bg.loading) show(); else bgLaden().then(show).catch(() => {});
}

function hintergrundSheet(el) {
  let neu = null; // { blob, w, h, type, url }
  const cur = st.bg.rec;
  let e = bgEinstellungen(cur || BG_STANDARD);
  const url = () => neu?.url || st.bg.url;
  const ratio = Math.max(0.45, Math.min(1.6, innerWidth / Math.max(1, innerHeight)));
  const s = openSheet('', { title: 'Hintergrund', onClose: () => { if (neu?.url) URL.revokeObjectURL(neu.url); } });
  const draw = () => {
    const u = url();
    s.el.innerHTML = `<div class="sl-bgprev" style="aspect-ratio:${ratio.toFixed(3)}" data-prev>${u ? `<img alt="Vorschau des Hintergrunds" src="${u}"><i></i>` : `<span class="sl-bgprev-leer">${icon('camera')}<span>Noch kein Bild</span></span>`}
        <span class="sl-bgprev-cards" aria-hidden="true"><span class="card"><b>Karte</b><span class="tiny">Beispiel</span></span><span class="card"><b>Karte</b><span class="tiny">Beispiel</span></span></span></div>
      ${u ? `<p class="tiny" style="text-align:center;margin-top:6px">Bild ziehen, um den Ausschnitt zu verschieben</p>
      <label class="field"><span>Zoom</span><input type="range" min="1" max="3" step="0.01" value="${e.zoom}" data-r="zoom" aria-label="Zoom"></label>
      <label class="field"><span>Abdunkeln (damit die Karten lesbar bleiben)</span><input type="range" min="0.15" max="0.85" step="0.01" value="${e.dim}" data-r="dim" aria-label="Abdunkeln"></label>
      <label class="field"><span>Unschärfe</span><input type="range" min="0" max="24" step="1" value="${e.blur}" data-r="blur" aria-label="Unschärfe"></label>` : ''}
      <div class="row" style="margin-top:12px"><label class="btn small">${icon('upload')}Foto auswählen<input type="file" accept="image/*" data-file hidden></label><label class="btn small ghost">${icon('camera')}Foto aufnehmen<input type="file" accept="image/*" capture="environment" data-file hidden></label></div>
      <p class="tiny" style="margin-top:10px">Privat: Das Bild bleibt nur auf diesem Gerät (verkleinert, ohne Ort/Kameradaten) und wird nicht hochgeladen. Die Anordnung der Karten wird mit deinem Konto abgeglichen, das Bild nicht.</p>
      <div class="row" style="margin-top:14px;justify-content:space-between">${st.bg.url ? `<button class="btn small ghost" data-del>${icon('trash')}Hintergrund entfernen</button>` : '<span></span>'}<span class="row"><button class="btn small ghost" data-close>Abbrechen</button><button class="btn small primary" data-save ${u ? '' : 'disabled'}>Speichern</button></span></div>`;
    vorschau();
  };
  const vorschau = () => {
    const pv = s.el.querySelector('[data-prev]'); const img = pv?.querySelector('img'); if (!img) return;
    const st2 = bgStyle(e, pv.clientWidth / Math.max(1, innerWidth));
    img.style.cssText = st2.img; pv.querySelector('i').style.cssText = st2.dim;
  };
  draw();
  s.el.addEventListener('input', ev => { const k = ev.target.dataset.r; if (!k) return; e = bgEinstellungen({ ...e, [k]: Number(ev.target.value) }); vorschau(); });
  s.el.addEventListener('change', async ev => {
    if (!ev.target.matches('[data-file]')) return;
    const f = ev.target.files?.[0]; if (!f) return;
    try {
      const r = await bildVerkleinern(f);
      if (neu?.url) URL.revokeObjectURL(neu.url);
      neu = { ...r, url: URL.createObjectURL(r.blob) };
      e = bgEinstellungen(BG_STANDARD);
      draw();
    } catch (err) { toast(err?.message || 'Das Bild konnte nicht geladen werden.', { type: 'err' }); }
  });
  // Ausschnitt verschieben
  let drag = null;
  s.el.addEventListener('pointerdown', ev => { const pv = ev.target.closest('[data-prev]'); if (!pv || !pv.querySelector('img')) return; drag = { x: ev.clientX, y: ev.clientY, e0: { ...e }, w: pv.clientWidth, h: pv.clientHeight }; try { pv.setPointerCapture(ev.pointerId); } catch { /* */ } ev.preventDefault(); });
  s.el.addEventListener('pointermove', ev => { if (!drag) return; const f = 120 / drag.e0.zoom; e = bgEinstellungen({ ...e, x: drag.e0.x - (ev.clientX - drag.x) / drag.w * f, y: drag.e0.y - (ev.clientY - drag.y) / drag.h * f }); vorschau(); });
  const endDrag = () => { drag = null; };
  s.el.addEventListener('pointerup', endDrag); s.el.addEventListener('pointercancel', endDrag);
  s.el.addEventListener('click', async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.save != null) {
      const src = neu || st.bg.rec; if (!src?.blob) return;
      try {
        await bgSpeichern(bgScope(), { blob: src.blob, w: src.w, h: src.h, type: src.type || src.blob.type, ...e });
        st.bg.scope = null; await bgLaden();
        s.close(); bgAnwenden(el);
        toast('Hintergrund gespeichert (nur auf diesem Gerät).', { type: 'ok' });
      } catch { toast('Speichern nicht möglich – ist der Gerätespeicher voll?', { type: 'err' }); }
    } else if (b.dataset.del != null) {
      await bgLoeschen(bgScope());
      st.bg.scope = null; await bgLaden();
      s.close(); bgAnwenden(el);
      toast('Hintergrund entfernt.');
    }
  });
}
