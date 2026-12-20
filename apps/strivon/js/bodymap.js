/*
 * 3D-Muskelkarte mit realistischem Körpermodell (MakeHuman, CC0) – teilt Asset und Shader mit viewer3d.js (human.js).
 *
 *   const map = await mountBodyMap(el, { values: { chest: 0.8 }, selected: 'chest', side: 'front', onSelect: (id) => … });
 *   map.update({ values, selected, side });   // Teil-Updates erlaubt
 *   map.dispose();
 *
 * values: { [muskelId]: 0…1 } – 0/fehlend = neutrale Haut, wenig = hellgrün, viel = #16A34A mit Leuchten.
 * Vorne/Hinten dreht die Kamera, Ziehen dreht frei, Tippen wählt die Muskelgruppe (Raycast → Region → onSelect).
 * Ohne WebGL oder Asset: SVG-Karte aus musclemap.js (gleiche Daten, Klick auf [data-m]).
 */
import { loadVendor } from './platform.js';
import { loadingBar } from './loader.js';
import { loadHumanAsset, createHuman, rgbLinear, currentTheme, onThemeChange } from './human.js';
import { MUSCLES, muscleName, muscleMapSVG } from './musclemap.js';

const CSS_ID = 'bodymap-css';
const CSS = `
.bm-root{--bm-ink:var(--ink,#F5F5F5);--bm-ink2:var(--ink2,#B8B8B8);--bm-surface:var(--surface,#121212);--bm-accent:var(--accent,#22C55E);--bm-stage:linear-gradient(180deg,#161616 0%,#111111 55%,#0B0B0B 100%)}
:root[data-theme=light] .bm-root{--bm-ink:var(--ink,#0F1A14);--bm-ink2:var(--ink2,#4A5A51);--bm-surface:var(--surface,#FFFFFF);--bm-accent:var(--accent,#15803D);--bm-stage:linear-gradient(180deg,#FFFFFF 0%,#F7FAF8 55%,#EEF3F0 100%)}
.bm-root{position:relative;width:100%;border-radius:16px;overflow:hidden;background:var(--bm-stage);color:var(--bm-ink);isolation:isolate;-webkit-tap-highlight-color:transparent}
.bm-root.bm-auto{aspect-ratio:10/19;max-height:78vh}
.bm-root.bm-fill{height:100%}
.bm-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab;touch-action:pan-y;outline:none}
.bm-canvas.bm-drag{cursor:grabbing}
.bm-canvas:focus-visible{box-shadow:inset 0 0 0 2px var(--bm-accent)}
.bm-wait .bm-canvas,.bm-wait .bm-focus{opacity:0}
.bm-canvas{transition:opacity .2s ease}
.bm-svg{width:100%;height:100%;display:flex;justify-content:center}
.bm-svg svg{width:100%;height:100%;max-height:78vh}
.bm-svg [data-m]:focus-visible{stroke:var(--bm-ink);stroke-width:2}
.bm-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.bm-list{list-style:none;margin:0;padding:0}
.bm-focus{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);padding:6px 12px;border-radius:999px;background:var(--bm-ink);color:var(--bm-surface);font-size:13px;font-weight:600;pointer-events:none;white-space:nowrap}
.bm-focus[hidden]{display:none}
`;
// Muskeln, die man besser von hinten sieht (für Tastaturfokus)
const BACK_IDS = new Set(['back', 'triceps', 'glutes', 'hamstrings', 'calves', 'neck']);
const DEG = Math.PI / 180;
const LIGHT = '#86efac', STRONG = '#16a34a';
// Licht je Thema: hell = bisherige Werte; dunkel = kräftigeres Gegenlicht, dunkler Bodenreflex
const LIGHTS = {
  light: { hemi: ['#ffffff', '#c9d3ce', 0.6], key: ['#fff6ec', 1.05], rim: ['#f1fff7', 0.7], fill: ['#ffffff', 0.35] },
  dark: { hemi: ['#ffffff', '#1d201e', 0.55], key: ['#fff3e6', 1.1], rim: ['#e9fff1', 1.6], fill: ['#ffffff', 0.38] },
};

function injectCss() {
  if (document.getElementById(CSS_ID)) return;
  const st = document.createElement('style');
  st.id = CSS_ID; st.textContent = CSS;
  document.head.appendChild(st);
}
const clamp01 = (v) => (Number.isFinite(+v) ? Math.min(1, Math.max(0, +v)) : 0);
function describe(v) {
  if (v === undefined || v === null || !Number.isFinite(+v)) return 'keine Daten';
  const t = clamp01(v);
  if (t === 0) return '0 %, nicht beansprucht';
  return `${Math.round(t * 100)} %, ${t < 0.34 ? 'gering' : t < 0.67 ? 'mittel' : 'hoch'}`;
}
const prefersReduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export async function mountBodyMap(el, { values = {}, selected = null, side = 'front', onSelect } = {}) {
  injectCss();
  const state = { values: { ...values }, selected: selected || null, side: side === 'back' ? 'back' : 'front', disposed: false };
  const cb = typeof onSelect === 'function' ? onSelect : () => {};
  const root = document.createElement('div');
  root.className = 'bm-root ' + (el.clientHeight > 40 ? 'bm-fill' : 'bm-auto');
  el.appendChild(root);
  const cleanups = [];
  const on = (t, ev, fn, opt) => { t.addEventListener(ev, fn, opt); cleanups.push(() => t.removeEventListener(ev, fn, opt)); };

  // ---------- Rückfall: SVG ----------
  function mountSvg() {
    root.textContent = '';
    const wrap = document.createElement('div');
    wrap.className = 'bm-svg';
    root.appendChild(wrap);
    const render = () => { wrap.innerHTML = muscleMapSVG({ values: state.values, selected: state.selected, side: state.side }); };
    render();
    const pick = (e) => { const t = e.target.closest && e.target.closest('[data-m]'); if (t && wrap.contains(t)) cb(t.getAttribute('data-m')); };
    on(wrap, 'click', pick);
    on(wrap, 'keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { const t = e.target.closest && e.target.closest('[data-m]'); if (t) { e.preventDefault(); cb(t.getAttribute('data-m')); } } });
    cleanups.push(onThemeChange(() => { if (!state.disposed) render(); })); // musclemap.js liest das Thema beim Zeichnen
    return {
      update(o = {}) {
        if (state.disposed) return;
        if (o.values) state.values = { ...o.values };
        if ('selected' in o) state.selected = o.selected || null;
        if (o.side) state.side = o.side === 'back' ? 'back' : 'front';
        render();
      },
      dispose() {
        if (state.disposed) return;
        state.disposed = true;
        for (const c of cleanups) c();
        root.remove();
      },
    };
  }

  // ---------- 3D ----------
  // Ladebalken: three.js (~45 %, nicht messbar) → Körpermodell (empfangene Bytes, bis 90 %) → erstes Bild = 100 %
  const loading = loadingBar(root, { label: 'Muskelkarte wird geladen …', overlay: true, creep: false });
  root.classList.add('bm-wait');
  let T, asset;
  try {
    if (!window.THREE) loading.creep(0.45, 2500);
    await loadVendor('three');
    T = window.THREE;
    if (!T) throw new Error('three.js fehlt');
    loading.set(0.45).creep(0.5, 1500); // bis die ersten Bytes des Modells eintreffen
    asset = await loadHumanAsset((f) => loading.set(0.45 + 0.45 * f));
  } catch (e) {
    console.warn('[bodymap] 3D nicht verfügbar, SVG-Karte:', e && e.message ? e.message : e);
    loading.remove(); root.classList.remove('bm-wait');
    return mountSvg();
  }
  if (state.disposed) { loading.remove(); root.classList.remove('bm-wait'); return mountSvg(); }
  loading.set(0.9);

  const canvas = document.createElement('canvas');
  canvas.className = 'bm-canvas';
  canvas.tabIndex = -1;
  canvas.setAttribute('role', 'img');
  const focusTag = document.createElement('div');
  focusTag.className = 'bm-focus'; focusTag.hidden = true; focusTag.setAttribute('aria-hidden', 'true');
  const list = document.createElement('ul');
  list.className = 'bm-list bm-sr';
  list.setAttribute('aria-label', 'Muskelgruppen');
  const btns = {};
  for (const m of MUSCLES) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.m = m.id;
    li.appendChild(b); list.appendChild(li);
    btns[m.id] = b;
  }
  root.append(canvas, focusTag, list);

  let G = null;
  try {
    const attrs = { antialias: true, alpha: true, premultipliedAlpha: true, depth: true, stencil: false, powerPreference: 'low-power' };
    const gl = canvas.getContext('webgl2', attrs) || canvas.getContext('webgl', attrs);
    if (!gl) throw new Error('kein WebGL');
    const renderer = new T.WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true, powerPreference: 'low-power' });
    try {
      if (T.ColorManagement && 'legacyMode' in T.ColorManagement) T.ColorManagement.legacyMode = false;
      renderer.outputEncoding = T.sRGBEncoding;
      renderer.toneMapping = T.ACESFilmicToneMapping;
      renderer.setClearColor(0xffffff, 0);
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      const scene = new T.Scene();
      const camera = new T.PerspectiveCamera(24, 0.5, 0.1, 20);
      const hemi = new T.HemisphereLight('#ffffff', '#c9d3ce', 0.6);
      scene.add(hemi);
      const rig = new T.Group();
      const key = new T.DirectionalLight('#fff6ec', 1.05); key.position.set(1.6, 2.8, 2.6);
      const rim = new T.DirectionalLight('#f1fff7', 0.7); rim.position.set(-2.2, 2.4, -2.6);
      const fill = new T.DirectionalLight('#ffffff', 0.35); fill.position.set(-2.4, 1.0, 2.0);
      rig.add(key, rim, fill);
      scene.add(rig);
      const hu = createHuman(T, asset, { top: false, glow: 0.5 });
      scene.add(hu.mesh);
      poseNeutral(T, hu);
      G = { renderer, scene, camera, rig, hu, hemi, key, rim, fill, theme: null, ray: new T.Raycaster(), ndc: new T.Vector2(), w: 0, h: 0,
        c0: rgbLinear(T, LIGHT), c1: rgbLinear(T, STRONG), rgb: [0, 0, 0] };
      setTheme(currentTheme());
    } catch (e) {
      renderer.dispose(); if (renderer.forceContextLoss) renderer.forceContextLoss();
      throw e;
    }
  } catch (e) {
    console.warn('[bodymap] WebGL-Fehler, SVG-Karte:', e && e.message ? e.message : e);
    canvas.remove(); list.remove(); focusTag.remove(); loading.remove(); root.classList.remove('bm-wait');
    return mountSvg();
  }

  // ---------- Thema (live über 'strivon:theme') ----------
  function setTheme(name) {
    const p = LIGHTS[name];
    if (!G || !p || G.theme === name) return;
    G.theme = name;
    G.hemi.color.set(p.hemi[0]); G.hemi.groundColor.set(p.hemi[1]); G.hemi.intensity = p.hemi[2];
    for (const k of ['key', 'rim', 'fill']) { G[k].color.set(p[k][0]); G[k].intensity = p[k][1]; }
    G.hu.setTheme(name);
  }
  cleanups.push(onThemeChange((t) => { if (!state.disposed && G) { setTheme(t); schedule(); } }));

  // ---------- Kamera / Rendern ----------
  const rm = prefersReduced();
  const view = { yaw: state.side === 'back' ? Math.PI : 0, goal: state.side === 'back' ? Math.PI : 0 };
  let raf = 0, last = 0, visible = true, waiting = true;
  function fit() {
    const cam = G.camera;
    const vf = cam.fov * DEG;
    // Körper ~1,80 m hoch (inkl. Rand), ~0,75 m breit
    const dH = (0.98) / Math.tan(vf / 2);
    const dW = (0.44) / (Math.tan(vf / 2) * cam.aspect);
    G.dist = Math.max(dH, dW) + 0.15;
  }
  function place() {
    const d = G.dist || 5, y = 0.9;
    G.camera.position.set(Math.sin(view.yaw) * d, y + 0.1, Math.cos(view.yaw) * d);
    G.camera.lookAt(0, y, 0);
    G.rig.rotation.y = view.yaw;
  }
  function frame(now) {
    raf = 0;
    if (state.disposed || !G) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    let again = false;
    const d = view.goal - view.yaw;
    if (Math.abs(d) > 1e-3) {
      if (rm) view.yaw = view.goal; else { view.yaw += d * (1 - Math.exp(-dt * 8)); again = true; }
    } else view.yaw = view.goal;
    place();
    G.renderer.render(G.scene, G.camera);
    if (waiting) { waiting = false; loading.done().then(() => root.classList.remove('bm-wait')); }
    if (again) schedule(); else last = 0;
  }
  function schedule() { if (!raf && visible && !state.disposed) raf = requestAnimationFrame(frame); }
  function resize() {
    const w = Math.max(1, root.clientWidth), h = Math.max(1, root.clientHeight);
    if (w === G.w && h === G.h) return;
    G.w = w; G.h = h;
    G.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    G.renderer.setSize(w, h, false);
    G.camera.aspect = w / h;
    G.camera.updateProjectionMatrix();
    fit();
    schedule();
  }
  function setSideGoal(sd) {
    let a = sd === 'back' ? Math.PI : 0;
    while (a - view.yaw > Math.PI) a -= 2 * Math.PI;
    while (a - view.yaw < -Math.PI) a += 2 * Math.PI;
    view.goal = a;
  }

  // ---------- Farben / Auswahl / Beschriftung ----------
  function applyValues() {
    const hu = G.hu;
    hu.clearMuscles();
    for (const m of MUSCLES) {
      const sel = state.selected === m.id;
      const t = Math.max(clamp01(state.values[m.id]), sel ? 0.25 : 0); // Auswahl immer sichtbar
      if (t <= 0) continue;
      // hellgrün → #16A34A, bei hohen Werten zusätzlich heller leuchtend
      const k = Math.min(1, t * 1.25);
      for (let i = 0; i < 3; i++) G.rgb[i] = G.c0[i] + (G.c1[i] - G.c0[i]) * k;
      hu.setMuscle(m.id, G.rgb, 0.3 + 0.75 * t + (sel ? 0.2 : 0));
    }
    hu.setSelected(state.selected);
    for (const m of MUSCLES) {
      const b = btns[m.id];
      b.setAttribute('aria-label', `${muscleName(m.id)}: ${describe(state.values[m.id])}`);
      b.setAttribute('aria-pressed', state.selected === m.id ? 'true' : 'false');
    }
    const hot = MUSCLES.filter((m) => clamp01(state.values[m.id]) > 0)
      .sort((a, b) => clamp01(state.values[b.id]) - clamp01(state.values[a.id])).slice(0, 5)
      .map((m) => `${muscleName(m.id)} ${Math.round(clamp01(state.values[m.id]) * 100)} %`);
    canvas.setAttribute('aria-label', `3D-Muskelkarte, ${state.side === 'back' ? 'Rückansicht' : 'Vorderansicht'}. `
      + (hot.length ? `Beansprucht: ${hot.join(', ')}.` : 'Keine Werte.')
      + (state.selected ? ` Ausgewählt: ${muscleName(state.selected)}.` : ''));
    schedule();
  }

  // Tippen → Muskelgruppe
  function pickAt(cx, cy) {
    const r = canvas.getBoundingClientRect();
    G.ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    G.ray.setFromCamera(G.ndc, G.camera);
    const hit = G.ray.intersectObject(G.hu.mesh, false)[0];
    if (!hit || !hit.face) return null;
    // Vertex des Dreiecks, der dem Treffpunkt am nächsten liegt (in der Pose)
    const pos = G.hu.mesh.geometry.attributes.position;
    const v = new T.Vector3();
    let best = null, bd = Infinity;
    for (const i of [hit.face.a, hit.face.b, hit.face.c]) {
      v.fromBufferAttribute(pos, i);
      G.hu.mesh.boneTransform(i, v);
      v.applyMatrix4(G.hu.mesh.matrixWorld);
      const dd = v.distanceToSquared(hit.point);
      const id = G.hu.idOfRegion(G.hu.regionAtVertex(i));
      if (id && dd < bd) { bd = dd; best = id; }
    }
    return best;
  }

  // ---------- Eingabe ----------
  let drag = null;
  on(canvas, 'pointerdown', (e) => {
    if (e.button !== undefined && e.button > 0) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, lx: e.clientX, moved: false, active: e.pointerType !== 'touch' };
    if (drag.active) { try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ } }
  });
  on(canvas, 'pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) > 6) {
      // Touch: nur waagrechtes Ziehen dreht, senkrecht scrollt die Seite
      if (e.pointerType === 'touch' && Math.abs(dy) > Math.abs(dx)) { drag = null; return; }
      drag.moved = true; drag.active = true;
      try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      canvas.classList.add('bm-drag');
    }
    if (drag.moved) {
      view.yaw -= (e.clientX - drag.lx) * 0.012;
      view.goal = view.yaw;
      drag.lx = e.clientX;
      schedule();
    }
  });
  const end = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const wasTap = !drag.moved && e.type === 'pointerup';
    drag = null;
    canvas.classList.remove('bm-drag');
    if (wasTap) { const id = pickAt(e.clientX, e.clientY); if (id) cb(id); }
  };
  on(canvas, 'pointerup', end);
  on(canvas, 'pointercancel', end);
  // Tastatur: versteckte Knöpfe je Muskel; Fokus zeigt die Gruppe im Modell
  on(list, 'click', (e) => { const b = e.target.closest('button[data-m]'); if (b) cb(b.dataset.m); });
  on(list, 'focusin', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    G.hu.setSelected(b.dataset.m);
    focusTag.textContent = muscleName(b.dataset.m); focusTag.hidden = false;
    setSideGoal(BACK_IDS.has(b.dataset.m) ? 'back' : 'front');
    schedule();
  });
  on(list, 'focusout', (e) => {
    if (list.contains(e.relatedTarget)) return;
    focusTag.hidden = true;
    G.hu.setSelected(state.selected);
    setSideGoal(state.side);
    schedule();
  });
  on(canvas, 'webglcontextlost', (e) => e.preventDefault());
  on(canvas, 'webglcontextrestored', () => schedule());
  let ro = null, io = null;
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => resize()); ro.observe(root); } else on(window, 'resize', resize);
  if (typeof IntersectionObserver !== 'undefined') {
    io = new IntersectionObserver((ents) => { for (const en of ents) visible = en.isIntersecting; if (visible) schedule(); });
    io.observe(root);
  }

  resize();
  applyValues();
  place();
  schedule();

  return {
    update(o = {}) {
      if (state.disposed) return;
      if (o.values) state.values = { ...o.values };
      if ('selected' in o) state.selected = o.selected || null;
      if (o.side && (o.side === 'back' ? 'back' : 'front') !== state.side) {
        state.side = o.side === 'back' ? 'back' : 'front';
        setSideGoal(state.side);
      }
      applyValues();
    },
    dispose() {
      if (state.disposed) return;
      state.disposed = true;
      if (raf) cancelAnimationFrame(raf);
      for (const c of cleanups) { try { c(); } catch (_) { /* ignore */ } }
      if (ro) ro.disconnect();
      if (io) io.disconnect();
      // GPU-Freigabe erst nach dem Seitenwechsel (forceContextLoss blockiert sonst den Wechsel spürbar)
      const g = G;
      (window.requestIdleCallback || setTimeout)(() => {
        try {
          g.hu.dispose();
          g.renderer.dispose();
          if (g.renderer.forceContextLoss) g.renderer.forceContextLoss();
        } catch (_) { /* ignore */ }
      });
      G = null;
      loading.remove();
      root.remove();
    },
  };
}

/* Neutrale Stehpose: Arme leicht abgespreizt (Flanken sichtbar), Handflächen nach vorn gedreht, Hände locker */
function poseNeutral(T, hu) {
  const B = hu.bones, q = new T.Quaternion(), X = new T.Vector3(1, 0, 0), Y = new T.Vector3(0, 1, 0), Z = new T.Vector3(0, 0, 1);
  const tw = hu.twistShare || 0.35;
  for (const [sfx, s] of [['L', 1], ['R', -1]]) {
    B['upper' + sfx].quaternion.setFromAxisAngle(Z, s * 13 * DEG);
    const bend = -10 * DEG, pr = 25 * DEG;
    B['fore' + sfx].quaternion.setFromAxisAngle(X, bend).multiply(q.setFromAxisAngle(Y, -s * pr));
    B['foreTw' + sfx].quaternion.setFromAxisAngle(X, bend).multiply(q.setFromAxisAngle(Y, -s * pr * tw));
    B['hand' + sfx].quaternion.setFromAxisAngle(Z, s * 4 * DEG);
    B['thigh' + sfx].quaternion.setFromAxisAngle(Z, s * 3.5 * DEG);
    B['foot' + sfx].quaternion.setFromAxisAngle(Z, -s * 3.5 * DEG);
  }
  B.pelvis.position.set(0, B.pelvis.position.y, 0);
  hu.setGrip(0.22, 0.22);
  hu.mesh.updateMatrixWorld(true);
}

export default mountBodyMap;
