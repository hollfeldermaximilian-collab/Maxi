// Fasten-Timer im Essen-Reiter: Karte mit großem Ring-Countdown (in der Seitenspalte neben Wasser) und Fenster
// mit Plan, Startzeit, Verlauf und Erinnerung. Zustand: meta/fasten (core/fasten.js). Lokale Erinnerung über
// core/erinnerungen.js (iOS-App); im Web gibt es keine Fasten-Mitteilung.
import { icon, esc, openSheet, toast, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { FASTEN_PLAENE, HINWEIS_GESUNDHEIT, MIN_STUNDEN, MAX_STUNDEN, fastenZustand, planSetzen, fastenStarten, fastenBeenden, startAendern, fastenStand, fastenStatistik, hm } from '../core/fasten.js';

export const fasten = () => fastenZustand(store.meta('fasten', null));
const speichern = f => { store.setMeta('fasten', f); import('../core/erinnerungen.js').then(E => E.planeJetzt?.()).catch(() => {}); };
const uhr = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const tagUhr = t => { const d = new Date(t), heute = new Date().toDateString() === d.toDateString(); return `${heute ? 'heute' : d.toLocaleDateString('de-DE', { weekday: 'short' })} ${uhr(t)}`; };
const lokalInput = t => { const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

/** Wird die Karte gezeigt? Während eines Fastens und bis 7 Tage nach dem letzten (sonst über den Chip „Fasten“). */
export const fastenSichtbar = (jetzt = Date.now()) => { const f = fasten(); return !!f.aktiv || (!!f.verlauf[0] && jetzt - Date.parse(f.verlauf[0].ende) < 7 * 864e5); };

function ringSVG(frac, geschafft, size = 132) {
  const st = 11, r = (size - st) / 2, c = 2 * Math.PI * r;
  return `<svg class="fa-ring${geschafft ? ' done' : ''}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="fa-track" stroke-width="${st}" fill="none"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="fa-prog" stroke-width="${st}" fill="none" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.max(0, Math.min(1, frac)))}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
}

/** Karte für die Seitenspalte des Essen-Reiters. */
export function fastenKarteHTML(jetzt = Date.now()) {
  const f = fasten(), s = fastenStand(f, jetzt);
  if (!s.aktiv) {
    return `<div class="card fa-card idle"><div class="fa-txt"><span class="es-ml">${icon('clock', 'width="13" height="13"')}Fasten · ${esc(f.plan === 'eigen' ? `${f.stunden} h` : f.plan)}</span>
      <b>${s.essfensterBis ? `Essfenster bis ${uhr(s.essfensterBis)}` : 'Kein Fasten aktiv'}</b>
      <span class="tiny">${s.letzt ? `Zuletzt ${hm(Date.parse(s.letzt.ende) - Date.parse(s.letzt.start))} h` : `${f.stunden} h fasten, ${24 - f.stunden} h essen`}</span></div>
      <div class="fa-btns"><button class="btn small primary" data-act="fastenstart">${icon('play')}Starten</button><button class="es-rnd" data-act="fasten" aria-label="Fasten: Plan, Verlauf, Erinnerung">${icon('settings')}</button></div></div>`;
  }
  return `<div class="card fa-card${s.geschafft ? ' done' : ''}">
    <button type="button" class="fa-dial" data-act="fasten" aria-label="${s.geschafft ? `Fasten geschafft: ${hm(s.vergangen)} Stunden` : `Fasten läuft: noch ${hm(s.rest)} Stunden bis ${uhr(s.ziel)}`} – Details">
      ${ringSVG(s.frac, s.geschafft)}<span class="fa-mid"><small>${s.geschafft ? 'geschafft' : 'noch'}</small><b class="tnum">${hm(s.geschafft ? s.vergangen : s.rest)}</b><small class="tnum">${s.geschafft ? 'h gefastet' : `bis ${uhr(s.ziel)}`}</small></span></button>
    <div class="fa-txt"><span class="es-ml">${icon('clock', 'width="13" height="13"')}Fasten · ${esc(f.plan === 'eigen' ? `${f.stunden} h` : f.plan)}</span>
      <b>${esc(s.geschafft ? 'Ziel erreicht' : s.phase.titel)}</b><span class="tiny">${esc(s.geschafft ? 'Du kannst jetzt essen – oder weiterfasten.' : s.phase.text)}</span>
      <button class="btn small${s.geschafft ? ' primary' : ''}" data-act="fastenende">${icon('check')}${s.geschafft ? 'Beenden' : 'Jetzt beenden'}</button></div></div>`;
}

/** Aktionen der Karte (in den delegate() des Essen-Reiters einhängen). */
export const fastenAktionen = {
  fasten: () => fastenSheet(),
  fastenstart: () => { speichern(fastenStarten(fasten())); toast(`Fasten gestartet – ${fasten().stunden} Stunden.`, { type: 'ok', action: { label: 'Rückgängig', run: () => speichern({ ...fasten(), aktiv: null }) } }); },
  fastenende: async () => {
    const f = fasten(), s = fastenStand(f);
    if (!s.geschafft && !(await confirmDialog(`Fasten nach ${hm(s.vergangen)} Stunden beenden? Ziel waren ${f.stunden} Stunden.`, { ok: 'Beenden' }))) return;
    const vorher = f;
    speichern(fastenBeenden(f));
    toast(s.vergangen >= 3600e3 ? `Fasten beendet: ${hm(s.vergangen)} h.` : 'Beendet (unter 1 Stunde – zählt nicht).', { type: 'ok', action: { label: 'Rückgängig', run: () => speichern(vorher) } });
  }
};

/** Fenster: Plan wählen, Start/Startzeit, Erinnerung, Verlauf, Gesundheits-Hinweis. */
export function fastenSheet() {
  const sh = openSheet('<div id="fa-s"></div>', { title: 'Fasten' });
  const draw = () => {
    const f = fasten(), s = fastenStand(f), st = fastenStatistik(f);
    sh.el.querySelector('#fa-s').innerHTML = `<div class="stack">
      ${s.aktiv ? `<div class="fa-sheet-dial">${ringSVG(s.frac, s.geschafft, 168)}<span class="fa-mid"><small>${s.geschafft ? 'geschafft' : 'noch'}</small><b class="tnum">${hm(s.geschafft ? s.vergangen : s.rest)}</b><small>seit ${esc(tagUhr(s.start))}</small></span></div>
        <label class="field"><span>Gestartet um</span><input class="input" type="datetime-local" id="fa-start" value="${lokalInput(s.start)}" max="${lokalInput(Date.now())}"></label>` : ''}
      <div><span class="es-ml">Plan (fasten : essen)</span><div class="chips fa-plans" role="group" aria-label="Fastenplan">${FASTEN_PLAENE.map(p => `<button type="button" class="chip" data-plan="${p.k}" aria-pressed="${f.plan === p.k}">${p.k}<small>${esc(p.info)}</small></button>`).join('')}
        <button type="button" class="chip" data-plan="eigen" aria-pressed="${f.plan === 'eigen'}">Eigener${f.plan === 'eigen' ? ` · ${f.stunden} h` : ''}</button></div></div>
      <label class="switch"><span>Erinnerung<br><span class="tiny">Wenn das Ziel erreicht ist und 30 min bevor das Essfenster schließt (in der iPhone-App)</span></span><input type="checkbox" id="fa-er" ${f.erinnerung ? 'checked' : ''}></label>
      ${s.aktiv ? `<button class="btn primary" data-fende>${icon('check')}Fasten beenden</button>` : `<button class="btn primary" data-fstart>${icon('play')}Jetzt starten</button><button class="btn ghost" data-fstartvor>${icon('clock')}Startzeit angeben (z. B. letzte Mahlzeit)</button>`}
      ${st.anzahl ? `<div><div class="es-sechead"><h3 class="es-sec">Verlauf</h3><span class="es-ml tnum">${st.geschafft} von ${st.anzahl} geschafft · Ø ${String(st.schnitt).replace('.', ',')} h${st.serie > 1 ? ` · ${st.serie} Tage in Folge` : ''}</span></div>
        <div class="list fa-hist">${f.verlauf.slice(0, 10).map(v => { const d = Date.parse(v.ende) - Date.parse(v.start), ok = d >= (v.ziel_h || f.stunden) * 3600e3; return `<div class="li static"><span class="fa-dot${ok ? ' ok' : ''}" aria-hidden="true"></span><span class="grow"><span class="ttl">${esc(new Date(v.ende).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }))}</span><br><span class="sub">${esc(uhr(v.start))}–${esc(uhr(v.ende))} · Ziel ${v.ziel_h || f.stunden} h</span></span><b class="tnum">${hm(d)} h</b></div>`; }).join('')}</div></div>` : ''}
      <p class="note">${esc(HINWEIS_GESUNDHEIT)} Bei Schwindel, Kreislaufproblemen oder Unwohlsein abbrechen und etwas essen. STRIVON gibt keine medizinischen Empfehlungen.</p></div>`;
  };
  sh.el.addEventListener('click', async e => {
    const p = e.target.closest('[data-plan]');
    if (p) {
      if (p.dataset.plan === 'eigen') {
        const { promptDialog } = await import('../ui.js');
        const v = await promptDialog(`Stunden fasten (${MIN_STUNDEN}–${MAX_STUNDEN})`, String(fasten().stunden), { ok: 'Übernehmen', title: 'Eigener Plan', type: 'number' });
        if (v == null) return;
        const n = Number(String(v).replace(',', '.'));
        if (!(n >= MIN_STUNDEN && n <= MAX_STUNDEN)) { toast(`Bitte ${MIN_STUNDEN} bis ${MAX_STUNDEN} Stunden.`, { type: 'err' }); return; }
        speichern(planSetzen(fasten(), n));
      } else speichern(planSetzen(fasten(), p.dataset.plan));
      draw(); return;
    }
    if (e.target.closest('[data-fstart]')) { speichern(fastenStarten(fasten())); draw(); return; }
    if (e.target.closest('[data-fstartvor]')) { speichern(fastenStarten(fasten(), Date.now(), new Date(Date.now() - 2 * 3600e3).toISOString())); draw(); sh.el.querySelector('#fa-start')?.focus(); toast('Startzeit auf vor 2 Stunden gesetzt – oben anpassen.'); return; }
    if (e.target.closest('[data-fende]')) { sh.close(); fastenAktionen.fastenende(); }
  });
  sh.el.addEventListener('change', e => {
    if (e.target.id === 'fa-er') { speichern({ ...fasten(), erinnerung: e.target.checked }); return; }
    if (e.target.id === 'fa-start' && e.target.value) { speichern(startAendern(fasten(), new Date(e.target.value).toISOString())); draw(); }
  });
  draw();
  const t = setInterval(() => { if (!sh.el.isConnected) { clearInterval(t); return; } if (fasten().aktiv && !sh.el.contains(document.activeElement)) draw(); }, 30e3);
}
