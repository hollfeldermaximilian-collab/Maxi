// Chats anlegen und Gruppen verwalten: „Neuer Chat“ (eine Person) und „Neue Gruppe“ in Schritten (Freunde wählen →
// Name und Bild → erstellen), Gruppeninfo (Mitglieder, hinzufügen, entfernen, Admins, Name/Bild, stumm, verlassen).
// Die Regeln (nur Freunde, höchstens 20, wer was darf) prüft der Server; hier wird nur angezeigt, was erlaubt ist.
import { icon, esc, toast, openSheet, confirmDialog } from '../ui.js';
import { go } from '../main.js';
import * as api from '../core/chatapi.js';
import { GRUPPEN_EMOJI, GRUPPEN_FARBEN, MAX_MITGLIEDER, gruppenAvatarHTML, gruppenBild, zufallsBild, freundeFiltern, chatTitle } from '../core/chat.js';
import { avatarHTML, hydrateAvatars } from './avatar.js';

const fehler = (e, text) => toast(e?.message || text, { type: 'err' });

/**
 * Freunde auswählen (Suchfeld über der Liste, Auswahl als Chips oben).
 * multi=false: ein Tipp auf eine Person ruft onOk([id]) sofort auf.
 */
function freundeWaehlen({ title, ids, nameOf, avatar, handleOf, multi = true, max = MAX_MITGLIEDER - 1, okLabel = 'Weiter', top = '', onTop, onOk, leer }) {
  const sel = [];
  let q = '';
  const sh = openSheet(`<div class="cg-pick">
      <label class="cg-search">${icon('search')}<input type="search" class="input" data-q placeholder="Freunde suchen" aria-label="Freunde suchen" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      ${top}
      ${multi ? '<div class="cg-chips" data-chips></div>' : ''}
      <div class="list cg-list" data-list></div>
      ${multi ? `<div class="cg-foot"><button class="btn primary" data-ok disabled>${esc(okLabel)}</button></div>` : ''}</div>`, { title });
  const $ = s => sh.el.querySelector(s);
  function paint() {
    const shown = freundeFiltern(ids, q, nameOf, handleOf);
    $('[data-list]').innerHTML = shown.length ? shown.map(id => {
      const on = sel.includes(id), h = handleOf(id);
      return `<button type="button" class="li cg-row${on ? ' on' : ''}" data-id="${esc(id)}" ${multi ? `role="checkbox" aria-checked="${on}"` : ''}>${avatar(id)}
        <span class="grow"><span class="ttl">${esc(nameOf(id))}</span>${h ? `<br><span class="sub">@${esc(h)}</span>` : ''}</span>
        ${multi ? `<span class="cg-check" aria-hidden="true">${on ? icon('check', 'width="16" height="16"') : ''}</span>` : icon('right')}</button>`;
    }).join('') : `<p class="small muted cg-none">${ids.length ? 'Niemand gefunden.' : esc(leer || 'Noch keine Freunde.')}</p>`;
    if (multi) {
      $('[data-chips]').innerHTML = sel.map(id => `<button type="button" class="chip cg-chip" data-un="${esc(id)}" aria-label="${esc(nameOf(id))} abwählen">${esc(nameOf(id).split(' ')[0])} ${icon('x', 'width="12" height="12"')}</button>`).join('');
      const ok = $('[data-ok]'); ok.disabled = !sel.length; ok.textContent = sel.length ? `${okLabel} (${sel.length})` : okLabel;
    }
    hydrateAvatars(sh.el);
  }
  sh.el.addEventListener('input', e => { if (e.target.matches('[data-q]')) { q = e.target.value; paint(); } });
  sh.el.addEventListener('click', e => {
    if (e.target.closest('[data-top]')) { sh.close(); onTop?.(); return; }
    const un = e.target.closest('[data-un]');
    if (un) { sel.splice(sel.indexOf(un.dataset.un), 1); paint(); return; }
    if (e.target.closest('[data-ok]')) { if (sel.length) { sh.close(); onOk([...sel]); } return; }
    const row = e.target.closest('[data-id]'); if (!row) return;
    const id = row.dataset.id;
    if (!multi) { sh.close(); onOk([id]); return; }
    if (sel.includes(id)) sel.splice(sel.indexOf(id), 1);
    else if (sel.length >= max) { toast(`Höchstens ${max} auf einmal (eine Gruppe hat bis zu ${MAX_MITGLIEDER} Mitglieder).`); return; }
    else sel.push(id);
    paint();
  });
  paint();
  return sh;
}

/** Name und Bild einer Gruppe wählen (beim Erstellen und Bearbeiten). */
function gruppeGestalten({ title, name = '', bild, vorschlag = '', okLabel, zurueck, onOk }) {
  let b = gruppenBild(bild) || zufallsBild();
  const sh = openSheet(`<form class="stack cg-form">
      <div class="cg-prev" data-prev></div>
      <label class="field"><span>Name der Gruppe</span><input class="input" name="n" maxlength="40" value="${esc(name)}" placeholder="${esc(vorschlag || 'z. B. Montagslauf')}"></label>
      <div><p class="kicker">Symbol</p><div class="cg-emojis" role="radiogroup" aria-label="Symbol">${GRUPPEN_EMOJI.map(e => `<button type="button" class="cg-emo" role="radio" data-emo="${e}" aria-label="Symbol ${e}">${e}</button>`).join('')}</div></div>
      <div><p class="kicker">Farbe</p><div class="cg-farben" role="radiogroup" aria-label="Farbe">${GRUPPEN_FARBEN.map(([k, l]) => `<button type="button" class="cg-farbe grp-${k}" role="radio" data-farbe="${k}" aria-label="${l}"></button>`).join('')}</div></div>
      <div class="row cg-actions">${zurueck ? '<button type="button" class="btn ghost" data-back>Zurück</button>' : ''}<button class="btn primary grow">${esc(okLabel)}</button></div></form>`, { title });
  const f = sh.el.querySelector('form');
  function paint() {
    sh.el.querySelector('[data-prev]').innerHTML = gruppenAvatarHTML(b, 'xl');
    for (const x of sh.el.querySelectorAll('[data-emo]')) x.setAttribute('aria-checked', String(x.dataset.emo === b.emoji));
    for (const x of sh.el.querySelectorAll('[data-farbe]')) x.setAttribute('aria-checked', String(x.dataset.farbe === b.farbe));
  }
  f.addEventListener('click', e => {
    const emo = e.target.closest('[data-emo]'), fa = e.target.closest('[data-farbe]');
    if (emo) { b = { ...b, emoji: emo.dataset.emo }; paint(); }
    if (fa) { b = { ...b, farbe: fa.dataset.farbe }; paint(); }
    if (e.target.closest('[data-back]')) { sh.close(); zurueck(); }
  });
  f.onsubmit = async e => {
    e.preventDefault();
    const btn = f.querySelector('.btn.primary'); btn.disabled = true; btn.classList.add('loading');
    try { if (await onOk({ name: f.elements.n.value.trim().slice(0, 40), bild: b }) !== false) sh.close(); }
    finally { if (btn.isConnected) { btn.disabled = false; btn.classList.remove('loading'); } }
  };
  paint();
  return sh;
}

/**
 * „Neuer Chat“ oder „Neue Gruppe“. ctx: { friends: [id], nameOf, avatar(id), handleOf(id), onFriends() }
 */
export function chatStarten(ctx, { gruppe = false } = {}) {
  const { friends, nameOf, avatar, handleOf = () => '' } = ctx;
  if (!friends.length) {
    toast('Füge zuerst Freunde hinzu – Chats gibt es nur zwischen Freunden.', ctx.onFriends ? { action: { label: 'Freunde finden', run: ctx.onFriends } } : {});
    return;
  }
  const oeffnen = async (m, name = '', opts = {}) => {
    try { const r = await api.chatNeu(m, name, opts); go(`chat/${r.chat.id}`); return true; }
    catch (e) { fehler(e, 'Chat konnte nicht erstellt werden.'); return false; }
  };
  if (!gruppe) {
    freundeWaehlen({ title: 'Neuer Chat', ids: friends, nameOf, avatar, handleOf, multi: false,
      top: `<button type="button" class="li cg-top" data-top><span class="avatar grp grp-gruen" aria-hidden="true">${icon('users')}</span><span class="grow ttl">Neue Gruppe</span>${icon('right')}</button>`,
      onTop: () => chatStarten(ctx, { gruppe: true }),
      onOk: ([id]) => oeffnen([id]) });
    return;
  }
  const schritt1 = (vorher = []) => {
    const sh = freundeWaehlen({ title: 'Neue Gruppe · Mitglieder', ids: friends, nameOf, avatar, handleOf, okLabel: 'Weiter',
      onOk: m => schritt2(m) });
    for (const id of vorher) sh.el.querySelector(`[data-id="${CSS.escape(id)}"]`)?.click();
  };
  const schritt2 = m => gruppeGestalten({ title: 'Neue Gruppe', vorschlag: m.map(id => nameOf(id).split(' ')[0]).join(', ').slice(0, 40),
    okLabel: 'Gruppe erstellen', zurueck: () => schritt1(m),
    onOk: ({ name, bild }) => oeffnen(m, name || m.map(id => nameOf(id).split(' ')[0]).join(', ').slice(0, 40), { gruppe: true, bild }) });
  schritt1();
}

/**
 * Infos zu einem Chat (Tipp auf die Kopfzeile). ctx: { chat, me, nameOf, avatar(id, cls), friends: [id], handleOf,
 * onChat(chat), onBlock(id), onLeft() }
 */
export function chatInfo(ctx) {
  const { chat, me, nameOf, avatar, handleOf = () => '' } = ctx;
  const grp = chat.art === 'gruppe';
  const admins = chat.admins || [], ichAdmin = !!chat.ich_admin;
  const andere = (chat.mitglieder || []).filter(u => u !== me);
  const mitglieder = [me, ...andere.sort((a, b) => (admins.includes(b) - admins.includes(a)) || nameOf(a).localeCompare(nameOf(b), 'de'))];
  const voll = (chat.mitglieder || []).length >= (chat.max_mitglieder || MAX_MITGLIEDER);
  const kopf = grp ? gruppenAvatarHTML(chat.bild, 'xl', icon('users')) : avatar(andere[0], 'xl');
  const sh = openSheet(`<div class="stack cg-info">
      <div class="cg-head">${kopf}<h3>${esc(chatTitle(chat, me, nameOf))}</h3>${grp ? `<p class="small muted">${chat.mitglieder.length} Mitglieder${ichAdmin ? ' · Du bist Admin' : ''}</p>` : ''}</div>
      ${grp ? `<div class="cg-quick">
        <button class="btn" data-k="edit">${icon('edit')}Name & Bild</button>
        <button class="btn" data-k="add" ${voll ? 'disabled' : ''}>${icon('plus')}Mitglieder</button></div>` : ''}
      <label class="switch"><span>${icon(chat.stumm ? 'belloff' : 'bell')} Stummschalten<br><span class="tiny">Keine Mitteilungen aus diesem Chat – Nachrichten kommen weiter an.</span></span><input type="checkbox" data-stumm ${chat.stumm ? 'checked' : ''}></label>
      ${grp ? `<div><p class="kicker">Mitglieder · ${chat.mitglieder.length}/${chat.max_mitglieder || MAX_MITGLIEDER}</p><div class="list">${mitglieder.map(u => `<button type="button" class="li cg-mem" data-u="${esc(u)}" ${u === me || !ichAdmin ? 'data-static' : ''}>${avatar(u, 'sm')}
          <span class="grow ttl">${esc(u === me ? 'Du' : nameOf(u))}</span>${admins.includes(u) ? '<span class="cg-badge">Admin</span>' : ''}${u !== me && ichAdmin ? icon('more') : ''}</button>`).join('')}</div></div>` : ''}
      <div class="list">${!grp && ctx.onNick ? `<button class="li" data-k="nick">${icon('edit')}<span class="grow ttl">Spitzname geben<br><span class="tiny muted">Nur du siehst ihn</span></span></button>` : ''}${grp ? '' : `<button class="li" data-k="block">${icon('shield')}<span class="grow ttl">${esc(nameOf(andere[0]))} blockieren</span></button>`}
        <button class="li" data-k="leave">${icon('logout')}<span class="grow ttl" style="color:var(--err)">${grp ? 'Gruppe verlassen' : 'Chat verlassen'}</span></button></div></div>`, { title: grp ? 'Gruppeninfo' : 'Chat' });
  hydrateAvatars(sh.el);
  const neu = r => { if (r?.chat) { ctx.chat = r.chat; ctx.onChat?.(r.chat); } return r; };
  sh.el.querySelector('[data-stumm]').onchange = async e => {
    const an = e.target.checked;
    try { await api.stummSchalten(chat.id, an); ctx.onChat?.({ ...chat, stumm: an }); ctx.chat = { ...chat, stumm: an }; toast(an ? 'Stumm – keine Mitteilungen aus diesem Chat.' : 'Mitteilungen wieder an.', { type: 'ok' }); }
    catch (err) { e.target.checked = !an; fehler(err, 'Hat nicht geklappt.'); }
  };
  sh.el.addEventListener('click', async e => {
    const k = e.target.closest('[data-k]')?.dataset.k;
    const mem = e.target.closest('[data-u]:not([data-static])')?.dataset.u;
    if (mem) { sh.close(); mitgliedMenue(ctx, mem); return; }
    if (!k) return;
    if (k === 'edit') {
      sh.close();
      gruppeGestalten({ title: 'Name & Bild', name: chat.name || '', bild: chat.bild, okLabel: 'Speichern', zurueck: () => chatInfo(ctx),
        onOk: async ({ name, bild }) => {
          try { neu(await api.chatBearbeiten(chat.id, { name: name || null, bild })); toast('Gespeichert.', { type: 'ok' }); return true; }
          catch (err) { fehler(err, 'Nicht gespeichert.'); return false; }
        } });
    }
    if (k === 'add') {
      const frei = (ctx.friends || []).filter(f => !(chat.mitglieder || []).includes(f));
      sh.close();
      freundeWaehlen({ title: 'Mitglieder hinzufügen', ids: frei, nameOf, avatar: id => avatar(id), handleOf, okLabel: 'Hinzufügen',
        max: (chat.max_mitglieder || MAX_MITGLIEDER) - chat.mitglieder.length,
        leer: 'Alle deine Freunde sind schon in der Gruppe.',
        onOk: async m => {
          try { neu(await api.mitgliederHinzu(chat.id, m)); toast(m.length === 1 ? `${nameOf(m[0])} ist jetzt dabei.` : `${m.length} Freunde hinzugefügt.`, { type: 'ok' }); }
          catch (err) { fehler(err, 'Konnte niemanden hinzufügen.'); }
        } });
    }
    if (k === 'nick') { sh.close(); ctx.onNick?.(andere[0]); }
    if (k === 'block') { sh.close(); ctx.onBlock?.(andere[0]); }
    if (k === 'leave') {
      sh.close();
      if (await confirmDialog(grp ? 'Gruppe verlassen? Du siehst die Nachrichten danach nicht mehr.' : 'Chat verlassen? Der Verlauf verschwindet aus deiner Liste.', { ok: 'Verlassen', danger: true })) {
        try { await api.chatVerlassen(chat.id); ctx.onLeft?.(); } catch (err) { fehler(err, 'Hat nicht geklappt.'); }
      }
    }
  });
}

/** Aktionen für ein Mitglied (nur Admins): Admin machen/entfernen, aus der Gruppe nehmen. */
function mitgliedMenue(ctx, u) {
  const { chat, nameOf, avatar } = ctx;
  const istAdmin = (chat.admins || []).includes(u);
  const sh = openSheet(`<div class="stack"><div class="row nowrap">${avatar(u)}<b class="grow">${esc(nameOf(u))}</b>${istAdmin ? '<span class="cg-badge">Admin</span>' : ''}</div>
    <div class="list"><button class="li" data-k="admin">${icon('shield')}<span class="grow ttl">${istAdmin ? 'Admin-Rechte entfernen' : 'Zum Admin machen'}</span></button>
      <button class="li" data-k="kick">${icon('logout')}<span class="grow ttl" style="color:var(--err)">Aus der Gruppe entfernen</span></button></div></div>`, { title: 'Mitglied' });
  hydrateAvatars(sh.el);
  sh.el.addEventListener('click', async e => {
    const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return;
    sh.close();
    try {
      let r = null;
      if (k === 'admin') r = await api.adminSetzen(chat.id, u, !istAdmin);
      if (k === 'kick') {
        if (!await confirmDialog(`${nameOf(u)} aus der Gruppe entfernen?`, { ok: 'Entfernen', danger: true })) { chatInfo(ctx); return; }
        r = await api.mitgliedEntfernen(chat.id, u);
      }
      if (r?.chat) { ctx.chat = r.chat; ctx.onChat?.(r.chat); }
      chatInfo(ctx);
    } catch (err) { fehler(err, 'Hat nicht geklappt.'); }
  });
}
