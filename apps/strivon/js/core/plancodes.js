// Trainingspläne per Code teilen und übernehmen – z. B. „PLAN-AB2C-D3EF“ oder ein eigener Code wie „MAXPUSH“,
// den man in einem Post oder einer Story nennt. Der Server speichert eine bereinigte Kopie (ohne Verlauf, Gewichte,
// Gesundheitsdaten); jede Person mit dem Code kann sie in ihr Konto übernehmen.
import { call } from '../server.js';
import { planFuerChat, planUebernehmen } from './chatmedien.js';

const enc = encodeURIComponent;

/** Code wie eingegeben → nur A–Z/0–9 in Großbuchstaben (Striche, Leerzeichen, „#“ fallen weg). */
export const codeNorm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24);
/** Kann das ein Plan-Code sein? (4–16 Zeichen, mit oder ohne vorangestelltes PLAN) */
export const codeMoeglich = s => { const n = codeNorm(s); return n.length >= 4 && n.length <= 20; };
/** Eigener Code beim Erstellen: 4–16 Buchstaben oder Ziffern, leer = zufällig. */
export const wunschOk = s => !String(s || '').trim() || /^[A-Z0-9]{4,16}$/.test(codeNorm(s));

/** Link, der den Code direkt in STRIVON öffnet (nach der Anmeldung geht es dort weiter). */
export function codeLink(code, origin = (typeof location !== 'undefined' ? location.origin + location.pathname : '')) {
  return `${origin}#planimport/code/${enc(codeNorm(code))}`;
}
export function teilenText(code, titel = '') {
  return `${titel ? `Mein Trainingsplan „${titel}“` : 'Mein Trainingsplan'} bei STRIVON – Code: ${code}\nIn STRIVON unter Training › Plan per Code eingeben.`;
}

/** Plan fürs Teilen: dieselbe bereinigte Form wie im Chat. */
export const planZumTeilen = (p, titel = null) => planFuerChat(p, null, titel);

/** Übernommenen Plan als eigene neue Planversion (die bisherige bleibt im Planverlauf). */
export function planAusCode(sp, { cur = null, prof = null, known = () => true, von = 'Code', code = '', now } = {}) {
  const p = planUebernehmen(sp, { cur, prof, known, von, now });
  p.source = 'code';
  p.rationale = { ...p.rationale, summary: [sp.titel, sp.summary].filter(Boolean).join('. ').slice(0, 400) || 'Plan per Code',
    inputs_used: [`Plan-Code${code ? ` ${code}` : ''}`],
    assumptions: [von === 'dir' || von === 'STRIVON' ? 'Per Code übernommen.' : `Plan von ${von} – nicht automatisch auf deine Angaben zugeschnitten.`] };
  return p;
}

/** „1 Aufwärmsatz + 3 × 6–8“ (Aufwärmsätze werden genannt, gezählt wird nur die Arbeit). */
export function saetzeText(sets = []) {
  const warm = sets.filter(s => s.type === 'warmup').length;
  const work = sets.filter(s => s.type !== 'warmup');
  if (!work.length) return warm ? `${warm} Aufwärmsatz` : '';
  const r = work[0].reps, u = work[0].unit;
  const wdh = Array.isArray(r) ? (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`) : r ?? '';
  const t = `${work.length} × ${wdh}${u === 'sec' ? ' s' : u === 'm' ? ' m' : ''}`;
  return warm ? `${warm} ${warm === 1 ? 'Aufwärmsatz' : 'Aufwärmsätze'} + ${t}` : t;
}

// ------------------------------------------------------------------ Server
export const codeErstellen = (plan, wunsch = '') => call('POST', 'plaene/codes', { plan, ...(String(wunsch).trim() ? { code: codeNorm(wunsch) } : {}) });
export const meineCodes = () => call('GET', 'plaene/codes');
export const codeAktualisieren = (code, plan) => call('PUT', `plaene/codes/${enc(codeNorm(code))}`, { plan });
export const codeLoeschen = code => call('DELETE', `plaene/codes/${enc(codeNorm(code))}`);
export const codeEinloesen = code => call('POST', 'plaene/einloesen', { code: codeNorm(code) });
