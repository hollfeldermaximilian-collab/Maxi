// Motivation unter Freunden (Oberfläche): Trainings-Serien (🔥 an Freunden und im Chat-Kopf), „Trainiert gerade“ mit
// Anfeuern 👍 (Freunde-Seite und Start), Erfolgs-Karten zum Teilen (Rekorde, Challenge-Siege) in Feed, Chat oder als Bild.
// Daten: Server /konto/motivation (motivation.py) – die App meldet nur Trainingstage (Datum), sichtbar ist nur die Zahl.
import { icon, esc, openSheet, toast } from '../ui.js';
import { call } from '../server.js';
import { cap, standalone } from '../platform.js';
import { doneSessions, activities } from '../app.js';
import { localDate } from '../core/util.js';
import { serienHinweis, trainingsTage, erfolgNachricht, rekordZeilen } from '../core/motivation.js';

export const motivationVerfuegbar = () => standalone() && !!cap.server?.community && !!cap.uid;

// ------------------------------------------------------------------ Serien
let stand = null, standAt = 0, laeuft = null, gemeldet = '';
const MELDE_KEY = 'strivon.mot.gemeldet';
try { gemeldet = sessionStorage.getItem(MELDE_KEY) || ''; } catch { /* */ }

async function tageMelden() {
  const heute = localDate(), tage = trainingsTage(doneSessions(), activities(), heute);
  const key = `${cap.uid}|${heute}|${tage.join(',')}`;
  if (key === gemeldet) return;
  await call('POST', 'motivation/tage', { tage, heute });
  gemeldet = key; try { sessionStorage.setItem(MELDE_KEY, key); } catch { /* */ }
}

/** Serien laden (höchstens jede Minute neu, außer force). Ohne Server/Konto: null. */
export function serienLaden(force = false) {
  if (!motivationVerfuegbar()) return Promise.resolve(null);
  if (!force && stand && Date.now() - standAt < 60000) return Promise.resolve(stand);
  if (laeuft) return laeuft;
  laeuft = (async () => {
    try {
      await tageMelden().catch(() => { });
      const r = await call('GET', `motivation?heute=${encodeURIComponent(localDate())}`);
      stand = { aus: !!r?.aus, byId: Object.fromEntries((r?.serien || []).map(s => [s.id, s])), neu: r?.anfeuern_neu || 0 };
      standAt = Date.now();
    } catch { /* offline: alte Werte behalten */ }
    laeuft = null;
    return stand;
  })();
  return laeuft;
}
export const serieVon = id => stand?.byId?.[id] || null;

/** 🔥-Marke für eine Person (leer ohne laufende Serie). */
export function serienMarke(id, name = '') {
  const s = serieVon(id);
  if (!s || !s.wochen) return '';
  return `<button type="button" class="mot-flame${s.ablauf ? ' warn' : ''}" data-mot="serie" data-uid="${esc(id)}" data-name="${esc(name)}" aria-label="Trainings-Serie mit ${esc(name)}: ${s.wochen} ${s.wochen === 1 ? 'Woche' : 'Wochen'}${s.ablauf === 'heute' ? ', läuft heute ab' : s.ablauf === 'bald' ? ', läuft bald ab' : ''}">${icon('flame', 'width="14" height="14"')}<b class="tnum">${s.wochen}</b>${s.ablauf ? '<i aria-hidden="true">!</i>' : ''}</button>`;
}

/** Klicks auf Motivations-Knöpfe in `root` (einmal je Element). */
function binden(root) {
  if (root.__mot) return; root.__mot = true;
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-mot]'); if (!b || !root.contains(b)) return;
    e.preventDefault(); e.stopPropagation();
    const k = b.dataset.mot;
    if (k === 'serie') serieSheet(b.dataset.uid, b.dataset.name || 'dein Freund');
    else if (k === 'cheer') anfeuern(b.dataset.uid, b);
    else if (k === 'serieninfo') serieSheet(null, '');
  });
}

/** Freundes-Zeilen ([data-uid] mit .ttl) um 🔥 ergänzen – sofort aus dem Zwischenstand, nach dem Laden noch einmal. */
export function dekorieren(root, nameOf = () => '') {
  if (!root || !motivationVerfuegbar()) return;
  binden(root);
  const malen = () => root.querySelectorAll('.li[data-uid] .ttl').forEach(t => {
    const id = t.closest('[data-uid]').dataset.uid, m = serienMarke(id, nameOf(id));
    t.querySelector('.mot-flame')?.remove();
    if (m) t.insertAdjacentHTML('beforeend', ` ${m}`);
  });
  malen();
  serienLaden().then(() => { if (root.isConnected) malen(); });
}

/** Chat-Kopf (Einzelchat): 🔥 und Hinweis, wenn die Serie abzulaufen droht. */
export function chatKopf(root, uid, name) {
  if (!root || !uid || !motivationVerfuegbar()) return;
  binden(root);
  const malen = () => {
    const t = root.querySelector('.chat-title'); if (!t) return;
    t.querySelector('.mot-flame')?.remove();
    const m = serienMarke(uid, name); if (m) t.insertAdjacentHTML('beforeend', ` ${m}`);
  };
  malen();
  serienLaden().then(() => { if (root.isConnected) malen(); });
}

function serieSheet(uid, name) {
  const s = uid ? serieVon(uid) : null, aus = !!stand?.aus;
  const tick = v => v ? `<span class="mot-ok">${icon('check', 'width="14" height="14"')}</span>` : '<span class="mot-no">–</span>';
  const sh = openSheet(`<div class="stack">
    ${s ? `<div class="mot-hero${s.ablauf ? ' warn' : ''}"><span class="mot-hero-ic">${icon('flame', 'width="34" height="34"')}</span><div><b class="tnum">${s.wochen}</b><span>${s.wochen === 1 ? 'Woche' : 'Wochen'} in Folge mit ${esc(name)}</span></div></div>
      <div class="list"><div class="li static"><span class="grow">Du diese Woche</span>${tick(s.diese_woche?.ich)}</div><div class="li static"><span class="grow">${esc(name)} diese Woche</span>${tick(s.diese_woche?.du)}</div></div>
      <p class="small${s.ablauf ? ' mot-warn' : ''}">${esc(serienHinweis(s, name))}</p>` : ''}
    <div class="card tight"><p class="small"><b>So zählt die Serie:</b> Jede Kalenderwoche (Mo–So), in der ihr <b>beide</b> mindestens einmal trainiert habt, zählt eine Woche dazu. Ruhetage sind also kein Problem. Hat einer von euch bis Sonntag nicht trainiert, fängt die Serie neu an.</p>
      <p class="tiny muted" style="margin-top:6px">Geteilt wird nur, an welchen Tagen du trainiert hast (ohne Inhalte), und sichtbar ist nur die Serien-Zahl – nur für gegenseitige Freunde.</p></div>
    <label class="switch"><span>Trainings-Serien mit Freunden</span><input type="checkbox" id="mot-an" ${aus ? '' : 'checked'}></label></div>`, { title: 'Trainings-Serie' });
  sh.el.querySelector('#mot-an').onchange = async e => {
    const an = e.target.checked;
    try { await call('POST', 'motivation/aus', { aus: !an }); gemeldet = ''; await serienLaden(true); toast(an ? 'Serien sind an.' : 'Serien sind aus – deine Trainingstage wurden gelöscht.', { type: 'ok' }); }
    catch (err) { e.target.checked = !an; toast(err?.message || 'Nicht gespeichert.', { type: 'err' }); }
  };
}

// ------------------------------------------------------------------ Trainiert gerade + Anfeuern
const AKTIV_MS = 3 * 3600000;
/** Wer von den Freunden gerade trainiert (live-Dokumente, höchstens 3 h alt). */
export function liveAktiv(live, { me, isFriend, blocked }) {
  const now = Date.now();
  return Object.values(live || {}).filter(l => l?.active && l.uid !== me && isFriend(l.uid) && !blocked(l.uid) && now - Date.parse(l.updated_at) < AKTIV_MS);
}
const vorMin = iso => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 1 ? 'gerade' : `seit ${m} min`; };

/** Karte „Trainiert gerade“ mit Anfeuern-Knopf. */
export function liveKarteHTML(liste, nameOf, { link = false } = {}) {
  if (!liste.length) return '';
  return `<div class="card tight mot-live"><p class="kicker"><span class="mot-dot" aria-hidden="true"></span>TRAINIERT GERADE</p>
    <div class="list">${liste.map(l => `<div class="li static mot-live-row" data-uid="${esc(l.uid)}"><span class="grow"><span class="ttl">${esc(nameOf(l.uid))}</span><br><span class="sub">${esc(l.title || 'Training')}${l.sets_done != null ? ` · ${l.sets_done} Sätze` : ''} · ${vorMin(l.started_at || l.updated_at)}</span></span>
      ${motivationVerfuegbar() ? `<button type="button" class="btn small mot-cheer" data-mot="cheer" data-uid="${esc(l.uid)}" aria-label="${esc(nameOf(l.uid))} anfeuern">👍 Anfeuern</button>` : ''}</div>`).join('')}</div>
    ${link ? '<a class="linkbtn tiny" href="#community/friends">Zu den Freunden</a>' : ''}</div>`;
}

const gefeuert = new Map();
async function anfeuern(uid, btn) {
  if (!uid) return;
  if (Date.now() - (gefeuert.get(uid) || 0) < 120000) { toast('Schon angefeuert – gleich wieder möglich.'); return; }
  btn && (btn.disabled = true);
  try {
    await call('POST', 'motivation/anfeuern', { an: uid });
    gefeuert.set(uid, Date.now());
    if (btn) { btn.textContent = '👍 Angefeuert'; btn.classList.add('done'); }
    toast('Angefeuert 👍', { type: 'ok' });
  } catch (e) { btn && (btn.disabled = false); toast(e?.message || 'Nicht gesendet.', { type: 'err' }); }
  setTimeout(() => { if (btn?.isConnected) { btn.disabled = false; btn.textContent = '👍 Anfeuern'; btn.classList.remove('done'); } }, 120000);
}

let abgeholt = 0;
/** Während des Trainings (aus updateLive): neue Anfeuerungen holen und als Hinweis zeigen. */
export async function anfeuernPruefen() {
  if (!motivationVerfuegbar() || Date.now() - abgeholt < 40000) return;
  abgeholt = Date.now();
  try {
    const r = await call('POST', 'motivation/anfeuern/abholen', {});
    const l = r?.anfeuern || [];
    if (!l.length) return;
    const namen = [...new Set(l.map(x => x.name).filter(Boolean))];
    toast(namen.length === 1 ? `${namen[0]} feuert dich an 👍` : `${namen.slice(0, -1).join(', ')} und ${namen.at(-1)} feuern dich an 👍`, { type: 'ok', ms: 6000 });
    try { navigator.vibrate?.(60); } catch { /* */ }
  } catch { /* still */ }
}

// Start: „Trainiert gerade“ als Karte (aus den geteilten live-/social-/profiles-Dokumenten)
let startHTML = '', startAt = 0;
export const liveStartSlot = () => `<div data-mot-live>${startHTML}</div>`;
async function liveStartLaden() {
  const db = cap.db, me = cap.uid; if (!db || !me) return '';
  const get = c => Promise.race([db.collection(c).get(), new Promise((_, r) => setTimeout(() => r(new Error('Zeit')), 8000))])
    .then(s => Object.fromEntries(s.docs.map(d => [d.id, d.data()])));
  const live = await get('live');
  if (!Object.values(live).some(l => l?.active && l.uid !== me)) return '';
  const [social, profiles] = await Promise.all([get('social'), get('profiles')]);
  const mine = social[me] || {};
  const isFriend = id => (mine.friends || []).includes(id) && (social[id]?.friends || []).includes(me);
  const blocked = id => (mine.blocked || []).includes(id);
  return liveKarteHTML(liveAktiv(live, { me, isFriend, blocked }), id => profiles[id]?.display_name || 'Freund', { link: true });
}
/** Startseite: Karte füllen und jede Minute auffrischen. Gibt die Abmeldefunktion zurück. */
export function mountLiveStart(el) {
  if (!motivationVerfuegbar()) return () => { };
  binden(el);
  let stop = false;
  const fill = async () => {
    if (stop) return;
    if (Date.now() - startAt > 50000) { try { startHTML = await liveStartLaden(); startAt = Date.now(); } catch { /* */ } }
    const slot = el.querySelector('[data-mot-live]'); if (slot && slot.innerHTML !== startHTML) slot.innerHTML = startHTML;
  };
  fill();
  const t = setInterval(fill, 60000);
  return () => { stop = true; clearInterval(t); };
}

// ------------------------------------------------------------------ Erfolge teilen
const ERFOLG = { rekord: ['trophy', 'NEUE BESTLEISTUNG'], sieg: ['trophy', 'CHALLENGE GEWONNEN'], serie: ['flame', 'TRAININGS-SERIE'], abzeichen: ['trophy', 'NEUES ABZEICHEN'] };

/** Karte im Feed und in der Vorschau. e = { art, titel, zeilen[] } */
export function erfolgKarteHTML(e) {
  const [ic, kick] = ERFOLG[e.art] || ERFOLG.rekord;
  return `<div class="mot-card mot-${esc(e.art || 'rekord')}"><span class="mot-card-ic">${icon(ic, 'width="26" height="26"')}</span><p class="kicker">${kick}</p>${e.titel ? `<h3>${esc(e.titel)}</h3>` : ''}${(e.zeilen || []).map(z => `<p>${esc(z)}</p>`).join('')}<span class="mot-card-brand">STRIVON</span></div>`;
}

function erfolgBild(e) {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1080;
  const g = c.getContext('2d'), css = getComputedStyle(document.documentElement);
  const acc = css.getPropertyValue('--accent').trim() || '#2bd46a';
  g.fillStyle = '#0d0f0e'; g.fillRect(0, 0, 1080, 1080);
  g.fillStyle = acc; g.fillRect(0, 0, 1080, 16);
  g.beginPath(); g.arc(900, 220, 300, 0, Math.PI * 2); g.globalAlpha = 0.12; g.fill(); g.globalAlpha = 1;
  g.fillStyle = acc; g.font = '700 40px system-ui, sans-serif'; g.fillText((ERFOLG[e.art] || ERFOLG.rekord)[1], 90, 200);
  g.fillStyle = '#ffffff'; g.font = '800 76px system-ui, sans-serif';
  const wrap = (txt, y, size, max = 900) => { g.font = `${size >= 60 ? 800 : 500} ${size}px system-ui, sans-serif`; let line = ''; for (const w of String(txt).split(' ')) { if (g.measureText(line + w).width > max && line) { g.fillText(line.trim(), 90, y); y += size * 1.25; line = ''; } line += `${w} `; } g.fillText(line.trim(), 90, y); return y + size * 1.4; };
  let y = 320;
  if (e.titel) y = wrap(e.titel, y, 76);
  g.fillStyle = '#d8dcd9';
  for (const z of (e.zeilen || []).slice(0, 5)) y = wrap(z, y, 46);
  g.fillStyle = acc; g.font = '800 44px system-ui, sans-serif'; g.fillText('STRIVON', 90, 990);
  return new Promise(res => c.toBlob(b => res(b), 'image/png'));
}

/** Teilen-Fenster: Vorschau der Karte, dann Feed, Chat (auch Gruppen) oder als Bild. */
export async function erfolgTeilen(e) {
  const chats = await (async () => { try { const m = await import('../core/chatapi.js'); return m.chatVerfuegbar() ? (await m.chats())?.chats || [] : []; } catch { return []; } })();
  const community = await import('./community.js');
  const sh = openSheet(`<div class="stack">${erfolgKarteHTML(e)}
    <div class="row" style="flex-wrap:wrap;gap:8px">
      ${community.joined?.() ? `<button class="btn primary" data-feed>${icon('users')}Im Feed teilen</button>` : ''}
      ${chats.length ? `<button class="btn" data-chat>${icon('chat')}In einen Chat</button>` : ''}
      <button class="btn ghost" data-bild>${icon('share')}Als Bild</button></div>
    <p class="tiny muted">Im Feed sehen es deine Freunde. Im Chat nur die Mitglieder des Chats.</p></div>`, { title: 'Mit Freunden teilen' });
  sh.el.querySelector('[data-feed]')?.addEventListener('click', async () => {
    try { await community.publishPost({ type: 'erfolg', art: e.art, titel: e.titel || '', zeilen: (e.zeilen || []).slice(0, 5), text: '' }); sh.close(); toast('Im Feed geteilt.', { type: 'ok' }); }
    catch (err) { toast(err?.message || 'Nicht geteilt.', { type: 'err' }); }
  });
  sh.el.querySelector('[data-chat]')?.addEventListener('click', async () => {
    let profiles = {};
    try { profiles = Object.fromEntries((await cap.db.collection('profiles').get()).docs.map(d => [d.id, d.data()])); } catch { /* ohne Namen */ }
    const { chatTitle } = await import('../core/chat.js');
    const nameOf = id => profiles[id]?.display_name || 'Freund';
    const p = openSheet(`<div class="list">${chats.slice(0, 40).map(c => `<button class="li" data-cid="${esc(c.id)}"><span class="grow ttl">${esc(chatTitle(c, cap.uid, nameOf))}</span>${icon('send')}</button>`).join('')}</div>`, { title: 'An wen?' });
    p.el.addEventListener('click', async ev => {
      const b = ev.target.closest('[data-cid]'); if (!b) return;
      try { const m = await import('../core/chatapi.js'); await m.senden(b.dataset.cid, erfolgNachricht(e)); p.close(); sh.close(); toast('Gesendet.', { type: 'ok' }); }
      catch (err) { toast(err?.message || 'Nicht gesendet.', { type: 'err' }); }
    });
  });
  sh.el.querySelector('[data-bild]')?.addEventListener('click', async () => {
    const blob = await erfolgBild(e); if (!blob) return;
    const file = new File([blob], 'strivon-erfolg.png', { type: 'image/png' });
    try {
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text: erfolgNachricht(e) }); return; }
    } catch { return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
}

const FRAGEN_KEY = 'strivon.mot.rekordFragen';
/** Nach dem Training mit neuen Rekorden: „Mit Freunden teilen?“ (abschaltbar). */
export function rekordFragen(titel, prs) {
  const zeilen = rekordZeilen(prs);
  if (!zeilen.length) return;
  try { if (localStorage.getItem(FRAGEN_KEY) === 'aus') return; } catch { /* */ }
  toast(`🏆 Neue Bestleistung! Mit Freunden teilen?`, { ms: 8000, action: { label: 'Teilen', run: () => erfolgTeilen({ art: 'rekord', titel, zeilen }) } });
}
export const rekordFragenAus = aus => { try { aus ? localStorage.setItem(FRAGEN_KEY, 'aus') : localStorage.removeItem(FRAGEN_KEY); } catch { /* */ } };
