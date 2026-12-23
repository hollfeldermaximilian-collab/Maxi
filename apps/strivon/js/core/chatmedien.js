// Chat-Medien ohne Oberfläche (in Node testbar): Sticker-Kennungen, Emojis, Sprachaufnahme-Format, Trainingspläne für den
// Chat (bereinigt) und deren Übernahme als neue Planversion bzw. als eigenes Workout.

// Gleiche Liste wie STICKER in services/strivon-api/strivon_api/chat_medien.py (Test prüft das)
export const STICKER = ['hantel', 'bizeps', 'feuer', 'rekord', 'puls', 'wasser', 'schuh', 'muskelkater', 'highfive', 'stoppuhr',
  'power', 'ruhetag', 'ziel', 'shaker', 'stark', 'daumen'];
export const STICKER_NAMEN = { hantel: 'Hantel', bizeps: 'Bizeps', feuer: 'Feuer', rekord: 'Neuer Rekord', puls: 'Puls', wasser: 'Trink was',
  schuh: 'Laufen', muskelkater: 'Muskelkater', highfive: 'High Five', stoppuhr: 'Pünktlich', power: 'Power', ruhetag: 'Ruhetag',
  ziel: 'Ziel', shaker: 'Protein', stark: 'Stark', daumen: 'Daumen hoch' };

export const SPRACHE_MAX_MS = 120000;
export const SPRACHE_MIN_MS = 600;
export const BILDTEXT_MAX = 300;
export const KAMERA_TIMER = [0, 3, 5, 10];
export const naechsterTimer = s => KAMERA_TIMER[(KAMERA_TIMER.indexOf(Number(s) || 0) + 1) % KAMERA_TIMER.length];

// ------------------------------------------------------------------ Emojis
const E = s => s.split(' ');
export const EMOJI_KAT = [
  ['sport', 'Sport', E('💪 🏋️ 🏋️‍♀️ 🤸 🏃 🏃‍♀️ 🚴 🏊 🧘 🤾 ⛹️ 🥊 🥇 🏆 🎯 ⏱️ 🔥 ⚡ 💯 👟 🧗 ⛷️ 🏂 🎽 🥅 ⚽ 🏀 🎾 🏐 🏓')],
  ['smileys', 'Smileys', E('😀 😃 😄 😁 😆 😅 😂 🤣 🙂 😉 😊 😇 🥰 😍 😘 😋 😛 😜 🤪 😎 🤩 🥳 😏 😮‍💨 😤 😭 😢 😴 🥵 🥶 😬 🤯 😳 🫠 🤔 🫡 🤗 🙃 😐 😑 🙄 😮 😵 🤒')],
  ['gesten', 'Gesten', E('👍 👎 👏 🙌 🤝 🙏 ✌️ 🤞 🤟 🤘 👌 🤙 👊 ✊ 🫶 👋 💪 🦵 🫵 ☝️ 👀 🧠 ❤️ 🧡 💛 💚 💙 🖤 🤍 💔')],
  ['essen', 'Essen', E('🍎 🍌 🍓 🫐 🍇 🍉 🥑 🥦 🥕 🌽 🥗 🍳 🥚 🍗 🥩 🍣 🍚 🍝 🍞 🥜 🧀 🥛 🍵 ☕ 💧 🥤 🍫 🍕 🍔 🍦')],
  ['natur', 'Natur & Wetter', E('☀️ 🌤️ 🌧️ ⛈️ ❄️ 🌈 🌙 ⭐ 🌊 🏔️ 🌲 🌸 🌻 🐶 🐱 🦁 🐻 🐼 🐢 🦅')],
  ['symbole', 'Symbole', E('✅ ❌ ⚠️ ❓ ❗ 💤 🎉 🎊 🎁 📈 📉 🗓️ ⏰ 📍 🚀 💎 🔋 🪫 🆕 🔝')]
];
export const EMOJI_START = E('💪 🔥 👍 😂 ❤️ 🏋️ 🏃 💯 🙌 😅 🥵 😎 🎉 🙏 ⚡ 🏆');

const EMO_ZEICHEN = /^(?:[#*0-9]\ufe0f?\u20e3|\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u200d|\ufe0f)+$/u;
/** Besteht der Text nur aus 1–3 Emojis? → Anzahl (dann groß darstellen), sonst 0. */
export function nurEmoji(text) {
  const t = String(text ?? '').replace(/\s+/gu, '');
  if (!t || t.length > 48 || !EMO_ZEICHEN.test(t) || !/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(t)) return 0;
  const n = typeof Intl !== 'undefined' && Intl.Segmenter ? [...new Intl.Segmenter('de', { granularity: 'grapheme' }).segment(t)].length : [...t].length;
  return n <= 3 ? n : 0;
}
/** Zuletzt/oft benutzte Emojis: { emoji: [anzahl, zuletzt] } → sortierte Liste, aufgefüllt mit Sport-Emojis. */
export function haeufigeEmojis(stats = {}, n = 16) {
  const top = Object.entries(stats || {}).filter(([e, v]) => e && Array.isArray(v)).sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1]).map(([e]) => e);
  return [...new Set([...top, ...EMOJI_START])].slice(0, n);
}
export function emojiZaehlen(stats = {}, e, now = Date.now()) {
  const s = { ...(stats || {}) }; const [c] = s[e] || [0];
  s[e] = [c + 1, now];
  const keys = Object.keys(s);
  if (keys.length > 60) keys.sort((a, b) => s[a][1] - s[b][1]).slice(0, keys.length - 60).forEach(k => delete s[k]);
  return s;
}

// ------------------------------------------------------------------ Sprachnachrichten
/** Aufnahmeformat: AAC/MP4 bevorzugt (iPhone spielt es überall ab), sonst WebM/Ogg-Opus. isSupported = MediaRecorder.isTypeSupported */
export function audioFormat(isSupported = () => false) {
  for (const t of ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']) {
    try { if (isSupported(t)) return t; } catch { /* */ }
  }
  return '';
}
export function dauerText(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
/** Gleichmäßige „Wellenform“-Balken aus der Nachrichten-ID (das Audio selbst wird dafür nicht ausgewertet). */
export function wellenform(seed, n = 28) {
  let x = 0; for (const ch of String(seed)) x = (x * 31 + ch.charCodeAt(0)) >>> 0;
  const out = [];
  for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; out.push(0.25 + ((x >>> 16) % 1000) / 1000 * 0.75); }
  return out;
}

// ------------------------------------------------------------------ Trainingspläne
const tagSauber = d => ({
  weekday: Number.isInteger(d.weekday) ? d.weekday : null, type: d.type || '', title: d.title || 'Training',
  budget_min: d.budget_min ?? null, warmup_min: d.warmup_min ?? null, est_min: d.est_min ?? null,
  endurance: d.endurance ? { title: d.endurance.title || '', kind: d.endurance.kind || '', segments: (d.endurance.segments || []).slice(0, 12).map(s => ({ label: s.label || '', min: s.min ?? null, target: s.target || '' })) } : null,
  exercises: (d.exercises || []).slice(0, 30).map(pe => ({ variant_id: pe.variant_id, priority: pe.priority || '', reason: pe.reason || '',
    sets: (pe.sets || []).slice(0, 12).map(s => ({ type: s.type || 'work', reps: s.reps ?? s.target ?? null, rest: s.rest ?? null, unit: s.unit || 'reps', ...(s.rir != null ? { rir: s.rir } : {}) })) }))
});
export const planTitel = p => (p?.rationale?.summary?.split('.')[0] || 'Mein Plan').trim().slice(0, 80);
/** Kopie fürs Verschicken: ganzer Plan oder ein Tag (Index). Ohne Verlauf, Gewichte, Angaben zur Person. */
export function planFuerChat(p, tagIndex = null, titel = null) {
  if (!p?.days?.length) return null;
  if (tagIndex != null) {
    const d = p.days[tagIndex]; if (!d) return null;
    return { art: 'tag', titel: (titel || d.title || 'Training').slice(0, 80), summary: '', engine_version: p.engine_version || '', days: [tagSauber(d)] };
  }
  return { art: 'plan', titel: (titel || planTitel(p)).slice(0, 80), summary: (p.rationale?.summary || '').slice(0, 300), engine_version: p.engine_version || '', days: p.days.slice(0, 7).map(tagSauber) };
}
/** Eigenes Workout (Vorlage) als ein Tag verschicken. */
export function vorlageFuerChat(t) {
  if (!t?.exercises?.length) return null;
  return { art: 'tag', titel: (t.title || 'Workout').slice(0, 80), summary: '', engine_version: '', days: [tagSauber({ title: t.title, type: t.sport || 'strength',
    exercises: t.exercises.map(e => ({ variant_id: e.variant_id, sets: (e.sets || []).map(s => ({ type: s.type, reps: s.reps, rest: s.rest, unit: s.unit })) })) })] };
}
export function planKurzText(k) {
  if (!k) return '';
  const teile = [k.art === 'tag' ? 'Training' : `${k.tage} ${k.tage === 1 ? 'Tag' : 'Tage'}`];
  if (k.uebungen) teile.push(`${k.uebungen} ${k.uebungen === 1 ? 'Übung' : 'Übungen'}`);
  if (k.minuten) teile.push(k.art === 'tag' ? `ca. ${k.minuten} min` : `ca. ${minutenText(k.minuten)} pro Woche`);
  return teile.join(' · ');
}
export function minutenText(m) {
  m = Math.round(Number(m) || 0);
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}
export function satzText(sets = []) {
  const work = sets.filter(s => s.type !== 'warmup'); if (!work.length) return '';
  const r = work[0].reps, u = work[0].unit;
  const wdh = Array.isArray(r) ? (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`) : r ?? '';
  return `${work.length} × ${wdh}${u === 'sec' ? ' s' : u === 'm' ? ' m' : ''}`;
}
/** Geteilten Plan als neue eigene Planversion (die bisherige bleibt als Version erhalten). known(id) → Übung bekannt? */
export function planUebernehmen(sp, { cur = null, prof = null, known = () => true, von = 'Freund', now = new Date().toISOString() } = {}) {
  const days = (sp.days || []).map((d, i) => ({ ...d, id: `d${i}`, notes: [], exercises: (d.exercises || []).filter(pe => known(pe.variant_id)).map(pe => ({ ...pe, alternatives: [] })) }));
  return { engine_version: sp.engine_version || cur?.engine_version, created_at: now, source: `geteilt von ${von}`, inputs: cur?.inputs || prof || {}, days,
    rationale: { summary: `Kopie: ${sp.summary || sp.titel}`, inputs_used: ['Geteilter Plan'], assumptions: ['Plan stammt von einer anderen Person und ist nicht auf deine Angaben zugeschnitten.'], tradeoffs: [], warnings: [] },
    progression: cur?.progression || { note: '' } };
}
export const unbekannteUebungen = (sp, known) => (sp.days || []).flatMap(d => d.exercises || []).filter(pe => !known(pe.variant_id)).length;
/** Einen geteilten Tag als eigenes Workout (Sammlung „templates“). null, wenn keine bekannte Kraftübung dabei ist. */
export function tagAlsVorlage(day, { known = () => true, id, now = new Date().toISOString() } = {}) {
  const ex = (day?.exercises || []).filter(pe => known(pe.variant_id));
  if (!ex.length) return null;
  return { id, title: day.title || 'Training', sport: 'strength', created_at: now, updated_at: now,
    exercises: ex.map(pe => ({ variant_id: pe.variant_id, sets: (pe.sets || []).filter(s => s.type !== 'warmup').map(s => ({ type: s.type || 'work',
      reps: Array.isArray(s.reps) ? s.reps : [Number(s.reps) || 8, Number(s.reps) || 12], kg: null, weight_kg: null, unit: s.unit || 'reps', rest: s.rest || 90 })) })) };
}
