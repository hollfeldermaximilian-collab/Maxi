// Vorschauseite: Bühne, Chat mit Strivon, Stimmungs-Galerie, Steckbrief.
import { mountCoach, MOODS, PAL, ACCENT, STYLE_MOOD } from './strivon-coach.js';
import { createBrain, QUICK, STYLES } from './coach-brain.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ohne Speicher geht es auch */ } }
};

const hot = window.claude?.hot;
const START = { style: store.get('strivon-style') || 'locker', log: [] };
let S = START;

// ---------------------------------------------------------------- Figuren
const hero = mountCoach($('hero'), { mood: 'hallo', onBoop: booped });
mountCoach($('ava'), { mood: 'idle', boop: false, follow: false, label: 'Strivon' });

const cap = $('cap');
const showMood = () => {
  cap.textContent = MOODS[hero.mood].name;
  for (const b of $('moods').children) b.setAttribute('aria-pressed', String(b.dataset.m === hero.mood));
};
new MutationObserver(showMood).observe(hero.el, { attributes: true, attributeFilter: ['class'] });

$('moods').innerHTML = Object.entries(MOODS).map(([k, m]) => `<button type="button" data-m="${k}" aria-pressed="false">${esc(m.name)}</button>`).join('');
$('moods').addEventListener('click', e => { const b = e.target.closest('button'); if (b) play(b.dataset.m); });
showMood();

$('gal').innerHTML = Object.entries(MOODS).map(([k, m]) =>
  `<button type="button" class="card" data-m="${k}"><span class="pic"><span data-host="${k}"></span></span><strong>${esc(m.name)}</strong><span>${esc(m.when)}</span></button>`).join('');
for (const h of document.querySelectorAll('#gal [data-host]')) mountCoach(h, { mood: h.dataset.host, boop: false });
$('gal').addEventListener('click', e => {
  const c = e.target.closest('.card'); if (!c) return;
  play(c.dataset.m);
  document.querySelector('.stage').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'nearest' });
});

$('sw').innerHTML = [
  ['Fell', PAL.fur], ['Schatten', PAL.shade], ['Glanz', PAL.sheen],
  ['Randlicht', PAL.rim], ['STRIVON-Grün', ACCENT.base], ['Zunge', PAL.tongue]
].map(([n, c]) => `<div style="--c:${c}">${n}<span>${c}</span></div>`).join('');

const STYLE_SAMPLE = {
  locker: '„Jeder Satz zählt! Heute nur 10 Minuten? Das ist mehr als null – ich bin dabei.“',
  streng: '„Motivation kommt nach dem ersten Satz, nicht davor. Schuhe an. Zehn Minuten.“',
  sachlich: '„Regelmäßigkeit schlägt Intensität. Plane feste Tage und miss Fortschritt an Wiederholungen.“'
};
$('styles').innerHTML = Object.entries(STYLES).map(([k, s]) =>
  `<div class="sty"><div class="pic"><div data-sty="${k}"></div></div><div><h3>${s.name}</h3><p>${STYLE_SAMPLE[k]}</p><small>${s.desc} Grundstimmung: ${MOODS[STYLE_MOOD[k]].name}.</small></div></div>`).join('');
for (const h of document.querySelectorAll('[data-sty]')) mountCoach(h, { mood: STYLE_MOOD[h.dataset.sty], boop: false });

// Stimmung auf der Bühne: kurz zeigen, dann zurück in Grundhaltung
let restT = 0, busy = false, speaking = false;
function settle(m, ms = 5200) {
  clearTimeout(restT);
  hero.setMood(m);
  if (m !== 'idle') restT = setTimeout(() => { if (!busy && !speaking) hero.setMood('idle'); }, ms);
}
function play(m) { hero.talk(false); settle(m, 9000); }

// ---------------------------------------------------------------- Chat
const brain = createBrain({ style: S.style });
const log = $('log'), chips = $('chips');
const scroll = () => { log.scrollTop = log.scrollHeight; };

function bubble(who, text, extra = '') {
  const el = document.createElement('div');
  el.className = `msg ${who} ${extra}`;
  el.textContent = text;
  log.append(el); scroll();
  return el;
}

function planHTML(p) {
  return `<h3>${esc(p.title)}</h3>${p.days.map(d => `<div class="day"><header><b>${esc(d.wd)}</b><strong>${esc(d.name)}</strong><span>${esc(d.est)}</span></header><ul>${d.items.map(i => `<li><span>${esc(i.name)}</span>${i.scheme ? `<em>${esc(i.scheme)}</em>` : ''}</li>`).join('')}</ul></div>`).join('')}<ol>${p.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ol><div class="acts"><button type="button" class="go" data-a="take">Plan übernehmen</button><button type="button" data-a="copy">Kopieren</button></div>`;
}
const planText = p => [p.title, ...p.days.map(d => `\n${d.wd} – ${d.name} (${d.est})\n${d.items.map(i => `• ${i.name}${i.scheme ? `: ${i.scheme}` : ''}`).join('\n')}`), '', ...p.notes.map(n => `– ${n}`)].join('\n');

function planCard(p) {
  const el = document.createElement('div');
  el.className = 'plan';
  el.innerHTML = planHTML(p);
  el.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.a === 'copy') {
      try { await navigator.clipboard.writeText(planText(p)); b.textContent = 'Kopiert'; }
      catch { b.textContent = 'Kopieren nicht möglich'; }
      setTimeout(() => { b.textContent = 'Kopieren'; }, 1800);
      return;
    }
    b.disabled = true; b.textContent = 'Übernommen';
    settle('jubelt', 3200);
    say({ text: 'Stark! In der App landet dein Plan jetzt als Vorschau – du schaust ihn dir an und bestätigst. Hier in der Vorschau wird nichts gespeichert.', mood: 'jubelt', chips: [{ label: 'Wann Gewicht steigern?', send: 'Wann soll ich das Gewicht steigern?' }, { label: 'Wie starte ich ein Training?', send: 'Wie starte ich ein Training?' }] }, { record: true });
  });
  log.append(el);
  return el;
}

function setChips(list = []) {
  chips.innerHTML = list.map((c, i) => `<button type="button" data-i="${i}">${esc(c.label)}</button>`).join('');
  chips._list = list;
}
chips.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const c = chips._list[+b.dataset.i];
  if (c.act) ask({ act: c.act, label: c.label }); else ask({ text: c.send || c.label });
});

// Antwort anzeigen: Mund bewegt sich, während der Text erscheint
async function say(r, { record = true, instant = false } = {}) {
  const el = bubble('c', '', r.source === 'ki' ? 'ki' : '');
  if (instant || reduced()) el.textContent = r.text;
  else {
    hero.talk(true);
    const words = r.text.split(/(\s+)/);
    const per = Math.max(12, Math.min(40, 1400 / words.length));
    let out = '';
    for (const w of words) { out += w; el.textContent = out; scroll(); if (w.trim()) await sleep(per); }
    hero.talk(false);
  }
  if (r.step) { const s = document.createElement('div'); s.className = 'step'; s.textContent = `Frage ${r.step} von ${r.steps}`; log.append(s); }
  const card = r.plan ? planCard(r.plan) : null;
  setChips(r.chips || (brain.inWizard ? [] : QUICK.slice(0, 4)));
  if (!instant) { settle(r.mood || 'idle'); speak(r.text); }
  if (record) { S.log.push({ w: 'c', t: r.text, p: r.plan || null, k: r.source === 'ki' }); S.log = S.log.slice(-40); }
  // Beim Plan an seinen Anfang springen, sonst ans Ende
  if (card) log.scrollTop = el.offsetTop - 12; else scroll();
}

let ctl = null;
async function ask(q) {
  if (busy) return;
  const shown = q.label || q.text;
  bubble('u', shown);
  S.log.push({ w: 'u', t: shown });
  setChips([]);
  busy = true; clearTimeout(restT); hero.setMood('denkt');
  const dots = document.createElement('div');
  dots.className = 'msg c dots'; dots.innerHTML = '<i></i><i></i><i></i>'; dots.setAttribute('aria-label', 'Strivon denkt nach');
  log.append(dots); scroll();
  ctl = new AbortController();
  let live = null;
  try {
    const [r] = await Promise.all([
      brain.reply(q, {
        signal: ctl.signal,
        onText: t => {
          if (!live) { dots.remove(); live = bubble('c', '', 'ki'); hero.talk(true); }
          live.textContent = t; scroll();
        }
      }),
      sleep(reduced() ? 0 : 650)
    ]);
    dots.remove();
    if (live) {
      live.textContent = r.text; hero.talk(false);
      S.log.push({ w: 'c', t: r.text, k: true });
      setChips(r.chips || QUICK.slice(0, 4));
      settle(r.mood || 'spricht'); speak(r.text);
    } else await say(r);
  } catch (e) {
    dots.remove(); live?.remove(); hero.talk(false); settle('idle');
    if (e?.name !== 'AbortError') bubble('c', 'Da ist etwas schiefgelaufen. Frag mich gleich noch mal.');
  } finally { busy = false; ctl = null; }
}

$('f').addEventListener('submit', e => {
  e.preventDefault();
  const t = $('ask').value.trim(); if (!t || busy) return;
  $('ask').value = '';
  ask({ text: t });
});

// ---------------------------------------------------------------- Coach-Stil
const STYLE_LINE = {
  locker: 'Passt! Ich bleib locker und feuer dich an.',
  streng: 'Gut. Ab jetzt gibt’s Klartext.',
  sachlich: 'Verstanden. Ab jetzt sachlich.'
};
function markStyle() { for (const b of $('style').children) b.setAttribute('aria-pressed', String(b.dataset.s === brain.style)); }
$('style').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.dataset.s === brain.style) return;
  brain.setStyle(b.dataset.s); S.style = b.dataset.s; store.set('strivon-style', S.style); markStyle();
  say({ text: STYLE_LINE[S.style], mood: STYLE_MOOD[S.style], chips: chips._list?.length ? chips._list : QUICK.slice(0, 4) });
});

// ---------------------------------------------------------------- Antippen
let boops = 0;
const BOOP = ['Hey! Das kitzelt.', 'Pfote weg vom Bart – wir haben Training vor uns.', 'Okay, okay. Genug gekuschelt. Bauen wir deinen Plan?'];
function booped() {
  boops++;
  if (!busy) { clearTimeout(restT); hero.flash('jubelt', 900, 'idle'); }
  if (boops % 4 === 0 && !busy) {
    const i = Math.min(boops / 4 - 1, BOOP.length - 1);
    say({ text: BOOP[i], mood: i === 2 ? 'pfeift' : 'jubelt', chips: i === 2 ? [{ label: 'Plan mit mir erstellen', act: 'plan' }] : undefined });
  }
}

// ---------------------------------------------------------------- Kopieren
$('copy').addEventListener('click', async () => {
  const b = $('copy');
  try { await navigator.clipboard.writeText($('snip').textContent); b.textContent = 'Kopiert'; }
  catch { b.textContent = 'Nicht möglich'; }
  setTimeout(() => { b.textContent = 'Kopieren'; }, 1800);
});

// ---------------------------------------------------------------- Claude (optional): freie Fragen + Vorlesen
let tts = null, voiceOn = false;
function speak(text) {
  if (!tts || !voiceOn || !text) return;
  tts.speak(text.replace(/[•→≈]/g, ' ').slice(0, 1900), { voice: 'buttery', language: 'de' }).catch(() => {});
}
(async () => {
  const use = window.claude?.use;
  if (!use) return;
  const [sample, t] = await Promise.all([use('sample').catch(() => null), use('tts').catch(() => null)]);
  if (sample) {
    brain.setAsk(async (messages, { system, onText, signal }) => {
      const input = messages.map((m, i) => (i === 0 ? { role: m.role, content: `${system}\n\n---\n\n${m.content}` } : m));
      try {
        const r = await sample(input, { onText: ({ text }) => onText?.(text), signal, modelTier: 'default', cache: false });
        return r.text;
      } catch (e) {
        if (e?.code === 'not_granted') { brain.setAsk(null); $('mode').textContent = 'Coach · antwortet aus dem App-Wissen'; }
        throw e;
      }
    });
    $('mode').textContent = 'Coach · App-Wissen, freie Fragen mit KI';
    $('note').textContent = 'Vorschau: Fragen zur App beantwortet Strivon aus eingebautem App-Wissen, alles andere Claude – beim ersten Mal fragt dich Claude um Erlaubnis. Hier wird nichts gespeichert.';
  }
  if (t) {
    tts = t;
    const v = $('voice');
    v.hidden = false;
    v.addEventListener('click', () => {
      voiceOn = !voiceOn; v.setAttribute('aria-pressed', String(voiceOn));
      if (!voiceOn) tts.stop?.();
      else { const last = [...log.querySelectorAll('.msg.c:not(.dots)')].pop(); if (last) speak(last.textContent); }
    });
    tts.onState?.(({ state }) => {
      if (state === 'speaking') { speaking = true; hero.talk(true); }
      else if (speaking) { speaking = false; hero.talk(false); settle(hero.mood === 'spricht' ? 'idle' : hero.mood); }
    });
  }
})();

// ---------------------------------------------------------------- Start und Wiederherstellen
function start(data) {
  if (data?.log?.length) S = { style: STYLES[data.style] ? data.style : 'locker', log: data.log };
  brain.setStyle(S.style); markStyle();
  if (S.log.length) {
    for (const m of S.log) {
      if (m.w === 'u') bubble('u', m.t);
      else { bubble('c', m.t, m.k ? 'ki' : ''); if (m.p) planCard(m.p); }
    }
    scroll();
    setChips(QUICK.slice(0, 4)); hero.setMood('idle');
  } else {
    const hi = brain.reply({ text: 'hallo' });
    hi.then(r => say({ ...r, chips: [{ label: 'Plan mit mir erstellen', act: 'plan' }, ...QUICK.slice(1, 5)] }, { instant: true }));
    settle('hallo', 6000);
  }
  hot?.snapshot?.(() => ({ style: S.style, log: S.log }));
}
if (hot?.ready) hot.ready(start); else start(hot?.data ?? {});
