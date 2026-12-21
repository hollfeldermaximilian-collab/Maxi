// Ein Chat (#chat/<id>): Nachrichten, Einmal-Fotos, Melden & Blockieren. Nur gegenseitige Freunde können miteinander
// schreiben – das prüft der Server. Abruf beim Öffnen und alle 10 s, solange der Chat sichtbar offen ist.
import { icon, esc, toast, openSheet, confirmDialog, promptDialog } from '../ui.js';
import { cap, native } from '../platform.js';
import { go } from '../main.js';
import * as api from '../core/chatapi.js';
import { chatTitle, fotoStatus, mergeMessages, zeitLabel, tagLabel, toBase64, MAX_TEXT } from '../core/chat.js';
import { avatarHTML, hydrateAvatars } from './avatar.js';
import { einmalFotoAufnehmen, einmalFotoZeigen, HINWEIS_BROWSER } from './einmalfoto.js';
import { readColl, blockieren, joined } from './community.js';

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
  const me = () => cap.uid;
  const nameOf = u => (u === me() ? 'Du' : profiles[u]?.display_name || 'Unbekannt');
  const myBlocked = () => social[me()]?.blocked || [];
  const others = () => (chat?.mitglieder || []).filter(u => u !== me());
  const $ = q => el.querySelector(q);

  // ---------------------------------------------------------------- Zeichnen
  function frame() {
    const grp = chat.art === 'gruppe';
    const o = others();
    el.innerHTML = `<div class="chat-view">${back}
      <header class="chat-head">${grp ? `<span class="avatar grp" aria-hidden="true">${icon('users')}</span>` : avatarHTML(o[0], nameOf(o[0]), profiles[o[0]]?.avatar_v)}
        <div class="grow"><h1>${esc(chatTitle(chat, me(), nameOf))}</h1>${grp ? `<p class="tiny">${esc([...o.map(nameOf), 'Du'].join(', '))}</p>` : ''}</div>
        <button class="btn icon ghost" data-act="menu" aria-label="Chat-Optionen">${icon('more')}</button></header>
      <div class="chat-msgs" aria-live="polite"></div>
      <form class="chat-compose" data-compose>
        <button type="button" class="btn icon" data-act="cam" aria-label="Einmal-Foto aufnehmen und senden">${icon('camera')}</button>
        <textarea class="input" rows="1" maxlength="${MAX_TEXT}" placeholder="Nachricht" aria-label="Nachricht"></textarea>
        <button class="btn icon primary" aria-label="Senden">${icon('send')}</button></form></div>`;
    hydrateAvatars(el);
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
    } else body = `<div class="cm-bub" data-act="msg" role="button" tabindex="0">${esc(m.text)}</div>`;
    return `${day}<div class="cm${mine ? ' me' : ''}${first ? ' first' : ''}" data-mid="${esc(m.id)}">${av}<div class="cm-col">${name}${body}${t}</div></div>`;
  }

  function drawList(toBottom = false) {
    const list = $('.chat-msgs'); if (!list) return;
    const atBottom = toBottom || list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    const shown = msgs.filter(m => !myBlocked().includes(m.von));
    list.innerHTML = `${more ? '<button class="btn small ghost chat-older" data-act="older">Ältere Nachrichten</button>' : ''}
      ${native() ? '' : `<p class="chat-hint">${icon('info', 'width="12" height="12"')} ${esc(HINWEIS_BROWSER)}</p>`}
      ${shown.length ? shown.map((m, i) => msgHTML(m, shown[i - 1])).join('') : `<p class="chat-empty">Noch keine Nachrichten. Schreib etwas oder schick ein Einmal-Foto.</p>`}`;
    hydrateAvatars(list);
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
    } catch (e) { err = e?.message || 'Chat konnte nicht geladen werden.'; draw(); }
    schedule();
  }
  function schedule() { clearTimeout(timer); if (!stopped && !err) timer = setTimeout(refresh, POLL_MS); }
  async function refresh() {
    if (stopped) return;
    if (!document.hidden && chat) {
      try {
        const r = await api.nachrichten(id);
        msgs = mergeMessages(msgs, r.nachrichten);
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
    try { add((await api.senden(id, text.slice(0, MAX_TEXT))).nachricht); ta.value = ''; ta.style.height = ''; }
    catch (e) { toast(e?.message || 'Nicht gesendet.', { type: 'err' }); }
    finally { busy = false; const b = $('[data-compose] .primary'); if (b) b.disabled = false; ta.focus(); }
  }
  async function sendFoto() {
    if (busy) return;
    const r = await einmalFotoAufnehmen(); if (!r || stopped) return;
    busy = true; const cam = $('[data-act=cam]'); cam?.classList.add('loading'); if (cam) cam.disabled = true;
    try { add((await api.fotoSenden(id, r.blob, r.dauer)).nachricht); toast('Einmal-Foto gesendet.', { type: 'ok' }); }
    catch (e) { toast(e?.message || 'Foto nicht gesendet.', { type: 'err' }); }
    finally { busy = false; cam?.classList.remove('loading'); if (cam) cam.disabled = false; }
  }
  async function openFoto(m, btn) {
    if (busy) return; busy = true; btn.classList.add('loading');
    let got = null;
    try { got = await api.fotoOeffnen(m.foto.id); }
    catch (e) {
      busy = false; btn.classList.remove('loading');
      toast(e?.status === 410 ? 'Dieses Einmal-Foto ist nicht mehr verfügbar.' : e?.message || 'Foto konnte nicht geöffnet werden.', { type: 'err' });
      refresh(); return;
    }
    m.foto = { ...m.foto, kann_oeffnen: false, angesehen_von: [...new Set([...(m.foto.angesehen_von || []), me()])] };
    let shot = false;
    try {
      const r = await einmalFotoZeigen({ bytes: got.bytes, type: got.type, dauer: m.foto.dauer, name: nameOf(m.von), onScreenshot: () => {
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
  }
  function msgMenu(m) {
    const mine = m.von === me();
    const acts = [
      ...(m.art === 'text' ? [['copy', 'copy', 'Text kopieren']] : []),
      ...(mine ? [['del', 'trash', 'Nachricht löschen']] : [['report', 'flag', 'Melden'], ['block', 'shield', `${nameOf(m.von)} blockieren`]])
    ];
    const sh = openSheet(`<div class="list">${acts.map(([k, ic, l]) => `<button class="li" data-k="${k}">${icon(ic)}<span class="grow ttl">${esc(l)}</span></button>`).join('')}</div>`, { title: 'Nachricht' });
    sh.el.onclick = async e => {
      const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return;
      sh.close();
      try {
        if (k === 'copy') { await navigator.clipboard?.writeText(m.text); toast('Kopiert.', { type: 'ok' }); }
        if (k === 'del') { await api.nachrichtLoeschen(m.id); msgs = msgs.filter(x => x.id !== m.id); sig = JSON.stringify(msgs); drawList(); }
        if (k === 'report') {
          const grund = await promptDialog('Warum meldest du diese Nachricht?', '', { ok: 'Melden', title: 'Melden' });
          if (grund?.trim()) { await api.melden(m.id, grund.trim().slice(0, 300)); toast('Gemeldet. Du kannst die Person zusätzlich blockieren.', { type: 'ok' }); }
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
  function chatMenu() {
    const grp = chat.art === 'gruppe', o = others();
    const sh = openSheet(`${grp ? `<p class="kicker">Mitglieder</p><div class="list">${[...o, me()].map(u => `<div class="li static">${avatarHTML(u, nameOf(u), profiles[u]?.avatar_v, 'sm')}<span class="grow">${esc(nameOf(u))}</span></div>`).join('')}</div>` : ''}
      <div class="list" style="margin-top:8px">${grp ? `<button class="li" data-k="rename">${icon('edit')}<span class="grow ttl">Gruppe umbenennen</span></button>` : `<button class="li" data-k="block">${icon('shield')}<span class="grow ttl">${esc(nameOf(o[0]))} blockieren</span></button>`}
        <button class="li" data-k="leave">${icon('logout')}<span class="grow ttl" style="color:var(--err)">${grp ? 'Gruppe verlassen' : 'Chat verlassen'}</span></button></div>`, { title: chatTitle(chat, me(), nameOf) });
    hydrateAvatars(sh.el);
    sh.el.onclick = async e => {
      const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return;
      sh.close();
      try {
        if (k === 'rename') {
          const n = await promptDialog('Name der Gruppe', chat.name || '', { ok: 'Speichern', title: 'Gruppe umbenennen' });
          if (n?.trim()) { const r = await api.chatUmbenennen(id, n.trim().slice(0, 40)); chat = r.chat || { ...chat, name: n.trim().slice(0, 40) }; frame(); drawList(true); }
        }
        if (k === 'block') await blockPerson(o[0]);
        if (k === 'leave' && await confirmDialog(grp ? 'Gruppe verlassen? Du siehst die Nachrichten danach nicht mehr.' : 'Chat verlassen? Der Verlauf verschwindet aus deiner Liste.', { ok: 'Verlassen', danger: true })) {
          await api.chatVerlassen(id); go('community/chats');
        }
      } catch (e2) { toast(e2?.message || 'Hat nicht geklappt.', { type: 'err' }); }
    };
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
  const onClick = e => {
    const b = e.target.closest('[data-act]'); if (!b || !el.contains(b)) return;
    const a = b.dataset.act;
    if (a === 'retry') { el.innerHTML = ''; load(); }
    else if (a === 'menu') chatMenu();
    else if (a === 'cam') sendFoto();
    else if (a === 'older') older();
    else if (a === 'foto') { const m = find(b); if (m) openFoto(m, b); }
    else if (a === 'msg') { const m = find(b); if (m) msgMenu(m); }
  };
  const onSubmit = e => { if (e.target.closest('[data-compose]')) { e.preventDefault(); sendText(); } };
  const onInput = e => { if (e.target.matches('[data-compose] textarea')) { const t = e.target; t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight, 140)}px`; } };
  const onKey = e => {
    if (e.target.matches?.('[data-compose] textarea') && e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); sendText(); }
    if (e.key === 'Enter' && e.target.matches?.('.cm-bub[data-act=msg]')) { const m = find(e.target); if (m) msgMenu(m); }
  };
  el.addEventListener('click', onClick); el.addEventListener('submit', onSubmit); el.addEventListener('input', onInput); el.addEventListener('keydown', onKey);

  draw(); load();
  return () => {
    stopped = true; clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVis);
    el.removeEventListener('click', onClick); el.removeEventListener('submit', onSubmit); el.removeEventListener('input', onInput); el.removeEventListener('keydown', onKey);
  };
}
