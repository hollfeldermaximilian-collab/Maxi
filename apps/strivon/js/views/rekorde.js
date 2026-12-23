// „Meine Rekorde“ (Route #rekorde) und die Rekord-Karte mit Kurve in der Übungsansicht.

import { icon, esc } from '../ui.js';
import { app, V, prefs, doneSessions } from '../app.js';
import { fmtNum, fromKg, fmtDuration } from '../core/units.js';
import { pageHead, w, delegate } from './common.js';
import { ARTEN, REKORD_HINWEIS, bestleistungen, verlauf, hauptArt, artenFuer, meineRekorde, kurveSVG } from '../core/rekorde.js';

const ZEITRAEUME = [['1m', '1 M'], ['3m', '3 M'], ['1j', '1 J'], ['alle', 'Alles']];
const datum = d => d ? new Date(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

/** Wert einer Kennzahl für die Anzeige (kg in der gewählten Einheit, Zeit als m:ss). */
export function wertText(art, wert, wdh = null) {
  if (wert == null) return '–';
  if (art === 'zeit') return fmtDuration(wert, true);
  if (art === 'wdh') return `${fmtNum(wert, 0)} Wdh.`;
  if (art === 'volumen') return w(wert, 0);
  return `${w(wert)}${art === 'gewicht' && wdh ? ` × ${wdh}` : ''}`;
}
const anzeigeZahl = art => x => art === 'zeit' ? fmtDuration(Math.round(x), true) : art === 'wdh' ? fmtNum(x, 0) : fmtNum(fromKg(x, prefs().units), art === 'volumen' ? 0 : 1);

/** Rekord-Karte einer Übung: Bestwerte + Kurve mit Umschaltern. Hängt sich in `box` ein; Rückgabe: Aufräumen. */
export function rekordKarte(box, v) {
  if (!box || !v) return () => { };
  const hist = doneSessions();
  const arten = artenFuer(v);
  let art = hauptArt(v), zeit = 'alle';
  const best = bestleistungen(v.id, hist, v);
  const draw = () => {
    const pkt = verlauf(v.id, hist, v, art, zeit);
    const einheit = ['gewicht', 'e1rm', 'volumen'].includes(art) ? prefs().units : art === 'wdh' ? 'Wdh.' : '';
    box.innerHTML = `<div class="rk-karte"><h3>${icon('trophy', 'width="18" height="18" style="color:var(--accent);vertical-align:-3px"')} Rekorde</h3>
      ${Object.keys(best).length ? `<div class="rk-best">${arten.filter(a => best[a]).map(a => `<button class="rk-wert${a === art ? ' on' : ''}" data-act="rkart" data-a="${a}" aria-pressed="${a === art}"><span class="tiny">${esc(ARTEN[a].kurz)}</span><b class="tnum">${esc(wertText(a, best[a].wert, best[a].wdh))}</b><span class="tiny muted">${esc(datum(best[a].datum))}</span></button>`).join('')}</div>` : '<p class="small muted">Noch keine Werte – nach dem ersten Training erscheint hier dein Verlauf.</p>'}
      ${Object.keys(best).length ? `<div class="seg rk-zeit" role="group" aria-label="Zeitraum">${ZEITRAEUME.map(([k, l]) => `<button data-act="rkzeit" data-z="${k}" aria-pressed="${k === zeit}">${l}</button>`).join('')}</div>
      <div class="rk-kurvebox">${pkt.length ? kurveSVG(pkt, { fmt: anzeigeZahl(art), einheit }) : '<p class="small muted">In diesem Zeitraum keine Einheit.</p>'}</div>
      ${pkt.length ? `<p class="tiny">${pkt.length} ${pkt.length === 1 ? 'Einheit' : 'Einheiten'} · große Punkte = neuer Rekord</p>` : ''}
      ${art === 'e1rm' ? `<p class="tiny">${esc(REKORD_HINWEIS)}</p>` : ''}` : ''}</div>`;
  };
  draw();
  return delegate(box, {
    rkart: b => { art = b.dataset.a; draw(); },
    rkzeit: b => { zeit = b.dataset.z; draw(); },
  });
}

/** Route #rekorde: alle Bestleistungen, neueste zuerst. */
export function rekordeView(el) {
  const liste = meineRekorde(doneSessions(), app.byId);
  el.innerHTML = `${pageHead('Meine Rekorde', 'Bestleistungen aus deinen Trainings', '', { r: 'training', label: 'Training' })}
    ${liste.length ? `<div class="card list rk-liste">${liste.map(r => `<a class="li" href="#ex-${esc(r.variant_id)}"><span class="rk-icon" aria-hidden="true">${icon('trophy', 'width="18" height="18"')}</span>
      <span class="grow"><span class="ttl">${esc(V(r.variant_id)?.name || r.name)}</span><br><span class="sub">${esc(ARTEN[r.art].kurz)} · ${esc(datum(r.datum))}${r.alle.gewicht && r.art !== 'gewicht' ? ` · schwerster Satz ${esc(wertText('gewicht', r.alle.gewicht.wert, r.alle.gewicht.wdh))}` : ''}</span></span>
      <b class="tnum rk-zahl">${esc(wertText(r.art, r.wert, r.wdh))}</b>${icon('right')}</a>`).join('')}</div>
      <p class="tiny" style="margin-top:8px">${esc(REKORD_HINWEIS)}</p>`
      : `<div class="empty">${icon('trophy')}<p>Noch keine Rekorde. Ab dem zweiten Training einer Übung zählt jede Steigerung als Rekord.</p></div>`}`;
}
