// Einrichtung nach der Anmeldung (Kap. 8): einmal die Zustimmung, dann wenige Fragen – eine pro Bildschirm.
// Einfachauswahl (Erfahrung, Tage, Dauer) führt beim Antippen direkt weiter; bei Mehrfachauswahl (Ziele, Sportarten,
// Orte, Schwerpunkte, Bereiche, Unverträglichkeiten) geht es mit „Weiter“ weiter. Die erste Wahl bei Zielen und Orten
// ist die Haupt-Wahl (profile.goal / profile.location), alle stehen in profile.goals / profile.locations.
// Wer die Angaben später über Profil › Training › Ziele & Plan ändert, bekommt zusätzlich Ausrüstung und Ausschlüsse.
// Der Entwurf liegt nur lokal, bis der Plan übernommen wird.
import { icon, esc, toast, confirmDialog } from '../ui.js';
import { app, profile, savePlan, regeneratePlan, setPrefs, prefs, setConsent, consent, V } from '../app.js';
import { EQUIPMENT_PRESETS, EQUIPMENT_NAMES, AVOID } from '../core/plan.js';
import { WEEKDAYS, WEEKDAYS_LONG } from '../core/util.js';
import { store } from '../store.js';
import { privacyUrl, standalone } from '../platform.js';
import { go } from '../main.js';
import { MUSCLE_NAMES } from './common.js';
import { normalize } from '../core/nutrition.js';
import { isNewAccount, clearNewAccount, signOut } from './account.js';
import { MAX_GOALS, goalsOf, locationsOf, toggleOrdered, sportsForGoals, comboNote, ALLERGENS, allergiesText, splitAllergies } from '../core/ziele.js';

const DRAFT = 'athvx:obdraft';
let memDraft = null; // hält den Stand auch ohne localStorage (z. B. gesperrter Speicher im Rahmen)
function validDraft(d) {
  return d && typeof d === 'object' && Number.isInteger(d.i) && d.p && typeof d.p === 'object'
    && Array.isArray(d.p.sports) && Array.isArray(d.p.equipment) ? d : null;
}
function loadDraft() {
  if (memDraft) return memDraft;
  try { return validDraft(JSON.parse(localStorage.getItem(DRAFT) || 'null')); } catch { return null; }
}
function saveDraft(st) { memDraft = st; try { localStorage.setItem(DRAFT, JSON.stringify(st)); } catch { /* */ } }
export function clearDraft() { memDraft = null; try { localStorage.removeItem(DRAFT); } catch { /* */ } }

const GOAL_OPTS = [['fatloss', 'Abnehmen', 'Fett verlieren, Muskeln erhalten', 'flame'], ['hypertrophy', 'Muskelaufbau', 'Mehr Muskeln, sichtbare Form', 'body'],
  ['strength', 'Stärker werden', 'Schwerer heben, saubere Technik', 'dumbbell'], ['endurance', 'Ausdauer', 'Laufen, Rad, Schwimmen', 'run'],
  ['general', 'Fit & gesund', 'Regelmäßig, beweglich, ausgeglichen', 'heart'], ['hybrid', 'Kraft + Ausdauer', 'Beides, sinnvoll kombiniert', 'bolt']];
const SPORT_OPTS = [['strength', 'Krafttraining', 'dumbbell'], ['run', 'Laufen', 'run'], ['bike', 'Radfahren', 'bike'], ['swim', 'Schwimmen', 'swim'], ['mobility', 'Mobility', 'body']];
const EXP_OPTS = [['beginner', 'Einsteiger', 'Bis etwa 6 Monate Training', 'user'], ['intermediate', 'Fortgeschritten', 'Sichere Technik bei Grundübungen', 'dumbbell'], ['advanced', 'Erfahren', 'Mehrere Jahre, eigene Steuerung', 'trophy']];
const PLACE_OPTS = [['gym', 'Fitnessstudio', 'Volles Geräteangebot', 'dumbbell'], ['home', 'Zuhause', 'Kurzhanteln, Bank, Bänder', 'home'], ['travel', 'Ohne Geräte', 'Nur mit dem eigenen Körper', 'route']];
// Bereiche der App (Training ist immer dabei; Ausdauer folgt aus den Sportarten)
const TRACK_OPTS = [['nutrition', 'Essen & Kalorien', 'Mahlzeiten, Makros, Wasser', 'food'], ['health', 'Gesundheit & Erholung', 'Schlaf, Puls, Schritte, Gewicht', 'heart'],
  ['coach', 'STRIVON-Coach', 'Fragen stellen, Plan anpassen', 'spark'], ['community', 'Freunde', 'Gemeinsam trainieren, Challenges', 'users'], ['gamification', 'XP & Abzeichen', 'Level, Serien, Erfolge', 'trophy']];
const DIET_OPTS = [['omni', 'Alles'], ['vegetarian', 'Vegetarisch'], ['vegan', 'Vegan']];
const MINUTES = [15, 20, 30, 45, 60, 75, 90];

const STEP = {
  goal: { title: 'Was sind deine Ziele?', sub: `Bis zu ${MAX_GOALS} – das erste ist dein Hauptziel.`, multi: true },
  sports: { title: 'Was willst du trainieren?', multi: true },
  experience: { title: 'Wie viel Erfahrung hast du?', auto: true },
  days: { title: 'Wie oft pro Woche?', auto: true },
  minutes: { title: 'Wie lange pro Training?', sub: 'Mit Aufwärmen und Pausen.', auto: true },
  location: { title: 'Wo trainierst du?', sub: 'Für den ersten Ort wird der Plan gebaut – an den anderen passt STRIVON die Übungen beim Start an.', multi: true },
  equipment: { title: 'Welche Ausrüstung hast du?', sub: 'Körpergewicht geht immer.', multi: true, optional: true },
  focus: { title: 'Schwerpunkte?', sub: 'Optional – bekommen etwas mehr Aufmerksamkeit.', multi: true, optional: true },
  avoid: { title: 'Etwas vermeiden?', sub: 'Optional. Keine Diagnose, nur ein Ausschluss.', multi: true, optional: true },
  track: { title: 'Was willst du nutzen?', sub: 'Training ist immer dabei. Alles später unter Profil › Bereiche änderbar.', multi: true },
  food: { title: 'Wie isst du?', sub: 'Optional – für passende Vorschläge und Warnhinweise.', optional: true },
  review: { title: 'Dein Plan ist fertig' }
};
const FIRST = ['goal', 'sports', 'experience', 'days', 'minutes', 'location', 'focus', 'track', 'food', 'review'];
const EDIT = ['goal', 'sports', 'experience', 'days', 'minutes', 'location', 'equipment', 'focus', 'avoid', 'review'];

export function onboarding(el) {
  const existing = profile();
  const blank = { goal: null, goals: [], sports: [], experience: null, days: 3, minutes: 45, location: null, locations: [], equipment: [], focus: [], avoid: [], exclude: [], prefer: [], weekdays: [] };
  const st = loadDraft() || { i: 0, p: existing ? { ...blank, ...existing } : blank };
  for (const k of ['sports', 'equipment', 'focus', 'avoid', 'exclude', 'prefer', 'weekdays']) if (!Array.isArray(st.p[k])) st.p[k] = [];
  st.p.goals = goalsOf(st.p); st.p.locations = locationsOf(st.p); // ältere Profile/Entwürfe: Einzelwert → Liste
  if (!existing) {
    const mods = prefs().modules, np = store.meta('nutritionPrefs', {}) || {};
    if (!st.track || typeof st.track !== 'object') st.track = Object.fromEntries(TRACK_OPTS.map(([k]) => [k, mods[k] !== false]));
    if (!st.food || typeof st.food !== 'object') { const a = splitAllergies(np.allergies, np.allergyTags); st.food = { diet: np.diet || 'omni', tags: a.tags, custom: a.custom }; }
  }
  // Ohne „Essen“ entfällt die Frage zur Ernährung
  const keysNow = () => existing ? EDIT : FIRST.filter(k => k !== 'food' || st.track?.nutrition !== false);
  if (!(st.i >= 0 && st.i < keysNow().length)) st.i = 0;
  let planPreview = null, dir = 0, autoTimer = 0;

  const P = () => st.p;
  const set = (k, v) => { st.p[k] = v; saveDraft(st); };
  const toggleIn = (k, v) => { const a = new Set(st.p[k] || []); a.has(v) ? a.delete(v) : a.add(v); set(k, [...a]); };
  const card = (attr, val, title, desc, ic, on) => `<button class="opt" ${attr}="${esc(val)}" aria-pressed="${on}">${ic ? `<span class="thumb">${icon(ic)}</span>` : ''}<span class="grow"><b>${title}</b>${desc ? `<span>${desc}</span>` : ''}</span>${on ? icon('check', 'class="opt-check"') : ''}</button>`;
  // Mehrfachauswahl: Kästchen statt Haken-nur-bei-Auswahl; erste Wahl bekommt „Haupt…“
  const mcard = (attr, val, title, desc, ic, on, rank = '') => `<button class="opt opt-multi" ${attr}="${esc(val)}" aria-pressed="${on}">${ic ? `<span class="thumb">${icon(ic)}</span>` : ''}<span class="grow"><b>${title}${rank ? ` <em class="ob-rank">${rank}</em>` : ''}</b>${desc ? `<span>${desc}</span>` : ''}</span><span class="ob-box" aria-hidden="true">${on ? icon('check') : ''}</span></button>`;

  function body(k) {
    const p = P();
    switch (k) {
      case 'goal': { const g = goalsOf(p); return `<div class="ob-opts" role="group" aria-label="Ziele">${GOAL_OPTS.map(([v, t, d, ic]) => mcard('data-ziel', v, t, d, ic, g.includes(v), g.length > 1 && g[0] === v ? 'Hauptziel' : '')).join('')}</div>`; }
      case 'sports': return `<div class="ob-opts" role="group" aria-label="Sportarten">${SPORT_OPTS.map(([v, t, ic]) => mcard('data-sport', v, t, '', ic, p.sports.includes(v))).join('')}</div>`;
      case 'experience': return `<div class="ob-opts">${EXP_OPTS.map(([v, t, d, ic]) => card('data-pick-experience', v, t, d, ic, p.experience === v)).join('')}</div>`;
      case 'days': return `<div class="ob-grid">${[1, 2, 3, 4, 5, 6, 7].map(n => `<button class="ob-num" data-days="${n}" aria-pressed="${p.days === n}"><b>${n}</b><span>${n === 1 ? 'Tag' : 'Tage'}</span></button>`).join('')}</div>
        ${existing ? `<p class="label ob-gap">Feste Tage (optional, genau ${p.days})</p><div class="chips">${WEEKDAYS.map((d, i) => `<button class="chip" data-wd="${i}" aria-pressed="${p.weekdays.includes(i)}" aria-label="${WEEKDAYS_LONG[i]}">${d}</button>`).join('')}</div>` : ''}`;
      case 'minutes': return `<div class="ob-grid">${MINUTES.map(m => `<button class="ob-num" data-min="${m}" aria-pressed="${p.minutes === m}"><b>${m}</b><span>Minuten</span></button>`).join('')}</div>`;
      case 'location': { const l = locationsOf(p); return `<div class="ob-opts" role="group" aria-label="Trainingsorte">${PLACE_OPTS.map(([v, t, d, ic]) => mcard('data-ort', v, t, d, ic, l.includes(v), l.length > 1 && l[0] === v ? 'Hauptort' : '')).join('')}</div>`; }
      case 'track': return `<div class="ob-opts" role="group" aria-label="Bereiche">${TRACK_OPTS.map(([v, t, d, ic]) => mcard('data-track', v, t, d, ic, st.track[v] !== false)).join('')}</div>`;
      case 'food': return `<div class="stack"><div class="seg" role="radiogroup" aria-label="Ernährungsweise">${DIET_OPTS.map(([v, t]) => `<button type="button" role="radio" data-diet="${v}" aria-checked="${st.food.diet === v}" aria-pressed="${st.food.diet === v}">${t}</button>`).join('')}</div>
        <p class="label ob-gap">Unverträglichkeiten <span class="ob-multi">${icon('check')}Mehrere möglich</span></p>
        <div class="chips" role="group" aria-label="Unverträglichkeiten">${Object.entries(ALLERGENS).map(([v, a]) => `<button class="chip" data-allergen="${v}" aria-pressed="${st.food.tags.includes(v)}">${esc(a.label)}</button>`).join('')}</div>
        <p class="tiny">STRIVON gleicht nur Namen von Lebensmitteln ab – das ersetzt nicht den Blick auf die Zutatenliste.</p></div>`;
      case 'equipment': {
        const all = Object.keys(EQUIPMENT_NAMES).filter(x => !['bodyweight', 'pool'].includes(x));
        return `<div class="chips">${all.map(x => `<button class="chip" data-eq="${x}" aria-pressed="${p.equipment.includes(x)}">${esc(EQUIPMENT_NAMES[x])}</button>`).join('')}</div>`;
      }
      case 'focus': return `<div class="chips">${Object.entries(MUSCLE_NAMES).map(([x, n]) => `<button class="chip" data-focus="${x}" aria-pressed="${p.focus.includes(x)}">${n}</button>`).join('')}</div>`;
      case 'avoid': return `<div class="stack"><div class="chips">${Object.entries(AVOID).map(([x, a]) => `<button class="chip" data-avoid="${x}" aria-pressed="${p.avoid.includes(x)}">${esc(a.label)}</button>`).join('')}</div>
        <label class="field"><span>Einzelne Übungen ausschließen</span><input class="input" id="ob-ex-q" placeholder="z. B. Kreuzheben, Dips …" autocomplete="off"></label>
        <div id="ob-ex-res" class="list"></div>
        <div class="chips">${p.exclude.map(id => `<button class="chip on" data-unex="${esc(id)}">${esc(V(id)?.name || id)} ${icon('x', 'width="14" height="14"')}</button>`).join('')}</div></div>`;
      case 'review': return reviewHtml();
    }
    return '';
  }
  const valid = k => k === 'goal' ? goalsOf(P()).length > 0 : k === 'sports' ? P().sports.length > 0 : k === 'experience' ? !!P().experience : k === 'location' ? locationsOf(P()).length > 0 : true;
  const chosen = k => k === 'food' ? st.food.tags.length + (st.food.diet !== 'omni' ? 1 : 0) : k === 'track' ? 1 : k === 'goal' ? goalsOf(P()).length : k === 'location' ? locationsOf(P()).length : (P()[k] || []).length;

  function reviewHtml() {
    planPreview = regeneratePlan({ ...P() });
    const warn = planPreview.rationale.warnings[0];
    const combo = comboNote(goalsOf(P())), more = locationsOf(P()).slice(1).map(l => PLACE_OPTS.find(o => o[0] === l)?.[1]).filter(Boolean);
    return `${combo ? `<p class="small ob-combo">${icon('spark')}<span>${esc(combo)}</span></p>` : ''}<div class="ob-plan${planPreview.days.length >= 5 ? ' dense' : ''}">${planPreview.days.map(d => {
      const n = d.type === 'strength' || d.type === 'mobility' ? `${d.exercises.length} Übungen` : `${d.endurance.segments.length} Abschnitte`;
      return `<div class="ob-day"><span class="ob-wd">${WEEKDAYS[d.weekday]}</span><span class="grow"><b>${esc(d.title)}</b><span>${n}</span></span><span class="pill">${d.est_min} min</span></div>`;
    }).join('')}</div>${warn ? `<p class="note warn ob-gap">${esc(warn)}</p>` : ''}
      ${more.length ? `<p class="tiny ob-gap">Auch ${esc(more.join(' und '))}: Ort beim Start eines Trainings antippen – Übungen ohne passende Ausrüstung werden ersetzt.</p>` : ''}
      <p class="tiny ob-gap">Alles ist ein Vorschlag – Übungen, Tage und Sätze änderst du jederzeit unter Training.</p>`;
  }

  function foot(k) {
    if (k === 'review') return `<button class="btn primary block" data-confirm>Los geht's ${icon('right')}</button><button class="login-skip" data-own>Eigenen Plan übernehmen</button>`;
    if (STEP[k].auto && !(k === 'days' && existing)) return '';
    const n = STEP[k].multi && !STEP[k].optional && k !== 'track' ? chosen(k) : 0;
    const label = STEP[k].optional && !chosen(k) ? 'Überspringen' : n > 1 ? `Weiter · ${n} gewählt` : 'Weiter';
    return `<button class="btn primary block" data-next ${valid(k) ? '' : 'disabled'}>${label}</button>${!valid(k) && STEP[k].multi ? '<p class="tiny ob-hint">Wähle mindestens eins.</p>' : ''}`;
  }

  function draw() {
    const keys = keysNow();
    if (st.i >= keys.length) st.i = keys.length - 1;
    const k = keys[st.i], s = STEP[k];
    const pct = Math.round((st.i + 1) / keys.length * 100);
    el.innerHTML = `<div class="ob">
      <div class="ob-top"><button class="ob-back" data-back aria-label="Zurück" ${st.i === 0 ? 'disabled' : ''}>${icon('left')}</button>
        <div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Schritt ${st.i + 1} von ${keys.length}"><i style="width:${pct}%"></i></div></div>
      <div class="ob-stage ${dir > 0 ? 'ob-fwd' : dir < 0 ? 'ob-bwd' : ''}">
        <h1 class="ob-title" tabindex="-1">${s.title}</h1>${s.multi ? `<p class="ob-multi">${icon('check')}Mehrere möglich</p>` : ''}${s.sub ? `<p class="muted ob-sub">${s.sub}</p>` : ''}
        <div class="ob-body">${body(k)}</div></div>
      <div class="ob-foot">${foot(k)}</div></div>`;
    dir = 0;
    el.querySelector('.ob-title').focus({ preventScroll: true });
  }

  function move(d) {
    clearTimeout(autoTimer);
    const keys = keysNow();
    if (d > 0 && !valid(keys[st.i])) return;
    st.i = Math.max(0, Math.min(keys.length - 1, st.i + d)); dir = d;
    saveDraft(st); draw(); window.scrollTo({ top: 0 });
  }
  // Einfachauswahl: Auswahl kurz zeigen, dann weiter (wirkt wie ein Antippen in einer App)
  const pickAndGo = () => { draw(); autoTimer = setTimeout(() => move(1), 220); };

  function finish(withPlan, to = 'today') {
    const p = { ...P(), goals: goalsOf(P()), locations: locationsOf(P()), updated: new Date().toISOString() };
    store.setMeta('profile', p);
    if (!existing && st.track) {
      setPrefs({ modules: { ...prefs().modules, ...st.track } });
      if (st.track.nutrition !== false && st.food) {
        const np = store.meta('nutritionPrefs', {}) || {};
        store.setMeta('nutritionPrefs', { ...np, diet: st.food.diet || 'omni', allergies: allergiesText(st.food.tags, st.food.custom), allergyTags: st.food.tags });
      }
    }
    if ((p.sports || []).some(x => ['run', 'bike', 'swim'].includes(x)) && prefs().modules.endurance === false) setPrefs({ modules: { ...prefs().modules, endurance: true } });
    if (withPlan && planPreview) savePlan(planPreview, existing ? 'Angaben geändert' : 'Erster Plan aus der Einrichtung');
    clearDraft();
    toast(withPlan ? 'Dein Plan ist gespeichert. Viel Erfolg!' : 'Profil gespeichert. Jetzt deinen eigenen Plan übernehmen.', { type: 'ok' });
    go(to);
  }

  // ---------- Zustimmung (einmal, vor dem ersten Speichern von Daten) ----------
  function drawConsent() {
    const url = privacyUrl();
    el.innerHTML = `<div class="ob ob-consent">
      <div class="ob-stage">
        <span class="ob-badge">${icon('shield')}</span>
        <h1 class="ob-title" tabindex="-1">Deine Daten gehören dir</h1>
        <ul class="ob-points">
          <li>${icon('lock')}<span><b>Sicher gespeichert</b><span>${standalone() ? 'Verschlüsselt in deinem STRIVON-Konto' : 'Privat in deinem Claude-Konto'} – auf jedem Gerät gleich.</span></span></li>
          <li>${icon('users')}<span><b>Nie weitergegeben</b><span>Keine Werbung, kein Verkauf, keine Auswertung.</span></span></li>
          <li>${icon('heart')}<span><b>Kein Medizinprodukt</b><span>STRIVON stellt keine Diagnosen. Bei Schmerzen oder Schwindel: abbrechen.</span></span></li>
        </ul>
        <p class="tiny ob-gap">Mit „Zustimmen“ erlaubst du, dass STRIVON deine Trainings-, Ernährungs-, Körper- und Gesundheitsdaten dafür in deinem Konto speichert. Widerruf jederzeit durch Löschen des Kontos. <a href="${esc(url || '#help-legal')}"${url ? ' target="_blank" rel="noopener"' : ''}>Datenschutzerklärung</a></p>
      </div>
      <div class="ob-foot"><button class="btn primary block" data-agree>Zustimmen und weiter</button><button class="login-skip" data-decline>Ablehnen</button></div></div>`;
    el.querySelector('.ob-title').focus({ preventScroll: true });
  }
  async function decline() {
    const neu = isNewAccount();
    const ok = await confirmDialog(neu ? 'Ohne Zustimmung kann STRIVON nichts speichern. Dein gerade erstelltes Konto wird deshalb wieder gelöscht.' : 'Ohne Zustimmung kann STRIVON nichts speichern. Du wirst abgemeldet, dein Konto bleibt bestehen.', { ok: neu ? 'Konto löschen' : 'Abmelden', danger: neu, title: 'Nicht zustimmen?' });
    if (!ok) return;
    clearDraft(); clearNewAccount();
    if (!standalone()) { store.setMeta('account', null); go('anmelden'); return; }
    await signOut(neu ? 'delete' : 'logout', neu ? 'Konto wieder gelöscht.' : 'Abgemeldet.');
  }

  el.onclick = e => {
    const t = e.target.closest('button'); if (!t) return;
    const d = t.dataset;
    if ('agree' in d) { setConsent('account', true); setConsent('terms', true); clearNewAccount(); dir = 1; draw(); return; }
    if ('decline' in d) { decline(); return; }
    if ('back' in d) { move(-1); return; }
    if ('next' in d) { move(1); return; }
    if ('confirm' in d) { finish(true); return; }
    if ('own' in d) { finish(false, 'planimport'); return; }
    if (d.ziel) {
      const r = toggleOrdered(goalsOf(P()), d.ziel, MAX_GOALS);
      if (r.full) { toast(`Höchstens ${MAX_GOALS} Ziele – tippe eins ab, um zu tauschen.`); return; }
      set('goals', r.list); set('goal', r.list[0] || null);
      // Sportarten passend zu den Zielen vorauswählen, solange sie niemand selbst angetippt hat
      if (!existing && !st.sportsSet && r.list.length) set('sports', sportsForGoals(r.list));
      draw(); return;
    }
    if (d.pickExperience) { set('experience', d.pickExperience); pickAndGo(); return; }
    if (d.ort) {
      const before = P().location;
      const r = toggleOrdered(locationsOf(P()), d.ort);
      set('locations', r.list); set('location', r.list[0] || null);
      // Ausrüstung folgt dem Haupt-Ort (ohne Geräte: nur Körpergewicht, sonst nähme der Plan Bänder an)
      if (P().location && P().location !== before) set('equipment', P().location === 'travel' ? ['bodyweight'] : [...EQUIPMENT_PRESETS[P().location]]);
      draw(); return;
    }
    if (d.track) { st.track = { ...st.track, [d.track]: st.track[d.track] === false }; saveDraft(st); draw(); return; }
    if (d.diet) { st.food = { ...st.food, diet: d.diet }; saveDraft(st); draw(); return; }
    if (d.allergen) { const t = new Set(st.food.tags); t.has(d.allergen) ? t.delete(d.allergen) : t.add(d.allergen); st.food = { ...st.food, tags: [...t] }; saveDraft(st); draw(); return; }
    if (d.days) { set('days', Number(d.days)); if (P().weekdays.length > Number(d.days)) set('weekdays', []); if (existing) draw(); else pickAndGo(); return; }
    if (d.min) { set('minutes', Number(d.min)); pickAndGo(); return; }
    if (d.sport) { st.sportsSet = true; toggleIn('sports', d.sport); draw(); return; }
    if (d.wd != null) { toggleIn('weekdays', Number(d.wd)); draw(); return; }
    if (d.eq) { toggleIn('equipment', d.eq); draw(); return; }
    if (d.focus) { toggleIn('focus', d.focus); draw(); return; }
    if (d.avoid) { toggleIn('avoid', d.avoid); draw(); return; }
    if (d.addex) { toggleIn('exclude', d.addex); draw(); return; }
    if (d.unex) { toggleIn('exclude', d.unex); draw(); }
  };
  el.oninput = e => {
    if (e.target.id !== 'ob-ex-q') return;
    const q = normalize(e.target.value);
    const res = q.length < 2 ? [] : app.catalog.filter(v => normalize([v.name, v.name_en, ...(v.synonyms || [])].join(' ')).includes(q)).slice(0, 8);
    el.querySelector('#ob-ex-res').innerHTML = res.map(v => `<button class="li" data-addex="${esc(v.id)}"><span class="grow">${esc(v.name)}</span>${icon(P().exclude.includes(v.id) ? 'check' : 'plus')}</button>`).join('');
  };
  if (consent('account')) draw(); else drawConsent();
  return () => clearTimeout(autoTimer);
}
