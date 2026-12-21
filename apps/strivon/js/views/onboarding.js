// Einrichtung nach der Anmeldung (Kap. 8): einmal die Zustimmung, dann wenige Fragen – eine pro Bildschirm,
// Antippen führt direkt weiter. Wer die Angaben später über Profil › Training › Ziele & Plan ändert, bekommt
// zusätzlich Ausrüstung, Schwerpunkte und Ausschlüsse. Der Entwurf liegt nur lokal, bis der Plan übernommen wird.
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
const SPORTS_FOR_GOAL = { fatloss: ['strength', 'run'], hybrid: ['strength', 'run'], endurance: ['run'], general: ['strength', 'mobility'] };
const EXP_OPTS = [['beginner', 'Einsteiger', 'Bis etwa 6 Monate Training', 'user'], ['intermediate', 'Fortgeschritten', 'Sichere Technik bei Grundübungen', 'dumbbell'], ['advanced', 'Erfahren', 'Mehrere Jahre, eigene Steuerung', 'trophy']];
const PLACE_OPTS = [['gym', 'Fitnessstudio', 'Volles Geräteangebot', 'dumbbell'], ['home', 'Zuhause', 'Kurzhanteln, Bank, Bänder', 'home'], ['travel', 'Ohne Geräte', 'Nur mit dem eigenen Körper', 'route']];
const MINUTES = [15, 20, 30, 45, 60, 75, 90];

const STEP = {
  goal: { title: 'Was ist dein Ziel?', auto: true },
  sports: { title: 'Was willst du trainieren?', sub: 'Mehrere möglich.' },
  experience: { title: 'Wie viel Erfahrung hast du?', auto: true },
  days: { title: 'Wie oft pro Woche?', auto: true },
  minutes: { title: 'Wie lange pro Training?', sub: 'Mit Aufwärmen und Pausen.', auto: true },
  location: { title: 'Wo trainierst du?', auto: true },
  equipment: { title: 'Welche Ausrüstung hast du?', sub: 'Körpergewicht geht immer.' },
  focus: { title: 'Schwerpunkte?', sub: 'Optional – bekommen etwas mehr Aufmerksamkeit.' },
  avoid: { title: 'Etwas vermeiden?', sub: 'Optional. Keine Diagnose, nur ein Ausschluss.' },
  review: { title: 'Dein Plan ist fertig' }
};
const FIRST = ['goal', 'sports', 'experience', 'days', 'minutes', 'location', 'review'];
const EDIT = ['goal', 'sports', 'experience', 'days', 'minutes', 'location', 'equipment', 'focus', 'avoid', 'review'];

export function onboarding(el) {
  const existing = profile();
  const keys = existing ? EDIT : FIRST;
  const blank = { goal: null, sports: [], experience: null, days: 3, minutes: 45, location: null, equipment: [], focus: [], avoid: [], exclude: [], prefer: [], weekdays: [] };
  const st = loadDraft() || { i: 0, p: existing ? { ...blank, ...existing } : blank };
  for (const k of ['sports', 'equipment', 'focus', 'avoid', 'exclude', 'prefer', 'weekdays']) if (!Array.isArray(st.p[k])) st.p[k] = [];
  if (!(st.i >= 0 && st.i < keys.length)) st.i = 0;
  let planPreview = null, dir = 0, autoTimer = 0;

  const P = () => st.p;
  const set = (k, v) => { st.p[k] = v; saveDraft(st); };
  const toggleIn = (k, v) => { const a = new Set(st.p[k] || []); a.has(v) ? a.delete(v) : a.add(v); set(k, [...a]); };
  const card = (attr, val, title, desc, ic, on) => `<button class="opt" ${attr}="${esc(val)}" aria-pressed="${on}">${ic ? `<span class="thumb">${icon(ic)}</span>` : ''}<span class="grow"><b>${title}</b>${desc ? `<span>${desc}</span>` : ''}</span>${on ? icon('check', 'class="opt-check"') : ''}</button>`;

  function body(k) {
    const p = P();
    switch (k) {
      case 'goal': return `<div class="ob-opts">${GOAL_OPTS.map(([v, t, d, ic]) => card('data-pick-goal', v, t, d, ic, p.goal === v)).join('')}</div>`;
      case 'sports': return `<div class="ob-opts">${SPORT_OPTS.map(([v, t, ic]) => card('data-sport', v, t, '', ic, p.sports.includes(v))).join('')}</div>`;
      case 'experience': return `<div class="ob-opts">${EXP_OPTS.map(([v, t, d, ic]) => card('data-pick-experience', v, t, d, ic, p.experience === v)).join('')}</div>`;
      case 'days': return `<div class="ob-grid">${[1, 2, 3, 4, 5, 6, 7].map(n => `<button class="ob-num" data-days="${n}" aria-pressed="${p.days === n}"><b>${n}</b><span>${n === 1 ? 'Tag' : 'Tage'}</span></button>`).join('')}</div>
        ${existing ? `<p class="label ob-gap">Feste Tage (optional, genau ${p.days})</p><div class="chips">${WEEKDAYS.map((d, i) => `<button class="chip" data-wd="${i}" aria-pressed="${p.weekdays.includes(i)}" aria-label="${WEEKDAYS_LONG[i]}">${d}</button>`).join('')}</div>` : ''}`;
      case 'minutes': return `<div class="ob-grid">${MINUTES.map(m => `<button class="ob-num" data-min="${m}" aria-pressed="${p.minutes === m}"><b>${m}</b><span>Minuten</span></button>`).join('')}</div>`;
      case 'location': return `<div class="ob-opts">${PLACE_OPTS.map(([v, t, d, ic]) => card('data-pick-location', v, t, d, ic, p.location === v)).join('')}</div>`;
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
  const valid = k => k === 'goal' ? !!P().goal : k === 'sports' ? P().sports.length > 0 : k === 'experience' ? !!P().experience : k === 'location' ? !!P().location : true;

  function reviewHtml() {
    planPreview = regeneratePlan({ ...P() });
    const warn = planPreview.rationale.warnings[0];
    return `<div class="ob-plan${planPreview.days.length >= 5 ? ' dense' : ''}">${planPreview.days.map(d => {
      const n = d.type === 'strength' || d.type === 'mobility' ? `${d.exercises.length} Übungen` : `${d.endurance.segments.length} Abschnitte`;
      return `<div class="ob-day"><span class="ob-wd">${WEEKDAYS[d.weekday]}</span><span class="grow"><b>${esc(d.title)}</b><span>${n}</span></span><span class="pill">${d.est_min} min</span></div>`;
    }).join('')}</div>${warn ? `<p class="note warn ob-gap">${esc(warn)}</p>` : ''}
      <p class="tiny ob-gap">Alles ist ein Vorschlag – Übungen, Tage und Sätze änderst du jederzeit unter Training.</p>`;
  }

  function foot(k) {
    if (k === 'review') return `<button class="btn primary block" data-confirm>Los geht's ${icon('right')}</button><button class="login-skip" data-own>Eigenen Plan übernehmen</button>`;
    if (STEP[k].auto && !(k === 'days' && existing)) return '';
    const opt = ['equipment', 'focus', 'avoid'].includes(k);
    return `<button class="btn primary block" data-next ${valid(k) ? '' : 'disabled'}>${opt && !(P()[k] || []).length ? 'Überspringen' : 'Weiter'}</button>`;
  }

  function draw() {
    const k = keys[st.i], s = STEP[k];
    const pct = Math.round((st.i + 1) / keys.length * 100);
    el.innerHTML = `<div class="ob">
      <div class="ob-top"><button class="ob-back" data-back aria-label="Zurück" ${st.i === 0 ? 'disabled' : ''}>${icon('left')}</button>
        <div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Schritt ${st.i + 1} von ${keys.length}"><i style="width:${pct}%"></i></div></div>
      <div class="ob-stage ${dir > 0 ? 'ob-fwd' : dir < 0 ? 'ob-bwd' : ''}">
        <h1 class="ob-title" tabindex="-1">${s.title}</h1>${s.sub ? `<p class="muted ob-sub">${s.sub}</p>` : ''}
        <div class="ob-body">${body(k)}</div></div>
      <div class="ob-foot">${foot(k)}</div></div>`;
    dir = 0;
    el.querySelector('.ob-title').focus({ preventScroll: true });
  }

  function move(d) {
    clearTimeout(autoTimer);
    if (d > 0 && !valid(keys[st.i])) return;
    st.i = Math.max(0, Math.min(keys.length - 1, st.i + d)); dir = d;
    saveDraft(st); draw(); window.scrollTo({ top: 0 });
  }
  // Einfachauswahl: Auswahl kurz zeigen, dann weiter (wirkt wie ein Antippen in einer App)
  const pickAndGo = () => { draw(); autoTimer = setTimeout(() => move(1), 220); };

  function finish(withPlan, to = 'today') {
    const p = { ...P(), updated: new Date().toISOString() };
    store.setMeta('profile', p);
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
    if (d.pickGoal) {
      set('goal', d.pickGoal);
      // Sportarten passend zum Ziel vorauswählen, solange sie niemand selbst angetippt hat
      if (!existing && !st.sportsSet) set('sports', [...(SPORTS_FOR_GOAL[d.pickGoal] || ['strength'])]);
      pickAndGo(); return;
    }
    if (d.pickExperience) { set('experience', d.pickExperience); pickAndGo(); return; }
    if (d.pickLocation) {
      set('location', d.pickLocation);
      set('equipment', d.pickLocation === 'travel' ? ['bodyweight'] : [...EQUIPMENT_PRESETS[d.pickLocation]]); // ohne Geräte: nur Körpergewicht (sonst nähme der Plan Bänder an)
      pickAndGo(); return;
    }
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
