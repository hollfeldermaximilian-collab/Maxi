/*
 * Realistisches Körpermodell (MakeHuman, CC0) – gemeinsam genutzt von viewer3d.js und bodymap.js.
 * Asset: ../assets/human.json + human-data.txt (Base64; erzeugt mit tools/build_human.py).
 *
 *   const asset = await loadHumanAsset();          // einmal geladen, danach aus dem Cache
 *   const hu = createHuman(THREE, asset, { top: true });
 *   scene.add(hu.mesh);  hu.bones.pelvis …          // Knochen des Treiber-Skeletts (Ruhe = Identität)
 *   hu.setMuscle(id, [r,g,b], intensität);  hu.setGrip(links, rechts);  hu.setTheme('dark'|'light');  hu.dispose();
 */

export const MUSCLE_IDS = ['chest', 'back', 'shoulders', 'triceps', 'biceps', 'forearms', 'core', 'glutes', 'quads',
  'hamstrings', 'calves', 'adductors', 'abductors', 'neck'];
export const MUSCLE_DE = {
  chest: 'Brust', back: 'Rücken', shoulders: 'Schultern', triceps: 'Trizeps', biceps: 'Bizeps', forearms: 'Unterarme',
  core: 'Rumpf', glutes: 'Gesäß', quads: 'Quadrizeps', hamstrings: 'Hamstrings', calves: 'Waden', adductors: 'Adduktoren',
  abductors: 'Abduktoren', neck: 'Nacken',
};

/** Farben des hellen Themas (Körper, Kleidung, Hervorhebung). */
export const HUMAN_COLORS = {
  skin: '#c39478', shirt: '#26302b', shorts: '#1b2420', shoe: '#2a302d', sole: '#eef1ef', eye: '#e4ded6', iris: '#4a3626',
  hair: '#2a211b',
  primary: '#16a34a', primaryHi: '#22c55e', secondary: '#5eead4',
};

/** Kleidungsfarben je Thema – dunkel etwas heller, damit Schwarz auf schwarzer Bühne lesbar bleibt (hell = HUMAN_COLORS). */
export const HUMAN_THEME = {
  light: {},
  dark: { shorts: '#2c312e', shoe: '#383d3a', hair: '#33291f' },
};

/** Thema der App aus <html data-theme>: 'light' oder 'dark' (Standard). */
export function currentTheme() {
  return typeof document !== 'undefined' && document.documentElement && document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

/** Hört auf den Themenwechsel der App ('strivon:theme' auf document). cb(thema); Rückgabe: Abmelden. */
export function onThemeChange(cb) {
  if (typeof document === 'undefined') return () => {};
  const fn = (e) => {
    const t = e && e.detail && e.detail.theme;
    cb(t === 'light' || t === 'dark' ? t : currentTheme());
  };
  document.addEventListener('strivon:theme', fn);
  return () => document.removeEventListener('strivon:theme', fn);
}

const ASSET_URL = new URL('../assets/human.json', import.meta.url);
let assetPromise = null, assetDone = false;

const progressFns = new Set();
const reportProgress = (f) => { for (const fn of progressFns) { try { fn(Math.min(1, Math.max(0, f))); } catch (_) { /* ignore */ } } };

/**
 * Lädt human.json + Binärdaten (eigene Dateien des Artefakts, als Base64-Text) genau einmal. Wirft bei Fehlern.
 * onProgress(0…1): echter Download-Fortschritt der Binärdaten (empfangene Bytes) – nur beim ersten Laden;
 * liegt das Modell schon vor, löst die Promise sofort auf.
 */
export function loadHumanAsset(onProgress) {
  if (typeof onProgress === 'function' && !assetDone) progressFns.add(onProgress);
  if (!assetPromise) {
    assetPromise = (async () => {
      const r = await fetch(ASSET_URL);
      if (!r.ok) throw new Error(`human.json: HTTP ${r.status}`);
      const meta = await r.json();
      if (!meta || meta.format !== 'human-v1') throw new Error('human.json: unbekanntes Format');
      reportProgress(0.03);
      const rb = await fetch(new URL(meta.bin, ASSET_URL));
      if (!rb.ok) throw new Error(`${meta.bin}: HTTP ${rb.status}`);
      const b64 = meta.binEncoding === 'base64';
      // Erwartete Größe: Content-Length nur ohne Kompression (sonst zählt der Strom entpackte Bytes), sonst aus den Metadaten
      const enc = rb.headers.get('content-encoding');
      const len = !enc || enc === 'identity' ? Number(rb.headers.get('content-length')) || 0 : 0;
      const expected = len || (b64 ? Math.ceil(meta.binBytes / 3) * 4 : meta.binBytes);
      const raw = await readBody(rb, expected);
      const buf = b64 ? fromBase64(new TextDecoder().decode(raw)) : raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
      if (buf.byteLength !== meta.binBytes) throw new Error(`${meta.bin}: unerwartete Größe`);
      reportProgress(1);
      assetDone = true;
      return { meta, buf };
    })().catch((e) => { assetPromise = null; throw e; }).finally(() => progressFns.clear());
  }
  return assetPromise;
}

/** Antwort als Bytes lesen und dabei den Fortschritt melden (ohne Stream-Unterstützung: in einem Stück). */
async function readBody(res, expected) {
  if (!res.body || typeof res.body.getReader !== 'function') return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.byteLength;
    if (expected > 0) reportProgress(0.03 + 0.97 * Math.min(1, got / expected));
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.byteLength; }
  return out;
}

function fromBase64(text) {
  const clean = text.replace(/\s+/g, '');
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(clean).buffer;
  const bin = atob(clean), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

const TYPED = { uint8: Uint8Array, uint16: Uint16Array, int16: Int16Array, uint32: Uint32Array, float32: Float32Array };
function section(asset, name) {
  const s = asset.meta.sections[name];
  if (!s) throw new Error(`Abschnitt ${name} fehlt`);
  const C = TYPED[s.dtype];
  return { arr: new C(asset.buf, s.offset, s.bytes / C.BYTES_PER_ELEMENT), meta: s };
}

const VERT_HEAD = /* glsl */`
attribute vec2 region;
attribute vec4 mask;
attribute float hair;
varying float vHair;
uniform vec4 uMus[16];
uniform float uSelId;
varying vec3 vGlow;
varying float vGlowS;
varying vec4 vMask;
varying float vEdge;
varying float vSel;
varying float vEye;
`;
const VERT_BODY = /* glsl */`
{
  float rf = region.x * 255.0;
  int rid = int(rf + 0.5);
  vec4 mm = uMus[rid];
  vGlowS = mm.a * region.y;
  vGlow = mm.rgb;
  vMask = mask;
  vHair = hair;
  vEdge = region.y;
  vSel = (rid > 0 && abs(rf - uSelId) < 0.5) ? 1.0 : 0.0;
  vEye = rid == 15 ? 1.0 : 0.0;
}
`;
const FRAG_HEAD = /* glsl */`
uniform vec3 uShirt;
uniform vec3 uShorts;
uniform vec3 uShoe;
uniform vec3 uSole;
uniform vec3 uEye;
uniform vec3 uIris;
uniform vec3 uHair;
uniform vec3 uSelCol;
varying float vHair;
uniform float uTop;
uniform float uGlow;
varying vec3 vGlow;
varying float vGlowS;
varying vec4 vMask;
varying float vEdge;
varying float vSel;
varying float vEye;
float hvMask(float m) { return smoothstep(0.4, 0.6, m); }
`;
const FRAG_COLOR = /* glsl */`
float mTop = hvMask(vMask.x) * uTop;
float mShorts = hvMask(vMask.y);
float mShoe = hvMask(vMask.z);
float mSole = hvMask(vMask.w);
vec3 cloth = diffuseColor.rgb;
cloth = mix(cloth, uShorts, mShorts);
cloth = mix(cloth, uShirt, mTop);
cloth = mix(cloth, mix(uShoe, uSole, mSole), mShoe);
float mHair = smoothstep(0.32, 0.7, vHair) * (1.0 - vEye);
cloth = mix(cloth, uHair, mHair);
// Auge: Lederhaut → Iris → Pupille (vEdge = Anteil zur Blickrichtung)
vec3 hvEye = mix(uEye, uIris, smoothstep(0.3, 0.5, vEdge));
hvEye = mix(hvEye, vec3(0.01), smoothstep(0.82, 0.97, vEdge));
cloth = mix(cloth, hvEye, vEye);
float hvFabric = max(max(mTop, mShorts), mShoe * (1.0 - mSole));
float hvG = max(max(vGlow.r, vGlow.g), vGlow.b);
vec3 hvTint = hvG > 0.001 ? vGlow / hvG : vec3(0.0);
// Muskelfarbe: Haut kräftig eingefärbt; auf Stoff nur ein weicher, schwacher Schimmer
float hvW = mix(clamp(vGlowS * 0.9, 0.0, 0.9), clamp(vGlowS * 0.42, 0.0, 0.42), hvFabric);
cloth = mix(cloth, hvTint * mix(0.5, 0.3, hvFabric), hvW);
diffuseColor.rgb = cloth;
`;
const FRAG_ROUGH = /* glsl */`
roughnessFactor = mix(roughnessFactor, 0.93, hvFabric);
roughnessFactor = mix(roughnessFactor, 0.9, mHair);
roughnessFactor = mix(roughnessFactor, 0.2, vEye);
`;
const FRAG_EMIT = /* glsl */`
{
  float hvFres = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
  totalEmissiveRadiance += vGlow * (vGlowS * uGlow) * mix(0.6 + 1.2 * hvFres * hvFres, 0.22, hvFabric);
  // Auswahl: weicher dunkelgrüner Randschatten innerhalb der Region, nur auf Haut
  float hvOutline = vSel * (1.0 - smoothstep(0.12, 0.5, vEdge)) * (1.0 - hvFabric);
  diffuseColor.rgb = mix(diffuseColor.rgb, uSelCol, hvOutline * 0.38);
  totalEmissiveRadiance *= 1.0 - hvOutline * 0.6;
}
`;

const hexToLinear = (T, hex) => new T.Color(hex).convertSRGBToLinear();

/**
 * Baut den gehäuteten Körper. Die Knochen entsprechen dem Treiber-Skelett des Viewers;
 * ihre Ruhe-Rotation ist die Identität (Gliedmaßen hängen entlang −Y, Figur blickt nach +Z).
 */
export function createHuman(T, asset, { top = true, glow = 1 } = {}) {
  const { meta } = asset;
  const geo = new T.BufferGeometry();
  const n = meta.vertexCount;
  // Positionen dequantisieren
  const qp = section(asset, 'position');
  const mn = qp.meta.min, mx = qp.meta.max;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) pos[i * 3 + k] = mn[k] + (qp.arr[i * 3 + k] / 65535) * (mx[k] - mn[k]);
  }
  geo.setAttribute('position', new T.BufferAttribute(pos, 3));
  geo.setAttribute('skinIndex', new T.BufferAttribute(section(asset, 'skinIndex').arr, 4));
  geo.setAttribute('skinWeight', new T.BufferAttribute(section(asset, 'skinWeight').arr, 4, true));
  const regionArr = section(asset, 'region').arr;
  geo.setAttribute('region', new T.BufferAttribute(regionArr, 2, true));
  geo.setAttribute('mask', new T.BufferAttribute(section(asset, 'mask').arr, 4, true));
  geo.setAttribute('hair', asset.meta.sections.hair
    ? new T.BufferAttribute(section(asset, 'hair').arr, 1, true) : new T.BufferAttribute(new Uint8Array(n), 1, true));
  geo.setIndex(new T.BufferAttribute(section(asset, 'index').arr, 1));
  geo.computeVertexNormals();
  // Greif-Morphs (relative Verschiebungen) inkl. Normalen-Differenz
  const morphs = [], morphNs = [];
  const baseN = geo.attributes.normal.array.slice();
  for (const name of ['gripL', 'gripR']) {
    const ix = section(asset, name + 'Index').arr;
    const dl = section(asset, name + 'Delta');
    const sc = dl.meta.scale;
    const d = new Float32Array(n * 3);
    for (let j = 0; j < ix.length; j++) for (let k = 0; k < 3; k++) d[ix[j] * 3 + k] = dl.arr[j * 3 + k] * sc;
    morphs.push(new T.BufferAttribute(d, 3));
    // Normalen der gekrümmten Hand: Positionen kurz verschieben, Normalen neu berechnen, Differenz speichern
    for (let j = 0; j < ix.length; j++) for (let k = 0; k < 3; k++) pos[ix[j] * 3 + k] += d[ix[j] * 3 + k];
    geo.computeVertexNormals();
    const nn = geo.attributes.normal.array;
    const dn = new Float32Array(n * 3);
    for (let j = 0; j < ix.length; j++) for (let k = 0; k < 3; k++) { const q = ix[j] * 3 + k; dn[q] = nn[q] - baseN[q]; }
    morphNs.push(new T.BufferAttribute(dn, 3));
    for (let j = 0; j < ix.length; j++) for (let k = 0; k < 3; k++) pos[ix[j] * 3 + k] -= d[ix[j] * 3 + k];
  }
  geo.attributes.normal.array.set(baseN);
  geo.morphAttributes.position = morphs;
  geo.morphAttributes.normal = morphNs;
  geo.morphTargetsRelative = true;
  geo.computeBoundingSphere();

  // Material: Standard-PBR + Kleidungsmasken + Muskel-Leuchten
  const C = HUMAN_COLORS;
  const uniforms = {
    uMus: { value: Array.from({ length: 16 }, () => new T.Vector4(0, 0, 0, 0)) },
    uSelId: { value: -1 },
    uShirt: { value: hexToLinear(T, C.shirt) }, uShorts: { value: hexToLinear(T, C.shorts) },
    uShoe: { value: hexToLinear(T, C.shoe) }, uSole: { value: hexToLinear(T, C.sole) },
    uEye: { value: hexToLinear(T, C.eye) }, uIris: { value: hexToLinear(T, C.iris) }, uHair: { value: hexToLinear(T, C.hair) },
    uSelCol: { value: hexToLinear(T, '#0b3d1f') },
    uTop: { value: top ? 1 : 0 }, uGlow: { value: glow },
  };
  const material = new T.MeshStandardMaterial({ color: C.skin, roughness: 0.58, metalness: 0.0 });
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_HEAD)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BODY);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + FRAG_ROUGH)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + FRAG_EMIT);
  };
  material.customProgramCacheKey = () => 'human-v3';

  const mesh = new T.SkinnedMesh(geo, material);
  mesh.name = 'human';
  mesh.frustumCulled = false;
  mesh.morphTargetInfluences = [0, 0];

  // Skelett: Offsets aus dem Asset, Bind-Pose = MakeHuman-A-Pose
  const bones = {};
  const list = meta.bones.map((b) => {
    const bone = new T.Bone();
    bone.name = b.name;
    bone.position.set(b.offset[0], b.offset[1], b.offset[2]);
    bone.quaternion.set(b.bind[0], b.bind[1], b.bind[2], b.bind[3]);
    bones[b.name] = bone;
    return bone;
  });
  for (const b of meta.bones) if (b.parent) bones[b.parent].add(bones[b.name]);
  const rootBone = bones[meta.bones.find((b) => !b.parent).name];
  mesh.add(rootBone);
  mesh.updateMatrixWorld(true);
  const skeleton = new T.Skeleton(list);
  mesh.bind(skeleton, mesh.matrixWorld);
  for (const b of list) b.quaternion.identity();
  mesh.updateMatrixWorld(true);

  const regionIds = meta.regionIds;
  function setMuscle(id, rgb, intensity) {
    const k = regionIds[id];
    if (!k) return;
    uniforms.uMus.value[k].set(rgb[0], rgb[1], rgb[2], intensity);
  }
  function clearMuscles() { for (const v of uniforms.uMus.value) v.set(0, 0, 0, 0); }
  function setSelected(id) { uniforms.uSelId.value = id && regionIds[id] ? regionIds[id] : -1; }
  function regionAtVertex(i) { return regionArr[i * 2]; }
  function setGrip(l, r) { mesh.morphTargetInfluences[0] = l; mesh.morphTargetInfluences[1] = r; }
  // Kleidungsfarben fürs Thema setzen (nur Uniforms, kein Shader-Neubau)
  const CLOTH = { shirt: 'uShirt', shorts: 'uShorts', shoe: 'uShoe', sole: 'uSole', hair: 'uHair' };
  function setTheme(name) {
    const o = HUMAN_THEME[name] || HUMAN_THEME.light;
    for (const k in CLOTH) uniforms[CLOTH[k]].value.copy(hexToLinear(T, o[k] || C[k]));
  }

  return {
    mesh, bones, skeleton, material, uniforms,
    dims: meta.dims, gripLocal: meta.gripLocal, anchors: meta.anchors, proxies: meta.proxies,
    twistShare: meta.twistShare, regionIds,
    idOfRegion: (k) => MUSCLE_IDS[k - 1] || null,
    setMuscle, clearMuscles, setSelected, regionAtVertex, setGrip, setTheme,
    dispose() {
      geo.dispose(); material.dispose(); skeleton.dispose();
      if (mesh.parent) mesh.parent.remove(mesh);
    },
  };
}

/** sRGB-Hex → lineares [r,g,b] (für setMuscle). */
export function rgbLinear(T, hex) { const c = hexToLinear(T, hex); return [c.r, c.g, c.b]; }
