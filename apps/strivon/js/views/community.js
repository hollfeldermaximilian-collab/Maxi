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
import { chatTitle, unreadTotal, zeitLabel, gruppenAvatarHTML, fotosZuerst } from '../core/chat.js';
import { chatStarten } from './chatgruppe.js';
import './chatmedien.js'; // Kamera-Knopf [data-fotoan] in der Chatliste: Foto an mehrere Freunde/Gruppen
import { dekorieren, liveAktiv, liveKarteHTML, anfeuernPruefen, erfolgKarteHTML, erfolgTeilen } from './motivation.js';
import { zeitraum, challengeStand } from '../core/motivation.js';
import { freundeSuchen, freundeAnfragen, freundeVorschlaege, benutzernameSetzen, communityProfil } from '../server.js';
import { communityAutomatisch } from '../core/communityauto.js';
import { spitzname, spitznameSheet, profileMitSpitznamen } from './spitzname.js';
import { normSuche, trefferAktion, lokaleSuche, wartendeAnfragen, namenMerken, offeneAnfragen, leerText, lokaleVorschlaege, ausblenden, vorschlagGrund } from '../core/freunde.js';

const MAX_POSTS = 40, MAX_COMMENTS = 120, MAX_REACTIONS = 300;
const REACTIONS = ['👏', '💪', '🔥'];
const net = () => (cap.db && cap.uid ? { db: cap.db, me: cap.uid } : null);
const errText = e => e?.code === 'inhalt_unzulaessig' ? e.message : /not_granted|permission|denied|forbidden|insufficient/i.test(String(e?.code || e?.message || e))
  ? 'Keine Schreibrechte für geteilte Bereiche. Bitte die Person, die STRIVON mit dir teilt, um Mitwirkenden-Rechte.' : `Nicht gespeichert (${e?.code || e?.message || 'Netzwerk'}). Bitte später erneut versuchen.`;

async function readDoc(path) { const s = await net().db.doc(path).get(); return s.exists ? s.data() : null; }
export async function readColl(c) {
  const s = await Promise.race([net().db.collection(c).get(), new Promise((_, r) => setTimeout(() => r(new Error('Zeitüberschreitung')), 10000))]);
  const out = Object.fromEntries(s.docs.map(d => [d.id, d.data()]));
  // Profile zur Anzeige mit den privaten Spitznamen (echter Name bleibt in echter_name) – nie zurückschreiben
  return c === 'profiles' ? profileMitSpitznamen(out) : out;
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

export async function publishPost(post) {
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
  anfeuernPruefen(); // Anfeuern 👍 von Freunden als Hinweis während des Trainings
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
  if (p.type === 'erfolg') return erfolgKarteHTML({ art: p.art, titel: p.titel, zeilen: Array.isArray(p.zeilen) ? p.zeilen.slice(0, 5).map(String) : [] });
  if (p.type === 'challenge') return `<p class="kicker">CHALLENGE</p><p>${esc(p.text)}</p>`;
  return `<p>${esc(p.text || '')}</p>`;
}
const ago = iso => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'gerade' : m < 60 ? `vor ${m} min` : m < 1440 ? `vor ${Math.round(m / 60)} h` : new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }); };

// ------------------------------------------------------------------ Challenges
const CH_METRICS = { workouts: 'Einheiten', minutes: 'Trainingsminuten', km: 'Kilometer', steps: 'Schritte' };
function myProgress(ch) {
  const inRange = d => d >= ch.start && d <= ch.end;
  if (ch.metric === 'workouts') return doneSessions().filter(s => inRange(s.date)).length + activities().filter(a => inRange(a.date)).length;
  if (ch.metric === 'minutes') return Math.round(doneSessions().filter(s => inRange(s.date)).reduce((t, s) => t + sessionSummary(s, app.byId).duration_sec / 60, 0) + activities().filter(a => inRange(a.date)).reduce((t, a) => t + (a.duration_sec || 0) / 60, 0));
  if (ch.metric === 'steps') return Math.round(store.all('metrics').filter(m => inRange(m?.date || m?.id || '')).reduce((t, m) => t + (Number(m.steps) || 0), 0)); // aus Apple Health oder selbst eingetragen
  return round(activities().filter(a => inRange(a.date)).reduce((t, a) => t + (a.distance_m || 0), 0) / 1000, 1);
}

// ------------------------------------------------------------------ Ansicht
export function community(el, param) {
  // Chats sind der erste Reiter (wie man es von Chat-Apps kennt); ohne Chat-Server bleibt es der Feed
  let tab = ['chats', 'feed', 'friends'].includes(param) ? param : chatVerfuegbar() ? 'chats' : 'feed', data = null, loading = false, error = null, isMod = false, bar = null, chatList = null, chatErr = null;
  let suchQ = '', suchT = 0, suchNr = 0, suchAbort = null, anfragenInfo; // Freunde-Suche; offene Anfragen vor dem Beitritt (einmal geladen)
  let vorschl, vorschlLaedt = false; // „Vielleicht kennst du“ (vom Server, einmal je Öffnen)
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
    loading = true; error = null; vorschl = undefined; draw();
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
  /** Freunde für „Neuer Chat“/„Neue Gruppe“: gegenseitige Freunde aus den Freundeslisten (nicht nur mit Profil). */
  const chatCtx = () => ({
    friends: [...new Set([...Object.keys(data?.profiles || {}), ...Object.keys(data?.social || {})])]
      .filter(id => id !== me() && isFriend(id) && !blocked(id)).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'de')),
    nameOf, avatar: (id, cls) => av(id, cls), handleOf: id => data?.profiles?.[id]?.handle || '',
    onFriends: () => { tab = 'friends'; draw(); }
  });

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
      <div class="card stack"><h2>Freunde finden und chatten</h2>
        <p class="small">Nur noch ein Schritt: Name und Benutzername sind schon aus deinem Konto eingetragen – Regeln bestätigen, fertig. Geteilt wird nur, was du einzeln freigibst; Training, Essen und Gesundheit bleiben privat.</p>
        <p class="note">Wichtig: Profil und Geteiltes sind für alle mit Zugang zu dieser STRIVON-Instanz lesbar; „Freunde“ filtert nur deinen Feed. Teile nichts, was nur engste Kontakte sehen sollen.</p>
        <label class="field"><span>Anzeigename</span><input class="input" id="cj-n" maxlength="40" placeholder="z. B. Alex" value="${esc(vor)}"></label>
        <label class="field"><span>Benutzername (zum Finden)</span><input class="input" id="cj-h" maxlength="20" placeholder="z. B. alex_lauft" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" value="${kurz.length >= 3 ? esc(kurz) : ''}" aria-describedby="cj-h-tip"><span class="tiny muted" id="cj-h-tip">3–20 Zeichen: a–z, 0–9, Punkt und Unterstrich.</span></label>
        <details class="card raised"><summary><b>Community-Regeln lesen</b></summary>${regelnHTML()}</details>
        <label class="switch"><span>Ich habe die Hinweise gelesen und halte mich an die Community-Regeln</span><input type="checkbox" id="cj-r"></label>
        <button class="btn primary" data-act="join">Beitreten</button>
        ${!net() ? (standalone() ? '<p class="note warn">Community braucht Konten und einen gemeinsamen Speicher – auf der Webseite noch nicht verfügbar.</p>' : '<p class="note warn">Community braucht die Anmeldung über Claude (gemeinsamer Speicher). Im lokalen Modus nicht verfügbar.</p>') : ''}</div>`;
    if (u?.me) u.me().then(m => { const i = el.querySelector('#cj-n'); if (i && !i.value && m?.name) i.placeholder = `z. B. ${String(m.name).split(' ')[0]}`; }).catch(() => { });
    if (anfragenInfo === undefined && serverSuche()) {
      anfragenInfo = null;
      freundeAnfragen().then(r => { anfragenInfo = r; if (r?.anzahl && !member()) draw(); }).catch(() => { });
    }
  }

  // Konten von vor der automatischen Community (oder nach einer Regeländerung): einmal die Regeln zeigen – „Verstanden“
  function regelnView() {
    el.innerHTML = `${pageHead('Freunde', 'Einmal kurz lesen')}
      <div class="card stack cf-regeln"><h2>Community-Regeln</h2>
        <p class="small">Mit deinem Konto bist du automatisch bei „Freunde“ – andere sehen nur Anzeigename, Benutzername und Profilbild. Damit es für alle angenehm bleibt, gilt:</p>${regelnHTML()}
        <button class="btn primary" data-act="regeln">Verstanden</button></div>`;
  }

  // Mit Konto (Server): kein Beitrittsformular – das Profil kommt automatisch. Nur nach „Community verlassen“ ein Knopf.
  let autoFehler = null, autoLaeuft = false;
  function autoView() {
    if (s()?.verlassen) {
      el.innerHTML = `${pageHead('Freunde', 'Community verlassen')}
        <div class="card stack"><h2>Du bist nicht in der Community</h2>
          <p class="small">Du hast die Community verlassen – deshalb trägt STRIVON dich nicht automatisch wieder ein. Mit „Wieder beitreten“ bekommst du wieder ein Profil (Anzeigename, Benutzername, Profilbild) und kannst Freunde finden und chatten.</p>
          <button class="btn primary" data-act="rejoin">Wieder beitreten</button></div>`;
      return;
    }
    el.innerHTML = `${pageHead('Freunde')}<div class="card stack">${autoFehler
      ? `<p class="small">${esc(autoFehler)}</p><button class="btn" data-act="autoretry">${icon('refresh')}Erneut versuchen</button>`
      : '<p class="small muted cf-load"><span class="cf-spin" aria-hidden="true"></span>Dein Profil für Freunde wird eingerichtet …</p>'}</div>`;
    if (autoFehler || autoLaeuft) return;
    autoLaeuft = true;
    communityAutomatisch().then(r => {
      autoLaeuft = false;
      if (r && member()) { load(); return; }
      autoFehler = s()?.verlassen ? null : 'Dein Profil für Freunde konnte gerade nicht eingerichtet werden. Bitte prüfe die Verbindung.';
      draw();
    });
  }

  function draw() {
    if (!mod('community')) { el.innerHTML = `${pageHead('Freunde')}<div class="empty">${icon('users')}<p>Das Community-Modul ist ausgeschaltet.</p><a class="btn" href="#einstellungen-bereiche">In Einstellungen aktivieren</a></div>`; return; }
    if (!member()) { if (serverSuche()) autoView(); else joinView(); return; }
    if (!joined()) { regelnView(); return; }
    if (!net()) { el.innerHTML = `${pageHead('Freunde')}<div class="empty">${icon('cloud')}<p>${standalone() ? 'Community braucht Konten und einen gemeinsamen Speicher – das gibt es auf der Webseite noch nicht.' : 'Keine Verbindung zum gemeinsamen Speicher. Community ist nur angemeldet in Claude verfügbar.'}</p></div>`; return; }
    if (tab === 'chats' && !chatVerfuegbar()) tab = 'feed';
    const n = ungelesen();
    const tabs = [...(chatVerfuegbar() ? [['chats', `Chats${n ? ` <span class="seg-badge" aria-label="${n} ungelesen">${n > 99 ? '99+' : n}</span>` : ''}`]] : []), ['feed', 'Feed'], ['friends', 'Freunde'], ['challenges', 'Challenges'], ['plans', 'Pläne'], ...(isMod ? [['mod', 'Moderation']] : [])];
    el.innerHTML = `${pageHead('Freunde', `Du: ${esc(s().display_name)} · @${esc(s().handle)}`, `<button class="btn icon ghost" data-act="reload" aria-label="Aktualisieren">${icon('refresh')}</button><button class="btn icon ghost" data-act="me" aria-label="Profil">${icon('settings')}</button>`)}
      <div class="seg scroll" role="tablist" style="margin-bottom:14px">${tabs.map(([k, l]) => `<button role="tab" data-act="tab" data-k="${k}" aria-pressed="${tab === k}" aria-selected="${tab === k}">${l}</button>`).join('')}</div>
      ${bar ? '<div data-ldb-slot></div>' : ''}${loading && !data ? '' : error ? '<button class="btn" data-act="reload">Erneut versuchen</button>' : data ? ({ feed: feedHTML, chats: () => liveStrip() + chatsHTML(), friends: () => liveStrip() + friendsHTML(), challenges: challengesHTML, plans: plansHTML, mod: modHTML }[tab])() : ''}`;
    if (bar) bar.mount(el.querySelector('[data-ldb-slot]'));
    hydrateAvatars(el);
    dekorieren(el, nameOf); // 🔥 Trainings-Serien an Freunden
    const qi = tab === 'friends' && suchQ ? el.querySelector('#cf-q') : null;
    if (qi) { qi.value = suchQ; suchen(true); }
  }

  function liveStrip() {
    const act = liveAktiv(data.live, { me: me(), isFriend, blocked });
    return act.length ? `<div style="margin-bottom:12px">${liveKarteHTML(act, nameOf)}</div>` : '';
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
      const z = c.zuletzt, fotos = (c.neue_fotos || []).length;
      // Wartet ein ungeöffnetes Einmal-Foto, steht das statt der Textvorschau – Tippen zeigt es zuerst, dann den Chat
      const sub = fotos ? `<span class="chat-newfoto">${icon('camera', 'width="13" height="13"')}${fotos > 1 ? `${fotos} neue Fotos` : 'Neues Foto'}</span>`
        : z ? `${z.von === me() ? 'Du: ' : c.art === 'gruppe' && z.von ? `${esc(nameOf(z.von))}: ` : ''}${z.art === 'foto' ? icon('camera', 'width="12" height="12"') : ''}${esc(z.vorschau || '')}`
        : c.art === 'gruppe' ? `${(c.mitglieder || []).length} Mitglieder · noch keine Nachrichten` : 'Noch keine Nachrichten';
      return `<a class="li chat-row${c.ungelesen || fotos ? ' unread' : ''}" href="#chat/${esc(c.id)}" data-act="openchat" data-id="${esc(c.id)}"${fotos ? ' data-fotos="1"' : ''}>${c.art === 'gruppe' ? gruppenAvatarHTML(c.bild, '', icon('users')) : av(o[0])}
        <span class="grow"><span class="ttl">${esc(chatTitle(c, me(), nameOf))}${c.stumm ? ` <span class="chat-mute" aria-label="stumm">${icon('belloff', 'width="13" height="13"')}</span>` : ''}</span><br><span class="sub">${sub}</span></span>
        <span class="chat-meta"><span class="tiny">${z ? esc(zeitLabel(z.zeit)) : ''}</span>${c.ungelesen ? `<span class="chat-unread${c.stumm ? ' muted' : ''}" aria-label="${c.ungelesen} ungelesen">${c.ungelesen > 99 ? '99+' : c.ungelesen}</span>` : ''}</span></a>`;
    };
    return `<div class="chat-new"><button class="btn icon chat-cam" data-fotoan aria-label="Foto aufnehmen und an Freunde senden">${icon('camera')}</button><button class="btn primary" data-act="newchat">${icon('chat')}Neuer Chat</button><button class="btn" data-act="newgroup">${icon('users')}Neue Gruppe</button></div>
      ${chatErr ? `<p class="note warn">${esc(chatErr)}</p><button class="btn small" data-act="reload" style="margin-top:8px">Erneut versuchen</button>`
        : !chatList ? '<p class="small muted">Chats werden geladen …</p>'
        : list.length ? `<div class="card list chat-list">${list.map(row).join('')}</div><p class="tiny chat-foot">Chats sehen nur ihre Mitglieder. Einmal-Fotos werden nach dem Ansehen gelöscht.</p>`
        : `<div class="empty">${icon('chat')}<p>Noch keine Chats. Schreib einem Freund oder mach eine Gruppe auf – zum Beispiel fürs gemeinsame Training.</p></div>`}`;
  }


  function friendsHTML() {
    const ids = Object.keys(data.profiles).filter(id => id !== me());
    const incomingAlle = ids.filter(id => (data.social[id]?.friends || []).includes(me()) && !(myS().friends || []).includes(id) && !blocked(id));
    const abgelehnt = store.meta('freunde_abgelehnt', []) || [];
    const incoming = offeneAnfragen(incomingAlle, abgelehnt), versteckt = incomingAlle.length - incoming.length;
    const outgoing = ids.filter(id => (myS().friends || []).includes(id) && !(data.social[id]?.friends || []).includes(me()));
    const friends = ids.filter(isFriend).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'de'));
    const wartend = serverSuche() ? wartendeAnfragen((myS().friends || []).filter(id => !blocked(id)), data.profiles, store.meta('freunde_namen', {}) || {}) : [];
    const hd = id => data.profiles[id]?.handle ? `@${esc(data.profiles[id].handle)}` : '';
    // Mit (privatem) Spitznamen: Spitzname groß, darunter echter Name und der eindeutige @Benutzername
    const subOf = id => [data.profiles[id]?.spitzname ? esc(data.profiles[id].echter_name || '') : '', hd(id)].filter(Boolean).join(' · ');
    const row = (id, btns, sub = subOf(id), extra = '') => `<div class="li static" data-uid="${esc(id)}" data-name="${esc(nameOf(id))}"${extra}>${av(id)}<span class="grow"><span class="ttl">${esc(nameOf(id))}</span><br><span class="sub">${sub}</span></span>${btns}</div>`;
    const chatBtn = chatVerfuegbar() ? `<button class="btn small" data-act="cfchat">${icon('chat')}Chat</button>` : '';
    const handle = s().handle || '';
    return `${incoming.length ? `<div class="card cf-req"><h3>Anfragen <span class="cf-count" aria-label="${incoming.length} offen">${incoming.length}</span></h3><p class="small muted">${incoming.length === 1 ? 'Möchte' : 'Möchten'} mit dir befreundet sein</p><div class="list">${incoming.map(id => row(id, `<span class="cf-btns"><button class="btn small primary" data-act="accept">Annehmen</button><button class="btn small ghost" data-act="decline">Ablehnen</button></span>`, subOf(id) || 'möchte mit dir befreundet sein')).join('')}</div></div>` : ''}
      <div class="card cf-find"><h3>Freunde finden</h3>
        <div class="cf-q"><span class="cf-q-ic" aria-hidden="true">${icon('search')}</span><input class="input" id="cf-q" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Name oder Benutzername" aria-label="Freunde per Name oder Benutzername suchen"></div>
        <div class="list" id="cf-res" aria-live="polite"></div>
        ${handle ? `<div class="cf-me"><span class="small grow">Dich finden andere unter <b>@${esc(handle)}</b> oder deinem Namen.</span><span class="cf-btns"><button class="btn small ghost" data-act="copyhandle">${icon('copy')}Kopieren</button>${typeof navigator !== 'undefined' && navigator.share ? `<button class="btn small ghost" data-act="sharehandle">${icon('share')}Teilen</button>` : ''}</span></div>` : ''}</div>
      <div id="cf-vor"${normSuche(suchQ).length >= 2 ? ' hidden' : ''}>${vorschlaegeHTML()}</div>
      <div class="card" style="margin-top:12px"><h3>Freunde (${friends.length})</h3>${friends.length ? `<div class="list">${friends.map(id => row(id, `<span class="cf-btns">${chatBtn}<button class="btn icon small ghost" data-act="cfmenu" aria-label="Optionen für ${esc(nameOf(id))}: Spitzname, Entfernen" title="Optionen">${icon('more')}</button></span>`, subOf(id), ' data-act="cfmenu"')).join('')}</div>` : '<p class="small muted">Noch keine. Such oben nach einem Namen oder schau bei „Vielleicht kennst du“.</p>'}</div>
      ${versteckt ? `<p class="tiny muted" style="margin-top:8px">${versteckt === 1 ? '1 abgelehnte Anfrage' : `${versteckt} abgelehnte Anfragen`} ausgeblendet. <button class="linkbtn tiny" data-act="showdeclined">Wieder zeigen</button></p>` : ''}
      ${outgoing.length || wartend.length ? `<div class="card" style="margin-top:12px"><h3>Gesendet</h3><div class="list">${outgoing.map(id => row(id, `<button class="btn small ghost" data-act="unfriend">Zurückziehen</button>`)).join('')}${wartend.map(w => `<div class="li static" data-uid="${esc(w.id)}">${avatarHTML(w.id, w.name)}<span class="grow"><span class="ttl">${esc(w.name)}</span><br><span class="sub">Sieht die Anfrage, sobald ${esc(w.name)} der Community beitritt</span></span><button class="btn small ghost" data-act="unfriend">Zurückziehen</button></div>`).join('')}</div></div>` : ''}
      ${(myS().blocked || []).length ? `<div class="card" style="margin-top:12px"><h3>Blockiert</h3><div class="list">${myS().blocked.map(id => row(id, `<button class="btn small ghost" data-act="unblock">Aufheben</button>`)).join('')}</div></div>` : ''}`;
  }

  /** „Vielleicht kennst du“: vom Server (Freunde von Freunden, Gruppen, Challenges, neue Mitglieder), sonst lokal. */
  function vorschlaegeHTML() {
    const aus = store.meta('freunde_ausgeblendet', []) || [], mine = myS().friends || [];
    let list;
    if (serverSuche()) {
      if (vorschl === undefined) { ladeVorschlaege(); return `<div class="card cf-vor" style="margin-top:12px"><h3>Vielleicht kennst du</h3><p class="small muted">Vorschläge werden geladen …</p></div>`; }
      list = vorschl || [];
    } else list = lokaleVorschlaege(data.profiles, { me: me(), social: data.social, ausgeblendet: aus, max: 20 });
    list = list.filter(v => v.id !== me() && !aus.includes(v.id) && !mine.includes(v.id) && !blocked(v.id) && !(data.social[v.id]?.friends || []).includes(me())).slice(0, 10);
    if (!list.length) return '';
    const grund = v => {
      const n = v.gemeinsam || 0, wer = (v.gemeinsam_namen || []).filter(Boolean);
      const g = wer.length ? (n <= 1 ? `Befreundet mit ${wer[0]}` : `${n} gemeinsame Freunde, u. a. ${wer[0]}`) : vorschlagGrund(v);
      return g;
    };
    return `<div class="card cf-vor" style="margin-top:12px"><h3>Vielleicht kennst du</h3><div class="list">${list.map(v => `<div class="li static" data-uid="${esc(v.id)}" data-name="${esc(v.name)}">${avatarHTML(v.id, v.name, v.avatar_v)}<span class="grow"><span class="ttl">${esc(v.name)}</span><br><span class="sub cf-1z">${[v.handle ? `@${esc(v.handle)}` : '', esc(grund(v))].filter(Boolean).join('<br>')}</span></span><span class="cf-btns"><button class="btn small" data-act="add">Anfragen</button><button class="btn icon small ghost" data-act="hidevor" aria-label="Vorschlag ${esc(v.name)} ausblenden" title="Ausblenden">${icon('x')}</button></span></div>`).join('')}</div></div>`;
  }
  async function ladeVorschlaege() {
    if (vorschlLaedt) return;
    vorschlLaedt = true;
    try { vorschl = (await freundeVorschlaege()).vorschlaege || []; } catch { vorschl = []; }
    vorschlLaedt = false;
    zeigeVorschlaege();
  }
  function zeigeVorschlaege() {
    const box = el.querySelector('#cf-vor'); if (!box) return;
    box.innerHTML = vorschlaegeHTML(); hydrateAvatars(box);
  }

  function challengesHTML() {
    const all = [];
    for (const [owner, d] of Object.entries(data.challenges)) if ((owner === me() || isFriend(owner)) && !blocked(owner)) for (const c of d.items || []) all.push({ ...c, owner });
    const t = localDate();
    const mine = data.chparts[me()]?.joined || {};
    const sichtbar = all.filter(c => c.end >= addDays(t, -7)).sort((a, b) => (a.end < t) - (b.end < t) || a.end.localeCompare(b.end));
    return `<button class="btn primary" data-act="newch" style="margin-bottom:12px">${icon('plus')}Challenge starten</button>
      ${sichtbar.map(c => {
        const key = `${c.owner}/${c.id}`; const joinedC = !!mine[key];
        const board = Object.entries(data.chparts).filter(([u, d]) => d.joined?.[key] && (u === me() || isFriend(u)) && !blocked(u)).map(([u, d]) => ({ u, v: d.joined[key].progress || 0 })).sort((a, b) => b.v - a.v);
        const st = challengeStand(c, board, t), eingeladen = !joinedC && (c.invited || []).includes(me()) && !st.vorbei;
        const sieg = st.vorbei && st.sieger?.length ? `<div class="mot-win"><span aria-hidden="true">🥇</span><span class="grow"><b>${esc(st.sieger.map(u => u === me() ? 'Du' : nameOf(u)).join(' & '))}</b> ${st.sieger.length > 1 ? 'gewinnen' : st.sieger[0] === me() ? 'gewinnst' : 'gewinnt'} mit ${fmtNum(board[0].v)} ${esc(CH_METRICS[c.metric] || '')}</span>${st.sieger.includes(me()) ? '<button class="btn small" data-act="chsieg">Teilen</button>' : ''}</div>` : '';
        return `<div class="card mot-ch${st.vorbei ? ' over' : ''}${eingeladen ? ' invited' : ''}" data-ch="${esc(key)}" style="margin-bottom:10px">${eingeladen ? `<p class="kicker" style="color:var(--accent)">${esc(nameOf(c.owner))} LÄDT DICH EIN</p>` : ''}<div class="row between"><div><h3>${esc(c.title)}</h3><p class="small muted">${esc(CH_METRICS[c.metric])}${c.target ? `: Ziel ${fmtNum(c.target)}` : ''} · ${esc(st.text)} · von ${esc(c.owner === me() ? 'dir' : nameOf(c.owner))}</p></div>${joinedC ? `<span class="pill acc">${st.vorbei ? 'beendet' : 'dabei'}</span>` : st.vorbei ? '' : `<button class="btn small primary" data-act="joinch">Mitmachen</button>`}</div>
          ${sieg}
          ${board.length ? `<div class="list" style="margin-top:6px">${board.map((b, i) => `<div class="li static${b.u === me() ? ' me' : ''}"><span class="tnum" style="width:22px">${i === 0 && b.v > 0 ? '🥇' : i === 1 && b.v > 0 ? '🥈' : i === 2 && b.v > 0 ? '🥉' : `${i + 1}.`}</span><span class="grow">${esc(b.u === me() ? 'Du' : nameOf(b.u))}</span>${c.target ? `<span class="hbar" style="width:100px"><i style="width:${Math.min(100, b.v / c.target * 100)}%"></i></span>` : ''}<b class="tnum">${fmtNum(b.v)}</b></div>`).join('')}</div>` : ''}
          ${joinedC && !st.vorbei ? '<button class="linkbtn tiny" data-act="leavech">Verlassen</button>' : ''}</div>`;
      }).join('') || `<div class="empty">${icon('trophy')}<p>Noch keine Challenges. Starte eine Wochen- oder Monats-Challenge mit deinen Freunden.</p></div>`}
      <p class="tiny">Fortschritt wird aus deinen eigenen Einträgen berechnet (Schritte aus Apple Health bzw. selbst eingetragen) und nur als Zahl geteilt.</p>`;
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
  const entfernen = withNet(async id => {
    if (!await confirmDialog(`${nameOf(id)} aus deinen Freunden entfernen? Ihr könnt euch danach nicht mehr schreiben.`, { ok: 'Entfernen', danger: true })) return;
    await mutateOwn('social', d => ({ ...d, friends: (d.friends || []).filter(x => x !== id) })); load();
  });
  const off = delegate(el, {
    tab: b => { tab = b.dataset.k; draw(); if (tab === 'chats') loadChats(); },
    reload: () => load(),
    newchat: () => chatStarten(chatCtx()),
    newgroup: () => chatStarten(chatCtx(), { gruppe: true }),
    openchat: b => { if (b.dataset.fotos) fotosZuerst.add(b.dataset.id); },

    autoretry: () => { autoFehler = null; draw(); },
    rejoin: async b => {
      b.disabled = true;
      const r = await communityAutomatisch({ beitreten: true });
      if (r && member()) { toast('Willkommen zurück in der Community!', { type: 'ok' }); load(); }
      else { b.disabled = false; toast('Hat nicht geklappt. Bitte später erneut versuchen.', { type: 'err' }); }
    },
    join: withNet(async () => {
      const n = el.querySelector('#cj-n').value.trim(), h = el.querySelector('#cj-h').value.replace(/@/g, '').trim().toLowerCase();
      if (!el.querySelector('#cj-r').checked) { toast('Bitte bestätige die Hinweise und die Community-Regeln.', { type: 'err' }); return; }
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
      store.setMeta('social', { ...s(), regeln: REGELN_STAND, regeln_at: new Date().toISOString(), regeln_via: 'verstanden' });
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
    accept: withNet(async b => {
      const id = uidOf(b), name = b.closest('[data-name]')?.dataset.name || nameOf(id);
      await mutateOwn('social', d => ({ ...d, friends: [...new Set([...(d.friends || []), id])], blocked: d.blocked || [] })); grantXP(`friend:${id}`, 'friend_added');
      toast(`Du und ${name} seid jetzt befreundet.`, { type: 'ok', ...(chatVerfuegbar() ? { action: { label: 'Chat', run: () => chatMit(id) } } : {}) }); load();
    }),
    add: withNet(async b => {
      const id = uidOf(b), name = b.closest('[data-name]')?.dataset.name;
      await mutateOwn('social', d => ({ ...d, friends: [...new Set([...(d.friends || []), id])], blocked: (d.blocked || []).filter(x => x !== id) }));
      if (name) store.setMeta('freunde_namen', namenMerken(store.meta('freunde_namen', {}), id, name));
      toast(name && !data?.profiles?.[id] ? `Anfrage gesendet – ${name} sieht sie beim Beitritt zur Community.` : 'Anfrage gesendet.', { type: 'ok' }); load();
    }),
    unfriend: withNet(async b => { const id = uidOf(b); await mutateOwn('social', d => ({ ...d, friends: (d.friends || []).filter(x => x !== id) })); load(); }),
    block: withNet(async b => { const id = uidOf(b); if (!await confirmDialog(`${nameOf(id)} blockieren? Inhalte, Anfragen und Chat-Nachrichten dieser Person werden dir nicht mehr angezeigt.`, { ok: 'Blockieren', danger: true })) return; await blockieren(id); load(); }),
    unblock: withNet(async b => { const id = uidOf(b); await mutateOwn('social', d => ({ ...d, blocked: (d.blocked || []).filter(x => x !== id) })); load(); }),
    // Freunde-Reiter: ablehnen (nur auf diesem Konto ausgeblendet), Vorschläge ausblenden, Chat öffnen, eigenen Namen weitergeben
    decline: b => {
      const id = uidOf(b);
      store.setMeta('freunde_abgelehnt', ausblenden(store.meta('freunde_abgelehnt', []), id)); draw();
      toast('Anfrage abgelehnt.', { action: { label: 'Rückgängig', run: () => { store.setMeta('freunde_abgelehnt', (store.meta('freunde_abgelehnt', []) || []).filter(x => x !== id)); draw(); } } });
    },
    showdeclined: () => { store.setMeta('freunde_abgelehnt', []); draw(); },
    hidevor: b => { store.setMeta('freunde_ausgeblendet', ausblenden(store.meta('freunde_ausgeblendet', []), uidOf(b))); zeigeVorschlaege(); },
    cfchat: b => chatMit(uidOf(b), b),
    cfmenu: b => {
      const id = uidOf(b), p = data.profiles[id] || {}, sp = spitzname(id), echt = p.echter_name || p.display_name || 'Unbekannt';
      const sh = openSheet(`<div class="stack"><div class="row" style="gap:12px">${av(id)}<span class="grow"><b>${esc(nameOf(id))}</b><br><span class="small muted">${[sp ? esc(echt) : '', p.handle ? `@${esc(p.handle)}` : ''].filter(Boolean).join(' · ')}</span></span></div>
        <div class="list"><button class="li" data-k="nick">${icon('edit')}<span class="grow ttl">${sp ? 'Spitzname ändern' : 'Spitzname geben'}</span></button>
          ${sp ? `<button class="li" data-k="nickdel">${icon('x')}<span class="grow ttl">Spitzname entfernen</span></button>` : ''}
          ${chatVerfuegbar() ? `<button class="li" data-k="chat">${icon('chat')}<span class="grow ttl">Chat öffnen</span></button>` : ''}
          <button class="li" data-k="remove">${icon('logout')}<span class="grow ttl" style="color:var(--err)">Aus Freunden entfernen</span></button></div></div>`, { title: 'Freund' });
      hydrateAvatars(sh.el);
      const neu = () => { data.profiles = profileMitSpitznamen(data.profiles); draw(); };
      sh.el.addEventListener('click', e => {
        const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return;
        sh.close();
        if (k === 'nick') spitznameSheet(id, { echt, handle: p.handle, onSaved: neu });
        if (k === 'nickdel') { store.setMeta('spitznamen', Object.fromEntries(Object.entries(store.meta('spitznamen', {}) || {}).filter(([x]) => x !== id))); neu(); toast('Spitzname entfernt.', { type: 'ok' }); }
        if (k === 'chat') chatMit(id);
        if (k === 'remove') entfernen(id);
      });
    },
    cfremove: b => entfernen(uidOf(b)),
    copyhandle: async () => {
      const h = s().handle || '';
      try { await navigator.clipboard.writeText(h); toast(`Benutzername „${h}“ kopiert.`, { type: 'ok' }); } catch { toast(`Dein Benutzername: ${h}`); }
    },
    sharehandle: async () => { try { await navigator.share({ text: `Finde mich bei STRIVON unter „Freunde“: ${s().handle}` }); } catch { /* abgebrochen */ } },
    newch: () => {
      const t = localDate();
      const freunde = Object.keys(data.profiles).filter(id => id !== me() && isFriend(id) && !blocked(id)).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'de'));
      const sh = openSheet(`<form class="stack">
        <div class="seg" role="group" aria-label="Zeitraum"><button type="button" data-z="woche" aria-pressed="true">Diese Woche</button><button type="button" data-z="monat" aria-pressed="false">Dieser Monat</button><button type="button" data-z="eigen" aria-pressed="false">Eigener Zeitraum</button></div>
        <div class="grid2"><label class="field"><span>Messgröße</span><select class="input" name="m">${Object.entries(CH_METRICS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label><label class="field"><span>Ziel (optional)</span><input class="input" name="g" type="number" min="0" max="10000000" placeholder="ohne = wer am meisten schafft"></label></div>
        <div class="grid2" data-eigen hidden><label class="field"><span>Start</span><input class="input" type="date" name="s" value="${t}"></label><label class="field"><span>Ende</span><input class="input" type="date" name="e" value="${addDays(t, 27)}"></label></div>
        <label class="field"><span>Titel</span><input class="input" name="t" maxlength="60" placeholder="z. B. Wer trainiert diese Woche am meisten?"></label>
        ${freunde.length ? `<div><p class="label">Freunde einladen</p><div class="list mot-pick">${freunde.map(id => `<label class="li">${av(id)}<span class="grow ttl">${esc(nameOf(id))}</span><input type="checkbox" name="inv" value="${esc(id)}"></label>`).join('')}</div>
          ${chatVerfuegbar() ? '<label class="switch" style="margin-top:8px"><span>Einladung auch als Chat-Nachricht schicken</span><input type="checkbox" name="msg" checked></label>' : ''}</div>` : ''}
        <p class="tiny">Challenges belohnen Beständigkeit, nie Gewichtsverlust oder Extreme. Am Ende gewinnt, wer am meisten geschafft hat.</p><button class="btn primary">Challenge starten</button></form>`, { title: 'Challenge' });
      hydrateAvatars(sh.el);
      const f = sh.el.querySelector('form'); let z = 'woche';
      f.querySelectorAll('[data-z]').forEach(b => b.onclick = () => { z = b.dataset.z; f.querySelectorAll('[data-z]').forEach(x => x.setAttribute('aria-pressed', x === b)); f.querySelector('[data-eigen]').hidden = z !== 'eigen'; });
      f.onsubmit = withNet(async e => {
        e.preventDefault(); const fd = new FormData(f);
        const zr = zeitraum(z, t) || { start: String(fd.get('s')), end: String(fd.get('e')) };
        const metric = fd.get('m'), target = Number(fd.get('g')) || 0;
        const titel = String(fd.get('t') || '').trim() || `${CH_METRICS[metric]} – ${z === 'woche' ? 'diese Woche' : z === 'monat' ? 'dieser Monat' : 'Challenge'}`;
        const invited = fd.getAll('inv').map(String).slice(0, 30);
        const ch = { id: uid('ch'), title: titel.slice(0, 60), metric, target, start: zr.start, end: zr.end, ...(invited.length ? { invited } : {}) };
        if (!ch.start || !ch.end || ch.end < ch.start) { toast('Ende vor Start.', { type: 'err' }); return; }
        await mutateOwn('challenges', d => ({ items: [ch, ...(d.items || [])].slice(0, 20) }));
        await mutateOwn('chparts', d => ({ joined: { ...(d.joined || {}), [`${net().me}/${ch.id}`]: { progress: myProgress(ch), updated: new Date().toISOString() } } }));
        if (invited.length && fd.get('msg')) {
          const text = `📣 Challenge: ${ch.title} (${ch.start} – ${ch.end}). Mach mit unter Freunde › Challenges!`;
          let n = 0;
          for (const id of invited) { try { const r = await chatNeu([id], ''); const { senden } = await import('../core/chatapi.js'); await senden(r.chat.id, text); n++; } catch { /* einzelner Fehler stoppt nicht */ } }
          if (n) toast(`Einladung an ${n} ${n === 1 ? 'Freund' : 'Freunde'} geschickt.`, { type: 'ok' });
        }
        sh.close(); load();
      });
    },
    chsieg: b => {
      const key = b.closest('[data-ch]').dataset.ch; const [o, id] = key.split('/'); const c = data.challenges[o]?.items.find(x => x.id === id); if (!c) return;
      const v = data.chparts[me()]?.joined?.[key]?.progress || 0;
      erfolgTeilen({ art: 'sieg', titel: c.title, zeilen: [`${fmtNum(v)} ${CH_METRICS[c.metric] || ''}`, `${c.start} – ${c.end}`] });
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
  const trefferHTML = list => list.map(t => {
    // Vornamen gibt es mehrfach: immer der eindeutige @Benutzername dabei; ein eigener Spitzname steht groß darüber
    const sp = spitzname(t.id), a = trefferAktion(t), sub = [sp ? esc(t.name) : '', t.handle ? `@${esc(t.handle)}` : '', t.mitglied ? '' : 'Noch nicht in der Community'].filter(Boolean).join(' · ');
    const knopf = a === 'chat' ? `<span class="cf-btns"><span class="pill cf-ok">${icon('check', 'width="12" height="12"')}Befreundet</span>${chatVerfuegbar() ? `<button class="btn small" data-act="cfchat">${icon('chat')}Chat</button>` : ''}</span>`
      : a === null ? '<span class="pill">Angefragt</span>'
      : a === 'accept' ? '<button class="btn small primary" data-act="accept">Annehmen</button>' : '<button class="btn small" data-act="add">Anfragen</button>';
    return `<div class="li static" data-uid="${esc(t.id)}" data-name="${esc(sp || t.name)}">${avatarHTML(t.id, t.name, t.avatar_v)}<span class="grow"><span class="ttl">${esc(sp || t.name)}</span><br><span class="sub">${sub}</span></span>${knopf}</div>`;
  }).join('');
  /** Einzelchat mit einem Freund öffnen (gibt es ihn schon, denselben). */
  async function chatMit(id, b) {
    if (b) b.disabled = true;
    try { const r = await chatNeu([id]); go(`chat/${r.chat.id}`); }
    catch (e) { if (b) b.disabled = false; toast(e?.message || 'Chat konnte nicht geöffnet werden.', { type: 'err' }); }
  }
  /** Suche im Reiter „Freunde“ beim Tippen: über den Server (entprellt, ältere Anfragen werden abgebrochen), sonst lokal. */
  function suchen(sofort = false) {
    const box = el.querySelector('#cf-res'); if (!box) return;
    const q = normSuche(suchQ); clearTimeout(suchT); suchAbort?.abort(); suchAbort = null;
    const vor = el.querySelector('#cf-vor'); if (vor) vor.hidden = q.length >= 2;
    box.classList.remove('cf-busy');
    if (q.length < 2) { ++suchNr; box.innerHTML = q.length === 1 ? '<p class="small muted cf-hint">Noch ein Buchstabe …</p>' : ''; return; }
    if (!serverSuche()) {
      const res = lokaleSuche(q, data?.profiles || {}, { me: me(), blocked: myS().blocked || [], friends: myS().friends || [], social: data?.social || {} });
      box.innerHTML = trefferHTML(res) || `<p class="small muted cf-leer">${esc(leerText(suchQ))}</p>`;
      hydrateAvatars(box); return;
    }
    const nr = ++suchNr;
    box.classList.add('cf-busy');
    if (!box.querySelector('.li')) box.innerHTML = '<p class="small muted cf-load"><span class="cf-spin" aria-hidden="true"></span>Suche …</p>';
    suchT = setTimeout(async () => {
      const ctl = suchAbort = new AbortController();
      try {
        const r = await freundeSuchen(q, { signal: ctl.signal }); if (nr !== suchNr || !box.isConnected) return;
        box.innerHTML = trefferHTML(r.treffer || []) || `<p class="small muted cf-leer">${esc(leerText(suchQ))}</p>`;
        hydrateAvatars(box);
      } catch (err) {
        if (nr === suchNr && box.isConnected && err?.code !== 'cancelled') box.innerHTML = `<p class="small muted">${esc(err?.message || 'Suche gerade nicht möglich.')}</p>`;
      } finally { if (nr === suchNr) box.classList.remove('cf-busy'); }
    }, sofort ? 0 : 250);
  }
  el.addEventListener('input', e => {
    if (e.target.id === 'cj-h') { const v = e.target.value; if (v.includes('@')) e.target.value = v.replace(/@/g, ''); return; } // Benutzername ohne @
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
  // Merken, dass man gegangen ist: dann trägt die App einen nicht automatisch wieder ein (Server und meta/social)
  if (standalone() && cap.server?.community && cap.uid) { try { await communityProfil('verlassen'); } catch { errs.push('server'); } }
  store.setMeta('social', { verlassen: true, verlassen_at: new Date().toISOString() });
  return errs;
}
