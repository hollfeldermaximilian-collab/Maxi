// Plan per Code: eingeben und übernehmen (Tab „Code“ in „Plan übernehmen“) und den eigenen Plan teilen
// (Sheet aus Training): zufälliger oder eigener Code, kopieren, teilen, Zähler „x-mal übernommen“, aktualisieren, löschen.
import { icon, esc, toast, openSheet, confirmDialog } from '../ui.js';
import { app, loadCatalog, plan, savePlan, profile, vname } from '../app.js';
import { WEEKDAYS } from '../core/util.js';
import { go } from '../main.js';
import { planKurzText, planTitel, minutenText, unbekannteUebungen } from '../core/chatmedien.js';
import { codeNorm, codeMoeglich, wunschOk, codeLink, teilenText, planZumTeilen, planAusCode, saetzeText,
  codeErstellen, meineCodes, codeAktualisieren, codeLoeschen, codeEinloesen } from '../core/plancodes.js';

const fehler = (e, t) => toast(e?.message || t, { type: 'err', ms: 6000 });
const bekannt = id => !app.catalogReady || !!app.byId?.get(id);

function tagHTML(d) {
  const kopf = `${d.weekday != null ? `${WEEKDAYS[d.weekday]} · ` : ''}${esc(d.title)}${d.est_min || d.budget_min ? ` · ca. ${esc(minutenText(d.est_min || d.budget_min))}` : ''}`;
  const ex = (d.exercises || []).map(pe => `<li><span class="grow">${esc(vname(pe.variant_id))}${bekannt(pe.variant_id) ? '' : ' <em>(bei dir unbekannt)</em>'}</span><span class="tiny">${esc(saetzeText(pe.sets))}</span></li>`).join('');
  const en = d.endurance ? (d.endurance.segments || []).map(s => `<li><span class="grow">${esc(s.label)}</span><span class="tiny">${s.min ? `${esc(String(s.min))} min` : ''}</span></li>`).join('') : '';
  return `<div class="md-pv-day"><h4>${kopf}</h4><ul>${ex}${en}</ul></div>`;
}

// ------------------------------------------------------------------ Eingeben (Tab in „Plan übernehmen“)
export function codeTabHTML(st) {
  const r = st.code;
  if (r?.plan) {
    const sp = r.plan;
    return `<p class="small muted">${esc(planKurzText(r.kurz))} · von <b>${esc(r.von)}</b></p>
      <h3 style="margin:8px 0 0">${esc(sp.titel)}</h3>
      <div class="md-pv">${sp.days.map(tagHTML).join('')}</div>
      <div class="row between" style="margin-top:14px"><button class="btn ghost" data-act="codezurueck">Anderer Code</button>
        <button class="btn primary" data-act="codenehmen">${icon('check')}Plan übernehmen</button></div>`;
  }
  return `<p class="small muted">Hast du einen Plan-Code bekommen – von Freunden, aus einem Post oder einer Story? Gib ihn hier ein.</p>
    <div class="row nowrap" style="margin-top:10px;gap:8px">
      <input class="input pc-code" id="pi-code" value="${esc(st.codeText || '')}" placeholder="z. B. PLAN-AB2C-D3EF" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" aria-label="Plan-Code" enterkeyhint="go">
      <button class="btn primary" data-act="codeholen" ${codeMoeglich(st.codeText) && !st.busy ? '' : 'disabled'}>${st.busy ? 'Suche …' : 'Plan holen'}</button></div>
    <p class="tiny" style="margin-top:8px">${icon('info', 'width="12" height="12"')} Du siehst den Plan zuerst und entscheidest dann. Dein aktueller Plan bleibt im Planverlauf.</p>`;
}

export async function codeHolen(st, draw) {
  if (!codeMoeglich(st.codeText) || st.busy) return;
  st.busy = true; draw();
  try { await loadCatalog(); st.code = await codeEinloesen(st.codeText); }
  catch (e) { fehler(e, 'Code konnte nicht geprüft werden.'); }
  finally { st.busy = false; draw(); }
}

export async function codeNehmen(st) {
  const r = st.code; if (!r?.plan) return false;
  const sp = r.plan;
  const fehlt = unbekannteUebungen(sp, bekannt);
  if (plan() && !await confirmDialog(`„${sp.titel}“ als deinen Plan übernehmen? Dein aktueller Plan bleibt als Version im Planverlauf.${fehlt ? ` ${fehlt} Übung(en) sind in deiner Version unbekannt und werden weggelassen.` : ''}`, { ok: 'Übernehmen' })) return false;
  savePlan(planAusCode(sp, { cur: plan(), prof: profile(), known: bekannt, von: r.von, code: r.code }), `Per Code ${r.code || ''}`.trim());
  toast(`„${sp.titel}“ ist jetzt dein Plan.`, { type: 'ok' });
  go('training');
  return true;
}

// ------------------------------------------------------------------ Teilen (Sheet aus Training)
function codeKarte(c, frisch = false) {
  const n = c.abrufe || 0;
  return `<div class="pc-card${frisch ? ' frisch' : ''}" data-code="${esc(c.code)}">
    <div class="row between nowrap"><b class="pc-big tnum">${esc(c.code)}</b><span class="pill">${n === 1 ? '1× übernommen' : `${n}× übernommen`}</span></div>
    <p class="tiny" style="margin:4px 0 8px">${esc(c.kurz?.titel || 'Plan')}${c.kurz ? ` · ${esc(planKurzText(c.kurz))}` : ''}</p>
    <div class="row pc-btns"><button class="btn small" data-pc="kopieren">${icon('copy')}Kopieren</button>
      ${typeof navigator !== 'undefined' && navigator.share ? `<button class="btn small" data-pc="teilen">${icon('share')}Teilen</button>` : ''}
      <button class="btn small ghost" data-pc="link">${icon('link')}Link</button>
      <button class="btn small ghost" data-pc="neu" title="Deinen aktuellen Plan hinter diesen Code legen">${icon('refresh')}Aktualisieren</button>
      <button class="btn small ghost" data-pc="weg" aria-label="Code löschen">${icon('trash')}</button></div></div>`;
}

export async function planTeilenSheet() {
  const p = plan();
  if (!p?.days?.length) { toast('Du hast noch keinen Trainingsplan zum Teilen.', { action: { label: 'Plan erstellen', run: () => go('onboarding') } }); return; }
  await loadCatalog();
  let codes = null, frisch = null;
  const sh = openSheet('', { title: 'Plan per Code teilen' });
  const draw = () => {
    sh.el.innerHTML = `<p class="small muted">Wer den Code in STRIVON eingibt, bekommt eine Kopie deines Plans: Übungen, Sätze und Wiederholungen – ohne Gewichte, Verlauf oder Gesundheitsdaten. Ideal für Freunde oder deine Community.</p>
      <div class="card pc-neu" style="margin-top:12px"><label class="small" for="pc-wunsch"><b>Eigener Code</b> (freiwillig, z. B. MAXPUSH)</label>
        <div class="row nowrap" style="margin-top:6px;gap:8px"><input class="input" id="pc-wunsch" placeholder="leer = zufällig" maxlength="16" autocomplete="off" autocapitalize="characters" spellcheck="false">
        <button class="btn primary" data-pc="erstellen" style="flex:none">${icon('plus')}Erstellen</button></div>
        <p class="tiny" style="margin-top:6px">Geteilt wird: ${esc(planTitel(p))} · ${p.days.length} ${p.days.length === 1 ? 'Tag' : 'Tage'}. Codes gelten, bis du sie löschst.</p></div>
      <h3 style="margin:16px 0 8px">Meine Codes</h3>
      <div class="stack pc-list">${codes == null ? '<p class="small muted">Lädt …</p>' : codes.length ? codes.map(c => codeKarte(c, c.code === frisch)).join('') : '<p class="small muted">Noch keine Codes.</p>'}</div>`;
  };
  const laden = async () => { try { codes = (await meineCodes()).codes || []; } catch (e) { codes = []; fehler(e, 'Codes konnten nicht geladen werden.'); } draw(); };
  const kopieren = async t => { try { await navigator.clipboard.writeText(t); toast('Kopiert.', { type: 'ok' }); } catch { toast(t, { ms: 8000 }); } };
  draw(); laden();
  sh.el.addEventListener('click', async e => {
    const b = e.target.closest('[data-pc]'); if (!b) return;
    const card = b.closest('[data-code]'); const code = card?.dataset.code;
    const titel = codes?.find(c => c.code === code)?.kurz?.titel || planTitel(p);
    switch (b.dataset.pc) {
      case 'erstellen': {
        const w = sh.el.querySelector('#pc-wunsch').value;
        if (!wunschOk(w)) { toast('Eigener Code: 4 bis 16 Buchstaben oder Ziffern, ohne Leerzeichen.', { type: 'err' }); return; }
        b.disabled = true;
        try { const r = await codeErstellen(planZumTeilen(p), w); frisch = r.code; codes = [r, ...(codes || [])]; draw(); toast(`Dein Code: ${r.code}`, { type: 'ok' }); }
        catch (err) { fehler(err, 'Code konnte nicht erstellt werden.'); b.disabled = false; }
        return;
      }
      case 'kopieren': return kopieren(code);
      case 'link': return kopieren(codeLink(code));
      case 'teilen': try { await navigator.share({ text: `${teilenText(code, titel)}\n${codeLink(code)}` }); } catch { /* abgebrochen */ } return;
      case 'neu':
        if (!await confirmDialog(`Deinen aktuellen Plan „${planTitel(p)}“ hinter den Code ${code} legen? Wer den Code ab jetzt eingibt, bekommt diesen Plan. Bereits übernommene Pläne ändern sich nicht.`, { ok: 'Aktualisieren' })) return;
        try { const r = await codeAktualisieren(code, planZumTeilen(p)); codes = codes.map(c => c.code === code ? { ...c, kurz: r.kurz } : c); draw(); toast('Plan hinter dem Code aktualisiert.', { type: 'ok' }); }
        catch (err) { fehler(err, 'Aktualisieren hat nicht geklappt.'); }
        return;
      case 'weg':
        if (!await confirmDialog(`Code ${code} löschen? Danach kann ihn niemand mehr eingeben. Bereits übernommene Pläne bleiben bei den anderen.`, { ok: 'Löschen', danger: true })) return;
        try { await codeLoeschen(code); codes = codes.filter(c => c.code !== code); draw(); }
        catch (err) { fehler(err, 'Löschen hat nicht geklappt.'); }
    }
  });
  sh.el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'pc-wunsch') sh.el.querySelector('[data-pc="erstellen"]')?.click(); });
}

export { codeNorm };
