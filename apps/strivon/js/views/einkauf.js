// Einkaufsliste (#einkauf, Essen › Einkauf): von Hand („500 g Quark“), aus Rezepten und dem Wochen-Essensplan;
// nach Gängen sortiert, gleiche Dinge zusammengefasst, abhaken, teilen. Gespeichert in meta/einkauf (synchronisiert).
import { icon, esc, toast, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { saveFile } from '../platform.js';
import { pageHead, delegate } from './common.js';
import { hinzufuegen, eintragAusText, nachGaengen, alsText, mengeText, ausZutaten } from '../core/einkauf.js';

export const einkaufListe = () => (store.meta('einkauf', null)?.items || []).filter(x => x && x.id && x.name);
const speichern = items => store.setMeta('einkauf', { items, updated_at: new Date().toISOString() });

/** Zutaten (shoppingList()-Format) in die Einkaufsliste übernehmen – aus Rezepten oder dem Essensplan. */
export function zurEinkaufsliste(zutaten, { quelle = '' } = {}) {
  const neu = ausZutaten(zutaten).map(x => (quelle && !x.quelle.length ? { ...x, quelle: [quelle] } : x));
  if (!neu.length) { toast('Keine Zutaten zum Übernehmen.'); return; }
  const vorher = einkaufListe();
  speichern(hinzufuegen(vorher, neu));
  toast(`${neu.length} ${neu.length === 1 ? 'Zutat' : 'Zutaten'} auf der Einkaufsliste.`, { type: 'ok', action: { label: 'Ansehen', run: () => { location.hash = 'einkauf'; } } });
}

/** Teilen: Share-Sheet (iPhone, Handy-Browser), sonst kopieren, sonst als Textdatei. */
async function teilen(text) {
  try { if (navigator.share) { await navigator.share({ title: 'Einkaufsliste', text }); return; } } catch (e) { if (e?.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text); toast('Liste kopiert – zum Einfügen z. B. in einen Chat.', { type: 'ok' }); return; } catch { /* weiter */ }
  const r = await saveFile('einkaufsliste.txt', text, 'text/plain');
  toast(r === 'saved' ? 'Als Datei gespeichert.' : r === 'copied' ? 'In Zwischenablage kopiert.' : 'Teilen nicht möglich.', { type: r === 'failed' ? 'err' : 'ok' });
}

export function einkauf(el) {
  const draw = () => {
    const items = einkaufListe(), gs = nachGaengen(items), done = items.filter(x => x.erledigt);
    const fokus = document.activeElement?.id === 'ek-in', wert = el.querySelector('#ek-in')?.value || '';
    el.innerHTML = `${pageHead('Einkaufsliste', items.length ? `${items.length - done.length} offen${done.length ? ` · ${done.length} erledigt` : ''}` : 'Nach Gängen im Laden sortiert', items.length ? `<button class="btn" data-act="share">${icon('share')}Teilen</button>` : '', { r: 'nutrition', label: 'Essen' })}
      <form class="row nowrap ek-add" data-add><input class="input grow" id="ek-in" maxlength="80" placeholder="z. B. 500 g Quark, 2 Bananen, Brot" aria-label="Zur Einkaufsliste hinzufügen" autocomplete="off" enterkeyhint="done"><button class="btn primary" aria-label="Hinzufügen">${icon('plus')}</button></form>
      <div class="es-chips ek-src" role="group" aria-label="Zutaten übernehmen"><a class="chip" href="#recipes">${icon('list')}Aus Rezepten</a><a class="chip" href="#essensplan">${icon('food')}Aus dem Essensplan</a></div>
      ${!items.length ? `<div class="empty">${icon('list')}<p>Die Liste ist leer. Tipp oben etwas ein oder übernimm Zutaten aus Rezepten bzw. dem Essensplan.</p></div>` : ''}
      ${gs.map(g => `<section class="ek-gang"><h2 class="es-sec">${esc(g.name)}</h2><div class="card list">${g.items.map(x => `<div class="li ek-item" data-id="${esc(x.id)}">
        <button type="button" class="ek-box" data-act="toggle" role="checkbox" aria-checked="false" aria-label="${esc(x.name)} abhaken"></button>
        <span class="grow"><span class="ttl">${esc(x.name)}</span>${x.quelle?.length ? `<br><span class="sub">für ${esc(x.quelle.slice(0, 3).join(', '))}${x.quelle.length > 3 ? ' …' : ''}</span>` : ''}</span>
        ${mengeText(x) ? `<b class="tnum">${esc(mengeText(x))}</b>` : ''}<button type="button" class="btn icon small ghost" data-act="del" aria-label="${esc(x.name)} entfernen">${icon('x')}</button></div>`).join('')}</div></section>`).join('')}
      ${done.length ? `<section class="ek-gang ek-done"><div class="es-sechead"><h2 class="es-sec">Erledigt</h2><button class="btn small ghost" data-act="clear">${icon('trash')}Erledigte löschen</button></div><div class="card list">${done.map(x => `<div class="li ek-item done" data-id="${esc(x.id)}">
        <button type="button" class="ek-box on" data-act="toggle" role="checkbox" aria-checked="true" aria-label="${esc(x.name)} wieder offen">${icon('check')}</button><span class="grow ttl">${esc(x.name)}</span>${mengeText(x) ? `<span class="tnum muted">${esc(mengeText(x))}</span>` : ''}</div>`).join('')}</div></section>` : ''}
      ${items.length ? '<button class="btn ghost" data-act="all" style="margin-top:14px;color:var(--err)">Ganze Liste leeren</button>' : ''}`;
    const inp = el.querySelector('#ek-in'); inp.value = wert; if (fokus) inp.focus();
  };
  const idOf = b => b.closest('[data-id]')?.dataset.id;
  const off = delegate(el, {
    toggle: b => { const id = idOf(b); speichern(einkaufListe().map(x => (x.id === id ? { ...x, erledigt: !x.erledigt } : x))); },
    del: b => { const id = idOf(b), vorher = einkaufListe(); speichern(vorher.filter(x => x.id !== id)); toast('Entfernt.', { action: { label: 'Rückgängig', run: () => speichern(vorher) } }); },
    clear: () => { const vorher = einkaufListe(); speichern(vorher.filter(x => !x.erledigt)); toast('Erledigte gelöscht.', { action: { label: 'Rückgängig', run: () => speichern(vorher) } }); },
    all: async () => { if (!(await confirmDialog('Ganze Einkaufsliste leeren?', { ok: 'Leeren', danger: true }))) return; const vorher = einkaufListe(); speichern([]); toast('Liste geleert.', { action: { label: 'Rückgängig', run: () => speichern(vorher) } }); },
    share: () => teilen(alsText(einkaufListe()))
  });
  const onSubmit = e => {
    if (!e.target.closest('[data-add]')) return;
    e.preventDefault();
    const inp = el.querySelector('#ek-in'), x = eintragAusText(inp.value);
    if (!x) return;
    inp.value = '';
    speichern(hinzufuegen(einkaufListe(), [x]));
    el.querySelector('#ek-in')?.focus();
  };
  el.addEventListener('submit', onSubmit);
  const offS = store.on(c => { if (c === 'meta' || c === '*') draw(); });
  draw();
  return () => { off(); offS(); el.removeEventListener('submit', onSubmit); };
}
