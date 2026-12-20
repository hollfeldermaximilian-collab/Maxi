// Öffentliche Startseite (Kap. 48) und geführtes Onboarding (Kap. 8).
import { icon, esc, WORDMARK, toast, openSheet } from '../ui.js';
import { app, profile, savePlan, regeneratePlan, setPrefs, prefs, setConsent, consent, V } from '../app.js';
import { GOALS, LEVELS, EQUIPMENT_PRESETS, EQUIPMENT_NAMES, AVOID, estimateDay } from '../core/plan.js';
import { WEEKDAYS, WEEKDAYS_LONG } from '../core/util.js';
import { store } from '../store.js';
import { cap, standalone, accountsAvailable } from '../platform.js';
import { startTarget } from './account.js';
import { go } from '../main.js';
import { isWebBuild, isInstalled } from '../pwa.js';
import { MUSCLE_NAMES } from './common.js';
import { normalize } from '../core/nutrition.js';

const FEATURES = [
  ['dumbbell', 'Kraft', 'Plan aus Zeit, Erfahrung und Ausrüstung. Sätze in Sekunden erfassen, Pausentimer, Ersatzübungen, PRs und Replay.'],
  ['cube', '360°-Übungshandbuch', 'Drehbares 3D-Modell mit Phasen, Tempo und Technik-Pins – plus Textanleitung für jede Variante.'],
  ['food', 'Ernährung', 'Suche, Barcode, Etikett- und Foto-Erkennung, Rezepte und Einkaufsliste. Zahlen jederzeit ausblendbar.'],
  ['run', 'Ausdauer', 'Läufe, Rad und Schwimmen erfassen oder als GPX/TCX importieren, Wettkampfpläne mit Taper.'],
  ['heart', 'Recovery', 'Schlaf, Ruhepuls und HRV mit Quelle. Ein Wert nur, wenn deine Baseline reicht.'],
  ['users', 'Community', 'Freunde, geteilte Pläne, Challenges – jede Freigabe bewusst und widerrufbar.']
];
const FAQ = [
  ['Was kostet STRIVON?', 'Nichts. Alle Funktionen sind kostenlos – keine Premium-Stufe, kein Abo, keine Begrenzung von Trainings oder Lebensmitteln. Externe Geräte oder Dienste können eigene Kosten haben.'],
  ['Wo werden meine Daten gespeichert?', () => (standalone() ? (accountsAvailable() ? 'Ohne Konto nur im Speicher deines Browsers auf diesem Gerät. Mit einem kostenlosen Konto verschlüsselt auf unserem eigenen Server, damit sie auf all deinen Geräten gleich sind – wir geben sie an niemanden weiter und werten sie nicht aus. Export und vollständige Löschung (auch des Kontos) sind jederzeit im Profil möglich.' : 'Auf dieser Webseite nur im Speicher deines Browsers auf diesem Gerät – nicht auf unserem Server. Export und vollständige Löschung sind jederzeit im Profil möglich.') : 'Angemeldet in Claude: in einer privaten Ablage, die nur du lesen kannst. Ohne Anmeldung nur in diesem Browser. Export und vollständige Löschung sind jederzeit im Profil möglich.')],
  ['Funktioniert STRIVON mit Apple Health, Garmin oder Strava?', 'Noch nicht direkt. Diese Anbindungen brauchen eine native App bzw. eine Partnerfreigabe des Anbieters. Bis dahin kannst du GPX/TCX-Dateien importieren und Werte manuell erfassen. Der Status jeder Anbindung steht ehrlich im Integrations-Center.'],
  ['Ersetzt STRIVON eine ärztliche oder therapeutische Beratung?', 'Nein. STRIVON stellt keine Diagnosen. Bei Schmerzen, Schwindel oder Beschwerden: Training abbrechen und fachliche Hilfe suchen.'],
  ['Sind die Übungsanleitungen geprüft?', 'Die Anleitungen sind redaktionelle Entwürfe und als solche gekennzeichnet. Sie werden vor einer offiziellen Veröffentlichung von Fachpersonen geprüft.']
];

export function welcome(el) {
  if (profile()) { go('today'); return; }
  el.innerHTML = `<div class="landing">
    <section class="land-hero">
      <div>
        <div class="wordmark">${WORDMARK}</div>
        <p class="kicker" style="margin-top:10px">Trainieren · Essen · Erholen · Wachsen</p>
        <h1 style="margin-top:18px">Dein ganzes Training. Eine App.</h1>
        <p class="lead">Training, Ernährung, Ausdauer, Erholung und Community in einer App – ohne Paywall, ohne künstliche Grenzen.</p>
        <div class="row" style="margin-top:24px">
          <a class="btn primary" href="#${startTarget()}">Kostenlos starten ${icon('right')}</a>
          <a class="btn ghost" href="#library">Übungen ansehen</a>
        </div>
        <p class="small muted" style="margin-top:14px">${cap.uid ? (standalone() ? 'Angemeldet – deine Daten sind auf all deinen Geräten gleich.' : 'Angemeldet über dein Claude-Konto – Daten bleiben privat.') : (standalone() ? (accountsAvailable() ? 'Mit Konto auf all deinen Geräten gleich – oder ohne Konto nur in diesem Browser.' : 'Ohne Konto, ohne Anmeldung: Deine Daten bleiben in diesem Browser auf deinem Gerät.') : 'Ohne Konto startest du lokal; mit Claude-Anmeldung wird privat synchronisiert.')}</p>
        ${standalone() && !cap.uid && accountsAvailable() ? `<p class="small" style="margin-top:6px">Schon ein Konto? <a href="#anmelden" onclick="try{sessionStorage.removeItem('strivon.ohneKonto')}catch(e){}">Anmelden</a></p>` : ''}
      </div>
      <div class="phone" aria-label="Beispielansicht der App mit synthetischen Werten">
        <div class="row between small"><b>9:41</b><span class="muted">•••</span></div>
        <div><b style="font:800 20px var(--display)">Heute</b><p class="tiny">Dein Tag im Überblick</p></div>
        <div class="tile"><p class="kicker">HEUTE</p><div class="row between" style="margin-top:4px"><b>Push · 45 min</b><span class="btn primary small" style="min-height:30px">Start</span></div></div>
        <div class="tile"><p class="tiny" style="margin-bottom:6px">WOCHE</p>${[40, 70, 50, 90, 75, 0, 0].map((v, i) => `<i style="display:inline-block;width:12%;margin-right:2%;height:${v ? v / 2 + 6 : 8}px;border-radius:5px;background:${v ? 'var(--accent)' : 'var(--line2)'};vertical-align:bottom"></i>`).join('')}</div>
        <div class="tile row between"><div><b>Erholung</b><p class="tiny">Quelle: Uhr</p></div><span class="ring"><svg width="54" height="54" style="transform:rotate(-90deg)"><circle cx="27" cy="27" r="22" stroke="var(--line)" stroke-width="6" fill="none"/><circle cx="27" cy="27" r="22" stroke="var(--accent)" stroke-width="6" fill="none" stroke-dasharray="138" stroke-dashoffset="37" stroke-linecap="round"/></svg><b>73</b></span></div>
        <p class="tiny" style="text-align:center">Synthetische Beispielwerte</p>
      </div>
    </section>
    <section><h2>Alles, was dein Training braucht</h2>
      <div class="grid3" style="margin-top:14px">${FEATURES.map(([ic, t, d]) => `<div class="card feat">${icon(ic)}<h3>${t}</h3><p class="muted small">${d}</p></div>`).join('')}</div></section>
    <section><h2>So funktioniert’s</h2>
      <div class="steps" style="margin-top:14px">
        <div class="card"><h3>Ein paar Fragen</h3><p class="muted small" style="margin-top:6px">Ziel, Zeit, Erfahrung und Ausrüstung – jede Frage überspringbar, wo sie nicht nötig ist.</p></div>
        <div class="card"><h3>Plan mit Begründung</h3><p class="muted small" style="margin-top:6px">Du siehst, warum jede Übung drin ist, und kannst alles tauschen, verschieben oder ablehnen.</p></div>
        <div class="card"><h3>Trainieren &amp; lernen</h3><p class="muted small" style="margin-top:6px">Sätze erfassen, Technik im 3D-Viewer nachschlagen, Fortschritt verstehen.</p></div>
      </div></section>
    <section><h2>Häufige Fragen</h2><div style="margin-top:8px">${FAQ.map(([q, a]) => `<details class="faq"><summary>${q}</summary><p>${typeof a === 'function' ? a() : a}</p></details>`).join('')}</div></section>
    <footer class="small muted" style="border-top:1px solid var(--line);padding-top:16px;display:flex;gap:16px;flex-wrap:wrap">
      <a href="#help">Hilfe &amp; Support</a>${isWebBuild() && !isInstalled() ? '<a href="#install">Als App installieren</a>' : ''}<a href="#help-legal">Impressum &amp; Datenschutz</a><span>STRIVON ist kostenlos.</span>
    </footer>
  </div>`;
}

// ------------------------------------------------------------------
// Onboarding: eine Frage pro Screen, Fortschritt, Zurück, Überspringen
// ------------------------------------------------------------------
const DRAFT = 'athvx:obdraft';
let memDraft = null; // hält den Stand auch ohne localStorage (z. B. gesperrter Speicher im Rahmen)
function validDraft(d) {
  return d && typeof d === 'object' && Number.isInteger(d.i) && d.p && typeof d.p === 'object' && d.n && d.a
    && Array.isArray(d.p.sports) && Array.isArray(d.p.equipment) ? d : null;
}
function loadDraft() {
  if (memDraft) return memDraft;
  try { return validDraft(JSON.parse(localStorage.getItem(DRAFT) || 'null')); } catch { return null; }
}
function saveDraft(st) { memDraft = st; try { localStorage.setItem(DRAFT, JSON.stringify(st)); } catch { /* */ } }
export function clearDraft() { memDraft = null; try { localStorage.removeItem(DRAFT); } catch { /* */ } }

const STEPS = [
  { k: 'terms', title: 'Willkommen bei STRIVON', sub: 'Ein kostenloser Account – sicher, portabel, ohne unnötige Angaben.' },
  { k: 'goal', title: 'Was ist dein Hauptziel?', sub: 'Du kannst es jederzeit ändern.' },
  { k: 'sports', title: 'Welche Sportarten möchtest du planen?', sub: 'Mehrfachauswahl. Nicht genutzte Module überladen die Startseite nicht.' },
  { k: 'experience', title: 'Wie viel Trainingserfahrung hast du?', sub: 'Bestimmt Komplexität und Satzvorgaben – kein Urteil.' },
  { k: 'days', title: 'Wie oft pro Woche?', sub: 'Optional bestimmte Wochentage wählen.' },
  { k: 'minutes', title: 'Wie viel Zeit pro Einheit?', sub: 'Inklusive Aufwärmen und Pausen. Der Plan hält dieses Budget ein.' },
  { k: 'location', title: 'Wo trainierst du meistens?', sub: '' },
  { k: 'equipment', title: 'Welche Ausrüstung hast du?', sub: 'Fehlende Ausrüstung führt zu echten Alternativen, nicht zu leeren Plätzen.' },
  { k: 'focus', title: 'Gibt es Schwerpunkte?', sub: 'Selbst gewählte Bereiche, die etwas mehr Aufmerksamkeit bekommen. Optional.' },
  { k: 'avoid', title: 'Etwas vermeiden?', sub: 'Optional. Wird ohne Diagnose als Ausschluss berücksichtigt.' },
  { k: 'nutrition', title: 'Ernährung', sub: 'Optional – nichts davon ist Voraussetzung fürs Training.' },
  { k: 'advanced', title: 'Feineinstellungen', sub: 'Einheiten und Protokollierung.' },
  { k: 'review', title: 'Dein erster Wochenplan', sub: '' }
];

export function onboarding(el) {
  const existing = profile();
  let st = loadDraft() || { i: 0, p: existing ? { ...existing } : { goal: null, sports: ['strength'], experience: null, days: 3, minutes: 45, location: null, equipment: [], focus: [], avoid: [], exclude: [], prefer: [], weekdays: [] }, n: { enable: true, diet: 'omni', allergies: '', energy: true, macros: true }, a: { units: prefs().units, rir: false, rest: 90 }, terms: consent('terms') };
  for (const k of ['sports', 'equipment', 'focus', 'avoid', 'exclude', 'prefer', 'weekdays']) if (!Array.isArray(st.p[k])) st.p[k] = [];
  let planPreview = null;

  const P = () => st.p;
  const set = (k, v) => { st.p[k] = v; saveDraft(st); };
  const toggleIn = (k, v) => { const a = new Set(st.p[k] || []); a.has(v) ? a.delete(v) : a.add(v); set(k, [...a]); };

  const opt = (key, val, title, desc, ic, multi = false) => {
    const on = multi ? (P()[key] || []).includes(val) : P()[key] === val;
    return `<button class="opt" data-${multi ? 'multi' : 'pick'}="${key}" data-v="${esc(val)}" aria-pressed="${on}">${ic ? `<span class="thumb">${icon(ic)}</span>` : ''}<span class="grow"><b>${title}</b>${desc ? `<span>${desc}</span>` : ''}</span>${on ? icon('check', 'style="color:var(--accent);width:22px;height:22px"') : ''}</button>`;
  };

  function body(step) {
    const p = P();
    switch (step.k) {
      case 'terms': return `<div class="stack">
        <div class="card"><div class="row nowrap"><span class="thumb">${icon(cap.uid ? 'cloud' : 'lock')}</span><div><b>${cap.uid ? (standalone() ? `Angemeldet${cap.server?.user?.email ? ` als ${esc(cap.server.user.email)}` : ''}` : 'Angemeldet über Claude') : 'Ohne Konto'}</b><p class="small muted">${cap.uid ? (standalone() ? 'Deine Daten werden verschlüsselt auf unserem Server gespeichert und sind auf all deinen Geräten gleich.' : 'Deine Daten liegen in einer privaten Ablage, die nur du lesen kannst.') : (standalone() ? 'Deine Daten bleiben in diesem Browser auf deinem Gerät. Sichere sie ab und zu per Export (Profil › Datenschutz & Daten).' : 'Ohne Claude-Anmeldung bleiben Daten in diesem Browser. Später kannst du sie in dein Konto übernehmen.')}</p></div></div></div>
        ${standalone() && !cap.uid && accountsAvailable() ? `<p class="small">Lieber mit Konto, damit alles auf jedem Gerät da ist? <a href="#anmelden" onclick="try{sessionStorage.removeItem('strivon.ohneKonto')}catch(e){}">Jetzt anmelden</a> – deine Antworten bleiben erhalten.</p>` : ''}
        <label class="switch card"><span><b>Nutzungshinweise akzeptieren</b><br><span class="small muted">STRIVON ist kein Medizinprodukt und stellt keine Diagnosen. Bei Schmerzen oder Schwindel abbrechen.</span></span><input type="checkbox" id="ob-terms" ${st.terms ? 'checked' : ''}></label>
        <p class="small muted">Gesundheitsdaten, Kamera, Mikrofon und KI-Funktionen fragen wir einzeln, erst wenn du sie nutzt.</p></div>`;
      case 'goal': return `<div class="stack">${[['strength', 'Kraft', 'Schwerer heben, solide Technik', 'dumbbell'], ['hypertrophy', 'Muskelaufbau', 'Mehr Volumen, moderate Gewichte', 'body'], ['endurance', 'Ausdauer', 'Laufen, Rad, Schwimmen', 'run'], ['general', 'Allgemeine Fitness', 'Gesund, beweglich, regelmäßig', 'heart'], ['hybrid', 'Hybrid', 'Kraft und Ausdauer koordiniert', 'bolt']].map(x => opt('goal', ...x)).join('')}</div>`;
      case 'sports': return `<div class="stack">${[['strength', 'Krafttraining', '', 'dumbbell'], ['run', 'Laufen', '', 'run'], ['bike', 'Radfahren', '', 'bike'], ['swim', 'Schwimmen', '', 'swim'], ['mobility', 'Mobility', 'Beweglichkeit & Stretching', 'body']].map(x => opt('sports', ...x, true)).join('')}</div>`;
      case 'experience': return `<div class="stack">${[['beginner', 'Einsteiger', 'Bis ca. 6 Monate regelmäßiges Training', 'user'], ['intermediate', 'Fortgeschritten', 'Sichere Technik bei Grundübungen', 'dumbbell'], ['advanced', 'Erfahren', 'Mehrere Jahre, eigene Steuerung (RIR/RPE)', 'trophy']].map(x => opt('experience', ...x)).join('')}</div>`;
      case 'days': return `<div class="stack"><div class="card row between"><b>Einheiten pro Woche</b><div class="stepper"><button data-days="-1" aria-label="weniger">−</button><input id="ob-days" inputmode="numeric" value="${p.days}" aria-label="Tage pro Woche"><button data-days="1" aria-label="mehr">+</button></div></div>
        <div><p class="label" style="margin-bottom:8px">Bevorzugte Tage (optional, genau ${p.days} wählen)</p><div class="chips">${WEEKDAYS.map((d, i) => `<button class="chip" data-wd="${i}" aria-pressed="${(p.weekdays || []).includes(i)}" aria-label="${WEEKDAYS_LONG[i]}">${d}</button>`).join('')}</div>
        ${(p.weekdays || []).length && p.weekdays.length !== p.days ? `<p class="small muted" style="margin-top:8px">${p.weekdays.length} von ${p.days} gewählt – sonst nutzt der Plan eine ausgewogene Standardverteilung.</p>` : ''}</div></div>`;
      case 'minutes': return `<div class="chips">${[15, 20, 30, 45, 60, 75, 90].map(m => `<button class="chip" data-min="${m}" aria-pressed="${p.minutes === m}" style="min-width:76px;min-height:52px;font-size:16px">${m} min</button>`).join('')}</div>`;
      case 'location': return `<div class="stack">${[['gym', 'Fitnessstudio', 'Volles Geräteangebot', 'dumbbell'], ['home', 'Zuhause', 'Eigene Ausrüstung', 'home'], ['travel', 'Unterwegs', 'Wenig oder keine Ausrüstung', 'route']].map(x => opt('location', ...x)).join('')}</div>`;
      case 'equipment': {
        const all = Object.keys(EQUIPMENT_NAMES).filter(k => !['bodyweight', 'pool'].includes(k));
        const cur = new Set(p.equipment || []);
        return `<div class="stack"><div class="chips">${all.map(e => `<button class="chip" data-eq="${e}" aria-pressed="${cur.has(e)}">${esc(EQUIPMENT_NAMES[e])}</button>`).join('')}</div>
          <div class="row"><button class="linkbtn" data-eqpreset="gym">Alles im Studio</button><button class="linkbtn" data-eqpreset="home">Kurzhanteln + Bank + Bänder</button><button class="linkbtn" data-eqpreset="none">Keine Ausrüstung</button></div>
          <p class="small muted">Körpergewichtsübungen sind immer möglich.</p></div>`;
      }
      case 'focus': return `<div class="chips">${Object.entries(MUSCLE_NAMES).map(([k, n]) => `<button class="chip" data-focus="${k}" aria-pressed="${(p.focus || []).includes(k)}">${n}</button>`).join('')}</div>`;
      case 'avoid': return `<div class="stack"><div class="chips">${Object.entries(AVOID).map(([k, a]) => `<button class="chip" data-avoid="${k}" aria-pressed="${(p.avoid || []).includes(k)}">${esc(a.label)}</button>`).join('')}</div>
        <label class="field"><span>Einzelne Übungen ausschließen</span><input class="input" id="ob-ex-q" placeholder="z. B. Kreuzheben, Dips …" autocomplete="off"></label>
        <div id="ob-ex-res" class="list"></div>
        <div class="chips">${(p.exclude || []).map(id => `<button class="chip on" data-unex="${esc(id)}">${esc(V(id)?.name || id)} ${icon('x', 'width="14" height="14"')}</button>`).join('')}</div>
        <p class="small muted">Bei Schmerzen oder Beschwerden: bitte fachlich abklären lassen. STRIVON verarbeitet hier nur deine Auswahl, keine Diagnose.</p></div>`;
      case 'nutrition': return `<div class="stack">
        <label class="switch card"><span><b>Ernährungsmodul nutzen</b><br><span class="small muted">Tagebuch, Rezepte, Einkaufsliste</span></span><input type="checkbox" id="ob-n-en" ${st.n.enable ? 'checked' : ''}></label>
        <div class="card stack ${st.n.enable ? '' : 'hide'}" id="ob-n-more">
          <div><p class="label" style="margin-bottom:8px">Ernährungsweise</p><div class="seg">${[['omni', 'Alles'], ['vegetarian', 'Vegetarisch'], ['vegan', 'Vegan']].map(([k, n]) => `<button data-diet="${k}" aria-pressed="${st.n.diet === k}">${n}</button>`).join('')}</div></div>
          <label class="field"><span>Allergien/Unverträglichkeiten (nur zur Kennzeichnung, keine Garantie)</span><input class="input" id="ob-n-all" value="${esc(st.n.allergies)}" placeholder="z. B. Erdnüsse, Laktose"></label>
          <label class="switch"><span>Energie (kcal) anzeigen</span><input type="checkbox" id="ob-n-energy" ${st.n.energy ? 'checked' : ''}></label>
          <label class="switch"><span>Makros anzeigen</span><input type="checkbox" id="ob-n-macros" ${st.n.macros ? 'checked' : ''}></label>
          <p class="small muted">Keine Kalorien-Pflicht, keine Bewertung von Lebensmitteln, keine Gewichtsverlust-Rankings.</p></div></div>`;
      case 'advanced': return `<div class="stack">
        <div class="card row between"><b>Gewichtseinheit</b><div class="seg">${['kg', 'lb'].map(u => `<button data-unit="${u}" aria-pressed="${st.a.units === u}">${u}</button>`).join('')}</div></div>
        <label class="switch card"><span><b>RIR/RPE protokollieren</b><br><span class="small muted">Reserve-Wiederholungen bzw. Anstrengung pro Satz</span></span><input type="checkbox" id="ob-rir" ${st.a.rir ? 'checked' : ''}></label>
        <div class="card row between"><b>Standard-Pause</b><div class="seg">${[60, 90, 120, 180].map(s => `<button data-rest="${s}" aria-pressed="${st.a.rest === s}">${s}s</button>`).join('')}</div></div></div>`;
      case 'review': return reviewHtml();
    }
    return '';
  }

  function valid(step) {
    const p = P();
    if (step.k === 'terms') return st.terms;
    if (step.k === 'goal') return !!p.goal;
    if (step.k === 'sports') return (p.sports || []).length > 0;
    if (step.k === 'experience') return !!p.experience;
    if (step.k === 'location') return !!p.location;
    return true;
  }

  function reviewHtml() {
    const p = P();
    planPreview = regeneratePlan({ ...p });
    const byId = app.byId;
    return `<div class="stack">
      <div class="card hero"><p class="kicker">WARUM DIESER PLAN?</p><p style="margin-top:6px">${esc(planPreview.rationale.summary)}</p>
        <div class="chips" style="margin-top:10px">${planPreview.rationale.inputs_used.map(x => `<span class="chip static">${esc(x)}</span>`).join('')}</div>
        ${planPreview.rationale.warnings.map(w => `<p class="note warn" style="margin-top:10px">${esc(w)}</p>`).join('')}
        <details style="margin-top:10px"><summary class="small" style="cursor:pointer">Annahmen &amp; Kompromisse</summary><ul class="small muted">${[...planPreview.rationale.assumptions, ...planPreview.rationale.tradeoffs.slice(0, 8)].map(x => `<li>${esc(x)}</li>`).join('')}</ul></details></div>
      ${planPreview.days.map(d => `<div class="card"><div class="row between"><div><p class="kicker">${WEEKDAYS_LONG[d.weekday].toUpperCase()}</p><h3>${esc(d.title)}</h3></div><span class="pill">${d.est_min} / ${d.budget_min} min</span></div>
        ${d.type === 'strength' || d.type === 'mobility' ? `<div class="list" style="margin-top:8px">${d.exercises.map(pe => {
          const v = byId.get(pe.variant_id); const work = pe.sets.filter(s => s.type === 'work');
          return `<div class="li" style="cursor:default;min-height:48px"><span class="grow"><span class="ttl">${esc(v?.name)}</span><br><span class="sub">${work.length}× ${work[0]?.reps.join('–')} ${work[0]?.unit === 'sec' ? 's' : 'Wdh.'}${pe.sets.length > work.length ? ` · ${pe.sets.length - work.length} Aufwärmsatz` : ''} · ${esc(pe.reason)}</span></span></div>`;
        }).join('')}</div>` : `<div class="list" style="margin-top:8px">${d.endurance.segments.map(s => `<div class="li" style="cursor:default;min-height:44px"><span class="grow">${esc(s.label)}</span><span class="small muted">${s.min} min · ${esc(s.target)}</span></div>`).join('')}</div>`}
        ${d.notes.map(n => `<p class="note warn" style="margin-top:8px">${esc(n)}</p>`).join('')}</div>`).join('')}
      <p class="small muted">Alle Werte sind Vorschläge. Du kannst Tage verschieben, Übungen tauschen und Sätze anpassen – vergangene Trainings bleiben unverändert.</p></div>`;
  }

  function draw() {
    if (!(st.i >= 0 && st.i < STEPS.length)) st.i = 0;
    const step = STEPS[st.i];
    const pct = Math.round((st.i) / (STEPS.length - 1) * 100);
    el.innerHTML = `<div class="ob">
      <div class="row between"><button class="back" data-back ${st.i === 0 ? 'style="visibility:hidden"' : ''}>${icon('left', 'width="16" height="16"')}Zurück</button><span class="small muted">Schritt ${st.i + 1} von ${STEPS.length}</span></div>
      <div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Fortschritt"><i style="width:${pct}%"></i></div>
      <div><h1 style="font-size:clamp(26px,5vw,34px)">${step.title}</h1>${step.sub ? `<p class="muted" style="margin-top:6px">${step.sub}</p>` : ''}</div>
      <div id="ob-body">${body(step)}</div>
      <div class="row between ob-foot">
        ${['focus', 'avoid', 'nutrition', 'advanced', 'days'].includes(step.k) ? `<button class="btn ghost" data-skip>Überspringen</button>` : '<span></span>'}
        ${step.k === 'review'
          ? `<div class="row"><button class="btn ghost" data-later>Später planen</button><button class="btn ghost" data-own>Ich habe schon einen Plan</button><button class="btn primary" data-confirm>${icon('check')}Plan übernehmen</button></div>`
          : `<button class="btn primary" data-next ${valid(step) ? '' : 'disabled'}>Weiter ${icon('right')}</button>`}
      </div></div>`;
    el.querySelector('h1').focus?.();
  }

  function next() { if (!valid(STEPS[st.i])) return; st.i = Math.min(STEPS.length - 1, st.i + 1); saveDraft(st); draw(); window.scrollTo({ top: 0 }); }

  function finish(withPlan, to = 'today') {
    const p = { ...P(), updated: new Date().toISOString() };
    setConsent('terms', true);
    store.setMeta('profile', p);
    setPrefs({
      units: st.a.units, rir: st.a.rir, rpe: st.a.rir, restDefault: st.a.rest,
      showEnergy: st.n.energy, showMacros: st.n.macros,
      modules: { ...prefs().modules, nutrition: st.n.enable, endurance: (p.sports || []).some(s => ['run', 'bike', 'swim'].includes(s)) || prefs().modules.endurance }
    });
    store.setMeta('nutritionPrefs', { diet: st.n.diet, allergies: st.n.allergies });
    if (withPlan && planPreview) savePlan(planPreview, existing ? 'Onboarding wiederholt' : 'Erster Plan aus Onboarding');
    clearDraft();
    toast(withPlan ? 'Plan gespeichert. Viel Erfolg!' : to === 'planimport' ? 'Profil gespeichert. Jetzt deinen eigenen Plan übernehmen.' : 'Profil gespeichert. Den Plan kannst du jederzeit erstellen.', { type: 'ok' });
    go(to);
  }

  el.onclick = e => {
    const t = e.target.closest('button'); if (!t) return;
    const d = t.dataset;
    if ('back' in d) { st.i = Math.max(0, st.i - 1); saveDraft(st); draw(); return; }
    if ('next' in d || 'skip' in d) { next(); return; }
    if ('confirm' in d) { finish(true); return; }
    if ('later' in d) { finish(false); return; }
    if ('own' in d) { finish(false, 'planimport'); return; }
    if (d.pick) { set(d.pick, d.v); if (d.pick === 'location') set('equipment', d.v === 'gym' ? [...EQUIPMENT_PRESETS.gym] : d.v === 'home' ? [...EQUIPMENT_PRESETS.home] : []); draw(); return; }
    if (d.multi) { toggleIn(d.multi, d.v); draw(); return; }
    if (d.days) { set('days', Math.max(1, Math.min(7, P().days + Number(d.days)))); draw(); return; }
    if (d.wd != null) { toggleIn('weekdays', Number(d.wd)); draw(); return; }
    if (d.min) { set('minutes', Number(d.min)); draw(); return; }
    if (d.eq) { toggleIn('equipment', d.eq); draw(); return; }
    if (d.eqpreset) { set('equipment', d.eqpreset === 'gym' ? [...EQUIPMENT_PRESETS.gym] : d.eqpreset === 'home' ? [...EQUIPMENT_PRESETS.home] : []); draw(); return; }
    if (d.focus) { toggleIn('focus', d.focus); draw(); return; }
    if (d.avoid) { toggleIn('avoid', d.avoid); draw(); return; }
    if (d.addex) { toggleIn('exclude', d.addex); draw(); return; }
    if (d.unex) { toggleIn('exclude', d.unex); draw(); return; }
    if (d.diet) { st.n.diet = d.diet; saveDraft(st); draw(); return; }
    if (d.unit) { st.a.units = d.unit; saveDraft(st); draw(); return; }
    if (d.rest) { st.a.rest = Number(d.rest); saveDraft(st); draw(); return; }
  };
  el.onchange = e => {
    const t = e.target;
    if (t.id === 'ob-terms') { st.terms = t.checked; saveDraft(st); draw(); }
    if (t.id === 'ob-days') { const n = Math.max(1, Math.min(7, parseInt(t.value) || 3)); set('days', n); draw(); }
    if (t.id === 'ob-n-en') { st.n.enable = t.checked; saveDraft(st); draw(); }
    if (t.id === 'ob-n-energy') { st.n.energy = t.checked; saveDraft(st); }
    if (t.id === 'ob-n-macros') { st.n.macros = t.checked; saveDraft(st); }
    if (t.id === 'ob-n-all') { st.n.allergies = t.value; saveDraft(st); }
    if (t.id === 'ob-rir') { st.a.rir = t.checked; saveDraft(st); }
  };
  el.oninput = e => {
    if (e.target.id !== 'ob-ex-q') return;
    const q = normalize(e.target.value);
    const res = q.length < 2 ? [] : app.catalog.filter(v => normalize([v.name, v.name_en, ...(v.synonyms || [])].join(' ')).includes(q)).slice(0, 8);
    el.querySelector('#ob-ex-res').innerHTML = res.map(v => `<button class="li" data-addex="${esc(v.id)}"><span class="grow">${esc(v.name)}</span>${icon((P().exclude || []).includes(v.id) ? 'check' : 'plus')}</button>`).join('');
  };
  draw();
}
