// Chat-Medien in der Oberfläche: Emoji-/Sticker-/GIF-Auswahl, Sprachnachrichten (aufnehmen und abspielen), Trainingspläne
// verschicken und übernehmen, Fotos „im Chat behalten“ (Vollbild, speichern) und „Senden an …“ (ein Foto an mehrere Chats).
// views/chat.js ruft chatMedien(...) auf und hängt nur ein paar Haken ein; alles andere steckt hier.
import { icon, esc, toast, openSheet, confirmDialog, haptic, reducedMotion } from '../ui.js';
import { call } from '../server.js';
import { native } from '../platform.js';
import { store } from '../store.js';
import { app, plan, savePlan, profile, vname } from '../app.js';
import { uid as neueId, WEEKDAYS } from '../core/util.js';
import { go } from '../main.js';
import { toBase64, chatTitle, gruppenAvatarHTML } from '../core/chat.js';
import * as chatapi from '../core/chatapi.js';
import { STICKER_NAMEN, EMOJI_KAT, nurEmoji, haeufigeEmojis, emojiZaehlen, audioFormat, dauerText, wellenform, planFuerChat, vorlageFuerChat,
  planKurzText, planTitel, minutenText, satzText, planUebernehmen, unbekannteUebungen, tagAlsVorlage, SPRACHE_MAX_MS, SPRACHE_MIN_MS } from '../core/chatmedien.js';
import { stickerSVG, stickerIds, hatSticker } from './sticker.js';

const enc = encodeURIComponent;
const req = (method, path, { json, body, type, raw = false, headers = null } = {}) =>
  call(method, `freunde/${path}`, json !== undefined ? json : body, { raw, headers, ...(body !== undefined ? { type } : {}) });
const ARTEN = new Set(['sprache', 'sticker', 'gif', 'plan', 'bild']);
const VORSCHAU = { sprache: 'Sprachnachricht', sticker: 'Sticker', gif: 'GIF', plan: 'Trainingsplan', bild: 'Foto' };
const fehler = (e, t) => toast(e?.message || t, { type: 'err', ms: 6000 });

// ------------------------------------------------------------------ Server
let status = null;
/** Was der Server an Medien kann (GIF-Suche nur mit Schlüssel auf dem Server). */
export function medienStatus() {
  if (!status) status = req('GET', 'medien').catch(() => ({ gif_suche: false, sticker: stickerIds() }));
  return status;
}
// ref = Nachricht, auf die geantwortet wird (optional)
const mitRef = (o, ref) => (ref ? { ...o, antwort_auf: Number(ref) } : o);
const refQ = ref => (ref ? `&antwort_auf=${enc(ref)}` : '');
export const stickerSenden = (cid, sticker, ref) => req('POST', `chats/${enc(cid)}/sticker`, { json: mitRef({ sticker }, ref) });
export const gifSenden = (cid, gif, ref) => req('POST', `chats/${enc(cid)}/gif`, { json: mitRef({ gif }, ref) });
export const planSenden = (cid, p, ref) => req('POST', `chats/${enc(cid)}/plan`, { json: mitRef({ plan: p }, ref) });
export const sprachSenden = (cid, blob, ms, ref) => req('POST', `chats/${enc(cid)}/sprache?dauer_ms=${Math.round(ms)}${refQ(ref)}`, { body: blob, type: blob.type || 'audio/mp4' });
export const bildSenden = (cid, r, ref) => req('POST', `chats/${enc(cid)}/bilder?w=${r.w || 0}&h=${r.h || 0}${refQ(ref)}`, { body: r.blob, type: r.blob.type || 'image/jpeg', headers: r.text ? { 'X-Bildtext': enc(r.text) } : null });
const gifSuche = (q, offset = 0) => req('POST', 'gifs/suche', { json: { q, offset } });

// Bilder, GIFs und Audio brauchen die Anmeldung (App: Bearer) – darum über fetch → Blob → Objekt-URL, nicht <img src="/…">
const urls = new Map();
function blobUrl(key, path) {
  if (!urls.has(key)) {
    const p = req('GET', path, { raw: true }).then(r => r.blob()).then(b => ({ url: URL.createObjectURL(b), blob: b }));
    urls.set(key, p); p.catch(() => urls.delete(key));
    if (urls.size > 80) { const [k, old] = urls.entries().next().value; urls.delete(k); old.then(x => URL.revokeObjectURL(x.url)).catch(() => {}); }
  }
  return urls.get(key);
}
const medienPfad = (art, id, gr = 'klein') => art === 'gif' ? `gifs/${enc(id)}?gr=${gr}` : art === 'bild' ? `bilder/${enc(id)}` : `sprache/${enc(id)}`;

// ------------------------------------------------------------------ Darstellung einzelner Nachrichten
export const istMedium = m => ARTEN.has(m?.art);
export const grossEmoji = m => m?.art === 'text' && nurEmoji(m.text);
export const medienVorschau = m => m?.art === 'plan' && m.plan?.titel ? `Trainingsplan: ${m.plan.titel}` : m?.art === 'bild' && m.bild?.text ? `Foto: ${m.bild.text}` : m?.art === 'sticker' ? `Sticker: ${STICKER_NAMEN[m.sticker] || ''}` : VORSCHAU[m?.art] || '';
const seitenverh = (w, h) => (w > 0 && h > 0 ? `aspect-ratio:${w}/${h}` : 'aspect-ratio:4/3');

function voiceHTML(m) {
  const s = m.sprache || {}, bars = wellenform(m.id).map(h => `<i style="height:${Math.round(h * 100)}%"></i>`).join('');
  if (!s.verfuegbar) return `<div class="cm-bub md-voice gone" data-act="msg" role="button" tabindex="0">${icon('mic')}<span>Sprachnachricht abgelaufen</span></div>`;
  return `<div class="cm-bub md-voice" data-act="msg" role="button" tabindex="0"><button type="button" class="md-play" data-act="md-play" aria-label="Sprachnachricht abspielen, ${esc(dauerText(s.dauer_ms))}">${icon('play')}</button>
    <span class="md-wave" aria-hidden="true">${bars}<span class="md-prog"></span></span><span class="md-dur">${esc(dauerText(s.dauer_ms))}</span></div>`;
}
function planHTML(m, mine) {
  const k = m.plan || {}, wt = (k.wochentage || []);
  const tage = (k.tag_titel || []).map((t, i) => `<span>${wt[i] != null ? `<b>${WEEKDAYS[wt[i]] || ''}</b> ` : ''}${esc(t)}</span>`).join('');
  return `<div class="md-plan" data-act="msg" role="button" tabindex="0"><div class="md-plan-h">${icon('dumbbell')}<span class="grow"><small>${k.art === 'tag' ? 'Training' : 'Trainingsplan'}</small><b>${esc(k.titel || 'Plan')}</b></span></div>
    <p class="md-plan-k">${esc(planKurzText(k))}</p>${k.art === 'tag' ? '' : `<div class="md-plan-d">${tage}</div>`}
    <div class="md-plan-a"><button type="button" class="btn small" data-act="md-planview">Ansehen</button>${mine ? '' : `<button type="button" class="btn small primary" data-act="md-plantake">Übernehmen</button>`}</div></div>`;
}
/** Inhalt der Blase für Medien-Nachrichten (sonst ''). */
export function medienBody(m, mine) {
  if (m.art === 'sprache') return voiceHTML(m);
  if (m.art === 'sticker') return hatSticker(m.sticker) ? `<div class="md-sticker" data-act="msg" role="button" tabindex="0">${stickerSVG(m.sticker)}</div>` : `<div class="cm-bub" data-act="msg">Sticker</div>`;
  if (m.art === 'gif') {
    const g = m.gif || {};
    if (!g.id || !g.verfuegbar) return `<div class="cm-bub md-gone" data-act="msg" role="button" tabindex="0">GIF${g.titel ? ` · ${esc(g.titel)}` : ''} (hier nicht verfügbar)</div>`;
    return `<div class="md-gif" data-act="msg" role="button" tabindex="0" style="${seitenverh(g.w, g.h)}"><img alt="${esc(g.titel || 'GIF')}" data-md="gif" data-mdid="${esc(g.id)}" data-gr="gross" draggable="false"></div>`;
  }
  if (m.art === 'bild') {
    const b = m.bild || {};
    if (!b.verfuegbar) return `<div class="cm-bub md-gone" data-act="msg">Foto nicht mehr verfügbar</div>`;
    return `<div class="md-bildbox"><button type="button" class="md-bild" data-act="md-bild" style="${seitenverh(b.w, b.h)}" aria-label="Foto ansehen${b.text ? `: ${esc(b.text)}` : ''}"><img alt="" data-md="bild" data-mdid="${esc(m.id)}" draggable="false"></button>${b.text ? `<div class="md-cap" data-act="msg">${esc(b.text)}</div>` : ''}</div>`;
  }
  if (m.art === 'plan') return planHTML(m, mine);
  return '';
}
/** Bilder/GIFs einer gezeichneten Liste nachladen; laufende Wiedergabe wieder anzeigen. */
export function medienHydrate(root) {
  root.querySelectorAll('img[data-md]:not([src])').forEach(img => {
    blobUrl(`${img.dataset.md}:${img.dataset.mdid}:${img.dataset.gr || ''}`, medienPfad(img.dataset.md, img.dataset.mdid, img.dataset.gr || 'klein'))
      .then(x => { if (img.isConnected) img.src = x.url; }).catch(() => { img.closest('.md-gif,.md-bild')?.classList.add('md-err'); });
  });
  if (spieler.mid) markiere(root);
}

// ------------------------------------------------------------------ Abspielen
const spieler = { audio: null, mid: null };
function markiere(root = document) {
  root.querySelectorAll('.md-voice.playing').forEach(x => { if (x.closest('[data-mid]')?.dataset.mid !== String(spieler.mid)) { x.classList.remove('playing'); x.querySelector('.md-play').innerHTML = icon('play'); } });
  const box = root.querySelector(`[data-mid="${CSS.escape(String(spieler.mid))}"] .md-voice`); if (!box || !spieler.audio) return;
  const a = spieler.audio, d = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : (spieler.ms || 1) / 1000;
  box.classList.add('playing'); box.querySelector('.md-play').innerHTML = icon(a.paused ? 'play' : 'pause');
  box.querySelector('.md-prog').style.width = `${Math.min(100, a.currentTime / d * 100)}%`;
  box.querySelector('.md-dur').textContent = dauerText((a.paused && !a.currentTime ? d : a.currentTime) * 1000);
}
async function abspielen(m, root) {
  if (spieler.mid === m.id && spieler.audio) { const a = spieler.audio; if (a.paused) a.play().catch(() => {}); else a.pause(); markiere(root); return; }
  spieler.audio?.pause(); spieler.audio = null; spieler.mid = m.id; spieler.ms = m.sprache?.dauer_ms;
  const btn = root.querySelector(`[data-mid="${CSS.escape(String(m.id))}"] .md-play`); btn?.classList.add('loading');
  try {
    const { url } = await blobUrl(`sprache:${m.id}`, medienPfad('sprache', m.id));
    if (spieler.mid !== m.id) return;
    const a = new Audio(url); a.preload = 'auto'; spieler.audio = a;
    const tick = () => { if (spieler.audio === a) markiere(root); };
    a.addEventListener('timeupdate', tick); a.addEventListener('pause', tick); a.addEventListener('play', tick);
    a.addEventListener('ended', () => { if (spieler.audio !== a) return; a.currentTime = 0; markiere(root); spieler.audio = null; spieler.mid = null; markiere(root); });
    await a.play();
  } catch (e) {
    spieler.mid = null;
    toast(e?.status === 410 ? 'Diese Sprachnachricht ist abgelaufen.' : e?.name === 'NotSupportedError' ? 'Dieses Gerät kann das Audioformat nicht abspielen (z. B. WebM auf älteren iPhones).' : e?.message || 'Abspielen geht gerade nicht.', { type: 'err', ms: 6000 });
  } finally { btn?.classList.remove('loading'); }
}
export function wiedergabeStopp() { spieler.audio?.pause(); spieler.audio = null; spieler.mid = null; }

// ------------------------------------------------------------------ Foto im Vollbild
async function bildZeigen(m, { mine, name, loeschen }) {
  const root = document.createElement('div');
  root.className = 'md-view'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', `Foto von ${name}`);
  root.innerHTML = `<div class="md-view-top"><button class="ef-btn" data-v="close" aria-label="Schließen">${icon('x')}</button><span class="grow"><b>${esc(name)}</b></span>
      <button class="ef-btn" data-v="save" aria-label="Foto speichern">${icon('download')}</button>${mine ? `<button class="ef-btn" data-v="del" aria-label="Foto löschen">${icon('trash')}</button>` : ''}</div>
    <img alt="${esc(m.bild?.text || 'Foto')}" draggable="false">${m.bild?.text ? `<p class="md-view-cap">${esc(m.bild.text)}</p>` : ''}`;
  document.body.appendChild(root);
  const last = document.activeElement;
  const close = () => { root.remove(); document.removeEventListener('keydown', key); last?.focus?.(); };
  const key = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  let got = null;
  try { got = await blobUrl(`bild:${m.id}:`, medienPfad('bild', m.id)); root.querySelector('img').src = got.url; }
  catch (e) { close(); fehler(e, 'Foto konnte nicht geladen werden.'); return; }
  root.querySelector('[data-v=close]').focus();
  root.addEventListener('click', async e => {
    const v = e.target.closest('[data-v]')?.dataset.v;
    if (!v) { if (e.target === root || e.target.tagName === 'IMG') close(); return; }
    if (v === 'close') close();
    if (v === 'save') speichern(got.blob, `STRIVON-Foto-${m.id}.jpg`);
    if (v === 'del' && await confirmDialog('Foto für alle im Chat löschen?', { ok: 'Löschen', danger: true })) { close(); loeschen?.(); }
  });
}
async function speichern(blob, name) {
  const file = new File([blob], name, { type: blob.type || 'image/jpeg' });
  if (native() && navigator.canShare?.({ files: [file] })) { // iPhone: Teilen-Menü → „Bild sichern“
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
/** Für „Melden“ eines behaltenen Fotos: die angezeigten Bytes (Base64), damit der Server sie über die SHA-256 prüfen kann. */
export async function meldeBytes(m) {
  if (m?.art !== 'bild') return undefined;
  const { blob } = await blobUrl(`bild:${m.id}:`, medienPfad('bild', m.id));
  return toBase64(new Uint8Array(await blob.arrayBuffer()));
}

// ------------------------------------------------------------------ Pläne ansehen und übernehmen
const bekannt = id => !app.catalogReady || !!app.byId?.get(id);
async function planHolen(m) { return req('GET', `plaene/${enc(m.id)}`); }
function tagHTML(d) {
  const kopf = `${d.weekday != null ? `${WEEKDAYS[d.weekday]} · ` : ''}${esc(d.title)}${d.est_min || d.budget_min ? ` · ca. ${esc(minutenText(d.est_min || d.budget_min))}` : ''}`;
  const ex = (d.exercises || []).map(pe => `<li><span class="grow">${esc(vname(pe.variant_id))}${bekannt(pe.variant_id) ? '' : ' <em>(bei dir unbekannt)</em>'}</span><span class="tiny">${esc(satzText(pe.sets))}</span></li>`).join('');
  const en = d.endurance ? (d.endurance.segments || []).map(s => `<li><span class="grow">${esc(s.label)}</span><span class="tiny">${s.min ? `${esc(String(s.min))} min` : ''}${s.target ? ` · ${esc(s.target)}` : ''}</span></li>`).join('') : '';
  return `<div class="md-pv-day"><h4>${kopf}</h4><ul>${ex}${en}</ul></div>`;
}
async function planAnsehen(m, { mine, nameOf }) {
  let r;
  try { r = await planHolen(m); } catch (e) { fehler(e, 'Plan konnte nicht geladen werden.'); return; }
  const p = r.plan;
  const sh = openSheet(`<p class="small muted">${esc(planKurzText(m.plan))} · von ${esc(mine ? 'dir' : r.von || nameOf(m.von))}</p>${p.summary ? `<p class="small">${esc(p.summary)}</p>` : ''}
    <div class="md-pv">${p.days.map(tagHTML).join('')}</div>${mine ? '' : `<button class="btn primary" data-take style="margin-top:12px;width:100%">${icon('copy')}Übernehmen</button>`}`, { title: p.titel || 'Plan' });
  sh.el.querySelector('[data-take]')?.addEventListener('click', () => { sh.close(); planNehmen(m, { nameOf, vorab: r }); });
}
async function planNehmen(m, { nameOf, vorab = null }) {
  let r = vorab;
  try { r = r || await planHolen(m); } catch (e) { fehler(e, 'Plan konnte nicht geladen werden.'); return; }
  const sp = r.plan, von = r.von || nameOf(m.von);
  if (sp.art === 'tag') {
    const t = tagAlsVorlage(sp.days[0], { known: bekannt, id: neueId('tpl') });
    if (!t) { toast('Dieses Training enthält keine Kraftübungen aus deiner Übungsliste – du kannst es dir ansehen, aber nicht als Workout speichern.', { ms: 7000 }); return; }
    store.put('templates', t);
    toast(`„${t.title}“ ist jetzt in deinen Workouts.`, { type: 'ok', action: { label: 'Öffnen', run: () => go(`workout-${t.id}`) } });
    return;
  }
  const fehlt = unbekannteUebungen(sp, bekannt);
  if (!await confirmDialog(`„${sp.titel}“ von ${von} als deinen Plan übernehmen? Dein aktueller Plan bleibt als Version erhalten.${fehlt ? ` ${fehlt} Übung(en) sind in deiner Version unbekannt und werden entfernt.` : ''} Prüfe danach Ausrüstung und Zeit.`, { ok: 'Übernehmen' })) return;
  savePlan(planUebernehmen(sp, { cur: plan(), prof: profile(), known: bekannt, von }), `Übernommen von ${von}`);
  toast('Plan übernommen.', { type: 'ok', action: { label: 'Ansehen', run: () => go('training') } });
}
/** „Plan teilen“: ganzer Plan, ein Trainingstag oder ein eigenes Workout → Plan-Nachricht. */
function planTeilen(cid, add, ref = () => null, fertig = () => {}) {
  const p = plan(), tpls = (store.all('templates') || []).filter(t => t?.exercises?.length).slice(0, 12);
  if (!p?.days?.length && !tpls.length) { toast('Du hast noch keinen Trainingsplan und keine eigenen Workouts zum Teilen.', { action: { label: 'Training', run: () => go('training') } }); return; }
  const row = (k, ic, t, sub) => `<button class="li" data-k="${esc(k)}">${icon(ic)}<span class="grow"><span class="ttl">${esc(t)}</span>${sub ? `<br><span class="sub">${esc(sub)}</span>` : ''}</span></button>`;
  const sh = openSheet(`<p class="small muted" style="margin-bottom:10px">Geschickt wird eine Kopie (Übungen, Sätze, Zeiten) – ohne Verlauf, Gewichte oder Gesundheitsdaten.</p>
    ${p?.days?.length ? `<div class="list">${row('plan', 'calendar', `Ganzer Plan: ${planTitel(p)}`, `${p.days.length} Tage`)}</div>
    <p class="md-sub">Ein Training</p><div class="list">${p.days.map((d, i) => row(`tag:${i}`, 'dumbbell', d.title, `${d.weekday != null ? WEEKDAYS[d.weekday] + ' · ' : ''}${(d.exercises || []).length} Übungen`)).join('')}</div>` : ''}
    ${tpls.length ? `<p class="md-sub">Eigene Workouts</p><div class="list">${tpls.map(t => row(`tpl:${t.id}`, 'list', t.title || 'Workout', `${t.exercises.length} Übungen`)).join('')}</div>` : ''}`, { title: 'Plan teilen' });
  sh.el.onclick = async e => {
    const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return;
    const daten = k === 'plan' ? planFuerChat(p) : k.startsWith('tag:') ? planFuerChat(p, Number(k.slice(4))) : vorlageFuerChat(tpls.find(t => t.id === k.slice(4)));
    if (!daten) return;
    sh.close();
    try { add((await planSenden(cid, daten, ref())).nachricht); fertig(); toast(daten.art === 'tag' ? 'Training geschickt.' : 'Plan geschickt.', { type: 'ok' }); }
    catch (e2) { fehler(e2, 'Plan nicht gesendet.'); }
  };
}

// ------------------------------------------------------------------ Emoji / Sticker / GIF-Fach
const EMOJI_KEY = 'strivon.emoji.oft';
const oft = () => { try { return JSON.parse(localStorage.getItem(EMOJI_KEY) || '{}'); } catch { return {}; } };
function fachHTML(tab, gifOk) {
  const tabs = [['emoji', 'Emoji'], ['sticker', 'Sticker'], ...(gifOk ? [['gif', 'GIF']] : [])];
  const emo = list => list.map(e => `<button type="button" data-emo="${e}" aria-label="${e}">${e}</button>`).join('');
  const body = tab === 'sticker' ? `<div class="md-stk-grid">${stickerIds().map(id => `<button type="button" data-stk="${id}" aria-label="Sticker ${esc(STICKER_NAMEN[id])} senden">${stickerSVG(id)}<span>${esc(STICKER_NAMEN[id])}</span></button>`).join('')}</div>`
    : tab === 'gif' ? `<input class="input md-gif-q" type="search" placeholder="GIFs suchen" aria-label="GIFs suchen" enterkeyhint="search" maxlength="60"><div class="md-gif-grid" aria-live="polite"></div><p class="md-giphy">Powered by GIPHY · Suche läuft über den STRIVON-Server</p>`
    : `<p class="md-sub">Häufig</p><div class="md-emo">${emo(haeufigeEmojis(oft()))}</div>${EMOJI_KAT.map(([, l, list]) => `<p class="md-sub">${esc(l)}</p><div class="md-emo">${emo(list)}</div>`).join('')}`;
  return `<div class="md-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === tab}">${l}</button>`).join('')}
    <button type="button" class="md-x" data-act="md-fach" aria-label="Schließen">${icon('x', 'width="16" height="16"')}</button></div><div class="md-fach-b" role="tabpanel">${body}</div>`;
}

// ------------------------------------------------------------------ Sprachaufnahme
function rekorder(form, { onSend }) {
  let rec = null, stream = null, chunks = [], t0 = 0, tick = 0, blob = null, ms = 0, ctx = null, ana = null, raf = 0, bar = null, mode = 'idle', vorschau = null;
  const stopAlles = () => {
    cancelAnimationFrame(raf); clearInterval(tick);
    try { stream?.getTracks().forEach(t => t.stop()); } catch { /* */ } stream = null;
    try { ctx?.close(); } catch { /* */ } ctx = null; ana = null;
    vorschau?.pause(); vorschau = null;
  };
  const zeig = html => {
    if (!bar) { bar = document.createElement('div'); bar.className = 'md-rec'; form.appendChild(bar); form.classList.add('recording'); }
    bar.innerHTML = html;
  };
  const weg = () => { stopAlles(); bar?.remove(); bar = null; form.classList.remove('recording'); mode = 'idle'; rec = null; blob = null; };
  const zeit = () => dauerText(Date.now() - t0);
  async function start(halten) {
    if (mode !== 'idle') return false;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { toast('Sprachnachrichten aufnehmen geht hier nicht – bitte die App oder einen aktuellen Browser nutzen.', { ms: 6000 }); return false; }
    mode = 'wait';
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) {
      mode = 'idle';
      toast(e?.name === 'NotAllowedError' || e?.name === 'SecurityError'
        ? `Mikrofon nicht freigegeben. ${native() ? 'Erlaube es unter Einstellungen → STRIVON → Mikrofon.' : 'Erlaube es in den Website-Einstellungen deines Browsers.'}`
        : 'Mikrofon konnte nicht gestartet werden.', { type: 'err', ms: 7000 });
      return false;
    }
    const mime = audioFormat(t => MediaRecorder.isTypeSupported?.(t));
    try { rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 48000 }); }
    catch { rec = new MediaRecorder(stream); }
    chunks = [];
    rec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
    if (typeof halten === 'function') halten = halten(); // erst losgelassen, während die Freigabe kam → Aufnahme mit Knöpfen
    rec.start(250); t0 = Date.now(); mode = halten ? 'hold' : 'rec'; haptic(10);
    zeig(`<button type="button" class="btn icon ghost" data-r="cancel" aria-label="Aufnahme verwerfen">${icon('trash')}</button>
      <span class="md-rec-dot" aria-hidden="true"></span><span class="md-rec-t" aria-live="off">0:00</span><span class="md-rec-lv" aria-hidden="true">${'<i></i>'.repeat(12)}</span>
      <span class="md-rec-hint">${halten ? '‹ Wischen zum Abbrechen' : ''}</span>
      ${halten ? '' : `<button type="button" class="btn icon" data-r="stop" aria-label="Aufnahme beenden">${icon('check')}</button><button type="button" class="btn icon primary" data-r="send" aria-label="Sprachnachricht senden">${icon('send')}</button>`}`);
    tick = setInterval(() => {
      const t = bar?.querySelector('.md-rec-t'); if (t) t.textContent = zeit();
      if (Date.now() - t0 >= SPRACHE_MAX_MS) { toast('Höchstens 2 Minuten – Aufnahme beendet.'); stop(mode === 'hold'); }
    }, 250);
    try { // Pegel für die Balken (nur Anzeige)
      ctx = new (window.AudioContext || window.webkitAudioContext)(); ana = ctx.createAnalyser(); ana.fftSize = 64;
      ctx.createMediaStreamSource(stream).connect(ana);
      const data = new Uint8Array(ana.frequencyBinCount), bars = bar.querySelectorAll('.md-rec-lv i');
      const step = () => { if (!ana) return; ana.getByteFrequencyData(data); bars.forEach((b, i) => { b.style.transform = `scaleY(${0.15 + (data[i + 1] || 0) / 300})`; }); raf = requestAnimationFrame(step); };
      if (!reducedMotion()) step();
    } catch { /* ohne Pegel */ }
    return true;
  }
  function stop(senden) {
    if (!rec || rec.state === 'inactive') return;
    ms = Math.min(Date.now() - t0, SPRACHE_MAX_MS);
    const type = (rec.mimeType || chunks[0]?.type || 'audio/mp4').split(';')[0];
    rec.onstop = () => {
      blob = new Blob(chunks, { type }); chunks = [];
      cancelAnimationFrame(raf); clearInterval(tick);
      try { stream?.getTracks().forEach(t => t.stop()); } catch { /* */ } stream = null;
      if (ms < SPRACHE_MIN_MS) { toast('Zu kurz – zum Aufnehmen gedrückt halten oder tippen.'); weg(); return; }
      if (senden) { schicken(); return; }
      mode = 'preview';
      zeig(`<button type="button" class="btn icon ghost" data-r="cancel" aria-label="Aufnahme verwerfen">${icon('trash')}</button>
        <button type="button" class="btn icon" data-r="play" aria-label="Anhören">${icon('play')}</button><span class="md-rec-t">${esc(dauerText(ms))}</span><span class="grow"></span>
        <button type="button" class="btn icon primary" data-r="send" aria-label="Sprachnachricht senden">${icon('send')}</button>`);
    };
    rec.stop();
  }
  async function schicken() {
    if (!blob) return;
    const b = blob, d = ms;
    zeig(`<span class="md-rec-t">Wird gesendet …</span>`);
    try { await onSend(b, d); weg(); }
    catch (e) { fehler(e, 'Sprachnachricht nicht gesendet.'); mode = 'preview'; blob = b; ms = d; zeig(`<button type="button" class="btn icon ghost" data-r="cancel" aria-label="Verwerfen">${icon('trash')}</button><span class="md-rec-t">Nicht gesendet</span><span class="grow"></span><button type="button" class="btn icon primary" data-r="send" aria-label="Erneut senden">${icon('send')}</button>`); }
  }
  function klick(r) {
    if (r === 'cancel') { try { if (rec && rec.state !== 'inactive') { rec.onstop = null; rec.stop(); } } catch { /* */ } weg(); }
    if (r === 'stop') stop(false);
    if (r === 'send') { if (mode === 'preview') schicken(); else stop(true); }
    if (r === 'play' && blob) {
      if (vorschau && !vorschau.paused) { vorschau.pause(); return; }
      vorschau = vorschau || new Audio(URL.createObjectURL(blob)); vorschau.play().catch(() => toast('Abspielen geht hier nicht.'));
    }
  }
  return { start, stop, klick, weg, get mode() { return mode; } };
}

// ------------------------------------------------------------------ Einbindung in einen Chat
/**
 * In views/chat.js: const medien = chatMedien({ el, chatId, add, me, nameOf, entfernen, antwort, nachSenden }).
 * antwort() → Nachricht, auf die gerade geantwortet wird (oder null); nachSenden() räumt die Antwort-Leiste ab.
 * → { vorText(), nachText(), click(a, b, m) → bool, body(m), hydrate(list), vorschau(m), meldeBytes(m), bildSenden(r), destroy() }
 */
export function chatMedien({ el, chatId, add, me, nameOf, entfernen = () => {}, antwort = () => null, nachSenden = () => {} }) {
  const ref = () => antwort()?.id || null;
  let fach = null, tab = 'emoji', gifOk = false, gifQ = '', gifWeiter = null, gifTimer = 0, rek = null, halt = null;
  medienStatus().then(s => { gifOk = !!s?.gif_suche; });
  const $ = q => el.querySelector(q);
  const ta = () => $('[data-compose] textarea');

  function emojiEinfuegen(e) {
    const t = ta(); if (!t) return;
    const a = t.selectionStart ?? t.value.length, b = t.selectionEnd ?? t.value.length;
    t.value = t.value.slice(0, a) + e + t.value.slice(b); t.selectionStart = t.selectionEnd = a + e.length;
    t.dispatchEvent(new Event('input', { bubbles: true }));
    try { localStorage.setItem(EMOJI_KEY, JSON.stringify(emojiZaehlen(oft(), e))); } catch { /* */ }
  }
  function fachZeigen(neu = tab) {
    tab = neu === 'gif' && !gifOk ? 'emoji' : neu;
    if (!fach) { fach = document.createElement('div'); fach.className = 'md-fach'; $('[data-compose]')?.before(fach); fach.addEventListener('click', fachKlick); fach.addEventListener('input', fachInput); }
    fach.innerHTML = fachHTML(tab, gifOk);
    $('[data-act=md-fach]')?.setAttribute('aria-expanded', 'true');
    if (tab === 'gif') { gifLaden(gifQ, 0); fach.querySelector('.md-gif-q').value = gifQ; }
  }
  function fachZu() { fach?.remove(); fach = null; $('[data-compose] [data-act=md-fach]')?.setAttribute('aria-expanded', 'false'); }
  async function gifLaden(q, offset) {
    const grid = fach?.querySelector('.md-gif-grid'); if (!grid) return;
    if (!offset) grid.innerHTML = '<p class="tiny md-wait">Lädt …</p>';
    try {
      const r = await gifSuche(q, offset); if (!fach || q !== gifQ) return;
      grid.querySelector('.md-wait')?.remove(); grid.querySelector('.md-more')?.remove();
      grid.insertAdjacentHTML('beforeend', (r.gifs || []).map(g => `<button type="button" data-gif="${esc(g.id)}" style="${seitenverh(g.w, g.h)}" aria-label="GIF senden: ${esc(g.titel || 'GIF')}"><img alt="" data-md="gif" data-mdid="${esc(g.id)}" data-gr="klein" draggable="false"></button>`).join('')
        + (!offset && !(r.gifs || []).length ? '<p class="tiny md-wait">Nichts gefunden.</p>' : '')
        + (r.weiter ? `<button type="button" class="btn small ghost md-more" data-more="${r.weiter}">Mehr</button>` : ''));
      gifWeiter = r.weiter; medienHydrate(grid);
    } catch (e) { grid.innerHTML = `<p class="tiny md-wait">${esc(e?.message || 'GIFs gerade nicht erreichbar.')}</p>`; }
  }
  async function fachKlick(e) {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.tab) { fachZeigen(b.dataset.tab); return; }
    if (b.dataset.emo) { emojiEinfuegen(b.dataset.emo); return; }
    if (b.dataset.more) { gifLaden(gifQ, Number(b.dataset.more)); return; }
    if (b.dataset.stk || b.dataset.gif) {
      b.disabled = true;
      try { add((await (b.dataset.stk ? stickerSenden(chatId, b.dataset.stk, ref()) : gifSenden(chatId, b.dataset.gif, ref()))).nachricht); nachSenden(); fachZu(); haptic(8); }
      catch (e2) { b.disabled = false; fehler(e2, 'Nicht gesendet.'); }
    }
  }
  function fachInput(e) {
    if (!e.target.matches('.md-gif-q')) return;
    clearTimeout(gifTimer); gifTimer = setTimeout(() => { gifQ = e.target.value.trim(); gifLaden(gifQ, 0); }, 420);
  }
  function rekorderHolen() {
    const form = $('[data-compose]'); if (!form) return null;
    if (rek && rek.form !== form) { rek.weg(); rek = null; } // Eingabe wurde neu gezeichnet
    if (!rek) { rek = rekorder(form, { onSend: async (blob, ms) => { add((await sprachSenden(chatId, blob, ms, ref())).nachricht); nachSenden(); } }); rek.form = form; }
    return rek;
  }
  // Mikrofon: tippen = Aufnahme mit Knöpfen; gedrückt halten = loslassen sendet, nach links wischen bricht ab
  const onDown = e => {
    const mic = e.target.closest('[data-act=md-mic]'); if (!mic || e.button > 0) return;
    halt = { x: e.clientX, t: Date.now(), timer: setTimeout(() => { if (!halt) return; halt.lang = true; rekorderHolen()?.start(() => !!halt); }, 260) };
  };
  const onMove = e => {
    if (!halt?.lang || rek?.mode !== 'hold') return;
    const dx = e.clientX - halt.x;
    rek.form.querySelector('.md-rec')?.style.setProperty('--dx', `${Math.min(0, dx)}px`);
    if (dx < -90) { rek.klick('cancel'); halt = null; haptic(14); }
  };
  const onUp = () => {
    if (!halt) return;
    clearTimeout(halt.timer);
    if (halt.lang && rek?.mode === 'hold') rek.stop(true);
    halt.fertig = Date.now(); const war = halt; halt = null;
    if (war.lang) { el.dataset.mdSwallow = '1'; setTimeout(() => { delete el.dataset.mdSwallow; }, 350); }
  };
  el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);
  const recKlick = e => { const r = e.target.closest('[data-r]')?.dataset.r; if (r && rek) { e.preventDefault(); e.stopPropagation(); rek.klick(r); } };
  el.addEventListener('click', recKlick, true);

  return {
    vorText: () => `<button type="button" class="btn icon ghost md-plus" data-act="md-plus" aria-label="Trainingsplan oder Workout teilen">${icon('plus')}</button>`,
    nachText: () => `<button type="button" class="btn icon ghost md-emo-btn" data-act="md-fach" aria-label="Emoji, Sticker und GIFs" aria-expanded="false"><span aria-hidden="true">☺</span></button>
      <button type="button" class="btn icon md-mic" data-act="md-mic" aria-label="Sprachnachricht: tippen oder gedrückt halten">${icon('mic')}</button>`,
    body: m => (istMedium(m) ? medienBody(m, m.von === me()) : ''),
    grossEmoji,
    hydrate: list => medienHydrate(list),
    vorschau: m => (istMedium(m) ? medienVorschau(m) : ''),
    meldeBytes,
    bildSenden: async r => { const x = await bildSenden(chatId, r, ref()); nachSenden(); return x; },
    /** data-act aus chat.js' Klick-Behandlung: true, wenn hier erledigt. */
    click(a, b, m) {
      if (!a?.startsWith('md-')) return false;
      if (el.dataset.mdSwallow) return true;
      if (a === 'md-fach') { if (fach) fachZu(); else fachZeigen(); }
      else if (a === 'md-plus') { fachZu(); planTeilen(chatId, add, ref, nachSenden); }
      else if (a === 'md-mic') { fachZu(); rekorderHolen()?.start(false); }
      else if (a === 'md-play' && m) abspielen(m, el);
      else if (a === 'md-bild' && m) bildZeigen(m, { mine: m.von === me(), name: nameOf(m.von), loeschen: () => chatapi.nachrichtLoeschen(m.id).then(() => entfernen(m), e => fehler(e, 'Nicht gelöscht.')) });
      else if (a === 'md-planview' && m) planAnsehen(m, { mine: m.von === me(), nameOf });
      else if (a === 'md-plantake' && m) planNehmen(m, { nameOf });
      return true;
    },
    destroy() {
      wiedergabeStopp(); rek?.weg(); fachZu(); clearTimeout(gifTimer);
      el.removeEventListener('pointerdown', onDown); el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('click', recKlick, true);
    }
  };
}

// ------------------------------------------------------------------ „Senden an …“: ein Foto an mehrere Chats/Freunde
async function zielWahl() {
  const [{ readColl }, liste] = await Promise.all([import('./community.js'), chatapi.chats()]);
  const [profiles, social] = await Promise.all([readColl('profiles').catch(() => ({})), readColl('social').catch(() => ({}))]);
  const ich = (await import('../platform.js')).cap.uid;
  const nameOf = u => (u === ich ? 'Du' : profiles[u]?.display_name || 'Unbekannt');
  const blocked = social[ich]?.blocked || [];
  const chats = (liste.chats || []).filter(c => c.art === 'gruppe' || !(c.mitglieder || []).some(u => u !== ich && blocked.includes(u)));
  const mitChat = new Set(chats.filter(c => c.art !== 'gruppe').flatMap(c => c.mitglieder || []));
  const freunde = (social[ich]?.friends || []).filter(u => u !== ich && (social[u]?.friends || []).includes(ich) && !blocked.includes(u) && !mitChat.has(u));
  const { avatarHTML, hydrateAvatars } = await import('./avatar.js');
  const ziele = [...chats.map(c => ({ key: `c:${c.id}`, chat: c.id, name: chatTitle(c, ich, nameOf), gruppe: c.art === 'gruppe', av: c.art === 'gruppe' ? gruppenAvatarHTML(c.bild, '', icon('users')) : (() => { const o = (c.mitglieder || []).find(u => u !== ich); return avatarHTML(o, nameOf(o), profiles[o]?.avatar_v); })() })),
    ...freunde.map(u => ({ key: `u:${u}`, uid: u, name: nameOf(u), av: avatarHTML(u, nameOf(u), profiles[u]?.avatar_v) }))];
  if (!ziele.length) { toast('Noch keine Freunde zum Senden – füge zuerst Freunde hinzu.'); return null; }
  return new Promise(resolve => {
    const gewaehlt = new Set(); let fertig = false;
    const zeile = z => `<label class="li md-ziel" data-key="${esc(z.key)}">${z.av}<span class="grow"><span class="ttl">${esc(z.name)}</span>${z.gruppe ? '<br><span class="sub">Gruppe</span>' : ''}</span><input type="checkbox" value="${esc(z.key)}" aria-label="${esc(z.name)}"></label>`;
    const sh = openSheet(`<input class="input md-ziel-q" type="search" placeholder="Suchen" aria-label="Freunde und Gruppen suchen" style="margin-bottom:10px">
      <div class="list md-ziele">${ziele.map(zeile).join('')}</div>
      <button class="btn primary md-ziel-ok" disabled style="margin-top:12px;width:100%">${icon('send')}Senden</button>`, { title: 'Senden an …', onClose: () => { if (!fertig) resolve(null); } });
    hydrateAvatars(sh.el);
    const ok = sh.el.querySelector('.md-ziel-ok');
    sh.el.addEventListener('change', e => {
      if (e.target.type !== 'checkbox') return;
      if (e.target.checked) gewaehlt.add(e.target.value); else gewaehlt.delete(e.target.value);
      ok.disabled = !gewaehlt.size; ok.innerHTML = `${icon('send')}Senden${gewaehlt.size ? ` (${gewaehlt.size})` : ''}`;
    });
    sh.el.querySelector('.md-ziel-q').addEventListener('input', e => {
      const q = e.target.value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      sh.el.querySelectorAll('.md-ziel').forEach(r => { const z = ziele.find(x => x.key === r.dataset.key); r.hidden = !!q && !z.name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(q); });
    });
    ok.addEventListener('click', () => { fertig = true; sh.close(); resolve(ziele.filter(z => gewaehlt.has(z.key))); });
  });
}
/** Kamera öffnen, bearbeiten, dann an mehrere Freunde und Gruppen schicken (je Chat eine eigene Nachricht). */
export async function fotoAnMehrere() {
  if (!chatapi.chatVerfuegbar()) { toast('Fotos senden geht mit STRIVON-Konto, sobald dein Server Chats anbietet.'); return; }
  const { einmalFotoAufnehmen } = await import('./einmalfoto.js');
  const r = await einmalFotoAufnehmen({ weiter: true }); if (!r) return;
  let ziele;
  try { ziele = await zielWahl(); } catch (e) { fehler(e, 'Freunde konnten nicht geladen werden.'); return; }
  if (!ziele?.length) return;
  let ok = 0; const fail = [];
  for (const z of ziele) {
    try {
      const cid = z.chat || (await chatapi.chatNeu([z.uid])).chat.id;
      if (r.modus === 'behalten') await bildSenden(cid, r); else await chatapi.fotoSenden(cid, r.blob, r.dauer);
      ok++;
    } catch { fail.push(z.name); }
  }
  if (ok) toast(`${r.modus === 'behalten' ? 'Foto' : 'Einmal-Foto'} an ${ok === 1 ? ziele.find(z => !fail.includes(z.name))?.name : `${ok} Chats`} gesendet.`, { type: 'ok' });
  if (fail.length) toast(`Nicht gesendet an: ${fail.join(', ')}`, { type: 'err', ms: 7000 });
  if (/^#community/.test(location.hash)) go('community/chats');
}

if (typeof document !== 'undefined' && !globalThis.__strivonFotoAn) {
  globalThis.__strivonFotoAn = true;
  document.addEventListener('click', e => { const b = e.target.closest?.('[data-fotoan]'); if (!b) return; e.preventDefault(); fotoAnMehrere(); });
}
