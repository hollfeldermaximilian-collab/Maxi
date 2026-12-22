// Körperwerte: BMI, Körperzusammensetzung, geglätteter Gewichtstrend, Richtwerte für Energie/Makros/Wasser.
// Reine Funktionen, testbar. Alles sind Schätzungen – keine Diagnose, keine medizinische Beratung.

const r1 = v => Math.round(v * 10) / 10;

/** BMI = kg / m². null, wenn Angaben fehlen oder unplausibel sind. */
export function bmi(weightKg, heightCm) {
  if (!(weightKg > 20 && weightKg < 400 && heightCm > 100 && heightCm < 250)) return null;
  const m = heightCm / 100;
  return r1(weightKg / (m * m));
}
/** Einordnung nach WHO-Kategorien für Erwachsene. */
export function bmiBand(v) {
  if (v == null) return null;
  if (v < 18.5) return { k: 'under', label: 'Untergewicht' };
  if (v < 25) return { k: 'normal', label: 'Normalgewicht' };
  if (v < 30) return { k: 'over', label: 'Übergewicht' };
  return { k: 'obese', label: 'Adipositas' };
}
export const BMI_NOTE = 'BMI = Gewicht ÷ Größe². Einordnung nach WHO-Kategorien für Erwachsene. Der BMI unterscheidet nicht zwischen Muskeln und Fett – bei viel Muskelmasse ist er wenig aussagekräftig. Keine Diagnose.';

/** Fett- und fettfreie Masse aus Körperfettanteil (%). */
export function composition(weightKg, bodyFatPct) {
  if (!(weightKg > 0) || !(bodyFatPct > 2 && bodyFatPct < 70)) return null;
  const fat = weightKg * bodyFatPct / 100;
  return { fat_kg: r1(fat), lean_kg: r1(weightKg - fat) };
}
/** Fettfreie-Masse-Index (FFMI), normiert auf 1,80 m. */
export function ffmi(weightKg, heightCm, bodyFatPct) {
  const c = composition(weightKg, bodyFatPct);
  if (!c || !(heightCm > 100)) return null;
  const m = heightCm / 100;
  const raw = c.lean_kg / (m * m);
  return { ffmi: r1(raw), normalized: r1(raw + 6.1 * (1.8 - m)) };
}

/**
 * Geglätteter Gewichtstrend (exponentiell, 10 % je Tag): tägliche Schwankungen durch Wasser und Essen
 * verschwinden, die Richtung bleibt. Lücken werden je fehlendem Tag fortgeschrieben (Trend bleibt stehen).
 * points: [{date:'YYYY-MM-DD', v:number|null}] aufsteigend. Gibt gleiche Länge mit trend zurück.
 */
export function smoothWeights(points, alpha = 0.1) {
  let t = null;
  return points.map(p => {
    if (p.v != null) t = t == null ? p.v : t + alpha * (p.v - t);
    return { ...p, trend: t == null ? null : Math.round(t * 100) / 100 };
  });
}
/** Veränderung des Trends in kg pro Woche über die letzten `days` Tage (mind. 4 Messungen). */
export function trendPerWeek(smoothed, days = 14) {
  const tail = smoothed.slice(-days);
  const withT = tail.filter(p => p.trend != null);
  const measured = tail.filter(p => p.v != null).length;
  if (withT.length < 2 || measured < 4) return null;
  const first = tail.findIndex(p => p.trend != null);
  const span = tail.length - 1 - first;
  if (span < 6) return null;
  return Math.round((withT[withT.length - 1].trend - withT[0].trend) / span * 7 * 100) / 100;
}

/** Alter in Jahren aus Geburtsjahr (Stichtag: Jahresmitte, genügt für Richtwerte). */
export function ageFrom(birthYear, today = new Date()) {
  if (!(birthYear > 1900)) return null;
  return today.getFullYear() - birthYear;
}

/** Grundumsatz: Katch-McArdle bei bekanntem Körperfett, sonst Mifflin-St Jeor (ohne Geschlechtsangabe Mittelwert). */
export function bmr({ weight, height, age, sex, bodyFat }) {
  const c = composition(weight, bodyFat);
  if (c) return { kcal: Math.round(370 + 21.6 * c.lean_kg), method: 'Katch-McArdle (fettfreie Masse)' };
  if (!(weight > 0 && height > 0 && age > 0)) return null;
  const s = sex === 'm' ? 5 : sex === 'f' ? -161 : -78;
  return { kcal: Math.round(10 * weight + 6.25 * height - 5 * age + s), method: `Mifflin-St Jeor${sex ? '' : ' (ohne Geschlechtsangabe gemittelt)'}` };
}

const GOAL_ADJ = { lose: -0.15, gain: 0.08, maintain: 0, perform: 0.05 };
export const NUTRI_GOALS = { lose: 'Fett verlieren', maintain: 'Gewicht halten', gain: 'Muskeln aufbauen', perform: 'Leistung' };

/**
 * Transparente Richtwerte (ohne KI) für Trainings- und Ruhetage.
 * inp: { weight, height, age, sex:'m'|'f'|null, bodyFat, trainingDays, avgSteps, goal:'lose'|'maintain'|'gain'|'perform', moderate?: bool (Defizit 10 % statt 15 %) }
 * Gibt { ok:false, reason } wenn Angaben fehlen oder STRIVON bewusst keine Ziele vorschlägt.
 */
export function goalEstimate(inp) {
  const { weight, height, age, sex = null, bodyFat = null, trainingDays = 3, avgSteps = null } = inp;
  let goal = inp.goal || 'maintain';
  if (age != null && age < 18) return { ok: false, reason: 'Für Jugendliche unter 18 schlägt STRIVON keine Kalorienziele vor. Bitte mit Eltern, Ärztin/Arzt oder Ernährungsfachkraft besprechen.' };
  if (!(weight > 30 && weight < 300)) return { ok: false, reason: 'Bitte zuerst dein Körpergewicht eintragen.' };
  const base = bmr({ weight, height, age, sex, bodyFat });
  if (!base) return { ok: false, reason: 'Für den Grundumsatz fehlen Größe und Geburtsjahr (oder dein Körperfettanteil).' };
  const notes = [];
  const b = bmi(weight, height);
  if (goal === 'lose' && b != null && b < 20) { goal = 'maintain'; notes.push('Bei deinem BMI schlägt STRIVON kein Kaloriendefizit vor – Ziel auf „Gewicht halten“ gesetzt.'); }
  const days = Math.max(0, Math.min(7, Number(trainingDays) || 0));
  const stepAdd = avgSteps >= 10000 ? 0.1 : avgSteps >= 7000 ? 0.05 : 0;
  const pal = Math.min(1.9, 1.3 + 0.05 * days + stepAdd);
  const palRest = Math.min(1.8, 1.3 + stepAdd);
  const palTrain = Math.min(2.0, palRest + 0.25);
  // moderat: Abnehmen und zugleich Muskelaufbau/Kraft (mehrere Ziele) → kleineres Defizit
  const adj = goal === 'lose' && inp.moderate ? -0.1 : GOAL_ADJ[goal] ?? 0;
  const floor = Math.max(1200, Math.round(base.kcal * 1.0));
  const lean = composition(weight, bodyFat)?.lean_kg;
  const protPerKg = goal === 'lose' ? 2.0 : goal === 'gain' ? 1.8 : 1.6;
  const protein = Math.round(lean && bodyFat > 25 ? 2.2 * lean : protPerKg * weight);
  const fat = Math.round(Math.max(0.8 * weight, 0));
  const mk = palX => {
    let kcal = Math.round(base.kcal * palX * (1 + adj) / 10) * 10;
    if (kcal < floor) { kcal = floor; }
    const fatG = Math.max(fat, Math.round(kcal * 0.2 / 9));
    const carbs = Math.max(0, Math.round((kcal - protein * 4 - fatG * 9) / 4));
    return { kcal, protein, carbs, fat: fatG };
  };
  const water = Math.round(weight * 35 / 50) * 50;
  const avg = mk(pal);
  const train = { ...mk(palTrain), water_ml: water + 500 };
  const rest = { ...mk(palRest), water_ml: water };
  if (avg.kcal === floor && adj < 0) notes.push('Untergrenze: nicht unter deinem geschätzten Grundumsatz.');
  return {
    ok: true, goal, bmr: base.kcal, method: base.method, pal: Math.round(pal * 100) / 100,
    average: { ...avg, water_ml: water + Math.round(500 * days / 7 / 50) * 50 }, training: train, rest, notes,
    explain: `Grundumsatz ${base.kcal} kcal (${base.method}) × Aktivität ${pal.toFixed(2).replace('.', ',')} (${days} Trainingstage${stepAdd ? ', viele Schritte' : ''})${adj ? ` ${adj > 0 ? '+' : '−'}${Math.round(Math.abs(adj) * 100)} % für „${NUTRI_GOALS[goal]}“` : ''}. Protein ${protein} g (${lean && bodyFat > 25 ? '2,2 g je kg fettfreie Masse' : `${String(protPerKg).replace('.', ',')} g je kg`}), Fett mind. 0,8 g je kg, Rest Kohlenhydrate. Wasser ca. 35 ml je kg, an Trainingstagen +0,5 l.`
  };
}

/** Prüft KI-Vorschläge gegen harte Grenzen; korrigiert nach oben, nie nach unten. */
export function guardGoals(g, { weight, bmrKcal }) {
  if (!g || typeof g !== 'object') return null;
  const n = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const out = { kcal: n(g.kcal), protein: n(g.protein), carbs: n(g.carbs), fat: n(g.fat), water_ml: n(g.water_ml) };
  if (out.kcal == null) return null;
  const notes = [];
  const floor = Math.max(1200, bmrKcal || 0);
  if (out.kcal < floor) { notes.push(`Kalorien auf ${floor} angehoben (nicht unter Grundumsatz bzw. 1200 kcal).`); out.kcal = floor; }
  if (out.kcal > 6000) { out.kcal = 6000; notes.push('Kalorien auf 6000 begrenzt.'); }
  if (weight > 0) {
    if (out.protein != null && out.protein > 2.5 * weight) { out.protein = Math.round(2.5 * weight); notes.push('Protein auf 2,5 g je kg begrenzt.'); }
    if (out.fat != null && out.fat < 0.6 * weight) { out.fat = Math.round(0.6 * weight); notes.push('Fett auf mind. 0,6 g je kg angehoben.'); }
    if (out.water_ml != null && (out.water_ml < 20 * weight || out.water_ml > 70 * weight)) { out.water_ml = Math.round(weight * 35 / 50) * 50; notes.push('Wasser auf ca. 35 ml je kg gesetzt.'); }
  }
  for (const k of ['kcal', 'protein', 'carbs', 'fat', 'water_ml']) if (out[k] != null) out[k] = Math.max(0, Math.round(out[k]));
  return { goals: out, notes };
}
