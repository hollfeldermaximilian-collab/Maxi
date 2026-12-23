// Ein Chat (#chat/<id>): Nachrichten, Einmal-Fotos, Melden & Blockieren. Nur gegenseitige Freunde können miteinander
// schreiben – das prüft der Server. Abruf beim Öffnen und alle 10 s, solange der Chat sichtbar offen ist.
import { icon, esc, toast, openSheet, confirmDialog, promptDialog, haptic } from '../ui.js';
import { cap, native } from '../platform.js';
import { go } from '../main.js';
import * as api from '../core/chatapi.js';
import { chatTitle, fotoStatus, mergeMessages, zeitLabel, tagLabel, toBase64, MAX_TEXT, REAKTIONEN, DAUMEN, reaktionUmschalten, reaktionAnwenden, reaktionChips, meineReaktion, gleicheReaktion, zitatText, gruppenAvatarHTML, fotosZuerst } from '../core/chat.js';
import { chatInfo } from './chatgruppe.js';
import { avatarHTML, hydrateAvatars } from './avatar.js';
import { einmalFotoAufnehmen, einmalFotoZeigen, HINWEIS_BROWSER } from './einmalfoto.js';
import { chatMedien } from './chatmedien.js';
import { readColl, blockieren, joined } from './community.js';
import { spitznameSheet, profileMitSpitznamen } from './spitzname.js';

const POLL_MS = 10000;
const NICHT_VERFUEGBAR = 'Dieser Chat ist nicht mehr verfügbar. Schreiben geht nur unter Freunden, die sich gegenseitig hinzugefügt haben.';
const back = `<a class="back" href="#community/chats">${icon('left', 'width="16" height="16"')}Chats</a>`;

export function chatView(el, id) {
  if (!api.chatVerfuegbar() || !id) {
    el.innerHTML = `${back}<div class="empty">${icon('chat')}<p>Chats gibt es mit STRIVON-Konto, sobald dein Server sie anbietet.</p></div>`;
    return;
  }
  if (!joined()) { // Chatten erst nach Zustimmung zu den Community-Regeln
    el.innerHTML = `${back}<div class="empty">${icon('users')}<p>Bevor du chattest, bestätige bitte einmal die Community-Regeln.</p><a class="btn primary" href="#community">Zu den Regeln</a></div>`;
    return;
  }
  let chat = null, msgs = [], profiles = {}, social = {}, err = null, gone = false, more = false, timer = 0, stopped = false, busy = false, lastRead = null, sig = '';
  let antwortAuf = null; // Nachricht, auf die gerade geantwortet wird (Zitat über dem Eingabefeld)
  const me = () => cap.uid;
  const nameOf = u => (u === me() ? 'Du' : profiles[u]?.display_name || 'Unbekannt');
  const myBlocked = () => social[me()]?.blocked || [];
  const others = () => (chat?.mitglieder || []).filter(u => u !== me());
  const $ = q => el.querySelector(q);
  // Sprachnachrichten, Emojis/Sticker/GIFs, Pläne, behaltene Fotos (views/chatmedien.js)
  const medien = chatMedien({ el, chatId: id, add: m => add(m), me, nameOf, entfernen: m => { msgs = msgs.filter(x => x.id !== m.id); sig = JSON.stringify(msgs); drawList(); },
    antwort: () => antwortAuf, nachSenden: () => setReply(null) });

  // ---------------------------------------------------------------- Zeichnen
  function frame() {
    const grp = chat.art === 'gruppe';
    const o = others();
    const keep = $('[data-compose] textarea')?.value || '';
    el.innerHTML = `<div class="chat-view">${back}
      <header class="chat-head"><h1 class="sr-only">${esc(chatTitle(chat, me(), nameOf))}</h1><button type="button" class="chat-head-btn" data-act="info" aria-label="${esc(chatTitle(chat, me(), nameOf))} – ${grp ? 'Gruppeninfo öffnen' : 'Infos öffnen'}">${grp ? gruppenAvatarHTML(chat.bild, '', icon('users')) : avatarHTML(o[0], nameOf(o[0]), profiles[o[0]]?.avatar_v)}
        <span class="grow"><span class="chat-title">${esc(chatTitle(chat, me(), nameOf))}${chat.stumm ? ` <span class="chat-mute" title="stumm">${icon('belloff', 'width="14" height="14"')}</span>` : ''}</span><span class="tiny">${grp ? esc([...o.map(nameOf), 'Du'].join(', ')) : 'Tippen für Infos'}</span></span></button>
        <button class="btn icon ghost" data-act="menu" aria-label="Chat-Optionen">${icon('more')}</button></header>
      <div class="chat-msgs" aria-live="polite"></div>
      <div class="chat-reply" data-reply hidden></div>
      <form class="chat-compose" data-compose>
        <button type="button" class="btn icon" data-act="cam" aria-label="Foto aufnehmen und senden">${icon('camera')}</button>${medien.vorText()}
        <textarea class="input" rows="1" maxlength="${MAX_TEXT}" placeholder="Nachricht" aria-label="Nachricht"></textarea>${medien.nachText()}
        <button class="btn icon primary" aria-label="Senden">${icon('send')}</button></form></div>`;
    if (!grp && o[0]) import('./motivation.js').then(m => m.chatKopf(el, o[0], nameOf(o[0]))).catch(() => { }); // 🔥 Trainings-Serie
    hydrateAvatars(el);
    if (keep) $('[data-compose] textarea').value = keep;
    if (antwortAuf) setReply(antwortAuf, false);
  }

  function msgHTML(m, prev) {
    const day = !prev || tagLabel(prev.zeit) !== tagLabel(m.zeit) ? `<p class="cm-day">${esc(tagLabel(m.zeit))}</p>` : '';
    if (m.art === 'info') return `${day}<p class="cm-info">${esc(m.text)}</p>`;
    const mine = m.von === me(), grp = chat.art === 'gruppe';
    const first = !!day || !prev || prev.von !== m.von || prev.art === 'info';
    const name = grp && !mine && first ? `<span class="cm-name">${esc(nameOf(m.von))}</span>` : '';
    const av = grp && !mine ? (first ? avatarHTML(m.von, nameOf(m.von), profiles[m.von]?.avatar_v, 'sm') : '<span class="avatar sm ghost" aria-hidden="true"></span>') : '';
    const t = `<span class="cm-t">${esc(zeitLabel(m.zeit))}</span>`;
    let body;
    if (m.art === 'foto') {
      const st = fotoStatus(m, me(), chat.mitglieder);
      body = `<button class="cm-foto st-${st.state}" data-act="${st.offen ? 'foto' : 'msg'}" aria-label="${esc(st.text)}">${icon('camera')}<span>${esc(st.text)}</span></button>`;
    } else body = medien.body(m) || `<div class="cm-bub${medien.grossEmoji(m) ? ' cm-emoji' : ''}" data-act="msg" role="button" tabindex="0">${esc(m.text)}</div>`;
    // Zitat (Antwort) und Reaktionen gelten für jede Nachrichtenart; die Blase selbst steckt in .cm-body (Gesten)
    const z = zitatText(m.antwort, me(), nameOf);
    const quote = z ? `<button type="button" class="cm-quote" data-act="quote" data-ref="${esc(m.antwort.id)}"${m.antwort.von ? '' : ' disabled'}>${icon('reply', 'width="12" height="12"')}<span class="grow"><b>${esc(z.wer || 'Antwort')}</b><span>${esc(z.text)}</span></span></button>` : '';
    const rx = reaktionChips(m.reaktionen, me());
    const rxs = rx.length ? `<div class="cm-rx">${rx.map(r => `<button type="button" class="cm-rxc${r.mine ? ' mine' : ''}" data-act="rxwho" data-e="${esc(r.emoji)}" aria-label="${esc(r.emoji)} ${r.n}${r.mine ? ', auch von dir' : ''} – wer hat reagiert?">${r.emoji}<span>${r.n}</span></button>`).join('')}</div>` : '';
    return `${day}<div class="cm${mine ? ' me' : ''}${first ? ' first' : ''}" data-mid="${esc(m.id)}">${av}<div class="cm-col">${name}${quote}<div class="cm-body" data-hold>${body}</div>${rxs}${t}</div></div>`;
  }

  function drawList(toBottom = false) {
    const list = $('.chat-msgs'); if (!list) return;
    const atBottom = toBottom || list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    const shown = msgs.filter(m => !myBlocked().includes(m.von));
    list.innerHTML = `${more ? '<button class="btn small ghost chat-older" data-act="older">Ältere Nachrichten</button>' : ''}
      ${native() ? '' : `<p class="chat-hint">${icon('info', 'width="12" height="12"')} ${esc(HINWEIS_BROWSER)}</p>`}
      ${shown.length ? shown.map((m, i) => msgHTML(m, shown[i - 1])).join('') : `<p class="chat-empty">Noch keine Nachrichten. Schreib etwas oder schick ein Einmal-Foto.<br><span class="tiny">Doppeltippen auf eine Nachricht = 👍 · lange drücken = reagieren, antworten und mehr · nach rechts wischen = antworten</span></p>`}`;
    hydrateAvatars(list); medien.hydrate(list);
    if (atBottom) list.scrollTop = list.scrollHeight;
  }

  function draw() {
    if (err) { el.innerHTML = `${back}<div class="empty">${icon('chat')}<p>${esc(err)}</p>${gone ? '<a class="btn" href="#community/chats">Zu den Chats</a>' : '<button class="btn" data-act="retry">Erneut versuchen</button>'}</div>`; return; }
    if (!chat) { el.innerHTML = `${back}<p class="small muted">Chat wird geladen …</p>`; return; }
    if (!$('.chat-view')) frame();
    drawList(true);
  }

  // ---------------------------------------------------------------- Laden, Abruf, gelesen
  async function load() {
    err = null; gone = false;
    try {
      const [list, p, s] = await Promise.all([api.chats(), readColl('profiles').catch(() => ({})), readColl('social').catch(() => ({}))]);
      profiles = p; social = s;
      chat = (list.chats || []).find(c => c.id === id) || null;
      if (!chat) { err = NICHT_VERFUEGBAR; gone = true; draw(); return; }
      const r = await api.nachrichten(id);
      msgs = mergeMessages([], r.nachrichten); more = (r.nachrichten || []).length >= 50; sig = JSON.stringify(msgs);
      draw(); markRead();
      fotosZuerstZeigen();
    } catch (e) { err = e?.message || 'Chat konnte nicht geladen werden.'; draw(); }
    schedule();
  }
  /** Aus der Chatliste mit wartenden Einmal-Fotos geöffnet: erst die Fotos (nacheinander, Tippen = nächstes), dann der Chat. */
  async function fotosZuerstZeigen() {
    if (!fotosZuerst.has(id)) return;
    fotosZuerst.delete(id);
    for (const fid of chat?.neue_fotos || []) {
      if (stopped) return;
      const m = msgs.find(x => String(x.id) === String(fid)) || { id: fid, von: null, art: 'foto', foto: { id: fid } };
      if (m.foto && m.foto.kann_oeffnen === false && m.foto.status !== 'neu') continue;
      if (!await openFoto(m, el.querySelector(`[data-mid="${CSS.escape(String(fid))}"] .cm-foto`))) break;
    }
  }
  function schedule() { clearTimeout(timer); if (!stopped && !err) timer = setTimeout(refresh, POLL_MS); }
  async function refresh() {
    if (stopped) return;
    if (!document.hidden && chat) {
      try {
        const r = await api.nachrichten(id);
        const neuInfo = (r.nachrichten || []).some(m => m.art === 'info' && !byId(m.id));
        msgs = mergeMessages(msgs, r.nachrichten);
        if (neuInfo) { // Gruppe geändert (Name, Bild, Mitglieder, Admins): Kopf neu laden
          const c = ((await api.chats().catch(() => null))?.chats || []).find(x => x.id === id);
          if (c) { chat = c; if (!busy) { frame(); sig = ''; } }
        }
        const s = JSON.stringify(msgs);
        if (s !== sig) { sig = s; if (!busy) drawList(); markRead(); }
      } catch (e) { if (e?.status === 403 || e?.status === 404) { err = NICHT_VERFUEGBAR; gone = true; draw(); return; } }
    }
    schedule();
  }
  const onVis = () => { if (!document.hidden) { clearTimeout(timer); refresh(); } };
  document.addEventListener('visibilitychange', onVis);
  function markRead() {
    const last = [...msgs].reverse().find(m => m.von !== me());
    if (!last || last.id === lastRead) return;
    lastRead = last.id;
    api.gelesen(id, last.id).then(() => api.pruefeUngelesen(true)).catch(() => { lastRead = null; });
  }
  const add = m => { if (!m) return; msgs = mergeMessages(msgs, [m]); sig = JSON.stringify(msgs); drawList(true); };

  // ---------------------------------------------------------------- Aktionen
  async function sendText() {
    const ta = $('textarea'); const text = ta.value.trim(); if (!text || busy) return;
    busy = true; $('[data-compose] .primary').disabled = true;
    try { add((await api.senden(id, text.slice(0, MAX_TEXT), antwortAuf?.id)).nachricht); ta.value = ''; ta.style.height = ''; setReply(null); }
    catch (e) { toast(e?.message || 'Nicht gesendet.', { type: 'err' }); }
    finally { busy = false; const b = $('[data-compose] .primary'); if (b) b.disabled = false; ta.focus(); }
  }
  async function sendFoto() {
    if (busy) return;
    const r = await einmalFotoAufnehmen(); if (!r || stopped) return;
    busy = true; const cam = $('[data-act=cam]'); cam?.classList.add('loading'); if (cam) cam.disabled = true;
    try { const behalten = r.modus === 'behalten'; add((await (behalten ? medien.bildSenden(r) : api.fotoSenden(id, r.blob, r.dauer))).nachricht); toast(behalten ? 'Foto gesendet.' : 'Einmal-Foto gesendet.', { type: 'ok' }); }
    catch (e) { toast(e?.message || 'Foto nicht gesendet.', { type: 'err' }); }
    finally { busy = false; cam?.classList.remove('loading'); if (cam) cam.disabled = false; }
  }
  async function openFoto(m, btn) {
    if (busy) return false; busy = true; btn?.classList.add('loading');
    let got = null;
    try { got = await api.fotoOeffnen(m.foto.id); }
    catch (e) {
      busy = false; btn?.classList.remove('loading');
      toast(e?.status === 410 ? 'Dieses Einmal-Foto ist nicht mehr verfügbar.' : e?.message || 'Foto konnte nicht geöffnet werden.', { type: 'err' });
      refresh(); return e?.status === 410; // abgelaufen: beim Durchblättern mit dem nächsten weitermachen
    }
    m.foto = { ...m.foto, kann_oeffnen: false, angesehen_von: [...new Set([...(m.foto.angesehen_von || []), me()])] };
    let shot = false;
    try {
      const r = await einmalFotoZeigen({ bytes: got.bytes, type: got.type, dauer: m.foto.dauer ?? got.dauer ?? 0, name: m.von ? nameOf(m.von) : 'Freund', onScreenshot: () => {
        if (shot) return; shot = true;
        m.foto.screenshot_von = [...new Set([...(m.foto.screenshot_von || []), me()])];
        api.screenshotMelden(m.foto.id).catch(() => {});
      } });
      if (r.gemeldet) {
        const grund = await promptDialog('Warum meldest du dieses Foto?', '', { ok: 'Melden', title: 'Foto melden' });
        if (grund?.trim()) { await api.melden(m.id, grund.trim().slice(0, 300), toBase64(got.bytes)); toast('Gemeldet – die Moderation sieht das Foto. Du kannst die Person zusätzlich blockieren.', { type: 'ok', ms: 6000 }); }
      }
    } catch (e) { toast(e?.message || 'Foto konnte nicht angezeigt werden.', { type: 'err' }); }
    finally { got.bytes.fill(0); got = null; busy = false; sig = JSON.stringify(msgs); drawList(); }
    return true;
  }
  // ---------------------------------------------------------------- Reaktionen, Antworten
  const byId = mid => msgs.find(x => String(x.id) === String(mid));
  async function react(m, emoji, pop = false) {
    const cur = byId(m.id) || m, before = cur.reaktionen || {};
    cur.reaktionen = reaktionAnwenden(before, me(), emoji); sig = JSON.stringify(msgs); drawList();
    if (pop && emoji) el.querySelector(`[data-mid="${CSS.escape(String(m.id))}"] .cm-rxc.mine`)?.classList.add('pop');
    try { const r = await api.reagieren(m.id, emoji); (byId(m.id) || cur).reaktionen = r.reaktionen || {}; }
    catch (e) { (byId(m.id) || cur).reaktionen = before; toast(e?.message || 'Reaktion nicht gespeichert.', { type: 'err' }); }
    sig = JSON.stringify(msgs); drawList();
  }
  function rxWho(m) {
    const rx = m.reaktionen || {}, mineE = meineReaktion(rx, me());
    const rows = Object.entries(rx).flatMap(([e, us]) => (us || []).map(u => [e, u]));
    const sh = openSheet(`<div class="list">${rows.map(([e, u]) => `<div class="li static">${avatarHTML(u, nameOf(u), profiles[u]?.avatar_v, 'sm')}<span class="grow">${esc(nameOf(u))}</span><span class="cm-rxwho-e">${e}</span></div>`).join('')}</div>
      ${mineE ? `<button class="btn ghost" data-un style="margin-top:10px">Deine Reaktion ${mineE} entfernen</button>` : ''}`, { title: `Reaktionen · ${rows.length}` });
    hydrateAvatars(sh.el);
    sh.el.querySelector('[data-un]')?.addEventListener('click', () => { sh.close(); react(m, null); });
  }
  const vorschauText = m => m.art === 'text' ? m.text : m.art === 'foto' ? 'Einmal-Foto' : (medien.vorschau(m) || m.vorschau || m.text || 'Nachricht');
  function setReply(m, focus = true) {
    antwortAuf = m || null;
    const bar = $('[data-reply]'); if (!bar) return;
    if (!m) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.innerHTML = `${icon('reply', 'width="16" height="16"')}<span class="grow"><b>Antwort an ${esc(m.von === me() ? 'dich' : nameOf(m.von))}</b><span>${esc(String(vorschauText(m) || '').slice(0, 140))}</span></span>
      <button type="button" class="btn icon small ghost" data-act="unreply" aria-label="Antwort abbrechen">${icon('x')}</button>`;
    bar.hidden = false;
    if (focus) $('[data-compose] textarea')?.focus();
  }
  async function jumpTo(ref) {
    for (let i = 0; i < 4 && !byId(ref) && more; i++) await older();
    const node = el.querySelector(`[data-mid="${CSS.escape(String(ref))}"]`);
    if (!node) { toast('Die ursprüngliche Nachricht ist nicht mehr da.'); return; }
    node.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    node.classList.remove('flash'); void node.offsetWidth; node.classList.add('flash');
  }

  function msgMenu(m) {
    if (!m || m.art === 'info') return;
    const mine = m.von === me(), cur = meineReaktion(m.reaktionen, me());
    const acts = [
      ['reply', 'reply', 'Antworten'],
      ...(m.art === 'text' ? [['copy', 'copy', 'Text kopieren']] : []),
      ...(mine ? [['del', 'trash', 'Nachricht löschen']] : [['report', 'flag', 'Melden'], ['block', 'shield', `${nameOf(m.von)} blockieren`]])
    ];
    const sh = openSheet(`<div class="cm-rxbar" role="group" aria-label="Reagieren">${REAKTIONEN.map(e => { const on = !!cur && gleicheReaktion(cur, e); return `<button type="button" class="cm-rxpick${on ? ' on' : ''}" data-rx="${e}" aria-pressed="${on}" aria-label="${on ? `Reaktion ${e} entfernen` : `Mit ${e} reagieren`}">${e}</button>`; }).join('')}</div>
      <div class="list">${acts.map(([k, ic, l]) => `<button class="li" data-k="${k}">${icon(ic)}<span class="grow ttl">${esc(l)}</span></button>`).join('')}</div>`, { title: 'Nachricht' });
    sh.el.onclick = async e => {
      const rx = e.target.closest('[data-rx]')?.dataset.rx;
      if (rx) { sh.close(); react(m, reaktionUmschalten(m.reaktionen, me(), rx), true); return; }
      const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return;
      sh.close();
      try {
        if (k === 'reply') setReply(m);
        if (k === 'copy') { await navigator.clipboard?.writeText(m.text); toast('Kopiert.', { type: 'ok' }); }
        if (k === 'del') { await api.nachrichtLoeschen(m.id); msgs = msgs.filter(x => x.id !== m.id); sig = JSON.stringify(msgs); drawList(); }
        if (k === 'report') {
          const grund = await promptDialog('Warum meldest du diese Nachricht?', '', { ok: 'Melden', title: 'Melden' });
          if (grund?.trim()) { await api.melden(m.id, grund.trim().slice(0, 300), await medien.meldeBytes(m)); toast('Gemeldet. Du kannst die Person zusätzlich blockieren.', { type: 'ok' }); }
        }
        if (k === 'block') await blockPerson(m.von);
      } catch (e2) { toast(e2?.message || 'Hat nicht geklappt.', { type: 'err' }); }
    };
  }
  async function blockPerson(u) {
    if (!await confirmDialog(`${nameOf(u)} blockieren? Ihr könnt euch dann nicht mehr schreiben, und Inhalte dieser Person werden dir nicht mehr angezeigt.`, { ok: 'Blockieren', danger: true })) return;
    await blockieren(u);
    social = { ...social, [me()]: { ...(social[me()] || {}), blocked: [...new Set([...myBlocked(), u])] } };
    toast('Blockiert.', { type: 'ok' });
    if (chat.art === 'einzel') go('community/chats'); else drawList();
  }
  /** Mitglieder, die man hinzufügen kann: gegenseitige Freunde (aus den Freundeslisten), nicht blockiert. */
  const friendIds = () => (social[me()]?.friends || []).filter(u => u !== me() && (social[u]?.friends || []).includes(me()) && !myBlocked().includes(u));
  function chatMenu() {
    chatInfo({ chat, me: me(), nameOf, friends: friendIds(), handleOf: u => profiles[u]?.handle || '',
      avatar: (u, cls) => avatarHTML(u, profiles[u]?.display_name || nameOf(u), profiles[u]?.avatar_v, cls), // eigenes Bild mit echtem Namen, nicht „Du“
      onChat: c => { chat = { ...chat, ...c }; frame(); drawList(true); clearTimeout(timer); refresh(); },
      onBlock: u => blockPerson(u).catch(e => toast(e?.message || 'Hat nicht geklappt.', { type: 'err' })),
      // Privater Spitzname (nur ich sehe ihn): Titel und Namen sofort neu
      onNick: u => spitznameSheet(u, { echt: profiles[u]?.echter_name || profiles[u]?.display_name || '', handle: profiles[u]?.handle || '',
        onSaved: () => { profiles = profileMitSpitznamen(profiles); frame(); drawList(true); } }),
      onLeft: () => go('community/chats') });
  }
  async function older() {
    const list = $('.chat-msgs'); if (!msgs.length) return;
    const h = list.scrollHeight;
    try {
      const r = await api.nachrichten(id, msgs[0].id);
      msgs = mergeMessages(r.nachrichten, msgs); more = (r.nachrichten || []).length >= 50; sig = JSON.stringify(msgs);
      drawList(); list.scrollTop = list.scrollHeight - h;
    } catch (e) { toast(e?.message || 'Ältere Nachrichten nicht geladen.', { type: 'err' }); }
  }

  const find = b => msgs.find(m => String(m.id) === b.closest('[data-mid]')?.dataset.mid);
  // Gesten auf Nachrichten: Doppeltippen = 👍 (nochmal = weg), lange drücken = Reaktionen + Menü, nach rechts wischen = antworten.
  // Mit der Maus öffnet ein Einzelklick das Menü (Rechtsklick auch); Tastatur: Enter.
  let lastTap = { id: null, t: 0 }, tapTimer = 0, hold = null, swallowClick = false, pointerKind = 'mouse';
  const onClick = e => {
    if (swallowClick) { swallowClick = false; e.preventDefault(); e.stopPropagation(); return; }
    const b = e.target.closest('[data-act]'); if (!b || !el.contains(b)) return;
    const a = b.dataset.act;
    if (medien.click(a, b, find(b))) return;
    if (a === 'retry') { el.innerHTML = ''; load(); }
    else if (a === 'menu' || a === 'info') chatMenu();
    else if (a === 'cam') sendFoto();
    else if (a === 'older') older();
    else if (a === 'unreply') setReply(null);
    else if (a === 'quote') jumpTo(b.dataset.ref);
    else if (a === 'rxwho') { const m = find(b); if (m) rxWho(m); }
    else if (a === 'foto') { const m = find(b); if (m) openFoto(m, b); }
    else if (a === 'msg') {
      const m = find(b); if (!m) return;
      const now = Date.now();
      if (lastTap.id === m.id && now - lastTap.t < 330) { clearTimeout(tapTimer); lastTap = { id: null, t: 0 }; react(m, reaktionUmschalten(m.reaktionen, me(), DAUMEN), true); return; }
      lastTap = { id: m.id, t: now }; clearTimeout(tapTimer);
      if (pointerKind !== 'touch') tapTimer = setTimeout(() => msgMenu(m), 330);
    }
  };
  const onDown = e => {
    pointerKind = e.pointerType || 'mouse';
    const body = e.target.closest('[data-hold]'); if (!body || e.button > 0) return;
    const row = body.closest('.cm'), m = find(body); if (!m) return;
    hold = { m, row, x: e.clientX, y: e.clientY, dx: 0, swipe: false, timer: setTimeout(() => {
      if (!hold || hold.swipe) return;
      swallowClick = true; setTimeout(() => { swallowClick = false; }, 600); // nur den Klick direkt nach dem Loslassen schlucken
      const hm = hold.m; hold = null; haptic(10); msgMenu(hm);
    }, 450) };
  };
  const onMove = e => {
    if (!hold) return;
    const dx = e.clientX - hold.x, dy = e.clientY - hold.y;
    if (!hold.swipe && (Math.abs(dy) > 10 || dx < -10)) { clearTimeout(hold.timer); hold = null; return; }
    if (dx > 12 && Math.abs(dy) < 10) { hold.swipe = true; clearTimeout(hold.timer); }
    if (hold.swipe) { hold.dx = Math.max(0, Math.min(dx, 90)); hold.row.classList.add('dragging'); hold.row.style.transform = `translateX(${hold.dx}px)`; hold.row.classList.toggle('swipe-ok', hold.dx > 56); }
  };
  const onUp = () => {
    if (!hold) return;
    clearTimeout(hold.timer);
    const h = hold; hold = null;
    if (h.swipe) {
      swallowClick = true; setTimeout(() => { swallowClick = false; }, 400);
      h.row.classList.remove('dragging', 'swipe-ok'); h.row.style.transform = '';
      if (h.dx > 56) setReply(h.m);
    }
  };
  const onCtx = e => { const b = e.target.closest('[data-hold]'); if (!b) return; e.preventDefault(); if (!swallowClick) { const m = find(b); if (m) msgMenu(m); } };
  const onSubmit = e => { if (e.target.closest('[data-compose]')) { e.preventDefault(); sendText(); } };
  const onInput = e => { if (e.target.matches('[data-compose] textarea')) { const t = e.target; t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight, 140)}px`; } };
  const onKey = e => {
    if (e.target.matches?.('[data-compose] textarea') && e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); sendText(); }
    if (e.key === 'Enter' && e.target.matches?.('.cm-bub[data-act=msg]')) { const m = find(e.target); if (m) msgMenu(m); }
  };
  el.addEventListener('click', onClick, true); el.addEventListener('submit', onSubmit); el.addEventListener('input', onInput); el.addEventListener('keydown', onKey);
  el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp); el.addEventListener('contextmenu', onCtx);

  draw(); load();
  return () => {
    stopped = true; clearTimeout(timer); medien.destroy();
    document.removeEventListener('visibilitychange', onVis);
    clearTimeout(tapTimer); if (hold) clearTimeout(hold.timer);
    el.removeEventListener('click', onClick, true); el.removeEventListener('submit', onSubmit); el.removeEventListener('input', onInput); el.removeEventListener('keydown', onKey);
    el.removeEventListener('pointerdown', onDown); el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onUp); el.removeEventListener('contextmenu', onCtx);
  };
}
