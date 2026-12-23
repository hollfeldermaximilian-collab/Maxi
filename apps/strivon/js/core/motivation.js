// Motivation unter Freunden (reine Logik, ohne Oberfläche): Trainings-Serien, Challenge-Zeiträume und -Sieger,
// Erfolgs-Karten für Rekorde. Die Serie selbst rechnet der Server (motivation.py) – hier dieselbe Regel für Tests/Anzeige.

/** Montag der Kalenderwoche als YYYY-MM-DD. */
export function wochenStart(iso) {
  const d = new Date(`${iso}T12:00:00Z`), wd = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - wd);
  return d.toISOString().slice(0, 10);
}
const plusTage = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Trainingstage (YYYY-MM-DD, eindeutig, sortiert) aus abgeschlossenen Einheiten und Aktivitäten der letzten `tage` Tage. */
export function trainingsTage(sessions = [], activities = [], heute, tage = 120) {
  const ab = plusTage(heute, -tage), set = new Set();
  for (const x of [...sessions, ...activities]) { const d = String(x?.date || '').slice(0, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d >= ab && d <= heute) set.add(d); }
  return [...set].sort();
}

/** Serie zweier Personen (gleiche Regel wie der Server): Wochen in Folge, in denen beide trainiert haben. */
export function serie(meine, deine, heute) {
  const a = new Set(meine.map(wochenStart)), b = new Set(deine.map(wochenStart)), w = wochenStart(heute);
  const beide = a.has(w) && b.has(w);
  let n = 0, k = beide ? w : plusTage(w, -7);
  while (a.has(k) && b.has(k)) { n++; k = plusTage(k, -7); }
  const wd = (new Date(`${heute}T12:00:00Z`).getUTCDay() + 6) % 7;
  return { wochen: n, diese_woche: { ich: a.has(w), du: b.has(w) }, ablauf: n && !beide ? (wd === 6 ? 'heute' : wd >= 4 ? 'bald' : null) : null };
}

/** Kurzer Hinweis zur Serie: wer diese Woche noch trainieren muss. */
export function serienHinweis(s, name) {
  if (!s) return '';
  const { ich, du } = s.diese_woche || {};
  if (ich && du) return s.wochen > 1 ? `${s.wochen} Wochen in Folge – diese Woche geschafft` : 'Diese Woche beide trainiert – die Serie läuft';
  const wer = !ich && !du ? 'ihr beide müsst' : !ich ? 'du musst' : `${name} muss`;
  if (s.ablauf === 'heute') return `Läuft heute ab – ${wer} heute noch trainieren`;
  if (s.ablauf === 'bald') return `Läuft Sonntag ab – ${wer} diese Woche noch trainieren`;
  return s.wochen ? `${s.wochen} ${s.wochen === 1 ? 'Woche' : 'Wochen'} in Folge` : 'Trainiert beide in einer Woche, um eine Serie zu starten';
}

/** Zeitraum einer Challenge: „woche“ (Mo–So), „monat“ (1.–Letzter) oder eigene Daten. */
export function zeitraum(art, heute) {
  if (art === 'woche') { const s = wochenStart(heute); return { start: s, end: plusTage(s, 6) }; }
  if (art === 'monat') { const [y, m] = heute.split('-').map(Number); const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return { start: `${heute.slice(0, 7)}-01`, end: `${heute.slice(0, 7)}-${String(last).padStart(2, '0')}` }; }
  return null;
}

/** Stand einer Challenge: läuft / vorbei (mit Sieger:innen bei Gleichstand). board = [{u, v}] absteigend. */
export function challengeStand(ch, board, heute) {
  if (heute <= ch.end) {
    const rest = Math.round((Date.parse(`${ch.end}T12:00:00Z`) - Date.parse(`${heute}T12:00:00Z`)) / 86400000);
    return { vorbei: false, rest, text: rest === 0 ? 'Letzter Tag' : `Noch ${rest} ${rest === 1 ? 'Tag' : 'Tage'}` };
  }
  const top = board.length && board[0].v > 0 ? board.filter(b => b.v === board[0].v).map(b => b.u) : [];
  return { vorbei: true, rest: 0, sieger: top, text: top.length ? 'Beendet' : 'Beendet – ohne Wertung' };
}

/** Text einer Rekord-Karte („Neue Bestleistung: Bankdrücken 100 kg“). prs: [{name, kind, value, unit}] (value in Anzeigeeinheit). */
export function rekordZeilen(prs = []) {
  const f = v => Number(v).toLocaleString('de-DE', { maximumFractionDigits: 1 });
  return prs.filter(p => p && p.name).slice(0, 4).map(p => p.kind === 'weight' ? `${p.name}: ${f(p.value)} ${p.unit}`
    : p.kind === 'e1rm' ? `${p.name}: geschätztes 1RM ${f(p.value)} ${p.unit}`
      : p.kind === 'volume' ? `${p.name}: Volumen ${f(p.value)} ${p.unit}` : `${p.name}: ${f(p.value)} Wdh.`);
}

/** Nachricht für den Chat zu einer Erfolgs-Karte (Text, weil jeder Chat Text versteht). */
export function erfolgNachricht(e) {
  const kopf = { rekord: '🏆 Neue Bestleistung', serie: '🔥 Trainings-Serie', sieg: '🥇 Challenge gewonnen', abzeichen: '🎖️ Neues Abzeichen' }[e.art] || '🏆 Erfolg';
  return `${kopf}${e.titel ? ` – ${e.titel}` : ''}\n${(e.zeilen || []).join('\n')}`.trim().slice(0, 1900);
}
