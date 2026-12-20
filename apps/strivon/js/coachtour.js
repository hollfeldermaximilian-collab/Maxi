// Einführung mit dem STRIVON-Coach: nach dem Onboarding beim ersten Öffnen von „Start“ (oder neu gestartet aus Chat/Hilfe).
// 7 Schritte, Spotlight auf die Leiste, „Dein Start“ und die Coach-Figur. Überspringbar, Weiter/Zurück, Tastatur
// (←/→, Esc, Tab bleibt im Dialog) und Screenreader (Dialog + Live-Region). Erledigt-Status: store meta „coachIntro“.
import { mountFigure } from './coachfigure.js';
import { store } from './store.js';
import { prefs } from './app.js';
import { closeSheet } from './ui.js';
import { premium } from './platform.js';
import { hasRoute } from './main.js';
import { setTouring, buddySpot, cheer, showTip } from './coachbuddy.js';

const M = 10, G = 14; // Abstand zum Rand bzw. zum markierten Bereich
let active = false;

const nav = r => `#nav a[data-r="${r}"]`;
function steps() {
  const pro = premium();
  const pos = prefs().coachPos;
  const on = prefs().coachBuddy !== false;
  const hasPath = !!document.querySelector('#main .startpath');
  return [
    { id: 'hello', title: 'Hi, ich bin Strivon!', text: 'Ich bin dein STRIVON-Coach. In sieben kurzen Schritten zeige ich dir, wie STRIVON aufgebaut ist. Du kannst jederzeit überspringen.' },
    { id: 'today', sel: [nav('today'), '#main .startpath'], title: 'Start', text: `Dein Tag auf einen Blick: Training für heute, Kalorien und Wasser.${hasPath ? ' Unter „Dein Start“ führen dich ein paar kurze Schritte durch das Wichtigste – tipp einfach drauf.' : ''}` },
    { id: 'training', sel: [nav('training')], title: 'Training', text: `Dein Wochenplan: Training starten, Sätze live eintragen, Übungen tauschen.${hasRoute('sport') ? ' Auch Laufen, Radfahren und eigene Workouts findest du hier.' : ''}` },
    { id: 'nutrition', sel: [nav('nutrition')], title: 'Essen', text: `Mahlzeiten per Suche, Barcode oder Foto eintragen, Wasser und Nahrungsergänzung abhaken.${pro ? '' : ' Gehört zu STRIVON Premium.'}` },
    { id: 'history', sel: [nav('history')], title: 'Verlauf', text: 'Alle deine Einheiten und Aktivitäten. Tipp eine an, dann siehst du alle Details.' },
    { id: 'community', sel: [nav('community')], title: 'Freunde', text: `Freunde finden und gemeinsam Challenges machen.${pro ? '' : ' Gehört zu STRIVON Premium.'}` },
    { id: 'ask', title: 'Frag mich!', buddy: true, text: on
      ? `${pos === 'bl' ? 'Ich sitze unten links' : pos === 'tr' ? 'Ich sitze oben rechts' : 'Ich tauche auf jeder Seite an einer anderen Stelle auf'} und gebe dir ab und zu einen Tipp. Tipp mich an, dann kannst du mich alles zur App fragen oder dir einen Trainingsplan bauen lassen.`
      : 'Du hast mich ausgeblendet. Unter Einstellungen → „STRIVON-Coach“ holst du mich zurück – dann kannst du mich alles zur App fragen oder dir einen Trainingsplan bauen lassen.' }
  ];
}

const visible = el => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const pad = (r, p = 6) => ({ left: r.left - p, top: r.top - p, right: r.right + p, bottom: r.bottom + p, width: r.width + 2 * p, height: r.height + 2 * p });
const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms, step = 100) { for (let t = 0; t < ms; t += step) { if (fn()) return true; await wait(step); } return !!fn(); }

/** Tour starten. auto: nur wenn noch nicht erledigt (vom Router auf „Start“); force: aus Chat/Hilfe neu starten. */
export async function startTour({ auto = false } = {}) {
  if (active || document.getElementById('coachtour')) return;
  if (auto && store.meta('coachIntro', null)?.done) return;
  active = true;
  try {
    if (auto) {
      // Ein offenes Blatt (z. B. Begrüßung) erst schließen lassen – höchstens eine Minute warten
      const ok = await until(() => !document.querySelector('#overlay:not([hidden])') && location.hash.replace('#', '').split('/')[0] === 'today', 60000, 400);
      if (!ok) { active = false; return; }
    } else {
      closeSheet();
      if (location.hash.replace('#', '').split('/')[0] !== 'today') location.hash = 'today';
    }
    await until(() => visible(document.querySelector('#main .view[data-view="today"]')) && visible(document.querySelector(nav('today'))), 5000);
    run();
  } catch (e) { active = false; console.error(e); }
}

function run() {
  const list = steps();
  let i = 0, done = false;
  const prevFocus = document.activeElement;
  setTouring(true);
  const inertEls = ['main', 'nav', 'sessionbar'].map(id => document.getElementById(id)).filter(Boolean);
  inertEls.forEach(el => { el.inert = true; });

  const layer = document.createElement('div');
  layer.id = 'coachtour'; layer.className = 'ct';
  layer.setAttribute('role', 'dialog'); layer.setAttribute('aria-modal', 'true');
  layer.setAttribute('aria-labelledby', 'ct-title'); layer.setAttribute('aria-describedby', 'ct-text');
  layer.innerHTML = `<svg class="ct-mask" aria-hidden="true" focusable="false"><defs><mask id="ct-m" maskUnits="userSpaceOnUse"><rect x="0" y="0" width="100%" height="100%" fill="#fff"/><g class="ct-holes"></g></mask></defs><rect class="ct-shade" x="0" y="0" width="100%" height="100%" mask="url(#ct-m)"/><g class="ct-rings"></g></svg>
    <div class="ct-card">
      <div class="ct-top"><div class="ct-fig"></div><div><p class="ct-step"></p><h2 id="ct-title" tabindex="-1"></h2></div></div>
      <p class="ct-text" id="ct-text"></p>
      <div class="ct-dots" aria-hidden="true">${list.map(() => '<i></i>').join('')}</div>
      <div class="ct-btns"><button type="button" class="btn" data-ct="back">Zurück</button><button type="button" class="btn primary" data-ct="next">Weiter</button></div>
      <button type="button" class="btn ghost ct-skipb" data-ct="skip">Überspringen</button>
    </div>
    <p class="sr-only" aria-live="polite"></p>`;
  document.body.appendChild(layer);
  const card = layer.querySelector('.ct-card'), figBox = layer.querySelector('.ct-fig');
  // Strivon in der Karte: winkt zur Begrüßung, schaut/zeigt danach zur markierten Stelle (Blick setzt layout())
  const fig = mountFigure(figBox, { mood: 'hallo', deco: true, follow: false });
  const look = (lx = 0, ly = 0) => { fig.el.style.setProperty('--lx', lx.toFixed(2)); fig.el.style.setProperty('--ly', ly.toFixed(2)); };
  const $ = s => layer.querySelector(s);

  function holes() {
    const st = list[i];
    const rs = (st.sel || []).map(s => document.querySelector(s)).filter(visible).map(el => pad(el.getBoundingClientRect()));
    if (st.buddy) { const r = buddySpot(); if (r) rs.push(pad(r, 8)); }
    return rs;
  }

  function layout() {
    const rs = holes();
    const W = innerWidth, H = innerHeight;
    const cs = getComputedStyle(document.documentElement);
    const sf = k => parseFloat(cs.getPropertyValue(k)) || 0;
    const L = M + sf('--safe-l'), R = W - M - sf('--safe-r'), T = M + sf('--safe-t'), B = H - M - sf('--safe-b');
    $('.ct-holes').innerHTML = rs.map(r => `<rect x="${r.left}" y="${r.top}" width="${r.width}" height="${r.height}" rx="16" fill="#000"/>`).join('');
    $('.ct-rings').innerHTML = rs.map(r => `<rect class="ct-ring" x="${r.left}" y="${r.top}" width="${r.width}" height="${r.height}" rx="16"/>`).join('');
    const w = card.offsetWidth, h = card.offsetHeight;
    const cx = x => Math.min(Math.max(x, L), Math.max(L, R - w)), cy = y => Math.min(Math.max(y, T), Math.max(T, B - h));
    let pos = { x: cx((W - w) / 2), y: cy((H - h) / 2) };
    if (rs.length) {
      // Karte neben einen markierten Bereich legen, ohne einen davon zu verdecken
      const order = innerWidth >= 900 ? ['right', 'bottom', 'top', 'left'] : ['top', 'bottom', 'right', 'left'];
      const cands = [];
      for (const r of rs) for (const s of order) {
        let x, y;
        if (s === 'top') { y = r.top - G - h; x = cx(r.left + r.width / 2 - w / 2); if (y < T) continue; }
        else if (s === 'bottom') { y = r.bottom + G; x = cx(r.left + r.width / 2 - w / 2); if (y + h > B) continue; }
        else if (s === 'right') { x = r.right + G; y = cy(r.top + r.height / 2 - h / 2); if (x + w > R) continue; }
        else { x = r.left - G - w; y = cy(r.top + r.height / 2 - h / 2); if (x < L) continue; }
        cands.push({ x, y });
      }
      // sonst die Lage, die am wenigsten markierte Fläche verdeckt
      const hidden = c => rs.reduce((a, r) => a + Math.max(0, Math.min(c.x + w, r.right) - Math.max(c.x, r.left)) * Math.max(0, Math.min(c.y + h, r.bottom) - Math.max(c.y, r.top)), 0);
      pos = cands.map(c => ({ ...c, a: hidden(c) })).sort((a, b) => a.a - b.a)[0] || pos;
    }
    card.style.left = `${Math.round(pos.x)}px`; card.style.top = `${Math.round(pos.y)}px`;
    // Figur schaut zum (ersten) markierten Bereich; liegt er darüber, zeigt sie mit erhobenem Arm hin
    const st = list[i];
    if (rs.length) {
      const f = figBox.getBoundingClientRect(), r = rs[0];
      const hx = r.left + r.width / 2, hy = r.top + r.height / 2, fx = f.left + f.width / 2, fy = f.top + f.height / 2;
      const cl = v => Math.max(-1, Math.min(1, v));
      look(cl((hx - fx) / 160), cl((hy - fy) / 160));
      const want = hy < f.top - 10 ? 'pfeift' : 'hallo';
      if (st._state !== want) { st._state = want; fig.set(want); }
    } else look();
  }

  function render(first = false) {
    const st = list[i];
    if (!st.buddy) setTouring(true); // Ecken-Figur nur im letzten Schritt zeigen
    // „Dein Start“ in den oberen Bereich holen, damit die Karte darunter Platz hat
    const path = st.id === 'today' ? document.querySelector('#main .startpath') : null;
    if (path) { const r = path.getBoundingClientRect(), t = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-t')) || 0; window.scrollTo({ top: Math.max(0, r.top + scrollY - t - 14), behavior: 'instant' }); }
    else if (first || st.id === 'hello') window.scrollTo({ top: 0, behavior: 'instant' });
    $('.ct-step').textContent = `Schritt ${i + 1} von ${list.length}`;
    $('#ct-title').textContent = st.title;
    $('#ct-text').textContent = st.text;
    layer.querySelectorAll('.ct-dots i').forEach((d, k) => d.classList.toggle('on', k === i));
    $('[data-ct=back]').hidden = i === 0;
    $('[data-ct=skip]').hidden = i === list.length - 1;
    $('[data-ct=next]').textContent = i === list.length - 1 ? 'Fertig' : i === 0 ? 'Los geht’s' : 'Weiter';
    $('[aria-live]').textContent = `Schritt ${i + 1} von ${list.length}: ${st.title}. ${st.text}`;
    st._state = null;
    if (!(st.sel || st.buddy)) { fig.set(i === list.length - 1 ? 'jubelt' : 'hallo'); look(); }
    layout();
    $('[data-ct=next]').focus({ preventScroll: true });
  }

  function finish(skipped) {
    if (done) return; done = true;
    store.setMeta('coachIntro', { done: true, at: new Date().toISOString(), skipped: !!skipped });
    removeEventListener('resize', onResize); removeEventListener('hashchange', onHash);
    document.removeEventListener('keydown', onKey, true);
    fig.destroy();
    layer.remove();
    inertEls.forEach(el => { el.inert = false; });
    setTouring(false);
    active = false;
    const buddy = document.querySelector('#coachbuddy:not([hidden]) .cb-fig');
    (buddy || (prevFocus?.isConnected ? prevFocus : document.getElementById('main')))?.focus?.({ preventScroll: true });
    if (!skipped) { cheer(); setTimeout(() => showTip('Viel Spaß mit STRIVON! Tipp mich an, wenn du eine Frage hast.', null), 1400); }
  }

  const go = d => { const n = i + d; if (n < 0) return; if (n >= list.length) { finish(false); return; } i = n; render(); };
  layer.addEventListener('click', e => {
    const b = e.target.closest('[data-ct]'); if (!b) return;
    if (b.dataset.ct === 'next') go(1); else if (b.dataset.ct === 'back') go(-1); else finish(true);
  });
  const onKey = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(true); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); go(1); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); return; }
    if (e.key === 'Tab') { // Fokus bleibt in der Karte
      const f = [...card.querySelectorAll('button')].filter(b => !b.hidden);
      if (!f.length) return;
      const k = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(k + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
  };
  let rt = 0;
  const onResize = () => { cancelAnimationFrame(rt); rt = requestAnimationFrame(layout); };
  const onHash = () => { if (location.hash.replace('#', '').split('/')[0] !== 'today') finish(true); };
  addEventListener('resize', onResize);
  addEventListener('hashchange', onHash);
  document.addEventListener('keydown', onKey, true);
  render(true);
}

