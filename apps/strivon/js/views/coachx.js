// Coach-Extras: Wochenfazit (17), Technik-Check per Foto (18), Coach-Stil (19).
// Zahlen kommen immer lokal aus den eigenen Daten; die KI formuliert nur (optional) und stellt keine Diagnosen.
import { icon, esc, openSheet, toast, shrinkImage } from '../ui.js';
import { store } from '../store.js';
import { app, prefs, setPrefs, plan, plannedFor, loadCatalog, vname, mod } from '../app.js';
import { localDate, addDays, parseLocalDate, startOfWeek } from '../core/util.js';
import { fmtNum } from '../core/units.js';
import { normalize } from '../core/nutrition.js';
import { weekReview, reviewForAI, styleHeadline, stylePrompt, normStyle, COACH_STYLES, reviewWeekFor } from '../core/weekly.js';
import { askClaudeJSON } from '../platform.js';
import { loadingBar } from '../loader.js';
import { pageHead, delegate, aiAvailable, aiImages, aiMissingNote, aiErrorText, w } from './common.js';
import { goalsFor } from './nutri-overview.js';

// ------------------------------------------------------------------ Coach-Stil (19)
export const coachStyle = () => normStyle(prefs().coachStyle);
export const styleName = (s = coachStyle()) => COACH_STYLES[normStyle(s)].name;
export { stylePrompt };

export function styleSheet(onDone) {
  const cur = coachStyle();
  const sh = openSheet(`<p class="small muted" style="margin-bottom:10px">Gilt für Coach-Chat, Wochenfazit und KI-Tipps. Der Ton ändert nie Zahlen, Fakten oder Sicherheitsregeln.</p>
    <div class="list">${Object.entries(COACH_STYLES).map(([k, s]) => `<button class="li" data-style="${k}" aria-pressed="${k === cur}"><span class="thumb">${icon(k === 'streng' ? 'bolt' : k === 'sachlich' ? 'list' : 'spark')}</span><span class="grow"><span class="ttl">${s.name}</span><br><span class="sub">${s.desc}</span></span>${k === cur ? '<span class="pill acc">Aktiv</span>' : ''}</button>`).join('')}</div>`, { title: 'Coach-Stil' });
  sh.el.addEventListener('click', e => {
    const b = e.target.closest('[data-style]'); if (!b) return;
    setPrefs({ coachStyle: b.dataset.style }); sh.close();
    toast(`Coach-Stil: ${styleName(b.dataset.style)}`, { type: 'ok' }); onDone?.();
  });
}

// ------------------------------------------------------------------ Wochenfazit (17)
/** Geplante Tage einer Woche laut aktuellem Plan; verschobene Tage zählen am neuen Datum, bewusst ausgelassene separat. */
function plannedList(start) {
  const out = []; if (!plan()) return out;
  for (let i = 0; i < 7; i++) {
    const d = addDays(start, i), p = plannedFor(d);
    if (p?.day) out.push({ date: d, title: p.day.title });
    else if (p?.skipped && !/^verschoben/.test(p.reason || '')) out.push({ date: d, title: '', skipped: true });
  }
  return out;
}

// Ergebnis je Woche und Datenstand merken: „Heute“ zeigt die Karte bei jedem Neuzeichnen.
const weekMemo = new Map();
export function computeWeek(start) {
  const key = [localDate(), app.byId.size, ...['sessions', 'activities', 'foodlog', 'metrics', 'meta', 'planversions', 'myexercises'].map(c => store.rev(c))].join('|');
  const hit = weekMemo.get(start); if (hit && hit.key === key) return hit.val;
  const val = weekReview({
    start, today: localDate(), sessions: store.all('sessions'), activities: store.all('activities'), foodlog: store.all('foodlog'), metrics: store.all('metrics'),
    planned: plannedList(start), byId: app.byId, goalsFor: d => goalsFor(d), names: id => vname(id)
  });
  weekMemo.set(start, { key, val });
  if (weekMemo.size > 12) weekMemo.delete(weekMemo.keys().next().value);
  return val;
}

const reviews = () => store.meta('weeklyReviews', {}) || {};
function saveReview(ws, patch) {
  const all = { ...reviews(), [ws]: { week_start: ws, ...(reviews()[ws] || {}), ...patch } };
  const keys = Object.keys(all).sort().slice(-26); // höchstens ein halbes Jahr aufheben
  store.setMeta('weeklyReviews', Object.fromEntries(keys.map(k => [k, all[k]])));
}

function weekHasData(ws) {
  const we = addDays(ws, 6), inW = d => d >= ws && d <= we;
  return store.all('sessions').some(s => s.status === 'done' && inW(s.date)) || store.all('activities').some(a => inW(a.date)) || store.all('foodlog').some(e => inW(e.date));
}

/** Karte für „Heute“: ab Sonntag, solange das Fazit ungelesen ist (bis die nächste Woche fertig ist). */
export function weeklyCard() {
  try {
    if (!mod('coach')) return '';
    const ws = reviewWeekFor(localDate());
    if (reviews()[ws]?.read_at || !weekHasData(ws)) return '';
    const r = computeWeek(ws);
    const bits = [`${r.training.sessions + r.endurance.count} ${r.training.sessions + r.endurance.count === 1 ? 'Einheit' : 'Einheiten'}`];
    if (r.prs.length) bits.push(`${r.prs.length} ${r.prs.length === 1 ? 'Bestleistung' : 'Bestleistungen'}`);
    if (r.nutrition.days_logged) bits.push(`Ernährung ${r.nutrition.days_logged}/${r.nutrition.days} Tage`);
    return `<a class="card link cx-week-card" href="#wochenfazit-${ws}"><div class="row between nowrap"><div class="grow"><p class="kicker">WOCHENFAZIT · KW ${r.kw}${r.running ? ' · HEUTE LETZTER TAG' : ''}</p>
      <h3 style="margin-top:4px">${esc(styleHeadline(coachStyle(), r))}</h3><p class="small muted" style="margin-top:4px">${esc(bits.join(' · '))}</p></div><span class="cx-week-go">${icon('right')}</span></div></a>`;
  } catch (e) { console.warn('Wochenfazit', e); return ''; }
}

const KIND = { e1rm: 'geschätztes 1RM', weight: 'Höchstlast', reps: 'Wiederholungen', volume: 'Übungsvolumen' };
const signed = (v, f) => (v > 0 ? '+' : v < 0 ? '−' : '±') + f(Math.abs(v));
const dRange = (a, b) => `${parseLocalDate(a).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })} – ${parseLocalDate(b).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })}`;

export async function weeklyView(el, param) {
  if (!mod('coach')) { el.innerHTML = `${pageHead('Wochenfazit')}<div class="empty">${icon('chat')}<p>Der Coach ist ausgeschaltet.</p><a class="btn" href="#einstellungen-bereiche">In Einstellungen aktivieren</a></div>`; return; }
  await loadCatalog();
  const nowWs = startOfWeek(localDate()), defWs = reviewWeekFor(localDate());
  let ws = /^\d{4}-\d{2}-\d{2}$/.test(param || '') ? startOfWeek(param) : defWs;
  if (ws > nowWs) ws = nowWs;
  let busy = false;
  const markRead = () => { if (ws <= defWs && !reviews()[ws]?.read_at) { const r = computeWeek(ws); saveReview(ws, { read_at: new Date().toISOString(), stats: { sessions: r.training.sessions, planned: r.plan.planned, done: r.plan.done, prs: r.prs.length, volume_kg: r.training.volume_kg } }); } };

  const draw = () => {
    const r = computeWeek(ws), saved = reviews()[ws] || {}, st = coachStyle();
    const t = r.training, p = r.plan, n = r.nutrition;
    const tiles = [
      ['dumbbell', 'Krafteinheiten', String(t.sessions), t.sessions ? `${t.minutes} min · ${t.work_sets} Sätze` : 'keine erfasst'],
      ['calendar', 'Plan-Treue', p.planned ? `${p.done}/${p.planned}` : '–', p.planned ? `${p.adherence_pct} %${p.skipped ? ` · ${p.skipped} ausgelassen` : ''}` : (plan() ? 'nichts geplant' : 'kein Plan')],
      ['bolt', 'Volumen', t.volume_kg ? w(t.volume_kg, 0) : '–', t.volume_change_pct != null ? `${signed(t.volume_change_pct, v => v)} % zur Vorwoche` : (t.prev_volume_kg ? `Vorwoche ${w(t.prev_volume_kg, 0)}` : 'Vorwoche: keine Daten')],
      ['trophy', 'Bestleistungen', String(r.prs.length), r.prs.length ? 'neu diese Woche' : 'keine neuen'],
      ['run', 'Ausdauer', String(r.endurance.count), r.endurance.count ? `${r.endurance.distance_km ? fmtNum(r.endurance.distance_km, 1) + ' km · ' : ''}${r.endurance.minutes} min` : 'keine erfasst'],
      ['food', 'Ernährung', `${n.days_logged}/${n.days}`, n.days_logged ? `Tage · Ø ${n.avg_kcal != null ? fmtNum(n.avg_kcal, 0) + ' kcal' : '? kcal'}${n.avg_protein != null ? ` · ${fmtNum(n.avg_protein, 0)} g P` : ''}` : 'Tage erfasst'],
      ['moon', 'Schlaf', r.sleep.avg_h != null ? `${fmtNum(r.sleep.avg_h, 1)} h` : '–', r.sleep.nights ? `Ø aus ${r.sleep.nights} ${r.sleep.nights === 1 ? 'Nacht' : 'Nächten'}` : 'keine Werte'],
      ['scale', 'Gewichtstrend', r.body.change_kg != null ? signed(r.body.change_kg, v => w(v, 1)) : '–', r.body.measurements ? `${r.body.measurements} ${r.body.measurements === 1 ? 'Messung' : 'Messungen'} · geglättet` : 'nicht gemessen']
    ];
    const list = (title, ic, items, cls = '') => items.length ? `<div class="card cx-list ${cls}"><h3>${icon(ic)}${title}</h3><ul>${items.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
    el.innerHTML = `${pageHead('Wochenfazit', `KW ${r.kw} · ${dRange(r.start, r.end)}${r.running ? ' · läuft noch' : ''}`, `<button class="btn icon ghost" data-act="style" aria-label="Coach-Stil ändern">${icon('settings')}</button>`, { r: 'coach', label: 'Coach' })}
      <div class="row between nowrap cx-weeknav"><button class="btn icon small ghost" data-act="prev" aria-label="Vorherige Woche">${icon('left')}</button>
        <div class="seg" role="group" aria-label="Coach-Stil">${Object.entries(COACH_STYLES).map(([k, s]) => `<button data-act="setstyle" data-k="${k}" aria-pressed="${k === st}">${s.name}</button>`).join('')}</div>
        <button class="btn icon small ghost" data-act="next" aria-label="Nächste Woche" ${ws >= nowWs ? 'disabled' : ''}>${icon('right')}</button></div>
      <div class="card hero cx-head"><p class="kicker">KW ${r.kw}</p><h2 style="margin-top:6px">${esc(styleHeadline(st, r))}</h2></div>
      <div class="cx-tiles">${tiles.map(([ic, l, v, s]) => `<div class="tile"><span class="cx-tl">${icon(ic)}${l}</span><b class="tnum">${esc(v)}</b><span class="small muted">${esc(s)}</span></div>`).join('')}</div>
      ${r.prs.length ? `<div class="card"><h3>Neue Bestleistungen</h3><div class="list" style="margin-top:4px">${r.prs.slice(0, 8).map(x => `<div class="li static"><span class="grow"><span class="ttl">${esc(x.name)}</span><br><span class="sub">${KIND[x.kind] || x.kind} · ${parseLocalDate(x.date).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' })}</span></span><b class="tnum">${x.kind === 'reps' ? `${x.value} Wdh.` : w(x.value, 1)}</b>${x.prev != null ? `<span class="small muted tnum">vorher ${x.kind === 'reps' ? x.prev : w(x.prev, 1)}</span>` : ''}</div>`).join('')}</div></div>` : ''}
      <div class="cx-lists">${list('Lief gut', 'check', r.good, 'good')}${list('Fehlt', 'warn', r.missing, 'miss')}${list('Fokus nächste Woche', 'flag', r.focus, 'focus')}</div>
      ${r.nodata.length ? `<p class="tiny" style="margin-top:10px">Ohne Daten diese Woche: ${esc(r.nodata.join(' '))} Je mehr du einträgst, desto genauer wird das Fazit.</p>` : ''}
      <div class="card cx-ai" style="margin-top:12px"><div class="row between"><h3>${icon('spark')}Coach-Text</h3><span class="pill">${esc(styleName(st))}</span></div>
        ${saved.ai ? `<p style="margin-top:8px">${esc(saved.ai.text)}</p>${saved.ai.focus ? `<p class="note ok" style="margin-top:8px"><b>Fokus:</b> ${esc(saved.ai.focus)}</p>` : ''}<p class="tiny" style="margin-top:6px">KI-Text (Claude) · Stil ${esc(styleName(saved.ai.style))} · ${new Date(saved.ai.at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })} · beruht nur auf den Zahlen oben</p>` : ''}
        <div data-slot="ai"></div>
        ${aiAvailable() ? `<button class="btn ${saved.ai ? '' : 'primary'}" data-act="ai" style="margin-top:10px" ${busy ? 'disabled' : ''}>${icon('spark')}${saved.ai ? 'Neu schreiben' : 'Coach-Text schreiben'}</button><p class="tiny" style="margin-top:6px">Gesendet werden nur die Wochenzahlen oben – keine Namen, keine Fotos, keine Rohdaten.</p>` : `<div style="margin-top:8px">${aiMissingNote('Der Coach-Text')}</div><p class="tiny" style="margin-top:6px">Alle Kennzahlen und Listen oben werden ohne KI lokal berechnet.</p>`}
      </div>
      <p class="tiny" style="margin-top:12px">Plan-Treue laut aktuellem Plan; bewusst ausgelassene Tage zählen nicht als verpasst. Volumen: Last × Wiederholungen aller Arbeitssätze. Gewichtstrend geglättet, kein Einzelwert. Keine medizinische Bewertung.</p>`;
  };

  async function writeAI() {
    if (busy || !aiAvailable()) return;
    busy = true; draw();
    const r = computeWeek(ws), st = coachStyle();
    const bar = loadingBar(el.querySelector('[data-slot="ai"]'), { label: 'Coach schreibt …', expect: 9000 });
    try {
      const prompt = `Du bist der Coach in der Fitness-App STRIVON und schreibst ein kurzes Wochenfazit auf Deutsch.
${stylePrompt(st)}
Regeln: Nutze NUR die Daten unten, erfinde keine Zahlen oder Ereignisse. Keine Diagnosen, keine Medikamente, keine Diät- oder Gewichtsvorgaben. Wenn Daten fehlen, sag das kurz statt zu raten. Höchstens 110 Wörter. Nenne genau einen konkreten Fokus für die nächste Woche.
DATEN: ${JSON.stringify(reviewForAI(r))}
Antworte NUR mit JSON: {"text": string, "focus": string}`;
      const res = await askClaudeJSON(prompt, { cache: false });
      const text = String(res?.text || '').trim().slice(0, 900);
      if (!text) throw { code: 'invalid_json' };
      await bar.done();
      saveReview(ws, { ai: { text, focus: String(res?.focus || '').trim().slice(0, 200) || null, style: st, at: new Date().toISOString() } });
      busy = false; draw();
    } catch (e) { busy = false; bar.fail(aiErrorText(e)); const b = el.querySelector('[data-act="ai"]'); if (b) b.disabled = false; }
  }

  draw(); markRead();
  const off = delegate(el, {
    prev: () => { ws = addDays(ws, -7); draw(); markRead(); history.replaceState(null, '', `#wochenfazit-${ws}`); },
    next: () => { if (ws < nowWs) { ws = addDays(ws, 7); draw(); markRead(); history.replaceState(null, '', `#wochenfazit-${ws}`); } },
    setstyle: b => { setPrefs({ coachStyle: b.dataset.k }); draw(); },
    style: () => styleSheet(draw),
    ai: () => writeAI()
  });
  const offS = store.on(c => { if (!busy && ['sessions', 'foodlog', 'metrics', 'activities'].includes(c)) draw(); });
  return () => { off(); offS(); };
}

// ------------------------------------------------------------------ Technik-Check per Foto (18)
const MAX_PHOTOS = 3;
const STATUS = { passt: ['ok', 'passt'], 'prüfen': ['warn', 'prüfen'], 'nicht erkennbar': ['', 'nicht erkennbar'] };
const asList = x => (Array.isArray(x) ? x : x ? [x] : []).map(String).filter(Boolean);

function findExercises(q, limit = 30) {
  const nq = normalize(q); if (!nq) return [];
  const parts = nq.split(' ').filter(Boolean);
  const hits = [];
  for (const v of app.catalog) {
    const hay = normalize([v.name, v.name_en, ...(v.synonyms || [])].join(' '));
    if (!parts.every(p => hay.includes(p))) continue;
    hits.push({ v, s: normalize(v.name).startsWith(nq) ? 0 : normalize(v.name).includes(nq) ? 1 : 2 });
  }
  return hits.sort((a, b) => a.s - b.s || a.v.name.localeCompare(b.v.name, 'de')).slice(0, limit).map(h => h.v);
}

export async function techView(el, param) {
  if (!mod('coach')) { el.innerHTML = `${pageHead('Technik-Check')}<div class="empty">${icon('chat')}<p>Der Coach ist ausgeschaltet.</p><a class="btn" href="#einstellungen-bereiche">In Einstellungen aktivieren</a></div>`; return; }
  await loadCatalog();
  let v = param ? app.byId.get(param) || null : null;
  let q = '', photos = [], result = null, busy = false, imgs = null; // photos: [{blob, url}] – nur im Speicher
  const planIds = [...new Set((plan()?.days || []).flatMap(d => d.exercises.map(e => e.variant_id)))].filter(id => app.byId.has(id));
  const clearPhotos = () => { for (const p of photos) URL.revokeObjectURL(p.url); photos = []; };

  const pickList = () => {
    const res = q ? findExercises(q) : planIds.map(id => app.byId.get(id));
    if (!res.length) return `<p class="small muted" style="margin-top:8px">${q ? 'Keine Übung gefunden.' : 'Suche eine Übung aus dem Katalog.'}</p>`;
    return `${q ? '' : '<p class="label" style="margin-top:12px">Aus deinem Plan</p>'}<div class="list" style="margin-top:4px">${res.map(x => `<button class="li" data-act="pick" data-id="${esc(x.id)}"><span class="grow"><span class="ttl">${esc(x.name)}</span>${x.name_en ? `<br><span class="sub">${esc(x.name_en)}</span>` : ''}</span>${icon('right')}</button>`).join('')}</div>`;
  };

  const resultHTML = () => {
    if (!result) return '';
    const pts = result.points.map(p => { const [cls, lbl] = STATUS[p.status] || STATUS['nicht erkennbar']; return `<div class="li static"><span class="grow"><span class="ttl">${esc(p.area)}</span><br><span class="sub">${esc(p.hint)}</span></span><span class="pill ${cls}">${lbl}</span></div>`; }).join('');
    return `<div class="card cx-tech-res" style="margin-top:12px"><div class="row between"><h3>${icon('spark')}Grobe Hinweise</h3><span class="pill">${esc(styleName(result.style))}</span></div>
      ${result.match === 'nein' ? '<p class="note warn" style="margin-top:8px">Auf den Fotos ist vermutlich eine andere Übung zu sehen – die Hinweise sind daher unsicher.</p>' : result.match === 'unsicher' ? '<p class="note" style="margin-top:8px">Die Übung ist auf den Fotos nicht eindeutig zu erkennen.</p>' : ''}
      ${result.visible ? `<p class="small muted" style="margin-top:8px">Zu sehen: ${esc(result.visible)}</p>` : ''}
      ${pts ? `<div class="list" style="margin-top:6px">${pts}</div>` : ''}
      ${result.summary ? `<p style="margin-top:8px">${esc(result.summary)}</p>` : ''}
      ${result.photo_tip ? `<p class="tiny" style="margin-top:8px">${icon('camera', 'width="13" height="13"')} Foto-Tipp: ${esc(result.photo_tip)}</p>` : ''}
      <p class="tiny" style="margin-top:8px">KI-Einschätzung (Claude) aus Standbildern – ohne Gewähr.</p></div>`;
  };

  const draw = () => {
    const ai = aiAvailable();
    el.innerHTML = `${pageHead('Technik-Check', 'Übung wählen, 1–3 Fotos, grobe Hinweise', '', { r: 'coach', label: 'Coach' })}
      <p class="note warn cx-safety">${icon('warn', 'width="16" height="16"')}<span>Nur grobe Hinweise – keine Diagnose und kein Ersatz für Trainer:in oder Ärzt:in. <b>Bei Schmerzen: Übung abbrechen und ärztlich abklären lassen.</b></span></p>
      ${v ? `<div class="card" style="margin-top:12px"><div class="row between nowrap"><div class="grow"><p class="kicker">ÜBUNG</p><h3 style="margin-top:4px">${esc(v.name)}</h3></div><button class="btn small" data-act="change">Ändern</button></div>
          <details style="margin-top:10px" ${ai ? '' : 'open'}><summary class="small"><b>Technik-Punkte aus dem Katalog</b></summary>
            <ul class="cx-cues">${[...asList(v.setup), ...asList(v.cues)].map(c => `<li>${esc(c)}</li>`).join('')}</ul>
            ${v.breathing ? `<p class="small muted" style="margin-top:6px">Atmung: ${esc(v.breathing)}</p>` : ''}${v.safety ? `<p class="small muted" style="margin-top:4px">Sicherheit: ${esc(asList(v.safety).join(' '))}</p>` : ''}
            <p class="tiny" style="margin-top:6px">Allgemeine Katalog-Hinweise, fachlich noch nicht geprüft.</p></details></div>
        <div class="card" style="margin-top:12px"><div class="row between"><h3>Fotos</h3><span class="small muted">${photos.length}/${MAX_PHOTOS}</span></div>
          <p class="small muted" style="margin-top:4px">Seitlich, ganzer Körper im Bild, gutes Licht. Am besten Start-, Mittel- und Endposition.</p>
          <div class="cx-photos">${photos.map((p, i) => `<div class="cx-ph"><img src="${p.url}" alt="Foto ${i + 1}"><button class="btn icon small" data-act="rm" data-i="${i}" aria-label="Foto ${i + 1} entfernen">${icon('x')}</button></div>`).join('')}
            ${photos.length < MAX_PHOTOS ? `<label class="cx-ph add" aria-label="Foto hinzufügen">${icon('camera')}<span class="small">Foto</span><input type="file" accept="image/*" data-photo hidden ${photos.length ? '' : 'multiple'}></label>` : ''}</div>
          <p class="tiny" style="margin-top:8px">${icon('lock', 'width="12" height="12"')} Fotos bleiben nur in dieser Ansicht im Speicher, werden ausschließlich für die Prüfung an Claude gesendet und nicht in STRIVON gespeichert.</p>
          <div data-slot="ai"></div>
          ${ai ? (imgs === false ? '<p class="note" style="margin-top:10px">Bildanalyse ist hier nicht verfügbar. Nutze die Technik-Punkte oben als Selbst-Check.</p>' : `<button class="btn primary block" data-act="check" style="margin-top:12px" ${!photos.length || busy || imgs !== true ? 'disabled' : ''}>${icon('spark')}${busy ? 'Wird geprüft …' : 'Technik grob prüfen'}</button>`) : `<div style="margin-top:10px">${aiMissingNote('Der Foto-Technik-Check')}</div><p class="small muted" style="margin-top:8px">Ohne KI: Vergleiche deine Fotos selbst mit den Technik-Punkten oben.</p>`}
        </div>${resultHTML()}`
      : `<div class="card" style="margin-top:12px"><input class="input" type="search" id="tq" placeholder="Übung suchen, z. B. Kniebeuge" value="${esc(q)}" autocomplete="off" aria-label="Übung suchen"><div id="tl">${pickList()}</div></div>`}`;
  };

  async function check() {
    if (busy || !v || !photos.length) return;
    busy = true; result = null; draw();
    const st = coachStyle();
    const bar = loadingBar(el.querySelector('[data-slot="ai"]'), { label: 'Fotos werden geprüft …', expect: 20000 });
    try {
      const ref = [...asList(v.setup), ...asList(v.cues)].slice(0, 10).map(c => `- ${c}`).join('\n');
      const prompt = `Du bist ein Technik-Coach in der Fitness-App STRIVON. Die Person zeigt ${photos.length} Foto(s) bei der Übung „${v.name}“.
Technik-Referenz aus dem App-Katalog:
${ref}
Aufgabe: Gib NUR grobe, allgemeine Hinweise zu dem, was auf den Fotos sichtbar ist (Körperhaltung, Position, Gelenkstellung im gezeigten Moment).
Regeln:
- Keine Diagnose, keine Aussagen über Verletzungen, Erkrankungen oder Ursachen von Schmerzen.
- Ein Foto zeigt nur einen Moment: keine Aussagen über Tempo oder die ganze Bewegung. Was nicht erkennbar ist, als "nicht erkennbar" markieren.
- Beschreibe die Person nicht (kein Aussehen, Alter, Geschlecht, Körperform), nur die Technik.
- Wenn eine andere Übung zu sehen ist oder gar keine, sag das.
${stylePrompt(st)}
Antworte NUR mit JSON: {"exercise_match":"ja"|"unsicher"|"nein","visible":string (1 Satz),"points":[{"area":string (z. B. "Rücken","Knie","Stangenweg"),"status":"passt"|"prüfen"|"nicht erkennbar","hint":string (max. 25 Wörter)}] (max. 5),"summary":string (max. 40 Wörter),"photo_tip":string|null}`;
      const res = await askClaudeJSON(prompt, { images: photos.map(p => p.blob), cache: false });
      const pts = (Array.isArray(res?.points) ? res.points : []).slice(0, 5).map(p => ({ area: String(p?.area || '').slice(0, 40), status: STATUS[p?.status] ? p.status : 'nicht erkennbar', hint: String(p?.hint || '').slice(0, 220) })).filter(p => p.area || p.hint);
      if (!pts.length && !res?.summary) throw { code: 'invalid_json' };
      await bar.done();
      result = { match: ['ja', 'unsicher', 'nein'].includes(res?.exercise_match) ? res.exercise_match : 'unsicher', visible: String(res?.visible || '').slice(0, 200), points: pts, summary: String(res?.summary || '').slice(0, 320), photo_tip: res?.photo_tip ? String(res.photo_tip).slice(0, 200) : null, style: st };
      busy = false; draw();
    } catch (e) { busy = false; bar.fail(aiErrorText(e)); const b = el.querySelector('[data-act="check"]'); if (b) { b.disabled = false; b.innerHTML = `${icon('spark')}Erneut prüfen`; } }
  }

  draw();
  if (aiAvailable()) aiImages().then(ok => { imgs = ok; if (v) draw(); });
  el.addEventListener('input', e => { if (e.target.id === 'tq') { q = e.target.value; el.querySelector('#tl').innerHTML = pickList(); } });
  el.addEventListener('change', async e => {
    if (!e.target.matches('[data-photo]')) return;
    const files = [...(e.target.files || [])].slice(0, MAX_PHOTOS - photos.length); e.target.value = '';
    for (const f of files) {
      try { const { blob } = await shrinkImage(f, 1024, 0.82); photos.push({ blob, url: URL.createObjectURL(blob) }); }
      catch { toast('Foto konnte nicht gelesen werden.', { type: 'err' }); }
    }
    result = null; draw();
  });
  const off = delegate(el, {
    pick: b => { v = app.byId.get(b.dataset.id) || null; result = null; history.replaceState(null, '', `#technik-${b.dataset.id}`); draw(); },
    change: () => { v = null; result = null; clearPhotos(); q = ''; history.replaceState(null, '', '#technik'); draw(); el.querySelector('#tq')?.focus(); },
    rm: b => { const [p] = photos.splice(Number(b.dataset.i), 1); if (p) URL.revokeObjectURL(p.url); result = null; draw(); },
    check: () => check()
  });
  return () => { off(); clearPhotos(); };
}
