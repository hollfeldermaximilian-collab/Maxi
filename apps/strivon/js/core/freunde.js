// Freunde finden (Reiter „Freunde“): reine Hilfen für die Namenssuche – ohne DOM und Netz, damit sie testbar sind.
// Die eigentliche Suche läuft auf dem Server (POST /konto/freunde/suche): dort sind auch Konten auffindbar, die der
// Community noch nicht beigetreten sind (nur mit Vornamen). Ohne Server (in Claude) wird lokal in den Profilen gesucht.

/** Suchtext vereinheitlichen: klein, ohne Akzente, ß → ss, ohne @ (wird still ignoriert), Leerzeichen zusammengefasst. */
export function normSuche(text) {
  return String(text || '').replace(/@/g, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ß/g, 'ss').replace(/\s+/g, ' ').trim();
}

/** Was der Knopf beim Treffer tut: 'add' (anfragen), 'accept' (Anfrage annehmen), 'chat' (schon befreundet) oder null
 *  (schon angefragt). */
export function trefferAktion(t) {
  return t?.status === 'anfrage' ? 'accept' : t?.status === 'angefragt' ? null : t?.status === 'freund' ? 'chat' : 'add';
}

// Unscharfe Suche wie auf dem Server (strivon_api/freunde.py: laut, abstand, passt) – für die Suche ohne Server.
const LAUT = [['ß', 'ss'], ['ae', 'a'], ['oe', 'o'], ['ue', 'u'], ['ay', 'ei'], ['ey', 'ei'], ['ai', 'ei'], ['ph', 'f'],
  ['ck', 'k'], ['tz', 'z'], ['th', 't'], ['dt', 't'], ['chr', 'kr'], ['chl', 'kl'], ['ie', 'i'], ['y', 'i']];
export const RANG = { genauHandle: 7, genauName: 6, anfang: 5, wortanfang: 4, teilwort: 3, lautgleich: 2, tippfehler: 1 };

/** Laut-Schlüssel: gleich klingende Schreibweisen werden gleich („benny“ = „benni“, „meyer“ = „maier“). */
export function laut(text) {
  let t = String(text || '');
  for (const [a, b] of LAUT) t = t.split(a).join(b);
  t = [...t].map((ch, i) => (ch === 'c' && t[i + 1] !== 'h' ? 'k' : ch)).join('');
  return [...t].filter((ch, i, arr) => i === 0 || ch !== arr[i - 1]).join('');
}

/** Tippfehler-Abstand (Einfügen, Löschen, Ersetzen, Vertauschen); über der Grenze → grenze + 1. */
export function abstand(a, b, grenze) {
  if (Math.abs(a.length - b.length) > grenze) return grenze + 1;
  let vor = null, akt = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const neu = [i];
    for (let j = 1; j <= b.length; j++) {
      neu[j] = Math.min(akt[j] + 1, neu[j - 1] + 1, akt[j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0));
      if (vor && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) neu[j] = Math.min(neu[j], vor[j - 2] + 1);
    }
    if (Math.min(...neu) > grenze) return grenze + 1;
    vor = akt; akt = neu;
  }
  return Math.min(akt[b.length], grenze + 1);
}

/** Wie gut passt die Suche zu Name und Benutzernamen? 0 = gar nicht, sonst höher = besser (siehe RANG). */
export function passt(q, name, ...handles) {
  q = normSuche(q);
  if (!q) return 0;
  const hs = handles.map(normSuche).filter(Boolean), n = normSuche(name), woerter = n.split(' ').filter(Boolean);
  if (hs.includes(q)) return RANG.genauHandle;
  if (q === n || woerter.includes(q)) return RANG.genauName;
  if ((n && n.startsWith(q)) || hs.some(h => h.startsWith(q))) return RANG.anfang;
  if (woerter.some(w => w.startsWith(q))) return RANG.wortanfang;
  if (q.length < 3) return 0;
  if (n.includes(q) || hs.some(h => h.includes(q))) return RANG.teilwort;
  const teile = hs.flatMap(h => h.split(/[._ ]+/));
  const ziele = [...new Set([...woerter, n, ...hs, ...teile])].filter(Boolean), kq = laut(q);
  if (ziele.some(z => { const kz = laut(z); return kz === kq || kz.startsWith(kq); })) return RANG.lautgleich;
  if (q.length < 4) return 0;
  const grenze = q.length >= 7 ? 2 : 1;
  for (const z of ziele) {
    const kz = laut(z), paare = [[q, z], [kq, kz], ...(q.length >= 5 ? [[q, z.slice(0, q.length)], [kq, kz.slice(0, kq.length)]] : [])];
    if (paare.some(([a, b]) => b.length >= 3 && abstand(a, b, grenze) <= grenze)) return RANG.tippfehler;
  }
  return 0;
}

/** Lokale Suche in den geladenen Community-Profilen (Anzeigename oder Benutzername, unscharf) – ohne Server. */
export function lokaleSuche(q, profiles, { me, blocked = [], friends = [], social = {} } = {}) {
  const n = normSuche(q);
  if (n.length < 2) return [];
  const out = [];
  for (const [id, p] of Object.entries(profiles || {})) {
    if (id === me || blocked.includes(id) || (social[id]?.blocked || []).includes(me)) continue;
    const wert = passt(n, p?.display_name, p?.handle);
    if (!wert) continue;
    const ich = friends.includes(id), sie = (social[id]?.friends || []).includes(me);
    out.push({ wert, t: { id, name: p.display_name || 'Unbekannt', handle: p.handle || null, avatar_v: p.avatar_v ?? null, mitglied: true,
      status: ich && sie ? 'freund' : ich ? 'angefragt' : sie ? 'anfrage' : 'neu' } });
  }
  return out.sort((a, b) => b.wert - a.wert || normSuche(a.t.name).localeCompare(normSuche(b.t.name), 'de'))
    .slice(0, 20).map(x => x.t);
}

/** Eingehende Anfragen ohne die, die man auf diesem Gerät abgelehnt hat. */
export function offeneAnfragen(incoming, abgelehnt = []) {
  return (incoming || []).filter(id => !(abgelehnt || []).includes(id));
}

/** Leer-Meldung der Suche. */
export function leerText(q) {
  return `Niemand mit „${String(q || '').trim().replace(/^@+/, '')}“ gefunden – prüf die Schreibweise oder frag nach dem Benutzernamen.`;
}

/** Vorschläge „Vielleicht kennst du“ ohne Server: Freunde meiner Freunde (nur Mitglieder), mit Zahl gemeinsamer Freunde;
 *  ohne mich, Freunde, Angefragte, Blockierte und Ausgeblendete. Höchstens `max`. */
export function lokaleVorschlaege(profiles, { me, social = {}, ausgeblendet = [], max = 10 } = {}) {
  const mein = social[me] || {}, meine = new Set(mein.friends || []), blockiert = new Set(mein.blocked || []);
  const freund = id => meine.has(id) && (social[id]?.friends || []).includes(me);
  const gemeinsam = {};
  for (const f of Object.keys(profiles || {}).filter(freund)) {
    for (const x of social[f]?.friends || []) {
      if (x === me || meine.has(x) || blockiert.has(x) || ausgeblendet.includes(x) || !profiles[x]) continue;
      if ((social[x]?.blocked || []).includes(me) || !(social[x]?.friends || []).includes(f)) continue;
      gemeinsam[x] = (gemeinsam[x] || 0) + 1;
    }
  }
  return Object.entries(gemeinsam).sort((a, b) => b[1] - a[1] || normSuche(profiles[a[0]]?.display_name).localeCompare(normSuche(profiles[b[0]]?.display_name), 'de'))
    .slice(0, max).map(([id, n]) => ({ id, name: profiles[id]?.display_name || 'Unbekannt', handle: profiles[id]?.handle || null,
      avatar_v: profiles[id]?.avatar_v ?? null, mitglied: true, status: (social[id]?.friends || []).includes(me) ? 'anfrage' : 'neu',
      grund: 'freunde', gemeinsam: n }));
}

/** Ausgeblendete Vorschläge merken (nur auf diesem Gerät), höchstens 300. */
export function ausblenden(liste, id) {
  return [...new Set([...(liste || []), id])].slice(-300);
}

/** Kurzer Grund unter einem Vorschlag. */
export function vorschlagGrund(v) {
  if (v?.grund === 'freunde' && v.gemeinsam) return v.gemeinsam === 1 ? '1 gemeinsamer Freund' : `${v.gemeinsam} gemeinsame Freunde`;
  if (v?.grund === 'gruppe') return 'Aus einem gemeinsamen Gruppenchat';
  if (v?.grund === 'challenge') return 'Macht bei derselben Challenge mit';
  if (v?.grund === 'neu') return 'Neu bei STRIVON';
  return '';
}

/** Gesendete Anfragen an Personen, die (noch) kein Community-Profil haben – nur die bei der Suche gemerkten (Name
 *  bekannt); wer die Community verlassen hat, erscheint hier nicht. */
export function wartendeAnfragen(friends, profiles, namen = {}) {
  return (friends || []).filter(id => !profiles?.[id] && namen?.[id]).map(id => ({ id, name: namen[id] }));
}

/** Namen merken (nur auf diesem Gerät), höchstens 200 Einträge. */
export function namenMerken(namen, id, name) {
  const next = { ...(namen || {}), [id]: String(name || '').slice(0, 40) };
  const keys = Object.keys(next);
  while (keys.length > 200) delete next[keys.shift()];
  return next;
}

// ------------------------------------------------------------------ Benutzername (eindeutig, 3–20 Zeichen, ohne @)
const RESERVIERT = new Set(['admin', 'administrator', 'strivon', 'support', 'moderator', 'moderation', 'team', 'hilfe', 'help', 'root',
  'system', 'official', 'offiziell', 'mitglied', 'testkonto']);
/** Wie der Server: klein, ohne @ und ohne Leerzeichen am Rand. */
export function benutzernameNorm(v) { return String(v ?? '').normalize('NFKC').replace(/@/g, '').trim().toLowerCase(); }
/** Grund, warum ein Benutzername nicht geht (dieselben Texte wie der Server), sonst null. */
export function benutzernameFehler(v) {
  const n = benutzernameNorm(v);
  if (n.length < 3) return 'Mindestens 3 Zeichen.';
  if (n.length > 20) return 'Höchstens 20 Zeichen.';
  if (!/^[a-z0-9._]+$/.test(n)) return 'Nur a–z, 0–9, Punkt und Unterstrich (keine Leerzeichen, Umlaute oder @).';
  if (n.startsWith('.') || n.endsWith('.') || n.includes('..')) return 'Nicht mit Punkt beginnen oder enden, keine zwei Punkte hintereinander.';
  if (RESERVIERT.has(n)) return 'Dieser Name ist reserviert.';
  return null;
}

// ------------------------------------------------------------------ Spitznamen (privat: nur in meta/spitznamen)
export const SPITZNAME_MAX = 30;
/** Leerzeichen zusammenfassen, höchstens 30 Zeichen. */
export function spitznameNorm(v) { return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, SPITZNAME_MAX); }
/** Neue Spitznamen-Liste mit gesetztem (oder bei leerem Namen entferntem) Eintrag – die alte bleibt unverändert. */
export function spitznameSetzen(map, id, name) {
  const next = { ...(map || {}) }, v = spitznameNorm(name);
  if (v) next[id] = v; else delete next[id];
  return next;
}
/** Profile für die Anzeige: Freunde mit Spitznamen heißen so, der echte Name bleibt in echter_name.
 *  Gibt neue Objekte zurück (nichts davon darf je in ein geteiltes Dokument geschrieben werden). */
export function mitSpitznamen(profiles, map, me = null) {
  const out = {};
  for (const [id, p] of Object.entries(profiles || {})) {
    const echt = p?.echter_name ?? p?.display_name;
    const nick = id !== me && typeof map?.[id] === 'string' ? spitznameNorm(map[id]) : '';
    if (!p || typeof p !== 'object') { out[id] = p; continue; }
    const { echter_name, spitzname, ...rest } = p; // eslint-disable-line no-unused-vars
    out[id] = nick ? { ...rest, display_name: nick, echter_name: echt, spitzname: nick } : { ...rest, display_name: echt };
  }
  return out;
}
