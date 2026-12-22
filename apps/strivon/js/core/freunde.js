// Freunde finden (Reiter „Freunde“): reine Hilfen für die Namenssuche – ohne DOM und Netz, damit sie testbar sind.
// Die eigentliche Suche läuft auf dem Server (POST /konto/freunde/suche): dort sind auch Konten auffindbar, die der
// Community noch nicht beigetreten sind (nur mit Vornamen). Ohne Server (in Claude) wird lokal in den Profilen gesucht.

/** Suchtext vereinheitlichen: klein, ohne Akzente und führendes @, Leerzeichen zusammengefasst. */
export function normSuche(text) {
  return String(text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/^@/, '');
}

/** Was der Knopf beim Treffer tut: 'add' (anfragen), 'accept' (Anfrage annehmen) oder null (schon angefragt). */
export function trefferAktion(t) {
  return t?.status === 'anfrage' ? 'accept' : t?.status === 'angefragt' ? null : 'add';
}

/** Lokale Suche in den geladenen Community-Profilen (Anzeigename oder Kurzname), wie bisher – ohne Server. */
export function lokaleSuche(q, profiles, { me, blocked = [], friends = [], social = {} } = {}) {
  const n = normSuche(q);
  if (n.length < 2) return [];
  const out = [];
  for (const [id, p] of Object.entries(profiles || {})) {
    if (id === me || blocked.includes(id)) continue;
    const name = normSuche(p?.display_name), handle = normSuche(p?.handle);
    if (!(name.includes(n) || handle.includes(n))) continue;
    const ich = friends.includes(id), sie = (social[id]?.friends || []).includes(me);
    out.push({ id, name: p.display_name || 'Unbekannt', handle: p.handle || null, avatar_v: p.avatar_v ?? null, mitglied: true,
      status: ich && sie ? 'freund' : ich ? 'angefragt' : sie ? 'anfrage' : 'neu' });
    if (out.length >= 10) break;
  }
  return out;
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
