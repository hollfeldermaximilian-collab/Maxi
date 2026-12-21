// Übungsbibliothek und Übungsdetail mit 3D-Viewer (Kap. 11, 12, 13, 16, 17) – plus eigene Übungen („Meine Übungen“, nur im eigenen Konto, ohne 3D-Modell).
import { icon, esc, openSheet, toast, lineChart, reducedMotion, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { app, V, vname, prefs, setPrefs, profile, doneSessions, activeSession, plan, savePlan, regeneratePlan, customExercises } from '../app.js';
import { normalize } from '../core/nutrition.js';
import { EQUIPMENT_NAMES, substitutes, availableEquipment, DEFAULT_SETS } from '../core/plan.js';
import { computePRs, lastPerformance, plateCalc, e1rm, e1rmEligible, isWork, E1RM_METHOD, suggestProgression } from '../core/stats.js';
import { fmtNum, fromKg, toKg } from '../core/units.js';
import { parseNum, uid } from '../core/util.js';
import { pageHead, MUSCLE_NAMES, PATTERN_NAMES, setLine, muscleChips, delegate, w } from './common.js';
import { go } from '../main.js';
import { loadingBar } from '../loader.js';

const BAR_IMPLEMENTS = new Set(['barbell', 'ez_bar', 'trap_bar', 'smith', 'landmine']);
const SKILL = { 1: 'Einsteiger', 2: 'Fortgeschritten', 3: 'Erfahren' };
const POSITION = { standing: 'stehend', seated: 'sitzend', lying: 'liegend', prone: 'bauchliegend', hanging: 'hängend', kneeling: 'kniend', supported: 'gestützt', side: 'seitlich' };
const LAT = { bilateral: 'beidseitig', unilateral: 'einseitig', alternating: 'abwechselnd' };
const LOAD = { total: 'Gesamtlast', per_dumbbell: 'pro Hantel', per_side: 'pro Seite', bodyweight: 'Körpergewicht', bodyweight_plus: 'Körpergewicht + Zusatzlast', assisted: 'Unterstützung', machine_stack: 'Maschinenstapel', cable_stack: 'Kabelzug', band: 'Band' };

function matches(v, q) {
  if (!q) return true;
  const hay = normalize([v.name, v.name_en, ...(v.synonyms || []), v.family].join(' '));
  return q.split(/\s+/).every(t => hay.includes(t));
}

/** Suche im Katalog; own = nur eigene Übungen, withOwn = eigene zusätzlich (ohne archivierte). */
function filterCatalog({ q = '', muscle = null, region = null, mine = false, pattern = null, fav = false, own = false, withOwn = false }) {
  const nq = normalize(q.trim());
  const pr = profile();
  const eq = mine && pr ? new Set(availableEquipment(pr)) : null;
  const favs = new Set(prefs().favorites || []);
  const base = own ? customExercises() : withOwn ? [...customExercises(), ...app.catalog] : app.catalog;
  return base.filter(v =>
    matches(v, nq) &&
    (!muscle || (v.muscles?.primary || []).includes(muscle) || (v.muscles?.secondary || []).includes(muscle)) &&
    (!region || regionOf(v) === region) &&
    (!pattern || v.pattern === pattern) &&
    (!fav || favs.has(v.id)) &&
    (!eq || v.equipment.every(e => e === 'bodyweight' || eq.has(e)))
  ).sort((a, b) => {
    if (muscle) { const pa = (a.muscles.primary || []).includes(muscle) ? 0 : 1, pb = (b.muscles.primary || []).includes(muscle) ? 0 : 1; if (pa !== pb) return pa - pb; }
    if (nq) { const sa = normalize(a.name).startsWith(nq) ? 0 : 1, sb = normalize(b.name).startsWith(nq) ? 0 : 1; if (sa !== sb) return sa - sb; }
    return (a.skill - b.skill) || a.name.localeCompare(b.name, 'de');
  });
}

const ownSub = v => [v.category, v.defaults?.sets && v.defaults?.reps ? `${v.defaults.sets} × ${v.defaults.reps}` : '', v.defaults?.kg != null ? w(v.defaults.kg) : ''].filter(Boolean).join(' · ');
const ownRow = (v, favs, tag = 'a') => `<${tag} class="li" ${tag === 'a' ? `href="#ex-${esc(v.id)}"` : `data-id="${esc(v.id)}"`}><span class="thumb">${icon('edit')}</span><span class="grow"><span class="ttl">${esc(v.name)}</span>${favs.has(v.id) ? ' <span style="color:var(--accent)">★</span>' : ''}<br><span class="sub">Eigene Übung · ${esc(ownSub(v))}</span></span>${icon('right')}</${tag}>`;
const row = (v, favs, tag = 'a') => v.custom ? ownRow(v, favs, tag) : `<${tag} class="li" ${tag === 'a' ? `href="#ex-${esc(v.id)}"` : `data-id="${esc(v.id)}"`}><span class="thumb">${icon('dumbbell')}</span><span class="grow"><span class="ttl">${esc(v.name)}</span>${favs.has(v.id) ? ' <span style="color:var(--accent)">★</span>' : ''}<br><span class="sub">${(v.muscles.primary || []).map(m => esc(MUSCLE_NAMES[m] || m)).join(', ')} · ${v.equipment.filter(e => e !== 'bodyweight').map(e => esc(EQUIPMENT_NAMES[e] || e)).join(', ') || 'ohne Geräte'}</span></span>${icon('right')}</${tag}>`;

// ------------------------------------------------------------------ Bibliothek
// Gliederung nach Körperbereich (Überschriften), darin Übungsfamilien mit ihren Varianten.
export const REGIONS = [
  { k: 'chest', n: 'Brust', side: 'front', m: ['chest'] },
  { k: 'back', n: 'Rücken', side: 'back', m: ['back'] },
  { k: 'shoulders', n: 'Schultern', side: 'front', m: ['shoulders'] },
  { k: 'biceps', n: 'Bizeps', side: 'front', m: ['biceps'] },
  { k: 'triceps', n: 'Trizeps', side: 'back', m: ['triceps'] },
  { k: 'forearms', n: 'Unterarme & Griff', side: 'front', m: ['forearms'] },
  { k: 'core', n: 'Bauch & Rumpf', side: 'front', m: ['core'] },
  { k: 'glutes', n: 'Gesäß', side: 'back', m: ['glutes'] },
  { k: 'quads', n: 'Oberschenkel vorne', side: 'front', m: ['quads'] },
  { k: 'hamstrings', n: 'Oberschenkel hinten', side: 'back', m: ['hamstrings'] },
  { k: 'calves', n: 'Waden', side: 'back', m: ['calves'] },
  { k: 'hips', n: 'Hüfte innen & außen', side: 'front', m: ['adductors', 'abductors'] },
  { k: 'neck', n: 'Nacken', side: 'back', m: ['neck'] },
  { k: 'full', n: 'Ganzkörper & Tragen', side: 'front', m: [] },
  { k: 'cardio', n: 'Cardio & Kondition', side: 'front', m: [] },
  { k: 'mobility', n: 'Mobilität & Dehnen', side: 'front', m: [] }
];
const REGION_BY_MUSCLE = Object.fromEntries(REGIONS.flatMap(r => r.m.map(m => [m, r.k])));
export function regionOf(v) {
  if (v.custom) return v.region || 'full';
  if (v.pattern === 'mobility') return 'mobility';
  if (v.pattern === 'conditioning' || v.pattern === 'locomotion') return 'cardio';
  if (v.pattern === 'carry') return 'full';
  return REGION_BY_MUSCLE[(v.muscles?.primary || [])[0]] || 'full';
}
/** Anzeigename einer Familie: häufigster Namensstamm vor der Klammer. */
const famNameCache = new Map();
function familyName(fam, vs) {
  const key = fam + ':' + vs.length; if (famNameCache.has(key)) return famNameCache.get(key);
  const cnt = new Map();
  for (const v of vs) { const b = v.name.split(' (')[0].trim(); cnt.set(b, (cnt.get(b) || 0) + 1); }
  const name = [...cnt.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
  famNameCache.set(key, name); return name;
}
const eqText = v => v.equipment.filter(e => e !== 'bodyweight').map(e => EQUIPMENT_NAMES[e] || e).join(', ') || 'ohne Geräte';

export function library(el) {
  const st = { q: '', region: app.libRegion ? (REGION_BY_MUSCLE[app.libRegion] || app.libRegion) : null, mine: false, pattern: null, fav: false, own: false, open: new Set(), full: new Set() };
  app.libRegion = null;
  let mm = null;
  import('../musclemap.js').then(m => { mm = m; drawList(); }).catch(() => { mm = false; });
  const shell = () => {
    el.innerHTML = `${pageHead('Übungen', `${app.catalog.length} Varianten in ${new Set(app.catalog.map(v => v.family)).size} Übungsfamilien · nach Körperbereich`, `<button class="btn small" data-newex>${icon('plus')}Übung erstellen</button>`)}
      <div class="lib-top">
        <input class="input" type="search" id="lib-q" placeholder="Suchen, z. B. „Kniebeuge“, „Rudern“, „RDL“" aria-label="Übungen suchen" autocomplete="off">
        <div class="chips" id="lib-f" style="margin-top:10px" role="group" aria-label="Filter"></div>
        <div class="chips scroller" id="lib-r" role="group" aria-label="Körperbereich"></div>
      </div>
      <p class="small muted" id="lib-n" aria-live="polite" style="margin-top:6px"></p>
      <div id="lib-list"></div>
      <p class="tiny" style="margin-top:16px">Alle Inhalte sind Redaktionsentwürfe (fachliche Prüfung ausstehend). Keine medizinische Beratung – bei Schmerzen abbrechen und ärztlich abklären.</p>`;
  };
  const famCard = (fam, vs, favs, openAll) => {
    const name = familyName(fam, vs);
    const open = openAll || st.open.has(fam);
    const eqs = [...new Set(vs.flatMap(v => v.equipment.filter(e => e !== 'bodyweight')))].slice(0, 4).map(e => EQUIPMENT_NAMES[e] || e);
    const sk = Math.min(...vs.map(v => v.skill || 1));
    return `<div class="fam${open ? ' open' : ''}">
      <button class="fam-h" data-fam="${esc(fam)}" aria-expanded="${open}"><span class="grow"><span class="ttl">${esc(name)}</span><br><span class="sub">${vs.length} ${vs.length === 1 ? 'Variante' : 'Varianten'} · ${esc(eqs.join(', ') || 'ohne Geräte')} · ab ${SKILL[sk] || 'Einsteiger'}</span></span>${icon(open ? 'up' : 'down')}</button>
      ${open ? `<div class="fam-v">${vs.map(v => `<a class="li" href="#ex-${esc(v.id)}"><span class="grow"><span class="ttl">${esc(v.name)}</span>${favs.has(v.id) ? ' <span style="color:var(--accent)">★</span>' : ''}<br><span class="sub">${esc(eqText(v))} · ${esc(SKILL[v.skill] || '')}</span></span>${icon('right')}</a>`).join('')}</div>` : ''}
    </div>`;
  };
  const drawList = () => {
    const list = el.querySelector('#lib-list'); if (!list) return;
    if (!app.catalogReady && !app.catalog.length) { list.innerHTML = '<p class="muted">Katalog lädt …</p>'; return; }
    const favs = new Set(prefs().favorites || []);
    el.querySelector('#lib-f').innerHTML = `<button class="chip" data-f="own" aria-pressed="${st.own}">Meine Übungen</button><button class="chip" data-f="fav" aria-pressed="${st.fav}">★ Favoriten</button>${profile() ? `<button class="chip" data-f="mine" aria-pressed="${st.mine}">Meine Ausrüstung</button>` : ''}
      <select class="input" id="lib-p" style="width:auto;min-height:40px" aria-label="Bewegungsmuster"><option value="">Alle Bewegungsmuster</option>${Object.entries(PATTERN_NAMES).filter(([k]) => app.catalog.some(v => v.pattern === k)).map(([k, n]) => `<option value="${k}" ${st.pattern === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
    const ownHits = filterCatalog({ ...st, own: true });
    const ownBlock = ownHits.length || st.own ? `<section class="reg" id="reg-own" aria-labelledby="regh-own">
        <div class="reg-h"><span class="reg-ic" aria-hidden="true">${icon('edit')}</span><div class="grow"><h2 id="regh-own">Meine Übungen</h2><p class="small muted">${ownHits.length} eigene ${ownHits.length === 1 ? 'Übung' : 'Übungen'} · nur in deinem Konto sichtbar</p></div><button class="btn small ghost" data-newex>${icon('plus')}Neu</button></div>
        <div class="list">${ownHits.map(v => ownRow(v, favs)).join('') || `<p class="small muted" style="padding:6px 2px">${customExercises().length ? 'Keine eigene Übung passt zu Suche oder Filter.' : 'Noch keine eigene Übung. Lege z. B. „Isolaterale Kniebeugen“ an – Name, Kategorie, Gewicht, Sätze und Wiederholungen genügen.'}</p>`}</div>
      </section>` : '';
    if (st.own) {
      el.querySelector('#lib-r').innerHTML = '';
      el.querySelector('#lib-n').textContent = `${ownHits.length} eigene Übungen`;
      list.innerHTML = ownBlock; return;
    }
    const hits = filterCatalog(st);
    const byRegion = new Map(REGIONS.map(r => [r.k, new Map()]));
    for (const v of hits) { const fams = byRegion.get(regionOf(v)); if (!fams.has(v.family)) fams.set(v.family, []); fams.get(v.family).push(v); }
    el.querySelector('#lib-r').innerHTML = `<button class="chip" data-r="" aria-pressed="${!st.region}">Alle</button>` + REGIONS.filter(r => byRegion.get(r.k).size || st.region === r.k).map(r => `<button class="chip" data-r="${r.k}" aria-pressed="${st.region === r.k}">${esc(r.n)}</button>`).join('');
    const searching = !!st.q.trim() || st.fav;
    const regions = REGIONS.filter(r => (!st.region || st.region === r.k) && byRegion.get(r.k).size);
    el.querySelector('#lib-n').textContent = `${hits.length + ownHits.length} Übungen${st.region ? ` · ${REGIONS.find(r => r.k === st.region)?.n}` : ''}`;
    list.innerHTML = ownBlock + regions.map(r => {
      const fams = [...byRegion.get(r.k).entries()].sort((a, b) => Math.min(...a[1].map(v => v.skill)) - Math.min(...b[1].map(v => v.skill)) || b[1].length - a[1].length);
      const nVar = fams.reduce((n, f) => n + f[1].length, 0);
      const cap = st.region || st.full.has(r.k) || searching ? fams.length : 6;
      const fig = mm && r.m.length ? `<span class="reg-fig" aria-hidden="true">${mm.muscleMapSVG({ values: Object.fromEntries(r.m.map(m => [m, 1])), side: r.side })}</span>` : `<span class="reg-ic" aria-hidden="true">${icon(r.k === 'cardio' ? 'run' : r.k === 'mobility' ? 'body' : 'dumbbell')}</span>`;
      return `<section class="reg" id="reg-${r.k}" aria-labelledby="regh-${r.k}">
        <div class="reg-h">${fig}<div class="grow"><h2 id="regh-${r.k}">${esc(r.n)}</h2><p class="small muted">${fams.length} Übungen · ${nVar} Varianten</p></div></div>
        <div class="fam-list">${fams.slice(0, cap).map(([f, vs]) => famCard(f, vs, favs, searching && vs.length <= 6)).join('')}</div>
        ${fams.length > cap ? `<button class="btn ghost block" data-full="${r.k}" style="margin-top:8px">Alle ${fams.length} ${esc(r.n)}-Übungen anzeigen</button>` : ''}
      </section>`;
    }).join('') || (ownHits.length ? '' : `<div class="empty">${icon('search')}<p>Keine Übung gefunden. Andere Schreibweise oder weniger Filter probieren.</p>${st.q.trim() ? `<button class="btn" data-newex="${esc(st.q.trim())}">${icon('plus')}„${esc(st.q.trim())}“ als eigene Übung erstellen</button>` : ''}</div>`);
  };
  shell(); drawList();
  const q = el.querySelector('#lib-q');
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = q.value; drawList(); }, 140); });
  el.addEventListener('click', e => {
    const nx = e.target.closest('[data-newex]');
    if (nx) { import('./sport.js').then(m => m.customExerciseSheet(null, () => drawList(), { name: nx.dataset.newex || '' })); return; }
    const f = e.target.closest('[data-f]'); if (f) { st[f.dataset.f] = !st[f.dataset.f]; drawList(); return; }
    const r = e.target.closest('[data-r]'); if (r) { st.region = r.dataset.r || null; drawList(); el.querySelector('.lib-top')?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }); return; }
    const fh = e.target.closest('[data-fam]'); if (fh) { const k = fh.dataset.fam; st.open.has(k) ? st.open.delete(k) : st.open.add(k); drawList(); el.querySelector(`[data-fam="${CSS.escape(k)}"]`)?.focus(); return; }
    const full = e.target.closest('[data-full]'); if (full) { st.full.add(full.dataset.full); drawList(); }
  });
  el.addEventListener('change', e => { if (e.target.id === 'lib-p') { st.pattern = e.target.value || null; drawList(); } });
  const onCat = () => drawList();
  document.addEventListener('athvx:catalog', onCat);
  const offStore = store.on(c => { if (c === 'myexercises' || c === '*') drawList(); });
  return () => { document.removeEventListener('athvx:catalog', onCat); offStore(); };
}

// ------------------------------------------------------------------ 3D-Viewer-Block
function viewerBlock(v) {
  return `<div class="card" style="padding:10px">
    <div class="v3d-host" id="v3d" aria-label="3D-Ansicht: ${esc(v.name)}. Die Textanleitung folgt unten."><div class="v3d-ph"></div></div></div>`;
}

async function mountViewer(root, v) {
  const host = root.querySelector('#v3d'); if (!host) return null;
  // Ein Balken für den ganzen 3D-Ladevorgang: Modul → three.js → Körpermodell → erstes Bild (viewer3d.js übernimmt ihn)
  const bar = loadingBar(host.querySelector('.v3d-ph') || host, { label: '3D-Ansicht wird geladen …', overlay: true, creep: false });
  bar.creep(0.08, 1500);
  let viewer = null;
  try {
    const m = await import('../viewer3d.js');
    const pending = m.createViewer(host, { reducedMotion: reducedMotion(), progress: bar });
    for (const c of [...host.children]) if (!c.classList.contains('v3d-root')) c.remove(); // Platzhalter weg, Balken sitzt jetzt in der Bühne
    viewer = await pending;
    viewer.load(v);
    if (!reducedMotion()) viewer.play();
  } catch (e) {
    console.warn('3D', e);
    try { viewer?.dispose(); } catch { /* */ }
    bar.remove();
    host.innerHTML = '<div class="v3d-ph"></div>';
    loadingBar(host.firstChild, { overlay: true, creep: false }).fail('3D-Ansicht konnte nicht geladen werden. Die Textanleitung unten ist vollständig.');
    return null;
  }
  return () => { try { viewer.dispose(); } catch { /* */ } };
}

function guideCards(v) {
  return `<div class="grid2" style="margin-top:14px">
    <div class="card"><h3>${icon('list', 'width="16" height="16"')} Aufbau</h3><ol class="small" style="margin-top:6px;padding-left:18px">${(v.setup || []).map(x => `<li>${esc(x)}</li>`).join('')}</ol></div>
    <div class="card"><h3>${icon('check', 'width="16" height="16"')} Ausführung</h3><ul class="small" style="margin-top:6px;padding-left:18px">${(v.cues || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
    <div class="card"><h3>${icon('drop', 'width="16" height="16"')} Atmung</h3><p class="small" style="margin-top:6px">${esc(v.breathing || '–')}</p></div>
    <div class="card"><h3>${icon('shield', 'width="16" height="16"')} Sicherheit</h3><p class="small" style="margin-top:6px">${esc(v.safety || '–')}</p></div></div>`;
}

const facts = v => `<dl class="kv" style="margin-top:10px">
  <dt>Muster</dt><dd>${esc(PATTERN_NAMES[v.pattern] || v.pattern)}</dd>
  <dt>Geräte</dt><dd>${v.equipment.map(e => esc(EQUIPMENT_NAMES[e] || e)).join(', ')}</dd>
  <dt>Position</dt><dd>${esc(POSITION[v.position] || v.position || '–')}${v.bench != null ? ` · Bank ${v.bench}°` : ''}</dd>
  <dt>Seiten</dt><dd>${esc(LAT[v.laterality] || '–')}</dd>
  <dt>Niveau</dt><dd>${esc(SKILL[v.skill] || '–')}</dd>
  <dt>Last</dt><dd>${esc(LOAD[v.load_basis] || v.load_basis)}</dd>
  <dt>Pause</dt><dd>${v.rest ? `${v.rest} s (Standard)` : '–'}</dd></dl>`;

// ------------------------------------------------------------------ Detail
/** Platzhalter statt 3D-Ansicht für eigene Übungen – ehrlich: kein Modell, keine geprüfte Anleitung. */
function ownBlock(v) {
  return `<div class="card ex-own"><div class="ex-own-ph" aria-hidden="true">${icon('cube', 'width="34" height="34"')}</div>
    <h3>Eigene Übung</h3><p class="small muted" style="margin-top:4px">Nur in deinem Konto sichtbar. Für eigene Übungen gibt es kein 3D-Modell und keine geprüfte Anleitung – führe sie so aus, wie du sie kennst.</p>
    ${v.archived ? `<p class="note" style="margin-top:8px">${icon('info', 'width="14" height="14"')} Ausgeblendet: nicht mehr auswählbar, bleibt im Verlauf lesbar.</p>` : ''}</div>`;
}
const ownFacts = v => `<dl class="kv" style="margin-top:10px">
  <dt>Kategorie</dt><dd>${esc(v.category || 'Sonstiges')}</dd>
  <dt>Startwerte</dt><dd>${v.defaults?.sets || DEFAULT_SETS} Sätze × ${v.defaults?.reps || 10} Wdh.</dd>
  <dt>Gewicht</dt><dd>${v.defaults?.kg != null ? w(v.defaults.kg) : 'nicht festgelegt'}</dd></dl>`;

export function exerciseDetail(el, id) {
  el._exOff?.(); el._exOff = null; // erneutes Zeichnen (Favorit, Bearbeiten) ohne doppelte Listener
  const v = V(id);
  if (!v) {
    el.innerHTML = app.catalog.length ? `<div class="empty">${icon('search')}<p>Übung nicht gefunden.</p><a class="btn" href="#library">Zur Bibliothek</a></div>` : '<p class="muted">Katalog lädt …</p>';
    if (!app.catalog.length) { const f = () => { document.removeEventListener('athvx:catalog', f); exerciseDetail(el, id); }; document.addEventListener('athvx:catalog', f); }
    return;
  }
  const own = !!v.custom;
  const p = prefs(); const favs = new Set(p.favorites || []);
  const variants = own ? [] : app.catalog.filter(x => x.family === v.family && x.id !== v.id);
  const hist = doneSessions();
  const prs = computePRs(hist, app.byId)[v.id];
  const last = lastPerformance(v.id, hist);
  const prog = suggestProgression(v, [8, 12], hist);
  const subs = own ? [] : substitutes(v, app.catalog, profile() || {}, { limit: 5 });
  const pr = profile();
  const excluded = (pr?.exclude || []).includes(v.id);
  const isBar = BAR_IMPLEMENTS.has(v.implement);
  const muscleValues = Object.fromEntries([...(v.muscles.secondary || []).map(m => [m, 0.45]), ...(v.muscles.primary || []).map(m => [m, 1])]);

  const hasMuscles = (v.muscles.primary || []).length + (v.muscles.secondary || []).length > 0;
  el.innerHTML = `${pageHead(esc(v.name), own ? `Eigene Übung · ${esc(v.category || 'Sonstiges')}` : esc(v.name_en || ''), `${own ? `<button class="btn icon ghost" data-act="ownedit" aria-label="Übung bearbeiten">${icon('edit')}</button>` : ''}<button class="btn icon ghost" data-act="fav" aria-pressed="${favs.has(v.id)}" aria-label="${favs.has(v.id) ? 'Aus Favoriten entfernen' : 'Zu Favoriten'}">${favs.has(v.id) ? '★' : '☆'}</button>`, { r: 'library', label: 'Übungen' })}
    ${v.status === 'draft' ? `<p class="note" style="margin-bottom:12px">${icon('info', 'width="14" height="14"')} Redaktionsentwurf – fachliche Prüfung ausstehend. Keine medizinische Beratung.</p>` : ''}
    ${variants.length ? `<p class="tiny muted" style="margin-bottom:6px">Varianten (${variants.length})</p><div class="chips" style="margin-bottom:12px" role="navigation" aria-label="Varianten">${variants.map((x, i) => `<a class="chip" href="#ex-${esc(x.id)}"${i >= 5 ? ' hidden' : ''}>${esc(x.name)}</a>`).join('')}${variants.length > 5 ? `<button class="chip" data-act="morevar">+${variants.length - 5} weitere</button>` : ''}</div>` : ''}
    <div class="grid2">${own ? ownBlock(v) : viewerBlock(v)}
      <div class="card"><h3>${own ? 'Kategorie & Startwerte' : 'Muskeln'}</h3>${hasMuscles ? `<div class="chips" style="margin-top:8px">${muscleChips(v)}</div><p class="tiny" style="margin-top:4px">hervorgehoben = Hauptmuskel, umrandet = unterstützend${own ? ' (aus der Kategorie abgeleitet)' : ''}</p>
        <div id="ex-mm" class="mm-wrap" style="max-width:260px;margin:10px auto 0"></div>` : ''}${own ? ownFacts(v) : facts(v)}</div></div>
    ${own ? '' : guideCards(v)}
    ${(v.pins || []).length ? `<div class="card" style="margin-top:14px"><h3>Merkpunkte</h3><ul class="small" style="margin-top:6px;padding-left:18px">${v.pins.map(x => `<li>${esc(x.text)}</li>`).join('')}</ul></div>` : ''}
    <div class="grid2" style="margin-top:14px">
      <div class="card"><h3>Deine Werte</h3>
        ${last ? `<p class="small" style="margin-top:6px">Zuletzt (${esc(last.date)}): ${last.sets.filter(isWork).map(setLine).map(esc).join(', ')}</p>` : '<p class="small muted" style="margin-top:6px">Noch nicht trainiert.</p>'}
        ${prs?.maxWeight ? `<p class="small">Höchstlast: ${w(prs.maxWeight.value)} × ${prs.maxWeight.reps}${prs.bestE1rm ? ` · e1RM ≈ ${w(prs.bestE1rm.value)}` : ''}</p>` : ''}
        ${prs?.maxReps ? `<p class="small">Max. Wiederholungen: ${prs.maxReps.value}</p>` : ''}
        ${prog.action !== 'none' ? `<p class="small" style="margin-top:6px;color:var(--accent)">${esc(prog.reason)}</p><p class="tiny">${esc(prog.basis || '')} · Regel ${esc(prog.rule_version)} (Beispiel 8–12 Wdh.)</p>` : ''}
        <div id="ex-chart" style="height:150px;margin-top:8px"></div>
        ${e1rmEligible(v) ? `<p class="tiny">${esc(E1RM_METHOD)}</p>` : ''}</div>
      ${own ? '' : `<div class="card"><h3>Alternativen</h3><div class="list" style="margin-top:4px">${subs.map(x => `<a class="li" href="#ex-${esc(x.id)}"><span class="grow"><span class="ttl">${esc(vname(x.id))}</span><br><span class="sub">${esc(x.why)}</span></span>${icon('right')}</a>`).join('') || '<p class="small muted">Keine Alternative mit deiner Ausrüstung.</p>'}</div></div>`}</div>
    ${isBar ? `<div class="card" style="margin-top:14px"><h3>Scheibenrechner</h3>
      <div class="row" style="margin-top:8px"><label class="field" style="flex:1"><span>Zielgewicht (${p.units})</span><input class="input" id="pc-t" inputmode="decimal" value="${last?.sets?.find(isWork)?.weight_kg ? fmtNum(fromKg(last.sets.find(isWork).weight_kg, p.units)) : ''}"></label>
      <label class="field" style="width:120px"><span>Stange (kg)</span><input class="input" id="pc-b" inputmode="decimal" value="${fmtNum(p.bar)}"></label></div>
      <div id="pc-out" style="margin-top:8px" aria-live="polite"></div><p class="tiny">Scheibenbestand unter Einstellungen › Einheiten &amp; Studio anpassen. Berechnung in kg.</p></div>` : ''}
    <div class="row" style="margin-top:16px">
      ${activeSession() ? `<button class="btn primary" data-act="addtosession">${icon('plus')}Zum laufenden Training</button>` : ''}
      ${pr && !own ? `<button class="btn ghost" data-act="exclude">${excluded ? 'Wieder in Pläne aufnehmen' : 'In Plänen nicht verwenden'}</button>` : ''}
      ${own ? `<button class="btn ghost" data-act="ownedit">${icon('edit')}Bearbeiten</button><button class="btn ghost" data-act="owndel" style="color:var(--err)">${icon('trash')}${v.archived ? 'Endgültig löschen …' : 'Löschen'}</button>${v.archived ? '<button class="btn ghost" data-act="ownrestore">Wieder einblenden</button>' : ''}` : ''}</div>`;

  let disposeViewer = null, alive = true;
  if (!own) mountViewer(el, v).then(d => { if (alive) disposeViewer = d; else d?.(); });
  if (hasMuscles) import('../musclemap.js').then(m => { const box = el.querySelector('#ex-mm'); if (box) box.innerHTML = m.muscleMapSVG({ values: muscleValues, selected: null, side: ['back', 'hamstrings', 'glutes', 'calves', 'triceps'].includes(v.muscles.primary[0]) ? 'back' : 'front' }); }).catch(() => { });

  // Verlauf
  const pts = hist.slice().reverse().map(s => {
    const ex = s.exercises.find(e => e.variant_id === v.id); if (!ex) return null;
    const work = ex.sets.filter(isWork); if (!work.length) return null;
    const val = e1rmEligible(v) ? Math.max(...work.map(x => e1rm(x.weight_kg, x.reps) || 0)) : work.some(x => x.weight_kg) ? Math.max(...work.map(x => x.weight_kg || 0)) : Math.max(...work.map(x => x.reps || x.sec || 0));
    return val ? { label: new Date(s.started_at).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }), v: Math.round((work.some(x => x.weight_kg) ? fromKg(val, p.units) : val) * 10) / 10 } : null;
  }).filter(Boolean);
  const ch = el.querySelector('#ex-chart');
  if (ch) { if (pts.length >= 2) lineChart(ch, pts, { fmt: x => fmtNum(x) }); else ch.remove(); }

  const calc = () => {
    const out = el.querySelector('#pc-out'); if (!out) return;
    const t = parseNum(el.querySelector('#pc-t').value), b = parseNum(el.querySelector('#pc-b').value);
    if (t == null || b == null) { out.innerHTML = ''; return; }
    const r = plateCalc(toKg(t, p.units), b, p.plates);
    const fmtSide = arr => arr.length ? arr.map(x => fmtNum(x, 2)).join(' + ') + ' kg' : 'keine Scheiben';
    out.innerHTML = r.ok ? `<p><b>Pro Seite:</b> ${fmtSide(r.perSide)}</p>` :
      `<p class="note warn">${esc(r.reason)}</p>${r.lower ? `<p class="small">Darunter: ${fmtNum(r.lower.total, 2)} kg (${fmtSide(r.lower.perSide)} je Seite)</p>` : ''}${r.higher ? `<p class="small">Darüber: ${fmtNum(r.higher.total ?? r.higher, 2)} kg${r.higher.perSide ? ` (${fmtSide(r.higher.perSide)} je Seite)` : ''}</p>` : ''}`;
  };
  const onInput = e => { if (e.target.id === 'pc-t' || e.target.id === 'pc-b') calc(); };
  el.addEventListener('input', onInput);
  calc();
  const ownDoc = () => store.get('myexercises', v.id);

  const off = delegate(el, {
    morevar: b => { b.parentElement.querySelectorAll('a.chip[hidden]').forEach(a => { a.hidden = false; }); b.remove(); },
    fav: () => { const f = new Set(prefs().favorites || []); f.has(v.id) ? f.delete(v.id) : f.add(v.id); setPrefs({ favorites: [...f] }); exerciseDetail(el, id); },
    exclude: () => {
      const cur = profile(); const ex = new Set(cur.exclude || []);
      ex.has(v.id) ? ex.delete(v.id) : ex.add(v.id);
      store.setMeta('profile', { ...cur, exclude: [...ex] });
      const pl = plan();
      if (ex.has(v.id) && pl?.days.some(d => d.exercises.some(pe => pe.variant_id === v.id))) {
        toast('Ausgeschlossen. Im aktuellen Plan enthalten – neu erzeugen?', { action: { label: 'Plan neu', run: () => { const np = regeneratePlan({ ...cur, exclude: [...ex] }); savePlan(np, `${v.name} ausgeschlossen`); toast('Neuer Plan aktiv.', { type: 'ok' }); } }, ms: 7000 });
      } else toast(ex.has(v.id) ? 'Wird in neuen Plänen nicht verwendet.' : 'Wieder erlaubt.');
      exerciseDetail(el, id);
    },
    ownedit: () => { const d = ownDoc(); if (d) import('./sport.js').then(m => m.customExerciseSheet(d, nid => { if (nid) exerciseDetail(el, nid); else if (!store.get('myexercises', v.id)) go('library'); else exerciseDetail(el, id); })); },
    owndel: async () => {
      const d = ownDoc(); if (!d) return;
      if (d.archived) {
        if (!await confirmDialog(`„${d.name}“ endgültig löschen? Im Verlauf steht dann „Unbekannte Übung“.`, { ok: 'Endgültig löschen', danger: true })) return;
        store.del('myexercises', d.id); toast('Übung gelöscht.'); go('library'); return;
      }
      const m = await import('./sport.js');
      if (await m.deleteCustomExercise(d)) { if (store.get('myexercises', d.id)) exerciseDetail(el, id); else go('library'); }
    },
    ownrestore: () => { const d = ownDoc(); if (!d) return; store.put('myexercises', { ...d, archived: false, updated_at: new Date().toISOString() }); toast('Wieder auswählbar.', { type: 'ok' }); exerciseDetail(el, id); },
    addtosession: () => {
      const s = activeSession(); if (!s) return;
      const n = own ? Math.max(1, Math.min(20, v.defaults?.sets || DEFAULT_SETS)) : DEFAULT_SETS;
      const tgt = own ? [v.defaults?.reps || 10, v.defaults?.reps || 10] : v.log_type === 'time' ? [30, 45] : [8, 12];
      s.exercises.push({ uid: uid('ex'), variant_id: v.id, note: '', superset: null, sets: Array.from({ length: n }, () => ({ id: uid('set'), type: 'work', target: tgt, unit: v.log_type === 'time' ? 'sec' : 'reps', rest: v.rest || 90, weight_kg: own ? (v.defaults?.kg ?? null) : null, reps: null, done: false })) });
      s.events.push({ id: uid('ev'), t: new Date().toISOString(), type: 'ex_add', data: { variant_id: v.id } });
      store.put('sessions', s); go('session');
    }
  });
  const dispose = () => { alive = false; off(); el.removeEventListener('input', onInput); disposeViewer?.(); if (el._exOff === dispose) el._exOff = null; };
  el._exOff = dispose;
  return () => el._exOff?.(); // der Router hält die erste Rückgabe – sie räumt immer das aktuell Gezeichnete ab
}

/** Kompakte Anleitung als Sheet (aus der Live-Session). */
export function exerciseSheet(id) {
  const v = V(id); if (!v) return;
  if (v.custom) { openSheet(`${ownBlock(v)}${ownFacts(v)}<a class="btn ghost block" style="margin-top:12px" href="#ex-${esc(v.id)}" data-close>Details & Verlauf</a>`, { title: v.name }); return; }
  let dispose = null;
  const sh = openSheet(`${viewerBlock(v)}${v.status === 'draft' ? '<p class="tiny" style="margin-top:8px">Redaktionsentwurf – fachliche Prüfung ausstehend.</p>' : ''}${guideCards(v)}<a class="btn ghost block" style="margin-top:12px" href="#ex-${esc(v.id)}" data-close>Alle Details</a>`, { title: v.name, wide: true, onClose: () => dispose?.() });
  mountViewer(sh.el, v).then(d => { dispose = d; });
}

/** Übungsauswahl-Sheet: cb(variantId). Sucht in Katalog + eigenen Übungen; „Übung erstellen“ legt eine eigene an und wählt sie direkt. */
export function pickExercise(cb, { allowCreate = true, title = 'Übung hinzufügen' } = {}) {
  const favs = new Set(prefs().favorites || []);
  const recent = [...new Set(doneSessions().slice(0, 10).flatMap(s => s.exercises.map(e => e.variant_id)))].map(V).filter(v => v && !v.archived).slice(0, 8);
  let ownOnly = false;
  const sh = openSheet(`<input class="input" type="search" id="pk-q" placeholder="Übung suchen (Katalog + eigene)" aria-label="Übung suchen" autocomplete="off">
    <div class="row" style="margin-top:8px;gap:8px;flex-wrap:wrap"><button class="chip" id="pk-own" aria-pressed="false">Meine Übungen</button>
      <label class="switch" style="flex:1;min-width:180px"><span class="small">Nur mit meiner Ausrüstung</span><input type="checkbox" id="pk-mine" ${profile() ? 'checked' : 'disabled'}></label></div>
    ${allowCreate ? `<button class="btn ghost block" id="pk-new" style="margin-top:8px">${icon('plus')}Übung erstellen</button>` : ''}
    <div class="list" id="pk-list" style="margin-top:8px"></div>`, { title });
  const create = name => import('./sport.js').then(m => m.customExerciseSheet(null, nid => { if (nid) cb(nid); }, { name }));
  const draw = () => {
    const q = sh.el.querySelector('#pk-q').value;
    const mine = sh.el.querySelector('#pk-mine').checked;
    const nq = normalize(q.trim());
    let html = '';
    if (ownOnly) {
      const list = filterCatalog({ q, own: true });
      html = list.map(v => ownRow(v, favs, 'button')).join('') || `<p class="muted small">${customExercises().length ? 'Keine eigene Übung passt.' : 'Noch keine eigenen Übungen.'}</p>`;
    } else if (!q.trim()) {
      const own = customExercises().slice(0, 6);
      if (own.length) html += `<p class="label">Meine Übungen</p>${own.map(v => ownRow(v, favs, 'button')).join('')}`;
      const list = recent.length ? recent : filterCatalog({ q: '', mine }).slice(0, 20);
      html += `<p class="label">${recent.length ? 'Zuletzt verwendet' : 'Vorschläge'}</p>${list.map(v => row(v, favs, 'button')).join('')}`;
    } else {
      const list = filterCatalog({ q, mine, withOwn: true }).slice(0, 40);
      html = list.map(v => row(v, favs, 'button')).join('') || '<p class="muted small">Nichts gefunden.</p>';
      if (allowCreate && !list.some(v => normalize(v.name) === nq)) html += `<button class="li" data-new="${esc(q.trim())}"><span class="thumb">${icon('plus')}</span><span class="grow"><span class="ttl">„${esc(q.trim())}“ als eigene Übung erstellen</span><br><span class="sub">Name, Kategorie, Gewicht, Sätze, Wiederholungen</span></span></button>`;
    }
    sh.el.querySelector('#pk-list').innerHTML = html;
  };
  draw();
  sh.el.querySelector('#pk-q').oninput = draw;
  sh.el.querySelector('#pk-mine').onchange = draw;
  sh.el.querySelector('#pk-own').onclick = e => { ownOnly = !ownOnly; e.currentTarget.setAttribute('aria-pressed', ownOnly); draw(); };
  sh.el.querySelector('#pk-new')?.addEventListener('click', () => create(sh.el.querySelector('#pk-q').value.trim()));
  setTimeout(() => sh.el.querySelector('#pk-q')?.focus(), 60);
  sh.el.addEventListener('click', e => {
    const nb = e.target.closest('[data-new]'); if (nb) { create(nb.dataset.new); return; }
    const b = e.target.closest('[data-id]'); if (!b) return; sh.close(); cb(b.dataset.id);
  });
}
