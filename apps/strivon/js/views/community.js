// Community (Kap. 37, 38, 39, 40): Profile, Freunde, Feed, Teilen mit Vorschau, Pläne, Challenges, Live-Status,
// Meldungen. Geteilte Daten liegen im gemeinsamen Speicher dieser STRIVON-Instanz: je Person ein Dokument pro Bereich,
// das nur sie selbst schreiben kann (Regel {self}); die Eigentümerin/der Eigentümer kann moderieren.
// Ehrlich: Lesbar sind geteilte Inhalte für alle Mitglieder dieser Instanz; „Freunde“ filtert die Anzeige.
import { icon, esc, openSheet, toast, confirmDialog, promptDialog } from '../ui.js';
import { store } from '../store.js';
import { app, vname, prefs, setPrefs, plan, savePlan, doneSessions, activities, grantXP, consent, setConsent, mod, SPORTS, profile } from '../app.js';
import { localDate, addDays, uid, round } from '../core/util.js';
import { fmtNum, fmtDuration, fmtDist, fmtPace, fromKg } from '../core/units.js';
import { sessionSummary } from '../core/stats.js';
import { applyPrivacy, routePath } from '../core/gpx.js';
import { cap, standalone } from '../platform.js';
import { pageHead, delegate, regelnHTML } from './common.js';
import { REGELN_STAND, regelnAkzeptiert } from '../core/regeln.js';
import { go } from '../main.js';
import { loadingBar } from '../loader.js';
import { avatarHTML, hydrateAvatars, profilbildSheet } from './avatar.js';
import { chatVerfuegbar, chats as apiChats, chatNeu, setUngelesen, onUngelesen, ungelesen, profilbildLoeschen } from '../core/chatapi.js';
import { chatTitle, unreadTotal, zeitLabel } from '../core/chat.js';
import { freundeSuchen, freundeAnfragen, benutzernameSetzen } from '../server.js';
import { normSuche, trefferAktion, lokaleSuche, wartendeAnfragen, namenMerken } from '../core/freunde.js';

const MAX_POSTS = 40, MAX_COMMENTS = 120, MAX_REACTIONS = 300;
const REACTIONS = ['👏', '💪', '🔥'];
const net = () => (cap.db && cap.uid ? { db: cap.db, me: cap.uid } : null);
const errText = e => e?.code === 'inhalt_unzulaessig' ? e.message : /not_granted|permission|denied|forbidden|insufficient/i.test(String(e?.code || e?.message || e))
  ? 'Keine Schreibrechte für geteilte Bereiche. Bitte die Person, die STRIVON mit dir teilt, um Mitwirkenden-Rechte.' : `Nicht gespeichert (${e?.code || e?.message || 'Netzwerk'}). Bitte später erneut versuchen.`;

async function readDoc(path) { const s = await net().db.doc(path).get(); return s.exists ? s.data() : null; }
export async function readColl(c) {
  const s = await Promise.race([net().db.collection(c).get(), new Promise((_, r) => setTimeout(() => r(new Error('Zeitüberschreitung')), 10000))]);
  return Object.fromEntries(s.docs.map(d => [d.id, d.data()]));
}
/** Eigenes Dokument lesen-ändern-schreiben (nur eigene Pfade). */
async function mutateOwn(c, fn) {
  const n = net(); if (!n) throw new Error('offline');
  const cur = (await readDoc(`${c}/${n.me}`)) || {};
  const next = fn(JSON.parse(JSON.stringify(cur)));
  await n.db.doc(`${c}/${n.me}`).set({ ...next, uid: n.me, updated_at: new Date().toISOString() });
  return next;
}
const member = () => !!store.meta('social', {})?.handle && consent('community');
/** Namenssuche über den Server (findet auch Konten, die der Community noch nicht beigetreten sind). */
const serverSuche = () => standalone() && !!cap.server?.community && !!cap.uid;
/** Beigetreten und den aktuellen Community-Regeln zugestimmt – Voraussetzung zum Posten, Teilen und Chatten. */
export const joined = () => member() && regelnAkzeptiert(store.meta('social', {}));
/** Person blockieren: aus den Freunden nehmen und auf die eigene Sperrliste setzen (auch aus dem Chat heraus). */
export async function blockieren(id) {
  await mutateOwn('social', d => ({ ...d, friends: (d.friends || []).filter(x => x !== id), blocked: [...new Set([...(d.blocked || []), id])] }));
}

// ------------------------------------------------------------------ Teilen-Vorschauen
function audienceNote(n) { return `<p class="tiny">${icon('users', 'width="12" height="12"')} Sichtbar für alle Mitglieder dieser STRIVON-Instanz${n ? ` (${n} Profile)` : ''}. Im Feed erscheint es bei deinen Freunden. Du kannst es jederzeit löschen.</p>`; }

async function publishPost(post) {
  await mutateOwn('posts', d => ({ items: [{ ...post, id: uid('p'), at: new Date().toISOString() }, ...(d.items || [])].slice(0, MAX_POSTS) }));
}

export async function shareSessionSheet(id) {
  if (!net() || !joined()) { toast('Zum Teilen zuerst der Community beitreten und den Regeln zustimmen.', { action: { label: 'Community', run: () => go('community') } }); return; }
  const s = store.get('sessions', id); if (!s) return;
  const sum = sessionSummary(s, app.byId); const u = prefs().units;
  const opt = { volume: true, prs: true, exercises: true, notes: false };
  const sh = openSheet(`<div class="stack"><div id="sp-prev" class="card raised"></div>
    <label class="switch"><span>Übungen zeigen</span><input type="checkbox" data-o="exercises" checked></label>
    <label class="switch"><span>Volumen zeigen</span><input type="checkbox" data-o="volume" checked></label>
    <label class="switch"><span>Bestleistungen zeigen</span><input type="checkbox" data-o="prs" checked></label>
    <label class="switch"><span>Notiz zeigen</span><input type="checkbox" data-o="notes"></label>
    <label class="field"><span>Text (optional)</span><input class="input" id="sp-t" maxlength="280"></label>
    ${audienceNote()}<button class="btn primary" data-ok>${icon('share')}Teilen</button></div>`, { title: 'Training teilen – Vorschau' });
  const build = () => ({ type: 'workout', title: s.title, text: sh.el.querySelector('#sp-t').value.trim().slice(0, 280), duration_sec: sum.duration_sec, work_sets: sum.work_sets,
    volume_kg: opt.volume ? sum.volume_kg : null, exercises: opt.exercises ? s.exercises.map(e => vname(e.variant_id)).slice(0, 10) : null,
    prs: opt.prs && s.prs?.length ? s.prs.slice(0, 5).map(p => `${vname(p.variant_id)}: ${p.kind === 'reps' ? p.value + ' Wdh.' : p.kind === 'volume' ? 'Volumen-PR' : fmtNum(fromKg(p.value, u)) + ' ' + u + (p.kind === 'e1rm' ? ' (e1RM)' : '')}`) : null,
    notes: opt.notes ? (s.notes || '').slice(0, 280) : null, date: s.date });
  const prev = () => { sh.el.querySelector('#sp-prev').innerHTML = postBody(build()); };
  sh.el.addEventListener('change', e => { const k = e.target.dataset.o; if (k) { opt[k] = e.target.checked; prev(); } });
  sh.el.querySelector('#sp-t').oninput = prev; prev();
  sh.el.querySelector('[data-ok]').onclick = async () => { try { await publishPost(build()); sh.close(); toast('Geteilt.', { type: 'ok' }); } catch (e) { toast(errText(e), { type: 'err', ms: 7000 }); } };
}

export async function shareActivitySheet(id) {
  if (!net() || !joined()) { toast('Zum Teilen zuerst der Community beitreten und den Regeln zustimmen.', { action: { label: 'Community', run: () => go('community') } }); return; }
  const a = store.get('activities', id); if (!a) return;
  const pts = (a.points || []).map(p => ({ lat: p[0], lon: p[1] }));
  let radius = a.privacy?.radius ?? 200; const opt = { route: pts.length > 1, pace: true };
  const sh = openSheet(`<div class="stack"><div id="sa-prev" class="card raised"></div>
    ${pts.length > 1 ? `<label class="switch"><span>Karte zeigen</span><input type="checkbox" data-o="route" checked></label>
      <label class="field"><span>Privatzone um Start/Ziel: <b id="sa-rv">${radius} m</b></span><input type="range" id="sa-r" min="100" max="1000" step="50" value="${Math.max(100, radius)}"></label>` : ''}
    <label class="switch"><span>Pace/Tempo zeigen</span><input type="checkbox" data-o="pace" checked></label>
    <label class="field"><span>Text (optional)</span><input class="input" id="sa-t" maxlength="280"></label>
    ${audienceNote()}<button class="btn primary" data-ok>${icon('share')}Teilen</button></div>`, { title: 'Aktivität teilen – Vorschau' });
  radius = Math.max(100, radius);
  const build = () => {
    let route = null;
    if (opt.route && pts.length > 1) { const shown = applyPrivacy(pts, { radius }); if (shown.length > 1) { const step = Math.max(1, Math.ceil(shown.length / 250)); route = routePath(shown.filter((_, i) => i % step === 0), 300, 180, 10); } }
    return { type: 'activity', sport: a.sport, title: a.title, text: sh.el.querySelector('#sa-t').value.trim().slice(0, 280), distance_m: a.distance_m, duration_sec: a.duration_sec, pace: opt.pace && a.distance_m && a.duration_sec ? a.duration_sec / (a.distance_m / 1000) : null, route, date: a.date };
  };
  const prev = () => { sh.el.querySelector('#sa-prev').innerHTML = postBody(build()); };
  sh.el.addEventListener('change', e => { const k = e.target.dataset.o; if (k) { opt[k] = e.target.checked; prev(); } });
  sh.el.querySelector('#sa-r')?.addEventListener('input', e => { radius = Number(e.target.value); sh.el.querySelector('#sa-rv').textContent = `${radius} m`; prev(); });
  sh.el.querySelector('#sa-t').oninput = prev; prev();
  sh.el.querySelector('[data-ok]').onclick = async () => { try { await publishPost(build()); sh.close(); toast('Geteilt.', { type: 'ok' }); } catch (e) { toast(errText(e), { type: 'err', ms: 7000 }); } };
}

export async function sharePlanSheet() {
  if (!net() || !joined()) { toast('Zum Teilen zuerst der Community beitreten und den Regeln zustimmen.', { action: { label: 'Community', run: () => go('community') } }); return; }
  const p = plan(); if (!p) return;
  const sh = openSheet(`<div class="stack"><p>Geteilt wird eine Kopie deines Wochenplans (Übungen, Sätze, Begründungen) – ohne Verlauf, Gewichte oder Gesundheitsdaten.</p>
    <label class="field"><span>Titel</span><input class="input" id="pl-t" value="${esc(p.rationale?.summary?.split('.')[0] || 'Mein Plan')}" maxlength="80"></label>
    ${audienceNote()}<button class="btn primary" data-ok>${icon('share')}Plan teilen</button></div>`, { title: 'Plan teilen' });
  sh.el.querySelector('[data-ok]').onclick = async () => {
    const clean = { engine_version: p.engine_version, days: p.days.map(d => ({ weekday: d.weekday, type: d.type, title: d.title, budget_min: d.budget_min, warmup_min: d.warmup_min, est_min: d.est_min, endurance: d.endurance || null, exercises: d.exercises.map(pe => ({ variant_id: pe.variant_id, priority: pe.priority, reason: pe.reason, sets: pe.sets })), notes: [] })), rationale: { summary: p.rationale?.summary || '' } };
    try { await mutateOwn('sharedplans', d => ({ items: [{ id: uid('sp'), title: sh.el.querySelector('#pl-t').value.trim() || 'Plan', plan: clean, at: new Date().toISOString() }, ...(d.items || [])].slice(0, 10) })); sh.close(); toast('Plan geteilt.', { type: 'ok' }); }
    catch (e) { toast(errText(e), { type: 'err', ms: 7000 }); }
  };
}

// ------------------------------------------------------------------ Live-Status
let lastLive = 0;
export async function updateLive(s) {
  if (!net() || !joined() || !prefs().liveShare || !consent('live')) return;
  if (Date.now() - lastLive < 50000) return; lastLive = Date.now();
  const done = s.exercises.reduce((a, e) => a + e.sets.filter(x => x.done).length, 0);
  try { await net().db.doc(`live/${net().me}`).set({ uid: net().me, active: true, title: s.title, started_at: s.started_at, sets_done: done, updated_at: new Date().toISOString() }); } catch { /* still */ }
}
export async function stopLive() {
  if (!net() || !joined()) return;
  try { const cur = await readDoc(`live/${net().me}`); if (cur?.active) await net().db.doc(`live/${net().me}`).set({ uid: net().me, active: false, updated_at: new Date().toISOString() }); } catch { /* still */ }
  lastLive = 0;
}

// ------------------------------------------------------------------ Darstellung
function postBody(p) {
  if (p.type === 'workout') return `<p class="kicker">${icon('dumbbell', 'width="12" height="12"')} KRAFTTRAINING</p><h3>${esc(p.title)}</h3>${p.text ? `<p>${esc(p.text)}</p>` : ''}
    <p class="small muted">${fmtDuration(p.duration_sec)} · ${p.work_sets} Arbeitssätze${p.volume_kg != null ? ` · ${fmtNum(p.volume_kg, 0)} kg Volumen` : ''}</p>
    ${p.exercises?.length ? `<p class="small">${p.exercises.map(esc).join(' · ')}</p>` : ''}${p.prs?.length ? `<p class="small" style="color:var(--accent)">🏆 ${p.prs.map(esc).join(' · ')}</p>` : ''}${p.notes ? `<p class="small muted">📝 ${esc(p.notes)}</p>` : ''}`;
  if (p.type === 'activity') return `<p class="kicker">${icon(SPORTS[p.sport]?.icon || 'route', 'width="12" height="12"')} ${esc((SPORTS[p.sport]?.name || 'Aktivität').toUpperCase())}</p><h3>${esc(p.title)}</h3>${p.text ? `<p>${esc(p.text)}</p>` : ''}
    ${p.route && /^[ML0-9. ]+$/.test(p.route) ? `<svg viewBox="0 0 300 180" style="width:100%;max-width:420px;display:block;margin:6px 0" role="img" aria-label="Strecke (Start und Ziel ausgeblendet)"><rect width="300" height="180" rx="12" fill="var(--raised)"/><path d="${p.route}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/></svg>` : ''}
    <p class="small muted">${p.distance_m ? fmtDist(p.distance_m) : ''}${p.duration_sec ? ` · ${fmtDuration(p.duration_sec)}` : ''}${p.pace ? ` · ${fmtPace(p.pace)}` : ''}</p>`;
  if (p.type === 'challenge') return `<p class="kicker">CHALLENGE</p><p>${esc(p.text)}</p>`;
  return `<p>${esc(p.text || '')}</p>`;
}
const ago = iso => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'gerade' : m < 60 ? `vor ${m} min` : m < 1440 ? `vor ${Math.round(m / 60)} h` : new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }); };

// ------------------------------------------------------------------ Challenges
const CH_METRICS = { workouts: 'Einheiten', minutes: 'Trainingsminuten', km: 'Kilometer' };
function myProgress(ch) {
  const inRange = d => d >= ch.start && d <= ch.end;
  if (ch.metric === 'workouts') return doneSessions().filter(s => inRange(s.date)).length + activities().filter(a => inRange(a.date)).length;
  if (ch.metric === 'minutes') return Math.round(doneSessions().filter(s => inRange(s.date)).reduce((t, s) => t + sessionSummary(s, app.byId).duration_sec / 60, 0) + activities().filter(a => inRange(a.date)).reduce((t, a) => t + (a.duration_sec || 0) / 60, 0));
  return round(activities().filter(a => inRange(a.date)).reduce((t, a) => t + (a.distance_m || 0), 0) / 1000, 1);
}

// ------------------------------------------------------------------ Ansicht
export function community(el, param) {
  let tab = param === 'chats' ? 'chats' : 'feed', data = null, loading = false, error = null, isMod = false, bar = null, chatList = null, chatErr = null;
  let suchQ = '', suchT = 0, suchNr = 0, anfragenInfo; // Freunde-Suche; offene Anfragen vor dem Beitritt (einmal geladen)
  const s = () => store.meta('social', {});

  async function load() {
    if (!net()) return;
    // Echte Schritte: 10 Bereiche werden gelesen, jeder fertige Bereich schiebt den Balken weiter
    const COLLS = ['profiles', 'social', 'posts', 'reactions', 'comments', 'live', 'sharedplans', 'challenges', 'chparts'];
    const total = COLLS.length + 1; let got = 0;
    bar?.remove();
    const b = bar = loadingBar(null, { label: data ? 'Community wird aktualisiert …' : 'Community wird geladen …', creep: false, className: 'ldb-inline' });
    const step = () => { got++; b.set(0.9 * got / total).creep(Math.min(0.9, 0.9 * (got + 1) / total), 1500); };
    b.creep(0.9 / total, 1500);
    loading = true; error = null; draw();
    try {
      const [profiles, social, posts, reactions, comments, live, sharedplans, challenges, chparts] = await Promise.all(COLLS.map(c => readColl(c).catch(() => ({})).finally(step)));
      data = { profiles, social, posts, reactions, comments, live, sharedplans, challenges, chparts };
      try { const r = await readColl('reports'); isMod = Object.keys(r).some(k => k !== net().me) ; data.reports = r; } catch { isMod = false; }
      step();
      if (bar === b) await b.done();
    } catch (e) { error = String(e?.message || e); if (bar === b) b.fail(`Community konnte nicht geladen werden: ${error}`); }
    if (bar !== b) return; // inzwischen neu geladen
    if (!error) bar = null;
    loading = false; draw();
    syncChallengeProgress();
    loadChats();
  }
  async function loadChats() {
    if (!chatVerfuegbar()) return;
    try { chatList = (await apiChats()).chats || []; chatErr = null; setUngelesen(unreadTotal(chatList)); }
    catch (e) { chatErr = e?.message || 'Chats konnten nicht geladen werden.'; }
    draw();
  }

  const me = () => net()?.me;
  const myS = () => data?.social?.[me()] || { friends: [], blocked: [] };
  const isFriend = id => (myS().friends || []).includes(id) && (data.social[id]?.friends || []).includes(me());
  const blocked = id => (myS().blocked || []).includes(id);
  const nameOf = id => data?.profiles?.[id]?.display_name || 'Unbekannt';
  const av = (id, cls) => avatarHTML(id, nameOf(id), data?.profiles?.[id]?.avatar_v, cls);

  async function syncChallengeProgress() {
    if (!data || !joined()) return;
    const mine = data.chparts[me()]?.joined || {};
    let changed = false; const next = { ...mine };
    for (const [key, v] of Object.entries(mine)) {
      const [owner, cid] = key.split('/'); const ch = (data.challenges[owner]?.items || []).find(c => c.id === cid); if (!ch) continue;
      const pr = myProgress(ch); if (pr !== v.progress) { next[key] = { ...v, progress: pr, updated: new Date().toISOString() }; changed = true; }
    }
    if (changed) { try { await net().db.doc(`chparts/${me()}`).set({ uid: me(), joined: next, updated_at: new Date().toISOString() }); data.chparts[me()] = { joined: next }; draw(); } catch { /* still */ } }
  }

  function joinView() {
    const u = cap.user;
    const vor = standalone() ? String(cap.server?.user?.name || '').trim().split(/\s+/)[0] || '' : '';
    const bn = standalone() ? String(cap.server?.user?.benutzername || '') : '';
    const kurz = bn && !/^mitglied\d*$/.test(bn) ? bn : normSuche(vor).replace(/[^a-z0-9_]/g, '').slice(0, 20);
    const a = anfragenInfo;
    el.innerHTML = `${pageHead('Freunde', 'Mit Freunden trainieren – freiwillig')}
      ${a?.anzahl ? `<div class="card tight cf-wait" style="margin-bottom:12px"><p class="small"><b>${esc(a.namen.join(', '))}${a.anzahl > a.namen.length ? ` und ${a.anzahl - a.namen.length} weitere` : ''}</b> ${a.anzahl === 1 ? 'möchte' : 'möchten'} mit dir befreundet sein. Tritt der Community bei, um die Anfrage anzunehmen.</p></div>` : ''}
      <div class="card stack"><h2>Community beitreten</h2>
        <p class="small">Profil mit selbst gewähltem Namen. Geteilt wird nur, was du einzeln freigibst – Training, Essen und Gesundheit bleiben privat.</p>
        <p class="note">Wichtig: Profil und Geteiltes sind für alle mit Zugang zu dieser STRIVON-Instanz lesbar; „Freunde“ filtert nur deinen Feed. Teile nichts, was nur engste Kontakte sehen sollen.</p>
        <label class="field"><span>Anzeigename</span><input class="input" id="cj-n" maxlength="40" placeholder="z. B. Alex" value="${esc(vor)}"></label>
        <label class="field"><span>Benutzername (zum Finden)</span><input class="input" id="cj-h" maxlength="20" placeholder="z. B. alex_lauft" autocapitalize="off" autocomplete="off" spellcheck="false" value="${kurz.length >= 3 ? esc(kurz) : ''}"></label>
        <details class="card raised" open><summary><b>Community-Regeln</b></summary>${regelnHTML()}</details>
        <label class="switch"><span>Ich halte mich an die Community-Regeln</span><input type="checkbox" id="cj-r"></label>
        <label class="switch"><span>Ich habe die Hinweise gelesen und möchte beitreten</span><input type="checkbox" id="cj-c"></label>
        <button class="btn primary" data-act="join">Beitreten</button>
        ${!net() ? (standalone() ? '<p class="note warn">Community braucht Konten und einen gemeinsamen Speicher – auf der Webseite noch nicht verfügbar.</p>' : '<p class="note warn">Community braucht die Anmeldung über Claude (gemeinsamer Speicher). Im lokalen Modus nicht verfügbar.</p>') : ''}</div>`;
    if (u?.me) u.me().then(m => { const i = el.querySelector('#cj-n'); if (i && !i.value && m?.name) i.placeholder = `z. B. ${String(m.name).split(' ')[0]}`; }).catch(() => { });
    if (anfragenInfo === undefined && serverSuche()) {
      anfragenInfo = null;
      freundeAnfragen().then(r => { anfragenInfo = r; if (r?.anzahl && !member()) draw(); }).catch(() => { });
    }
  }

  // Schon beigetreten, aber den (neuen) Community-Regeln noch nicht zugestimmt: vor allem anderen einmal fragen
  function regelnView() {
    el.innerHTML = `${pageHead('Freunde', 'Bitte einmal bestätigen')}
      <div class="card stack"><h2>Community-Regeln</h2>${regelnHTML()}
        <label class="switch"><span>Ich halte mich an die Community-Regeln</span><input type="checkbox" id="cr-ok"></label>
        <button class="btn primary" data-act="regeln">Weiter</button></div>`;
  }

  function draw() {
    if (!mod('community')) { el.innerHTML = `${pageHead('Freunde')}<div class="empty">${icon('users')}<p>Das Community-Modul ist ausgeschaltet.</p><a class="btn" href="#einstellungen-bereiche">In Einstellungen aktivieren</a></div>`; return; }
    if (!member()) { joinView(); return; }
    if (!joined()) { regelnView(); return; }
    if (!net()) { el.innerHTML = `${pageHead('Freunde')}<div class="empty">${icon('cloud')}<p>${standalone() ? 'Community braucht Konten und einen gemeinsamen Speicher – das gibt es auf der Webseite noch nicht.' : 'Keine Verbindung zum gemeinsamen Speicher. Community ist nur angemeldet in Claude verfügbar.'}</p></div>`; return; }
    if (tab === 'chats' && !chatVerfuegbar()) tab = 'feed';
    const n = ungelesen();
    const tabs = [['feed', 'Feed'], ...(chatVerfuegbar() ? [['chats', `Chats${n ? ` <span class="seg-badge" aria-label="${n} ungelesen">${n > 99 ? '99+' : n}</span>` : ''}`]] : []), ['friends', 'Freunde'], ['challenges', 'Challenges'], ['plans', 'Pläne'], ...(isMod ? [['mod', 'Moderation']] : [])];
    el.innerHTML = `${pageHead('Freunde', `Du: ${esc(s().display_name)} · @${esc(s().handle)}`, `<button class="btn icon ghost" data-act="reload" aria-label="Aktualisieren">${icon('refresh')}</button><button class="btn icon ghost" data-act="me" aria-label="Profil">${icon('settings')}</button>`)}
      <div class="seg scroll" role="tablist" style="margin-bottom:14px">${tabs.map(([k, l]) => `<button role="tab" data-act="tab" data-k="${k}" aria-pressed="${tab === k}" aria-selected="${tab === k}">${l}</button>`).join('')}</div>
      ${bar ? '<div data-ldb-slot></div>' : ''}${loading && !data ? '' : error ? '<button class="btn" data-act="reload">Erneut versuchen</button>' : data ? ({ feed: feedHTML, chats: chatsHTML, friends: friendsHTML, challenges: challengesHTML, plans: plansHTML, mod: modHTML }[tab])() : ''}`;
    if (bar) bar.mount(el.querySelector('[data-ldb-slot]'));
    hydrateAvatars(el);
    const qi = tab === 'friends' && suchQ ? el.querySelector('#cf-q') : null;
    if (qi) { qi.value = suchQ; suchen(true); }
  }

  function liveStrip() {
    const now = Date.now();
    const act = Object.values(data.live).filter(l => l.active && l.uid !== me() && isFriend(l.uid) && !blocked(l.uid) && now - Date.parse(l.updated_at) < 3 * 3600000);
    return act.length ? `<div class="card tight" style="margin-bottom:12px"><p class="kicker">TRAINIERT GERADE</p>${act.map(l => `<p class="small">${esc(nameOf(l.uid))}: ${esc(l.title)} · ${l.sets_done} Sätze · ${ago(l.updated_at)}</p>`).join('')}</div>` : '';
  }

  function feedHTML() {
    const show = id => (id === me() || isFriend(id)) && !blocked(id);
    const items = [];
    for (const [author, d] of Object.entries(data.posts)) if (show(author)) for (const p of d.items || []) items.push({ ...p, author });
    items.sort((a, b) => b.at.localeCompare(a.at));
    const key = p => `${p.author}/${p.id}`;
    const reacts = {}; const comms = {};
    for (const [u, d] of Object.entries(data.reactions)) { if (blocked(u)) continue; for (const [k, r] of Object.entries(d.map || {})) (reacts[k] ||= []).push({ u, r }); }
    for (const [u, d] of Object.entries(data.comments)) { if (blocked(u) || !(u === me() || isFriend(u))) continue; for (const c of d.items || []) (comms[c.post] ||= []).push({ ...c, u }); }
    const friendsN = Object.keys(data.social).filter(isFriend).length;
    return `${liveStrip()}${!friendsN ? `<div class="card tight" style="margin-bottom:12px"><p class="small">Noch keine Freunde. Unter „Freunde“ findest du sie per Name.</p></div>` : ''}
      <div class="row" style="margin-bottom:12px"><button class="btn small" data-act="post">${icon('edit')}Beitrag</button><span class="tiny">Trainings und Aktivitäten teilst du direkt aus der jeweiligen Ansicht.</span></div>
      ${items.length ? items.slice(0, 60).map(p => {
        const k = key(p); const rs = reacts[k] || []; const mine = rs.find(x => x.u === me())?.r; const cs = (comms[k] || []).sort((a, b) => a.at.localeCompare(b.at));
        return `<article class="card feed-item" data-post="${esc(k)}" data-uid="${esc(p.author)}"><div class="row nowrap">${av(p.author)}<div class="grow"><b>${esc(nameOf(p.author))}</b><br><span class="tiny">${ago(p.at)}</span></div>${p.author === me() ? `<button class="btn icon small ghost" data-act="delpost" aria-label="Beitrag löschen">${icon('trash')}</button>` : `<button class="btn icon small ghost" data-act="report" aria-label="Beitrag melden" title="Melden">${icon('flag')}</button><button class="btn icon small ghost" data-act="block" aria-label="${esc(nameOf(p.author))} blockieren" title="Blockieren">${icon('shield')}</button>`}</div>
          <div>${postBody(p)}</div>
          <div class="row">${REACTIONS.map(r => { const n = rs.filter(x => x.r === r).length; return `<button class="chip" data-act="react" data-r="${r}" aria-pressed="${mine === r}" aria-label="Reaktion ${r}${n ? `, ${n}` : ''}">${r}${n ? ` ${n}` : ''}</button>`; }).join('')}</div>
          ${cs.length ? `<div class="stack" style="gap:4px">${cs.map(c => `<p class="small" data-uid="${esc(c.u)}"><b>${esc(nameOf(c.u))}:</b> ${esc(c.text)}${c.u === me() ? ` <button class="linkbtn tiny" data-act="delcomment" data-cid="${esc(c.id)}">löschen</button>` : ` <button class="linkbtn tiny" data-act="reportc" data-cid="${esc(c.id)}">melden</button> <button class="linkbtn tiny" data-act="block">blockieren</button>`}</p>`).join('')}</div>` : ''}
          <form class="row nowrap" data-comment><input class="input" maxlength="300" placeholder="Kommentieren" aria-label="Kommentar"><button class="btn small">Senden</button></form></article>`;
      }).join('') : `<div class="empty">${icon('users')}<p>Noch keine Beiträge.</p></div>`}`;
  }

  function chatsHTML() {
    const list = (chatList || []).filter(c => c.art === 'gruppe' || !(c.mitglieder || []).some(u => u !== me() && blocked(u)));
    const row = c => {
      const o = (c.mitglieder || []).filter(u => u !== me());
      const z = c.zuletzt;
      return `<a class="li chat-row${c.ungelesen ? ' unread' : ''}" href="#chat/${esc(c.id)}">${c.art === 'gruppe' ? `<span class="avatar grp" aria-hidden="true">${icon('users')}</span>` : av(o[0])}
        <span class="grow"><span class="ttl">${esc(chatTitle(c, me(), nameOf))}</span><br><span class="sub">${z ? `${z.von === me() ? 'Du: ' : c.art === 'gruppe' && z.von ? `${esc(nameOf(z.von))}: ` : ''}${z.art === 'foto' ? icon('camera', 'width="12" height="12"') : ''}${esc(z.vorschau || '')}` : 'Noch keine Nachrichten'}</span></span>
        <span class="chat-meta"><span class="tiny">${z ? esc(zeitLabel(z.zeit)) : ''}</span>${c.ungelesen ? `<span class="chat-unread" aria-label="${c.ungelesen} ungelesen">${c.ungelesen > 99 ? '99+' : c.ungelesen}</span>` : ''}</span></a>`;
    };
    return `<div class="row" style="margin-bottom:12px"><button class="btn small primary" data-act="newchat">${icon('plus')}Neuer Chat</button><span class="tiny">Chats sehen nur ihre Mitglieder. Einmal-Fotos werden nach dem Ansehen gelöscht.</span></div>
      ${chatErr ? `<p class="note warn">${esc(chatErr)}</p><button class="btn small" data-act="reload" style="margin-top:8px">Erneut versuchen</button>`
        : !chatList ? '<p class="small muted">Chats werden geladen …</p>'
        : list.length ? `<div class="card list chat-list">${list.map(row).join('')}</div>`
        : `<div class="empty">${icon('chat')}<p>Noch keine Chats. Starte einen mit einem Freund oder einer Gruppe.</p></div>`}`;
  }

  function friendsHTML() {
    const ids = Object.keys(data.profiles).filter(id => id !== me());
    const incoming = ids.filter(id => (data.social[id]?.friends || []).includes(me()) && !(myS().friends || []).includes(id) && !blocked(id));
    const outgoing = ids.filter(id => (myS().friends || []).includes(id) && !(data.social[id]?.friends || []).includes(me()));
    const friends = ids.filter(isFriend);
    const wartend = serverSuche() ? wartendeAnfragen((myS().friends || []).filter(id => !blocked(id)), data.profiles, store.meta('freunde_namen', {}) || {}) : [];
    const row = (id, btns) => `<div class="li static" data-uid="${esc(id)}">${av(id)}<span class="grow"><span class="ttl">${esc(nameOf(id))}</span><br><span class="sub">@${esc(data.profiles[id]?.handle || '')}</span></span>${btns}</div>`;
    return `<div class="card cf-find"><h3>Freunde finden</h3><input class="input" id="cf-q" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" placeholder="Name oder @benutzername, z. B. Jonas" aria-label="Freunde per Name suchen" style="margin-top:6px"><div class="list" id="cf-res" aria-live="polite"></div></div>
      ${incoming.length ? `<div class="card" style="margin-top:12px"><h3>Anfragen</h3><div class="list">${incoming.map(id => row(id, `<button class="btn small primary" data-act="accept">Annehmen</button><button class="btn small ghost" data-act="block">Blockieren</button>`)).join('')}</div></div>` : ''}
      <div class="card" style="margin-top:12px"><h3>Freunde (${friends.length})</h3>${friends.length ? `<div class="list">${friends.map(id => row(id, `<button class="btn small ghost" data-act="unfriend">Entfernen</button>`)).join('')}</div>` : '<p class="small muted">Noch keine.</p>'}</div>
      ${outgoing.length || wartend.length ? `<div class="card" style="margin-top:12px"><h3>Gesendet</h3><div class="list">${outgoing.map(id => row(id, `<button class="btn small ghost" data-act="unfriend">Zurückziehen</button>`)).join('')}${wartend.map(w => `<div class="li static" data-uid="${esc(w.id)}">${avatarHTML(w.id, w.name)}<span class="grow"><span class="ttl">${esc(w.name)}</span><br><span class="sub">Sieht die Anfrage, sobald ${esc(w.name)} der Community beitritt</span></span><button class="btn small ghost" data-act="unfriend">Zurückziehen</button></div>`).join('')}</div></div>` : ''}
      ${(myS().blocked || []).length ? `<div class="card" style="margin-top:12px"><h3>Blockiert</h3><div class="list">${myS().blocked.map(id => row(id, `<button class="btn small ghost" data-act="unblock">Aufheben</button>`)).join('')}</div></div>` : ''}`;
  }

  function challengesHTML() {
    const all = [];
    for (const [owner, d] of Object.entries(data.challenges)) if ((owner === me() || isFriend(owner)) && !blocked(owner)) for (const c of d.items || []) all.push({ ...c, owner });
    const t = localDate();
    const mine = data.chparts[me()]?.joined || {};
    return `<button class="btn" data-act="newch" style="margin-bottom:12px">${icon('plus')}Challenge erstellen</button>
      ${all.filter(c => c.end >= addDays(t, -7)).sort((a, b) => a.end.localeCompare(b.end)).map(c => {
        const key = `${c.owner}/${c.id}`; const joinedC = !!mine[key];
        const board = Object.entries(data.chparts).filter(([u, d]) => d.joined?.[key] && (u === me() || isFriend(u)) && !blocked(u)).map(([u, d]) => ({ u, v: d.joined[key].progress || 0 })).sort((a, b) => b.v - a.v);
        return `<div class="card" data-ch="${esc(key)}" style="margin-bottom:10px"><div class="row between"><div><h3>${esc(c.title)}</h3><p class="small muted">${esc(CH_METRICS[c.metric])}: Ziel ${fmtNum(c.target)} · ${esc(c.start)} – ${esc(c.end)} · von ${esc(nameOf(c.owner))}</p></div>${joinedC ? '<span class="pill acc">dabei</span>' : `<button class="btn small primary" data-act="joinch">Mitmachen</button>`}</div>
          ${board.length ? `<div class="list" style="margin-top:6px">${board.map((b, i) => `<div class="li static"><span class="tnum" style="width:22px">${i + 1}.</span><span class="grow">${esc(nameOf(b.u))}</span><span class="hbar" style="width:100px"><i style="width:${Math.min(100, b.v / c.target * 100)}%"></i></span><b class="tnum">${fmtNum(b.v)}</b></div>`).join('')}</div>` : ''}
          ${joinedC ? '<button class="linkbtn tiny" data-act="leavech">Verlassen</button>' : ''}</div>`;
      }).join('') || '<p class="muted small">Keine aktiven Challenges von dir oder deinen Freunden.</p>'}
      <p class="tiny">Fortschritt wird aus deinen eigenen Einträgen berechnet und nur als Zahl geteilt.</p>`;
  }

  function plansHTML() {
    const items = [];
    for (const [owner, d] of Object.entries(data.sharedplans)) if ((owner === me() || isFriend(owner)) && !blocked(owner)) for (const p of d.items || []) items.push({ ...p, owner });
    return `<button class="btn" data-act="shareplan" style="margin-bottom:12px">${icon('share')}Meinen Plan teilen</button>
      ${items.map(p => `<div class="card" data-sp="${esc(p.owner)}/${esc(p.id)}" style="margin-bottom:10px"><div class="row between"><div><h3>${esc(p.title)}</h3><p class="small muted">von ${esc(nameOf(p.owner))} · ${p.plan.days.length} Tage · ${ago(p.at)}</p></div>${p.owner === me() ? `<button class="btn icon small ghost" data-act="delplan" aria-label="Löschen">${icon('trash')}</button>` : `<button class="btn small" data-act="copyplan">${icon('copy')}Übernehmen</button>`}</div>
        <p class="small" style="margin-top:6px">${p.plan.days.map(d => esc(d.title)).join(' · ')}</p></div>`).join('') || '<p class="muted small">Noch keine geteilten Pläne von Freunden.</p>'}`;
  }

  function modHTML() {
    const reps = [];
    for (const [u, d] of Object.entries(data.reports || {})) for (const r of d.items || []) reps.push({ ...r, by: u });
    return `<p class="small muted" style="margin-bottom:10px">Du kannst Meldungen sehen, weil du diese STRIVON-Instanz verwaltest. Bitte jede Meldung innerhalb von 24 Stunden prüfen (Chat-Meldungen: <code>strivon chat meldungen</code>).</p>${reps.map(r => { const [a, pid] = r.target.split('/'); const post = (data.posts[a]?.items || []).find(x => x.id === pid); return `<div class="card" data-target="${esc(r.target)}" style="margin-bottom:10px"><p class="small">Gemeldet von ${esc(nameOf(r.by))}: ${esc(r.reason)} · ${ago(r.at)}</p>${post ? `<div class="card raised" style="margin-top:6px">${postBody(post)}<p class="tiny">von ${esc(nameOf(a))}</p></div><button class="btn small danger" data-act="modremove" style="margin-top:6px">Beitrag entfernen</button>` : '<p class="tiny">Beitrag bereits entfernt.</p>'}<p class="tiny" style="margin-top:6px">Bei schwerem Verstoß Konto sperren (Server): <code>strivon konto sperren ${esc(a)}</code></p></div>`; }).join('') || '<p class="muted small">Keine Meldungen.</p>'}`;
  }

  // Aktionen
  const withNet = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(errText(e), { type: 'err', ms: 7000 }); } };
  const postKey = b => b.closest('[data-post]').dataset.post;
  const uidOf = b => b.closest('[data-uid]').dataset.uid;
  const off = delegate(el, {
    tab: b => { tab = b.dataset.k; draw(); if (tab === 'chats') loadChats(); },
    reload: () => load(),
    newchat: () => {
      const friends = Object.keys(data.profiles).filter(id => id !== me() && isFriend(id) && !blocked(id)).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'de'));
      if (!friends.length) { toast('Füge zuerst Freunde hinzu – Chats gibt es nur zwischen Freunden.', { action: { label: 'Freunde', run: () => { tab = 'friends'; draw(); } } }); return; }
      const sh = openSheet(`<form class="stack"><p class="small muted">Eine Person = Einzelchat, mehrere = Gruppe.</p>
        <div class="list">${friends.map(id => `<label class="li">${av(id)}<span class="grow ttl">${esc(nameOf(id))}</span><input type="checkbox" name="m" value="${esc(id)}"></label>`).join('')}</div>
        <label class="field" data-gname hidden><span>Name der Gruppe</span><input class="input" name="n" maxlength="40" placeholder="z. B. Montagslauf"></label>
        <button class="btn primary" disabled>Chat starten</button></form>`, { title: 'Neuer Chat' });
      hydrateAvatars(sh.el);
      const f = sh.el.querySelector('form'), picked = () => [...f.querySelectorAll('[name=m]:checked')].map(x => x.value);
      f.onchange = () => { const n = picked().length; f.querySelector('[data-gname]').hidden = n < 2; f.querySelector('.btn.primary').disabled = !n; };
      f.onsubmit = async e => {
        e.preventDefault(); const m = picked(); if (!m.length) return;
        const name = m.length > 1 ? (f.querySelector('[name=n]').value.trim() || m.map(nameOf).join(', ')).slice(0, 40) : '';
        f.querySelector('.btn.primary').disabled = true;
        try { const r = await chatNeu(m, name); sh.close(); go(`chat/${r.chat.id}`); }
        catch (err) { f.querySelector('.btn.primary').disabled = false; toast(err?.message || 'Chat konnte nicht erstellt werden.', { type: 'err' }); }
      };
    },
    join: withNet(async () => {
      const n = el.querySelector('#cj-n').value.trim(), h = el.querySelector('#cj-h').value.trim().toLowerCase();
      if (!el.querySelector('#cj-r').checked) { toast('Bitte bestätige die Community-Regeln.', { type: 'err' }); return; }
      if (!el.querySelector('#cj-c').checked) { toast('Bitte Hinweise bestätigen.', { type: 'err' }); return; }
      if (!n || n.length < 2) { toast('Anzeigename fehlt.', { type: 'err' }); return; }
      if (!/^[a-z0-9][a-z0-9._]{1,18}[a-z0-9_]$/.test(h) || h.includes('..')) { toast('Benutzername: 3–20 Zeichen aus a–z, 0–9, Punkt und Unterstrich', { type: 'err' }); return; }
      if (!net()) return;
      const profs = await readColl('profiles');
      if (Object.entries(profs).some(([id, p]) => id !== net().me && p.handle === h)) { toast('Benutzername schon vergeben.', { type: 'err' }); return; }
      // Konto und Community haben denselben @Namen: abweichend gewählt → im Konto ändern (prüft, ob er frei ist)
      if (serverSuche() && h !== cap.server?.user?.benutzername) { const r = await benutzernameSetzen(h); if (cap.server?.user) cap.server.user.benutzername = r.benutzername; }
      await net().db.doc(`profiles/${net().me}`).set({ uid: net().me, display_name: n, handle: h, updated_at: new Date().toISOString() });
      setConsent('community', true);
      store.setMeta('social', { display_name: n, handle: h, joined_at: new Date().toISOString(), regeln: REGELN_STAND, regeln_at: new Date().toISOString() });
      toast('Willkommen in der Community!', { type: 'ok' }); load();
    }),
    regeln: () => {
      if (!el.querySelector('#cr-ok').checked) { toast('Bitte bestätige die Community-Regeln.', { type: 'err' }); return; }
      store.setMeta('social', { ...s(), regeln: REGELN_STAND, regeln_at: new Date().toISOString() });
      if (net()) load(); else draw();
    },
    me: () => {
      const sh = openSheet(`<div class="stack">${chatVerfuegbar() ? `<button class="li av-row" data-avpick type="button">${avatarHTML(me(), s().display_name, s().avatar_v ?? data?.profiles?.[me()]?.avatar_v)}<span class="grow"><span class="ttl">Profilbild</span><br><span class="sub">Aus Fotos wählen oder aufnehmen</span></span>${icon('right')}</button>` : ''}<label class="field"><span>Anzeigename</span><input class="input" id="me-n" value="${esc(s().display_name)}" maxlength="40"></label>
        <label class="switch"><span>Live-Status „trainiert gerade“ für Freunde<br><span class="tiny">Titel und Anzahl Sätze, aktualisiert ca. jede Minute</span></span><input type="checkbox" id="me-l" ${prefs().liveShare && consent('live') ? 'checked' : ''}></label>
        <button class="btn primary" data-save>Speichern</button>
        <button class="btn ghost" data-leave style="color:var(--err)">Community verlassen &amp; geteilte Inhalte löschen</button></div>`, { title: 'Community-Profil' });
      hydrateAvatars(sh.el);
      sh.el.querySelector('[data-avpick]')?.addEventListener('click', () => { sh.close(); profilbildSheet({ onSaved: () => load() }); });
      sh.el.querySelector('[data-save]').onclick = withNet(async () => {
        const n = sh.el.querySelector('#me-n').value.trim(); const live = sh.el.querySelector('#me-l').checked;
        if (n && n !== s().display_name) { await net().db.doc(`profiles/${net().me}`).set({ ...(await readDoc(`profiles/${net().me}`)), display_name: n, updated_at: new Date().toISOString() }); store.setMeta('social', { ...s(), display_name: n }); }
        setPrefs({ liveShare: live }); setConsent('live', live); if (!live) await stopLive();
        sh.close(); toast('Gespeichert.', { type: 'ok' }); load();
      });
      sh.el.querySelector('[data-leave]').onclick = async () => {
        if (!await confirmDialog('Community verlassen? Profil, Profilbild, Beiträge, Kommentare, Reaktionen, geteilte Pläne, Challenges und Live-Status werden gelöscht.', { ok: 'Verlassen & löschen', danger: true })) return;
        const errs = await leaveCommunity(); load();
        toast(errs.length ? `Teilweise gelöscht (${errs.length} Fehler) – bitte erneut versuchen.` : 'Community verlassen, Inhalte gelöscht.', { type: errs.length ? 'err' : 'ok' });
      };
    },
    post: async () => {
      const t = await promptDialog('Was möchtest du teilen?', '', { ok: 'Vorschau' }); if (!t?.trim()) return;
      if (!await confirmDialog(`„${t.trim().slice(0, 280)}“ – sichtbar für alle Mitglieder dieser Instanz. Teilen?`, { ok: 'Teilen' })) return;
      await withNet(publishPost)({ type: 'text', text: t.trim().slice(0, 280) }); load();
    },
    delpost: withNet(async b => { const [, pid] = postKey(b).split('/'); if (!await confirmDialog('Beitrag löschen?', { ok: 'Löschen', danger: true })) return; await mutateOwn('posts', d => ({ items: (d.items || []).filter(p => p.id !== pid) })); load(); }),
    react: withNet(async b => { const k = postKey(b); const r = b.dataset.r; await mutateOwn('reactions', d => { const map = { ...(d.map || {}) }; if (map[k] === r) delete map[k]; else map[k] = r; const keys = Object.keys(map); while (keys.length > MAX_REACTIONS) delete map[keys.shift()]; return { map }; }); load(); }),
    delcomment: withNet(async b => { await mutateOwn('comments', d => ({ items: (d.items || []).filter(c => c.id !== b.dataset.cid) })); load(); }),
    report: async b => {
      const k = postKey(b); const reason = await promptDialog('Warum meldest du diesen Beitrag?', '', { ok: 'Melden' }); if (!reason?.trim()) return;
      await withNet(() => mutateOwn('reports', d => ({ items: [...(d.items || []), { target: k, reason: reason.trim().slice(0, 300), at: new Date().toISOString() }].slice(-50) })))();
      toast('Gemeldet. Du kannst die Person zusätzlich blockieren.', { type: 'ok' });
    },
    reportc: async b => {
      const k = postKey(b), who = uidOf(b); const reason = await promptDialog('Warum meldest du diesen Kommentar?', '', { ok: 'Melden' }); if (!reason?.trim()) return;
      await withNet(() => mutateOwn('reports', d => ({ items: [...(d.items || []), { target: `${k}#kommentar:${who}/${b.dataset.cid}`, reason: reason.trim().slice(0, 300), at: new Date().toISOString() }].slice(-50) })))();
      toast('Gemeldet. Du kannst die Person zusätzlich blockieren.', { type: 'ok' });
    },
    accept: withNet(async b => { const id = uidOf(b); await mutateOwn('social', d => ({ ...d, friends: [...new Set([...(d.friends || []), id])], blocked: d.blocked || [] })); grantXP(`friend:${id}`, 'friend_added'); load(); }),
    add: withNet(async b => {
      const id = uidOf(b), name = b.closest('[data-name]')?.dataset.name;
      await mutateOwn('social', d => ({ ...d, friends: [...new Set([...(d.friends || []), id])], blocked: (d.blocked || []).filter(x => x !== id) }));
      if (name) store.setMeta('freunde_namen', namenMerken(store.meta('freunde_namen', {}), id, name));
      toast(name && !data?.profiles?.[id] ? `Anfrage gesendet – ${name} sieht sie beim Beitritt zur Community.` : 'Anfrage gesendet.', { type: 'ok' }); load();
    }),
    unfriend: withNet(async b => { const id = uidOf(b); await mutateOwn('social', d => ({ ...d, friends: (d.friends || []).filter(x => x !== id) })); load(); }),
    block: withNet(async b => { const id = uidOf(b); if (!await confirmDialog(`${nameOf(id)} blockieren? Inhalte, Anfragen und Chat-Nachrichten dieser Person werden dir nicht mehr angezeigt.`, { ok: 'Blockieren', danger: true })) return; await blockieren(id); load(); }),
    unblock: withNet(async b => { const id = uidOf(b); await mutateOwn('social', d => ({ ...d, blocked: (d.blocked || []).filter(x => x !== id) })); load(); }),
    newch: () => {
      const t = localDate();
      const sh = openSheet(`<form class="stack"><label class="field"><span>Titel</span><input class="input" name="t" required maxlength="60" placeholder="z. B. 12 Einheiten im Januar"></label>
        <div class="grid2"><label class="field"><span>Messgröße</span><select class="input" name="m">${Object.entries(CH_METRICS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label><label class="field"><span>Ziel</span><input class="input" name="g" type="number" min="1" max="10000" value="10" required></label></div>
        <div class="grid2"><label class="field"><span>Start</span><input class="input" type="date" name="s" value="${t}" required></label><label class="field"><span>Ende</span><input class="input" type="date" name="e" value="${addDays(t, 27)}" required></label></div>
        <p class="tiny">Challenges belohnen Beständigkeit, nie Gewichtsverlust oder Extreme.</p><button class="btn primary">Erstellen</button></form>`, { title: 'Challenge' });
      sh.el.querySelector('form').onsubmit = withNet(async e => {
        e.preventDefault(); const fd = new FormData(e.target);
        const ch = { id: uid('ch'), title: String(fd.get('t')).trim(), metric: fd.get('m'), target: Number(fd.get('g')), start: String(fd.get('s')), end: String(fd.get('e')) };
        if (ch.end < ch.start) { toast('Ende vor Start.', { type: 'err' }); return; }
        await mutateOwn('challenges', d => ({ items: [ch, ...(d.items || [])].slice(0, 20) }));
        await mutateOwn('chparts', d => ({ joined: { ...(d.joined || {}), [`${net().me}/${ch.id}`]: { progress: myProgress(ch), updated: new Date().toISOString() } } }));
        sh.close(); load();
      });
    },
    joinch: withNet(async b => { const key = b.closest('[data-ch]').dataset.ch; const [o, id] = key.split('/'); const ch = data.challenges[o].items.find(c => c.id === id); await mutateOwn('chparts', d => ({ joined: { ...(d.joined || {}), [key]: { progress: myProgress(ch), updated: new Date().toISOString() } } })); grantXP(`challenge:${key}`, 'challenge_joined'); load(); }),
    leavech: withNet(async b => { const key = b.closest('[data-ch]').dataset.ch; await mutateOwn('chparts', d => { const j = { ...(d.joined || {}) }; delete j[key]; return { joined: j }; }); load(); }),
    shareplan: () => sharePlanSheet(),
    delplan: withNet(async b => { const [, id] = b.closest('[data-sp]').dataset.sp.split('/'); await mutateOwn('sharedplans', d => ({ items: (d.items || []).filter(p => p.id !== id) })); load(); }),
    copyplan: async b => {
      const [o, id] = b.closest('[data-sp]').dataset.sp.split('/'); const sp = data.sharedplans[o].items.find(p => p.id === id);
      const missing = sp.plan.days.flatMap(d => d.exercises).filter(pe => !app.byId.get(pe.variant_id)).length;
      if (!await confirmDialog(`„${sp.title}“ als deinen Plan übernehmen? Dein aktueller Plan bleibt als Version erhalten.${missing ? ` ${missing} Übung(en) sind in deiner Version unbekannt und werden entfernt.` : ''} Prüfe danach Ausrüstung und Zeit.`, { ok: 'Übernehmen' })) return;
      const cur = plan();
      const np = { ...sp.plan, created_at: new Date().toISOString(), source: `geteilt von ${nameOf(o)}`, inputs: cur?.inputs || profile() || {}, days: sp.plan.days.map((d, i) => ({ ...d, id: `d${i}`, exercises: d.exercises.filter(pe => app.byId.get(pe.variant_id)).map(pe => ({ ...pe, alternatives: [] })) })), rationale: { summary: `Kopie: ${sp.plan.rationale?.summary || sp.title}`, inputs_used: ['Geteilter Plan'], assumptions: ['Plan stammt von einer anderen Person und ist nicht auf deine Angaben zugeschnitten.'], tradeoffs: [], warnings: [] }, progression: cur?.progression || { note: '' } };
      savePlan(np, `Übernommen von ${nameOf(o)}`); toast('Plan übernommen.', { type: 'ok', action: { label: 'Ansehen', run: () => go('training') } });
    },
    modremove: withNet(async b => {
      const [a, pid] = b.closest('[data-target]').dataset.target.split('/');
      if (!await confirmDialog('Beitrag als Moderation entfernen?', { ok: 'Entfernen', danger: true })) return;
      const cur = await readDoc(`posts/${a}`); await net().db.doc(`posts/${a}`).set({ ...cur, items: (cur.items || []).filter(p => p.id !== pid), updated_at: new Date().toISOString() }); load();
    })
  });
  el.addEventListener('submit', withNet(async e => {
    const f = e.target.closest('[data-comment]'); if (!f) return; e.preventDefault();
    const inp = f.querySelector('input'); const text = inp.value.trim(); if (!text) return;
    const k = postKey(f);
    await mutateOwn('comments', d => ({ items: [...(d.items || []), { id: uid('c'), post: k, text: text.slice(0, 300), at: new Date().toISOString() }].slice(-MAX_COMMENTS) }));
    inp.value = ''; load();
  }));
  const trefferHTML = list => list.map(t => `<div class="li static" data-uid="${esc(t.id)}" data-name="${esc(t.name)}">${avatarHTML(t.id, t.name, t.avatar_v)}<span class="grow"><span class="ttl">${esc(t.name)}</span><br><span class="sub">${t.handle ? `@${esc(t.handle)}` : t.mitglied ? '' : 'Noch nicht in der Community'}</span></span>${t.status === 'freund' ? '<span class="pill">Freund</span>' : t.status === 'angefragt' ? '<span class="pill">angefragt</span>' : trefferAktion(t) === 'accept' ? '<button class="btn small primary" data-act="accept">Annehmen</button>' : '<button class="btn small" data-act="add">Anfragen</button>'}</div>`).join('');
  /** Suche im Reiter „Freunde“: über den Server (mit kurzer Pause beim Tippen), sonst lokal in den Profilen. */
  function suchen(sofort = false) {
    const box = el.querySelector('#cf-res'); if (!box) return;
    const q = normSuche(suchQ); clearTimeout(suchT);
    if (q.length < 2) { box.innerHTML = ''; return; }
    if (!serverSuche()) {
      const res = lokaleSuche(q, data?.profiles || {}, { me: me(), blocked: myS().blocked || [], friends: myS().friends || [], social: data?.social || {} });
      box.innerHTML = trefferHTML(res) || '<p class="small muted">Niemand gefunden.</p>';
      hydrateAvatars(box); return;
    }
    const nr = ++suchNr;
    suchT = setTimeout(async () => {
      if (!box.innerHTML) box.innerHTML = '<p class="small muted">Suche …</p>';
      try {
        const r = await freundeSuchen(q); if (nr !== suchNr || !box.isConnected) return;
        box.innerHTML = trefferHTML(r.treffer || []) || `<p class="small muted">Niemand mit „${esc(suchQ.trim())}“ gefunden. Vielleicht hat die Person die Suche ausgeschaltet.</p>`;
        hydrateAvatars(box);
      } catch (err) { if (nr === suchNr && box.isConnected) box.innerHTML = `<p class="small muted">${esc(err?.message || 'Suche gerade nicht möglich.')}</p>`; }
    }, sofort ? 0 : 300);
  }
  el.addEventListener('input', e => {
    if (e.target.id !== 'cf-q') return;
    suchQ = e.target.value; suchen();
  });

  draw();
  if (joined() && net()) load();
  const onCap = () => { if (joined() && net() && !data) load(); else draw(); };
  document.addEventListener('athvx:cap', onCap);
  const offUnread = onUngelesen(n => {
    if (tab === 'chats' && data && !loading) { loadChats(); return; }
    const t = el.querySelector('[data-act=tab][data-k=chats]');
    if (t) t.innerHTML = `Chats${n ? ` <span class="seg-badge" aria-label="${n} ungelesen">${n > 99 ? '99+' : n}</span>` : ''}`;
  });
  return () => { off(); offUnread(); document.removeEventListener('athvx:cap', onCap); };
}

/** Alle eigenen geteilten Inhalte löschen (Konto-/Community-Löschung). Gibt Fehlerliste zurück. */
export async function leaveCommunity() {
  const errs = [];
  if (net()) for (const c of ['posts', 'reactions', 'comments', 'sharedplans', 'challenges', 'chparts', 'live', 'social', 'reports', 'profiles']) {
    try { await net().db.doc(`${c}/${net().me}`).delete(); } catch (e) { errs.push(c); }
  }
  if (chatVerfuegbar()) { try { await profilbildLoeschen(); } catch (e) { if (e?.status !== 404) errs.push('profilbild'); } }
  setConsent('community', false); setConsent('live', false); setPrefs({ liveShare: false });
  store.setMeta('social', {});
  return errs;
}
