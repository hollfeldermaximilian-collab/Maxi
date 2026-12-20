// Übungsbibliothek und Übungsdetail mit 3D-Viewer (Kap. 11, 12, 13, 16, 17).
import { icon, esc, openSheet, toast, lineChart, reducedMotion } from '../ui.js';
import { store } from '../store.js';
import { app, V, vname, prefs, setPrefs, profile, doneSessions, activeSession, plan, savePlan, regeneratePlan } from '../app.js';
import { normalize } from '../core/nutrition.js';
import { EQUIPMENT_NAMES, substitutes, availableEquipment, LEVEL_SKILL } from '../core/plan.js';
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

function filterCatalog({ q = '', muscle = null, region = null, mine = false, pattern = null, fav = false }) {
  const nq = normalize(q.trim());
  const pr = profile();
  const eq = mine && pr ? new Set(availableEquipment(pr)) : null;
  const favs = new Set(prefs().favorites || []);
  return app.catalog.filter(v =>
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

const row = (v, favs, tag = 'a') => `<${tag} class="li" ${tag === 'a' ? `href="#ex-${esc(v.id)}"` : `data-id="${esc(v.id)}"`}><span class="thumb">${icon('dumbbell')}</span><span class="grow"><span class="ttl">${esc(v.name)}</span>${favs.has(v.id) ? ' <span style="color:var(--accent)">★</span>' : ''}<br><span class="sub">${(v.muscles.primary || []).map(m => esc(MUSCLE_NAMES[m] || m)).join(', ')} · ${v.equipment.filter(e => e !== 'bodyweight').map(e => esc(EQUIPMENT_NAMES[e] || e)).join(', ') || 'ohne Geräte'}</span></span>${icon('right')}</${tag}>`;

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
  const st = { q: '', region: app.libRegion ? (REGION_BY_MUSCLE[app.libRegion] || app.libRegion) : null, mine: false, pattern: null, fav: false, open: new Set(), full: new Set() };
  app.libRegion = null;
  let mm = null;
  import('../musclemap.js').then(m => { mm = m; drawList(); }).catch(() => { mm = false; });
  const shell = () => {
    el.innerHTML = `${pageHead('Übungen', `${app.catalog.length} Varianten in ${new Set(app.catalog.map(v => v.family)).size} Übungsfamilien · nach Körperbereich`)}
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
    el.querySelector('#lib-f').innerHTML = `<button class="chip" data-f="fav" aria-pressed="${st.fav}">★ Favoriten</button>${profile() ? `<button class="chip" data-f="mine" aria-pressed="${st.mine}">Meine Ausrüstung</button>` : ''}
      <select class="input" id="lib-p" style="width:auto;min-height:40px" aria-label="Bewegungsmuster"><option value="">Alle Bewegungsmuster</option>${Object.entries(PATTERN_NAMES).filter(([k]) => app.catalog.some(v => v.pattern === k)).map(([k, n]) => `<option value="${k}" ${st.pattern === k ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
    const hits = filterCatalog(st);
    const byRegion = new Map(REGIONS.map(r => [r.k, new Map()]));
    for (const v of hits) { const fams = byRegion.get(regionOf(v)); if (!fams.has(v.family)) fams.set(v.family, []); fams.get(v.family).push(v); }
    el.querySelector('#lib-r').innerHTML = `<button class="chip" data-r="" aria-pressed="${!st.region}">Alle</button>` + REGIONS.filter(r => byRegion.get(r.k).size || st.region === r.k).map(r => `<button class="chip" data-r="${r.k}" aria-pressed="${st.region === r.k}">${esc(r.n)}</button>`).join('');
    const searching = !!st.q.trim() || st.fav;
    const regions = REGIONS.filter(r => (!st.region || st.region === r.k) && byRegion.get(r.k).size);
    el.querySelector('#lib-n').textContent = `${hits.length} Übungen${st.region ? ` · ${REGIONS.find(r => r.k === st.region)?.n}` : ''}`;
    list.innerHTML = regions.map(r => {
      const fams = [...byRegion.get(r.k).entries()].sort((a, b) => Math.min(...a[1].map(v => v.skill)) - Math.min(...b[1].map(v => v.skill)) || b[1].length - a[1].length);
      const nVar = fams.reduce((n, f) => n + f[1].length, 0);
      const cap = st.region || st.full.has(r.k) || searching ? fams.length : 6;
      const fig = mm && r.m.length ? `<span class="reg-fig" aria-hidden="true">${mm.muscleMapSVG({ values: Object.fromEntries(r.m.map(m => [m, 1])), side: r.side })}</span>` : `<span class="reg-ic" aria-hidden="true">${icon(r.k === 'cardio' ? 'run' : r.k === 'mobility' ? 'body' : 'dumbbell')}</span>`;
      return `<section class="reg" id="reg-${r.k}" aria-labelledby="regh-${r.k}">
        <div class="reg-h">${fig}<div class="grow"><h2 id="regh-${r.k}">${esc(r.n)}</h2><p class="small muted">${fams.length} Übungen · ${nVar} Varianten</p></div></div>
        <div class="fam-list">${fams.slice(0, cap).map(([f, vs]) => famCard(f, vs, favs, searching && vs.length <= 6)).join('')}</div>
        ${fams.length > cap ? `<button class="btn ghost block" data-full="${r.k}" style="margin-top:8px">Alle ${fams.length} ${esc(r.n)}-Übungen anzeigen</button>` : ''}
      </section>`;
    }).join('') || `<div class="empty">${icon('search')}<p>Keine Übung gefunden. Andere Schreibweise oder weniger Filter probieren.</p></div>`;
  };
  shell(); drawList();
  const q = el.querySelector('#lib-q');
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = q.value; drawList(); }, 140); });
  el.addEventListener('click', e => {
    const f = e.target.closest('[data-f]'); if (f) { st[f.dataset.f] = !st[f.dataset.f]; drawList(); return; }
    const r = e.target.closest('[data-r]'); if (r) { st.region = r.dataset.r || null; drawList(); el.querySelector('.lib-top')?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }); return; }
    const fh = e.target.closest('[data-fam]'); if (fh) { const k = fh.dataset.fam; st.open.has(k) ? st.open.delete(k) : st.open.add(k); drawList(); el.querySelector(`[data-fam="${CSS.escape(k)}"]`)?.focus(); return; }
    const full = e.target.closest('[data-full]'); if (full) { st.full.add(full.dataset.full); drawList(); }
  });
  el.addEventListener('change', e => { if (e.target.id === 'lib-p') { st.pattern = e.target.value || null; drawList(); } });
  const onCat = () => drawList();
  document.addEventListener('athvx:catalog', onCat);
  return () => document.removeEventListener('athvx:catalog', onCat);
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
export function exerciseDetail(el, id) {
  const v = V(id);
  if (!v) {
    el.innerHTML = app.catalog.length ? `<div class="empty">${icon('search')}<p>Übung nicht gefunden.</p><a class="btn" href="#library">Zur Bibliothek</a></div>` : '<p class="muted">Katalog lädt …</p>';
    if (!app.catalog.length) { const f = () => { document.removeEventListener('athvx:catalog', f); exerciseDetail(el, id); }; document.addEventListener('athvx:catalog', f); }
    return;
  }
  const p = prefs(); const favs = new Set(p.favorites || []);
  const variants = app.catalog.filter(x => x.family === v.family && x.id !== v.id);
  const hist = doneSessions();
  const prs = computePRs(hist, app.byId)[v.id];
  const last = lastPerformance(v.id, hist);
  const prog = suggestProgression(v, [8, 12], hist);
  const subs = substitutes(v, app.catalog, profile() || {}, { limit: 5 });
  const pr = profile();
  const excluded = (pr?.exclude || []).includes(v.id);
  const isBar = BAR_IMPLEMENTS.has(v.implement);
  const muscleValues = Object.fromEntries([...(v.muscles.secondary || []).map(m => [m, 0.45]), ...(v.muscles.primary || []).map(m => [m, 1])]);

  el.innerHTML = `${pageHead(esc(v.name), esc(v.name_en || ''), `<button class="btn icon ghost" data-act="fav" aria-pressed="${favs.has(v.id)}" aria-label="${favs.has(v.id) ? 'Aus Favoriten entfernen' : 'Zu Favoriten'}">${favs.has(v.id) ? '★' : '☆'}</button>`, { r: 'library', label: 'Übungen' })}
    ${v.status === 'draft' ? `<p class="note" style="margin-bottom:12px">${icon('info', 'width="14" height="14"')} Redaktionsentwurf – fachliche Prüfung ausstehend. Keine medizinische Beratung.</p>` : ''}
    ${variants.length ? `<p class="tiny muted" style="margin-bottom:6px">Varianten (${variants.length})</p><div class="chips" style="margin-bottom:12px" role="navigation" aria-label="Varianten">${variants.map((x, i) => `<a class="chip" href="#ex-${esc(x.id)}"${i >= 5 ? ' hidden' : ''}>${esc(x.name)}</a>`).join('')}${variants.length > 5 ? `<button class="chip" data-act="morevar">+${variants.length - 5} weitere</button>` : ''}</div>` : ''}
    <div class="grid2">${viewerBlock(v)}
      <div class="card"><h3>Muskeln</h3><div class="chips" style="margin-top:8px">${muscleChips(v)}</div><p class="tiny" style="margin-top:4px">hervorgehoben = Hauptmuskel, umrandet = unterstützend</p>
        <div id="ex-mm" class="mm-wrap" style="max-width:260px;margin:10px auto 0"></div>${facts(v)}</div></div>
    ${guideCards(v)}
    ${(v.pins || []).length ? `<div class="card" style="margin-top:14px"><h3>Merkpunkte</h3><ul class="small" style="margin-top:6px;padding-left:18px">${v.pins.map(x => `<li>${esc(x.text)}</li>`).join('')}</ul></div>` : ''}
    <div class="grid2" style="margin-top:14px">
      <div class="card"><h3>Deine Werte</h3>
        ${last ? `<p class="small" style="margin-top:6px">Zuletzt (${esc(last.date)}): ${last.sets.filter(isWork).map(setLine).map(esc).join(', ')}</p>` : '<p class="small muted" style="margin-top:6px">Noch nicht trainiert.</p>'}
        ${prs?.maxWeight ? `<p class="small">Höchstlast: ${w(prs.maxWeight.value)} × ${prs.maxWeight.reps}${prs.bestE1rm ? ` · e1RM ≈ ${w(prs.bestE1rm.value)}` : ''}</p>` : ''}
        ${prs?.maxReps ? `<p class="small">Max. Wiederholungen: ${prs.maxReps.value}</p>` : ''}
        ${prog.action !== 'none' ? `<p class="small" style="margin-top:6px;color:var(--accent)">${esc(prog.reason)}</p><p class="tiny">${esc(prog.basis || '')} · Regel ${esc(prog.rule_version)} (Beispiel 8–12 Wdh.)</p>` : ''}
        <div id="ex-chart" style="height:150px;margin-top:8px"></div>
        ${e1rmEligible(v) ? `<p class="tiny">${esc(E1RM_METHOD)}</p>` : ''}</div>
      <div class="card"><h3>Alternativen</h3><div class="list" style="margin-top:4px">${subs.map(x => `<a class="li" href="#ex-${esc(x.id)}"><span class="grow"><span class="ttl">${esc(vname(x.id))}</span><br><span class="sub">${esc(x.why)}</span></span>${icon('right')}</a>`).join('') || '<p class="small muted">Keine Alternative mit deiner Ausrüstung.</p>'}</div></div></div>
    ${isBar ? `<div class="card" style="margin-top:14px"><h3>Scheibenrechner</h3>
      <div class="row" style="margin-top:8px"><label class="field" style="flex:1"><span>Zielgewicht (${p.units})</span><input class="input" id="pc-t" inputmode="decimal" value="${last?.sets?.find(isWork)?.weight_kg ? fmtNum(fromKg(last.sets.find(isWork).weight_kg, p.units)) : ''}"></label>
      <label class="field" style="width:120px"><span>Stange (kg)</span><input class="input" id="pc-b" inputmode="decimal" value="${fmtNum(p.bar)}"></label></div>
      <div id="pc-out" style="margin-top:8px" aria-live="polite"></div><p class="tiny">Scheibenbestand in Einstellungen → Studio anpassen. Berechnung in kg.</p></div>` : ''}
    <div class="row" style="margin-top:16px">
      ${activeSession() ? `<button class="btn primary" data-act="addtosession">${icon('plus')}Zum laufenden Training</button>` : ''}
      ${pr ? `<button class="btn ghost" data-act="exclude">${excluded ? 'Wieder in Pläne aufnehmen' : 'In Plänen nicht verwenden'}</button>` : ''}</div>`;

  let disposeViewer = null, alive = true;
  mountViewer(el, v).then(d => { if (alive) disposeViewer = d; else d?.(); });
  import('../musclemap.js').then(m => { const box = el.querySelector('#ex-mm'); if (box) box.innerHTML = m.muscleMapSVG({ values: muscleValues, selected: null, side: ['back', 'hamstrings', 'glutes', 'calves', 'triceps'].includes(v.muscles.primary[0]) ? 'back' : 'front' }); }).catch(() => { });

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
  el.addEventListener('input', e => { if (e.target.id === 'pc-t' || e.target.id === 'pc-b') calc(); });
  calc();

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
    addtosession: () => {
      const s = activeSession(); if (!s) return;
      s.exercises.push({ uid: uid('ex'), variant_id: v.id, note: '', superset: null, sets: [1, 2, 3].map(() => ({ id: uid('set'), type: 'work', target: v.log_type === 'time' ? [30, 45] : [8, 12], unit: v.log_type === 'time' ? 'sec' : 'reps', rest: v.rest || 90, weight_kg: null, reps: null, done: false })) });
      s.events.push({ id: uid('ev'), t: new Date().toISOString(), type: 'ex_add', data: { variant_id: v.id } });
      store.put('sessions', s); go('session');
    }
  });
  return () => { alive = false; off(); disposeViewer?.(); };
}

/** Kompakte Anleitung als Sheet (aus der Live-Session). */
export function exerciseSheet(id) {
  const v = V(id); if (!v) return;
  let dispose = null;
  const sh = openSheet(`${viewerBlock(v)}${v.status === 'draft' ? '<p class="tiny" style="margin-top:8px">Redaktionsentwurf – fachliche Prüfung ausstehend.</p>' : ''}${guideCards(v)}<a class="btn ghost block" style="margin-top:12px" href="#ex-${esc(v.id)}" data-close>Alle Details</a>`, { title: v.name, wide: true, onClose: () => dispose?.() });
  mountViewer(sh.el, v).then(d => { dispose = d; });
}

/** Übungsauswahl-Sheet: cb(variantId) */
export function pickExercise(cb) {
  const favs = new Set(prefs().favorites || []);
  const recent = [...new Set(doneSessions().slice(0, 10).flatMap(s => s.exercises.map(e => e.variant_id)))].slice(0, 8).map(V).filter(Boolean);
  const sh = openSheet(`<input class="input" type="search" id="pk-q" placeholder="Übung suchen" aria-label="Übung suchen" autocomplete="off">
    <label class="switch" style="margin-top:8px"><span class="small">Nur mit meiner Ausrüstung</span><input type="checkbox" id="pk-mine" ${profile() ? 'checked' : 'disabled'}></label>
    <div class="list" id="pk-list" style="margin-top:8px"></div>`, { title: 'Übung hinzufügen' });
  const draw = () => {
    const q = sh.el.querySelector('#pk-q').value;
    const mine = sh.el.querySelector('#pk-mine').checked;
    const list = !q && recent.length ? recent : filterCatalog({ q, mine }).slice(0, 40);
    sh.el.querySelector('#pk-list').innerHTML = (!q && recent.length ? '<p class="label">Zuletzt verwendet</p>' : '') + (list.map(v => row(v, favs, 'button')).join('') || '<p class="muted small">Nichts gefunden.</p>');
  };
  draw();
  sh.el.querySelector('#pk-q').oninput = draw;
  sh.el.querySelector('#pk-mine').onchange = draw;
  setTimeout(() => sh.el.querySelector('#pk-q')?.focus(), 60);
  sh.el.addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (!b) return; sh.close(); cb(b.dataset.id); });
}
