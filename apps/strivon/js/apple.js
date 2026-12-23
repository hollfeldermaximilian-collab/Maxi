// iOS-Verhalten zum Design in css/apple.css, unabhängig von main.js/ui.js (eigenes Modul, nur DOM-Beobachtung):
// 1. Kompakte Titelleiste: Sobald der große Titel (.pagehead h1 bzw. Foto-Kopf) unter der Statusleiste verschwindet,
//    blendet oben eine unscharf hinterlegte Leiste mit dem Titel ein (wie Large Titles in iOS). Tippen scrollt nach oben.
//    Nur am Telefon/Tablet (unter 900 px); am Desktop gibt es die Seitenleiste.
// 2. Blätter (Sheets) mit dem Finger nach unten wischen schließt sie – am Griff oder an der Kopfzeile, im Inhalt nur,
//    wenn er ganz oben steht. Schließen läuft über den vorhandenen Schließen-Knopf (also auch onClose der Ansicht).
// 3. Statusleiste über Foto-Köpfen durchsichtig, solange man ganz oben ist (dunkles Design).
// Respektiert „Bewegung reduzieren“: dann ohne Nachfedern/Animation.

const mqMobile = matchMedia('(max-width: 899.98px)');
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const root = document.documentElement;

// ------------------------------------------------------------------ 1. Kompakte Titelleiste
const bar = document.createElement('div');
bar.className = 'ios-bar';
bar.setAttribute('aria-hidden', 'true'); // nur Zierde: der echte Titel steht als h1 auf der Seite
bar.innerHTML = '<a class="ios-bar-back" hidden tabindex="-1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg><span></span></a><span class="ios-bar-title"></span>';
document.body.appendChild(bar);
const barTitle = bar.querySelector('.ios-bar-title');
const barBack = bar.querySelector('.ios-bar-back');

let head = null; // Element, dessen Verschwinden die Leiste einblendet
let photo = false;

function findHead() {
  const main = document.querySelector('.main') || document.body;
  // erster sichtbarer großer Titel der Ansicht (pagehead, Foto-Kopf, Essen-Kopf …); unsichtbare h1 (sr-only) nur als Name
  const h1 = [...main.querySelectorAll('h1:not(.sr-only), h2.es-h')].find(e => e.getClientRects().length && e.offsetHeight > 4) || null;
  const named = main.querySelector('h1.sr-only')?.textContent || '';
  const mono = h1?.closest('.mono-head') || null;
  photo = !!mono || (!h1 && !!main.querySelector('.mono-head'));
  head = h1;
  // Monolith-Schlagzeilen („Heute.“, „Training.“, Gruß) → in der Leiste der Name des Reiters, sonst der Titel selbst
  const navLabel = document.querySelector('.nav a[aria-current=page] span:last-child')?.textContent || '';
  const own = (h1?.textContent || '').replace(/\s+/g, ' ').trim();
  barTitle.textContent = (named || (mono || /\.$/.test(own) || !own ? navLabel : own)).replace(/\s+/g, ' ').trim();
  const back = !photo && main.querySelector('a.back');
  if (back && back.getAttribute('href')) {
    barBack.hidden = false; barBack.href = back.getAttribute('href');
    barBack.querySelector('span').textContent = (back.textContent || '').trim().slice(0, 18);
  } else barBack.hidden = true;
  update();
}

function update() {
  const safeT = parseFloat(getComputedStyle(root).getPropertyValue('--safe-t')) || 0;
  let on = false;
  if (mqMobile.matches && head && head.isConnected && !document.querySelector('.overlay:not([hidden]) .sheet, .cam, .xr-run')) {
    const r = head.getBoundingClientRect();
    on = r.bottom < 44 + safeT + 2 && barTitle.textContent !== '';
  }
  bar.classList.toggle('on', on);
  root.classList.toggle('ios-bar-on', on);
  root.classList.toggle('ios-photo-top', photo && mqMobile.matches && window.scrollY < 8);
}

let raf = 0;
const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(); }); };
addEventListener('scroll', schedule, { passive: true });
addEventListener('resize', schedule, { passive: true });
mqMobile.addEventListener?.('change', findHead);

let findT = 0;
const scheduleFind = () => { clearTimeout(findT); findT = setTimeout(findHead, 60); };
addEventListener('hashchange', scheduleFind);
new MutationObserver(scheduleFind).observe(document.querySelector('.main') || document.body, { childList: true, subtree: true });
const navEl = document.getElementById('nav');
if (navEl) new MutationObserver(scheduleFind).observe(navEl, { attributes: true, subtree: true, attributeFilter: ['aria-current'] });
scheduleFind();

bar.addEventListener('click', e => {
  if (e.target.closest('.ios-bar-back')) return; // Link folgt seinem href
  window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
});

// ------------------------------------------------------------------ 2. Blätter zum Schließen nach unten wischen
const overlay = document.getElementById('overlay');
if (overlay) {
  let drag = null;
  const sheetOf = t => t?.closest?.('.sheet');
  overlay.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || !mqMobile.matches) return;
    const sh = sheetOf(e.target);
    if (!sh || !sh.querySelector('[data-close]')) return;
    if (e.target.closest('input, textarea, select, [contenteditable], .seg, .switch, canvas, [data-no-swipe]')) return;
    const onHandle = !!e.target.closest('.grab, .sheet-head');
    const body = sh.querySelector('.sheet-body');
    const atTop = (sh.scrollTop || 0) <= 0 && (!body || (body.scrollTop || 0) <= 0);
    if (!onHandle && !atTop) return;
    const m = getComputedStyle(overlay).backgroundColor.match(/rgba?\(([^)]+)\)/);
    const c = m ? m[1].split(',').map(Number) : [0, 0, 0, .5];
    drag = { sh, y0: e.touches[0].clientY, x0: e.touches[0].clientX, t0: performance.now(), dy: 0, active: false, onHandle, rgb: c.slice(0, 3).join(','), a: c.length > 3 ? c[3] : 1 };
  }, { passive: true });
  overlay.addEventListener('touchmove', e => {
    if (!drag) return;
    const dy = e.touches[0].clientY - drag.y0;
    const dx = e.touches[0].clientX - drag.x0;
    if (!drag.active) {
      if (Math.abs(dx) > Math.abs(dy) || dy < 6) { if (dy < -6 || Math.abs(dx) > 10) drag = null; return; }
      drag.active = true; drag.sh.classList.add('ios-drag'); drag.sh.classList.remove('ios-back');
    }
    drag.dy = Math.max(0, dy);
    if (e.cancelable) e.preventDefault();
    drag.sh.style.transform = `translateY(${drag.dy}px)`;
    const k = Math.max(0, 1 - drag.dy / (drag.sh.offsetHeight || 600)); // Abdunkeln nimmt mit dem Weg ab
    overlay.style.backgroundColor = `rgba(${drag.rgb},${(drag.a * k).toFixed(3)})`;
  }, { passive: false });
  const end = () => {
    if (!drag) return;
    const { sh, dy, t0, active } = drag; drag = null;
    if (!active) return;
    sh.classList.remove('ios-drag');
    const v = dy / Math.max(1, performance.now() - t0); // px/ms
    const close = dy > Math.min(140, sh.offsetHeight * .3) || (v > .55 && dy > 30);
    if (close) {
      const btn = sh.querySelector('[data-close]');
      if (reduced()) { overlay.style.backgroundColor = ''; sh.style.transform = ''; btn?.click(); return; }
      sh.classList.add('ios-out');
      setTimeout(() => { overlay.style.backgroundColor = ''; sh.classList.remove('ios-out'); sh.style.transform = ''; btn?.click(); }, 240);
    } else {
      overlay.style.backgroundColor = '';
      if (!reduced()) sh.classList.add('ios-back');
      sh.style.transform = '';
      setTimeout(() => sh.classList.remove('ios-back'), 380);
    }
  };
  overlay.addEventListener('touchend', end, { passive: true });
  overlay.addEventListener('touchcancel', end, { passive: true });
  // Neues Blatt geöffnet → Leiste ausblenden (sie gehört zur Seite darunter)
  new MutationObserver(schedule).observe(overlay, { childList: true, attributes: true, attributeFilter: ['hidden'] });
}
