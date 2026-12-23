// Wetter-Tipp: bestes Zeitfenster heute fürs Draußen-Training aus der stündlichen Vorhersage (Open-Meteo über den
// STRIVON-Server). Rein und getestet (tests/wetter.test.mjs). Bewertung ehrlich und einfach nachvollziehbar:
// Regen(-wahrscheinlichkeit) zählt am meisten, dann Wind/Böen, Temperatur (angenehm ≈ 8–20 °C gefühlt) und Dunkelheit;
// Gewitter schließen eine Stunde aus. Kein Gesundheitsrat – nur ein Wetter-Vergleich.

export const QUELLE = 'Wetterdaten: Open-Meteo.com';
export const QUELLE_URL = 'https://open-meteo.com/';

const CODES = [
  [[0], 'klar', 'sonne'], [[1], 'überwiegend klar', 'sonne'], [[2], 'teils bewölkt', 'wolke'], [[3], 'bedeckt', 'wolke'],
  [[45, 48], 'Nebel', 'nebel'], [[51, 53, 55, 56, 57], 'Nieselregen', 'regen'], [[61, 63, 65, 66, 67], 'Regen', 'regen'],
  [[71, 73, 75, 77], 'Schnee', 'schnee'], [[80, 81, 82], 'Regenschauer', 'regen'], [[85, 86], 'Schneeschauer', 'schnee'],
  [[95, 96, 99], 'Gewitter', 'gewitter']
];
/** WMO-Wettercode → { text, art } (art: sonne, wolke, nebel, regen, schnee, gewitter). */
export function wetterArt(code) {
  const c = Number(code);
  const hit = CODES.find(([l]) => l.includes(c));
  return hit ? { text: hit[1], art: hit[2] } : { text: 'unbekannt', art: 'wolke' };
}
export const EMOJI = { sonne: '☀️', wolke: '⛅', nebel: '🌫️', regen: '🌧️', schnee: '🌨️', gewitter: '⛈️' };

/** Strafpunkte einer Stunde (0 = ideal); Infinity = nicht empfehlenswert (Gewitter, Sturm). Gründe für die Anzeige. */
export function stundenWert(h) {
  if (!h) return { wert: Infinity, gruende: ['keine Daten'] };
  const g = [];
  let w = 0;
  const art = wetterArt(h.code).art;
  if (art === 'gewitter') return { wert: Infinity, gruende: ['Gewitter'] };
  if ((h.boeen ?? 0) >= 75 || (h.wind ?? 0) >= 50) return { wert: Infinity, gruende: ['Sturm'] };
  const p = h.regen_prob ?? (h.regen_mm > 0 ? 70 : 20);
  w += p * 0.6;
  if ((h.regen_mm ?? 0) > 0) { w += Math.min(40, h.regen_mm * 25); g.push('Regen'); }
  if (p >= 50 && !g.includes('Regen')) g.push('Regenrisiko');
  if (art === 'schnee') { w += 15; g.push('Schnee'); }
  if (art === 'nebel') w += 6;
  const wind = h.wind ?? 0, boe = h.boeen ?? wind;
  if (wind > 15) w += (wind - 15) * 1.2;
  if (boe > 35) w += (boe - 35) * 0.6;
  if (wind > 25 || boe > 45) g.push('windig');
  const t = h.gefuehlt ?? h.temp;
  if (t == null) w += 10;
  else if (t < 8) { w += (8 - t) * 2; if (t < 0) g.push('frostig'); else if (t < 4) g.push('kalt'); }
  else if (t > 20) { w += (t - 20) * 2.5; if (t > 27) g.push('heiß'); }
  if (h.tag === false) { w += 12; g.push('dunkel'); }
  if ((h.uv ?? 0) >= 7) { w += 8; g.push('hoher UV-Index'); }
  return { wert: Math.round(w * 10) / 10, gruende: g };
}

const stundeVon = z => Number(String(z).slice(11, 13));
const datumVon = z => String(z).slice(0, 10);

/**
 * Bestes zusammenhängendes Fenster (dauer Stunden) am Tag `tag` ab Stunde `ab` bis `bis` Uhr.
 * stunden: [{ zeit:'YYYY-MM-DDTHH:MM', temp, gefuehlt, regen_prob, regen_mm, code, wind, boeen, tag, uv }] (Ortszeit).
 * → null (keine passenden Stunden) oder { von, bis, stunden, temp:{min,max}, regen_prob, regen_mm, wind, boeen, art, text,
 *   wert, guete: 'gut'|'ok'|'mies', gruende }
 */
export function besteFenster(stunden, { tag, ab = 0, von = 6, bis = 22, dauer = 1 } = {}) {
  const liste = (Array.isArray(stunden) ? stunden : []).filter(h => h && datumVon(h.zeit) === tag && stundeVon(h.zeit) >= Math.max(von, ab) && stundeVon(h.zeit) + 1 <= bis)
    .sort((a, b) => (a.zeit < b.zeit ? -1 : 1));
  if (!liste.length) return null;
  const n = Math.max(1, Math.min(dauer, liste.length));
  let best = null;
  for (let i = 0; i + n <= liste.length; i++) {
    const f = liste.slice(i, i + n);
    if (f.some((h, j) => j && stundeVon(h.zeit) !== stundeVon(f[j - 1].zeit) + 1)) continue; // Lücke
    const werte = f.map(stundenWert);
    const wert = werte.reduce((s, x) => s + x.wert, 0) / n;
    if (!Number.isFinite(wert)) continue;
    if (!best || wert < best.wert - 0.01) best = { f, werte, wert };
  }
  if (!best) return { von: null, guete: 'mies', gruende: ['Gewitter oder Sturm'], wert: Infinity };
  const f = best.f, temps = f.map(h => h.temp).filter(v => v != null);
  const art = wetterArt(f[0].code);
  const gruende = [...new Set(best.werte.flatMap(x => x.gruende))];
  return {
    von: f[0].zeit, bis: `${datumVon(f[0].zeit)}T${String(stundeVon(f[f.length - 1].zeit) + 1).padStart(2, '0')}:00`, stunden: f,
    temp: temps.length ? { min: Math.min(...temps), max: Math.max(...temps) } : null,
    regen_prob: Math.max(...f.map(h => h.regen_prob ?? 0)), regen_mm: Math.round(f.reduce((s, h) => s + (h.regen_mm || 0), 0) * 10) / 10,
    wind: Math.max(...f.map(h => h.wind ?? 0)), boeen: Math.max(...f.map(h => h.boeen ?? 0)),
    art: art.art, text: art.text, wert: Math.round(best.wert * 10) / 10,
    guete: best.wert <= 18 ? 'gut' : best.wert <= 40 ? 'ok' : 'mies', gruende
  };
}

/** Tipp für jetzt: heute ab der nächsten vollen Stunde; ist heute nichts mehr übrig, morgen. */
export function wetterTipp(stunden, jetzt = new Date(), opts = {}) {
  const tag = isoTag(jetzt), morgen = isoTag(new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate() + 1));
  const ab = jetzt.getHours() + (jetzt.getMinutes() > 20 ? 1 : 0);
  const heute = besteFenster(stunden, { ...opts, tag, ab });
  if (heute?.von) return { ...heute, wann: 'heute' };
  const m = besteFenster(stunden, { ...opts, tag: morgen });
  if (m?.von) return { ...m, wann: 'morgen', heuteMies: !!heute };
  return heute ? { ...heute, wann: 'heute' } : null;
}
export function isoTag(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
export const uhr = z => (z ? `${Number(String(z).slice(11, 13))}` : '');
/** „16–17 Uhr“ */
export const fensterText = f => (f?.von ? `${uhr(f.von)}–${uhr(f.bis)} Uhr` : '–');
export const gradText = t => (t == null ? '–' : `${Math.round(t)}°`);
