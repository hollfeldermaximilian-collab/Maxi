// Monatsbericht (Route #monatsbericht oder #monatsbericht-JJJJ-MM): Rückblick auf einen Monat – Trainings, Minuten,
// Bestleistungen, Gewicht und Maße, Essen-Schnitt, Schlaf, Schritte – mit Coach-Fazit (Vorlage; mit KI auf Wunsch, nur aus
// diesen Zahlen) und als Bild teilbar. Alles lokal berechnet. Am Monatsanfang weist die Startseite darauf hin.
import { icon, esc, toast } from '../ui.js';
import { store } from '../store.js';
import { app, prefs, loadCatalog } from '../app.js';
import { localDate } from '../core/util.js';
import { fmtNum } from '../core/units.js';
import { totals } from '../core/nutrition.js';
import { monatsbericht, monatPlus, monatVon, vormonat, berichtFuerKI, kartenZeilen, monatsName } from '../core/monatsbericht.js';
import { diffText } from '../core/masse.js';
import { askClaudeJSON } from '../platform.js';
import { loadingBar } from '../loader.js';
import { pageHead, delegate, aiAvailable, aiErrorText } from './common.js';
import { minutenVon, stepGoal } from './gesundheitkarten.js';

const YM = /^\d{4}-\d{2}$/;
const dauerH = min => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, '0')} h`;
const gespeichert = () => store.meta('monatsberichte', {}) || {};

/** Tagessummen Essen (kcal, Protein) der erfassten Tage. */
function essenJeTag() {
  const by = {};
  for (const e of store.all('foodlog')) if (e?.date) (by[e.date] ||= []).push(e);
  const out = {};
  for (const [d, es] of Object.entries(by)) { try { const t = totals(es); out[d] = { kcal: t.kcal?.value ?? null, protein: t.protein?.value ?? null }; } catch { /* Eintrag ohne Lebensmittel */ } }
  return out;
}

export async function berechne(ym) {
  await loadCatalog().catch(() => null);
  let rekorde = [];
  try { const R = await import('../core/rekorde.js'); rekorde = R.meineRekorde(store.all('sessions'), app.byId); } catch { /* ohne Rekorde-Modul */ }
  return monatsbericht({
    ym, sessions: store.all('sessions'), activities: store.all('activities'), metrics: store.all('metrics'), essen: essenJeTag(), rekorde,
    minutenVon, schrittZiel: stepGoal(), zeigeGewicht: prefs().showWeight !== false
  });
}

export function monatsberichtView(el, param) {
  const jetzt = monatVon(localDate());
  let ym = YM.test(param || '') && param <= jetzt ? param : vormonat(localDate()), r = null, busy = false, stop = false;
  const draw = () => {
    if (!r) { el.innerHTML = `${pageHead('Monatsbericht', '', '', { r: 'today', label: 'Start' })}<p class="muted">Berechne …</p>`; return; }
    const ai = gespeichert()[ym]?.ai || null;
    const tr = r.training;
    const tile = (ic, lbl, v, sub) => `<div class="tile"><span class="gs-tl">${icon(ic)}${esc(lbl)}</span><b class="tnum">${esc(v)}</b><span class="small muted">${esc(sub)}</span></div>`;
    const tiles = [
      tile('dumbbell', 'Trainings', String(tr.anzahl), tr.anzahl ? `${tr.kraft} Kraft · ${tr.ausdauer} Ausdauer` : 'keine erfasst'),
      tile('clock', 'Trainingszeit', tr.minuten ? dauerH(tr.minuten) : '–', tr.vorher.minuten ? `Vormonat ${dauerH(tr.vorher.minuten)}` : 'Vormonat: keine Daten'),
      tile('trophy', 'Bestleistungen', String(r.rekorde.length), r.rekorde.length ? 'aktuelle Bestwerte aus dem Monat' : 'keine neuen'),
      tile('moon', 'Schlaf', r.schlaf ? dauerH(r.schlaf.schnitt) : '–', r.schlaf ? `Ø aus ${r.schlaf.naechte} Nächten` : 'keine Werte'),
      tile('run', 'Schritte', r.schritte ? fmtNum(r.schritte.schnitt, 0) : '–', r.schritte ? `Ø/Tag · Ziel an ${r.schritte.zielTage} von ${r.schritte.tage} Tagen` : 'keine Werte'),
      tile('food', 'Essen', r.essen ? `${fmtNum(r.essen.kcal, 0)} kcal` : '–', r.essen ? `Ø an ${r.essen.tage} erfassten Tagen${r.essen.protein != null ? ` · ${fmtNum(r.essen.protein, 0)} g Protein` : ''}` : 'nichts erfasst')
    ];
    if (r.gewicht) tiles.push(tile('scale', 'Gewicht', `${fmtNum(r.gewicht.end.v, 1)} kg`, r.gewicht.diff != null ? `${r.gewicht.diff > 0 ? '+' : r.gewicht.diff < 0 ? '−' : '±'}${fmtNum(Math.abs(r.gewicht.diff), 1)} kg im Monat` : 'eine Messung'));
    el.innerHTML = `${pageHead('Monatsbericht', `${esc(r.name)}${ym === jetzt ? ' · läuft noch' : ''}`, `<button class="btn ghost" data-act="teilen" ${r.leer ? 'disabled' : ''}>${icon('share')}Teilen</button>`, { r: 'today', label: 'Start' })}
      <div class="row between nowrap" style="margin-bottom:10px"><button class="btn icon small ghost" data-act="prev" aria-label="Vorheriger Monat">${icon('left')}</button>
        <b>${esc(r.name)}</b><button class="btn icon small ghost" data-act="next" aria-label="Nächster Monat" ${ym >= jetzt ? 'disabled' : ''}>${icon('right')}</button></div>
      <div class="card hero gs-mb-hero"><p class="kicker">Dein Monat</p><h2 style="margin-top:6px">${r.leer ? 'Noch keine Einträge' : `${tr.anzahl} ${tr.anzahl === 1 ? 'Training' : 'Trainings'} · ${tr.aktiveTage} aktive Tage`}</h2>
        ${tr.km ? `<p class="small muted" style="margin-top:4px">${fmtNum(tr.km, 1)} km Ausdauer</p>` : ''}</div>
      <div class="gs-mb-tiles">${tiles.join('')}</div>
      ${r.rekorde.length ? `<div class="card" style="margin-top:12px"><h3>Bestleistungen</h3><div class="list" style="margin-top:4px">${r.rekorde.slice(0, 8).map(x => `<div class="li static"><span class="grow"><span class="ttl">${esc(x.name)}</span></span><span class="small muted">${esc(x.datum.slice(8, 10))}.${esc(x.datum.slice(5, 7))}.</span></div>`).join('')}</div></div>` : ''}
      ${r.masse.length ? `<div class="card" style="margin-top:12px"><h3>Körpermaße</h3><div class="chips" style="margin-top:8px">${r.masse.map(m => `<span class="chip static">${esc(m.name)} <b class="tnum">${esc(diffText(m.diff))}</b></span>`).join('')}</div><a class="small" href="#masse" style="display:inline-block;margin-top:8px">Verlauf ansehen</a></div>` : ''}
      <div class="card" style="margin-top:12px"><h3>${icon('spark')}Coach-Fazit</h3>
        <p style="margin-top:8px">${esc(ai?.text || r.coach.text)}</p>
        <p class="tiny" style="margin-top:6px">${ai ? `KI-Text (Claude) aus den Zahlen oben · ${esc(new Date(ai.at).toLocaleDateString('de-DE'))}` : 'Automatisch aus deinen Zahlen erstellt (Vorlage).'}</p>
        <div data-slot="ai"></div>
        ${aiAvailable() && !r.leer ? `<button class="btn small" data-act="ai" style="margin-top:10px" ${busy ? 'disabled' : ''}>${icon('spark')}${ai ? 'Neu schreiben' : 'Mit KI schreiben'}</button>` : ''}</div>
      <p class="tiny" style="margin-top:12px">Lokal aus deinen Einträgen berechnet. Bestleistungen = aktuelle Bestwerte je Übung, die in diesem Monat erreicht wurden. Essen nur an Tagen mit Einträgen. Keine medizinische Bewertung.</p>`;
  };
  const laden = async () => {
    r = null; draw();
    const x = await berechne(ym);
    if (stop) return;
    r = x; draw();
    if (ym === vormonat(localDate()) && store.meta('monatsberichtGesehen', null) !== ym) store.setMeta('monatsberichtGesehen', ym);
  };
  async function writeAI() {
    if (busy || !aiAvailable() || !r) return;
    busy = true; draw();
    const bar = loadingBar(el.querySelector('[data-slot="ai"]'), { label: 'Coach schreibt …', expect: 9000 });
    try {
      const { stylePrompt, coachStyle } = await import('./coachx.js');
      const prompt = `Du bist der Coach in der Fitness-App STRIVON und schreibst ein kurzes Monatsfazit auf Deutsch.
${stylePrompt(coachStyle())}
Regeln: Nutze NUR die Daten unten, erfinde keine Zahlen oder Ereignisse. Keine Diagnosen, keine Medikamente, keine Diät- oder Gewichtsvorgaben. Wenn Daten fehlen, sag das kurz statt zu raten. Ende mit einem Fokus für den nächsten Monat. Höchstens 120 Wörter.
DATEN: ${JSON.stringify(berichtFuerKI(r))}
Antworte NUR mit JSON: {"text": string}`;
      const res = await askClaudeJSON(prompt, { cache: false });
      const text = String(res?.text || '').trim().slice(0, 1000);
      if (!text) throw { code: 'invalid_json' };
      await bar.done();
      store.setMeta('monatsberichte', { ...gespeichert(), [ym]: { ai: { text, at: new Date().toISOString() } } });
      busy = false; draw();
    } catch (e) { busy = false; bar.fail(aiErrorText(e)); const b = el.querySelector('[data-act="ai"]'); if (b) b.disabled = false; }
  }
  laden();
  const off = delegate(el, {
    prev: () => { ym = monatPlus(ym, -1); history.replaceState(null, '', `#monatsbericht-${ym}`); laden(); },
    next: () => { if (ym < jetzt) { ym = monatPlus(ym, 1); history.replaceState(null, '', `#monatsbericht-${ym}`); laden(); } },
    ai: () => writeAI(),
    teilen: () => r && teilen(r)
  });
  return () => { stop = true; off(); };
}

/** Teilen-Karte als Bild (1080 × 1350). Gewicht und Essen stehen bewusst nicht darauf. */
function bild(r) {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1350;
  const g = c.getContext('2d'), css = getComputedStyle(document.documentElement);
  const acc = css.getPropertyValue('--accent').trim() || '#2bd46a';
  g.fillStyle = '#0d0f0e'; g.fillRect(0, 0, 1080, 1350);
  g.fillStyle = acc; g.fillRect(0, 0, 1080, 16);
  g.globalAlpha = 0.12; g.beginPath(); g.arc(940, 200, 320, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
  g.fillStyle = acc; g.font = '700 38px system-ui, sans-serif'; g.fillText('MONATSBERICHT', 90, 190);
  g.fillStyle = '#ffffff'; g.font = '800 92px system-ui, sans-serif'; g.fillText(r.name, 90, 300);
  const z = kartenZeilen(r);
  z.forEach(([wert, lbl], i) => {
    const x = 90 + (i % 2) * 470, y = 460 + Math.floor(i / 2) * 230;
    g.fillStyle = '#1b1f1d'; roundRect(g, x - 20, y - 110, 440, 190, 28); g.fill();
    g.fillStyle = '#ffffff'; g.font = '800 72px system-ui, sans-serif'; g.fillText(wert, x + 10, y);
    g.fillStyle = '#9aa39e'; g.font = '500 34px system-ui, sans-serif'; g.fillText(lbl, x + 10, y + 50);
  });
  g.fillStyle = acc; g.font = '800 44px system-ui, sans-serif'; g.fillText('STRIVON', 90, 1270);
  return new Promise(res => c.toBlob(b => res(b), 'image/png'));
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

async function teilen(r) {
  const blob = await bild(r); if (!blob) { toast('Bild konnte nicht erstellt werden.', { type: 'err' }); return; }
  const file = new File([blob], `strivon-${r.ym}.png`, { type: 'image/png' });
  const text = `Mein ${monatsName(r.ym)} mit STRIVON: ${kartenZeilen(r).map(([w, l]) => `${w} ${l}`).join(' · ')}`;
  try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return; } } catch { return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Bild gespeichert.', { type: 'ok' });
}
