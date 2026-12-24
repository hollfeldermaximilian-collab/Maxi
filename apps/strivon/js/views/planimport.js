// Eigenen Trainingsplan übernehmen: Text, Diktat oder Foto → Vorschau mit Zuordnung → speichern.
// Erkennen und Zuordnen passiert im Code (core/planimport.js); die KI liest beim Foto nur ab.
import { icon, esc, openSheet, toast, confirmDialog, shrinkImage } from '../ui.js';
import { store } from '../store.js';
import { app, loadCatalog, plan, savePlan, profile, prefs } from '../app.js';
import { askClaudeJSON } from '../platform.js';
import { WEEKDAYS_LONG } from '../core/util.js';
import { fmtNum, fromKg } from '../core/units.js';
import { normalize } from '../core/nutrition.js';
import { codeTabHTML, codeHolen, codeNehmen } from './plancodes.js';
import { parsePlanText, fromStructured, buildImportedPlan, assignWeekdays, reviewStats, norm, PHOTO_PROMPT } from '../core/planimport.js';
import { pageHead, delegate, aiAvailable, aiImages, aiErrorText, aiMissingNote } from './common.js';
import { loadingBar } from '../loader.js';
import { DEFAULT_SETS } from '../core/plan.js';
import { dictate, canDictate, isDictating, stopDictation } from '../dictation.js';

const DRAFT = 'importDraft';
const EXAMPLE = `Tag 1: Oberkörper
Bankdrücken 4x8 60 kg, Pause 2 min
KH Rudern 3x10-12
Schulterdrücken 3 Sätze à 10
Seitheben 3x15

Tag 2: Unterkörper
Kniebeugen 5x5 80 kg
Rumänisches Kreuzheben 3x8
Beinpresse 3x12
Plank 3x45s`;

const restTxt = s => s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : `${s} s`;

function schemeText(it) {
  const parts = [];
  if (it.perSet) parts.push(`${it.perSet.length} Sätze: ${it.perSet.join('/')}`);
  else if (it.sets || it.reps) {
    const r = it.reps ? (it.reps[0] === it.reps[1] ? it.reps[0] : `${it.reps[0]}–${it.reps[1]}`) : '8–12';
    parts.push(`${it.warmup ? `${it.warmup} ${it.warmup === 1 ? 'Aufwärmsatz' : 'Aufwärmsätze'} + ` : ''}${it.sets || DEFAULT_SETS}× ${r}${it.unit === 'sec' ? ' s' : ''}`);
  } else parts.push(`Schema fehlt → ${DEFAULT_SETS}× 8–12`);
  if (it.weight_kg != null) { const u = prefs().units; parts.push(`${fmtNum(fromKg(it.weight_kg, u), 1)} ${u}`); }
  if (it.rest != null) parts.push(`Pause ${restTxt(it.rest)}`);
  return parts.join(' · ');
}

export async function planImportView(el, param = null) {
  await loadCatalog();
  const saved = store.meta(DRAFT, null);
  const st = { mode: saved?.mode || 'text', text: saved?.text || '', parsed: null, method: 'text', listening: false, busy: false, imgs: null, codeText: '', code: null };
  // #planimport/code oder #planimport/code/MAXPUSH (Link aus einem Post): direkt zur Code-Eingabe
  const m = /^code(?:\/(.{0,40}))?$/i.exec(param || '');
  if (m) { st.mode = 'code'; st.codeText = (m[1] || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 24); }
  const aliases = () => store.meta('importAliases', {}) || {};
  const saveDraft = () => store.setMeta(DRAFT, { mode: st.mode, text: st.text.slice(0, 8000) });

  const draw = () => { el.innerHTML = st.parsed ? previewHTML() : inputHTML(); };

  // ------------------------------------------------------------ Eingabe
  function inputHTML() {
    const tabs = [['text', 'edit', 'Text'], ['voice', 'mic', 'Diktat'], ['photo', 'camera', 'Foto'], ['code', 'link', 'Code']];
    let body = '';
    if (st.mode === 'text') {
      body = `<p class="small muted">Füge deinen Plan ein, wie er ist – aus Notizen, Chat oder Tabelle. Überschriften wie „Tag 1“ oder „Montag“ werden zu Trainingstagen.</p>
        <textarea class="input pi-text" id="pi-text" rows="12" placeholder="${esc(EXAMPLE)}" aria-label="Trainingsplan als Text">${esc(st.text)}</textarea>
        <div class="row between" style="margin-top:10px"><button class="btn small ghost" data-act="example">${icon('copy')}Beispiel einfügen</button><button class="btn primary" data-act="parse" ${st.text.trim() ? '' : 'disabled'}>${icon('check')}Erkennen</button></div>`;
    } else if (st.mode === 'voice') {
      const ok = canDictate();
      body = ok ? `<p class="small muted">Sprich deinen Plan, z. B. „Tag 1 Push. Bankdrücken 4 mal 8 mit 60 Kilo, Pause 2 Minuten. Dann Schulterdrücken 3 mal 10.“</p>
        <div class="pi-mic"><button class="btn ${st.listening ? 'danger' : 'primary'} pi-micbtn" data-act="mic" aria-pressed="${st.listening}">${icon(st.listening ? 'pause' : 'mic')}${st.listening ? 'Aufnahme beenden' : 'Aufnahme starten'}</button>
          ${st.listening ? '<span class="pi-live" role="status"><i></i>Hört zu …</span>' : ''}</div>
        <textarea class="input pi-text" id="pi-text" rows="8" placeholder="Hier erscheint, was erkannt wurde – du kannst es korrigieren." aria-label="Erkannter Text">${esc(st.text)}</textarea>
        <p class="tiny" style="margin-top:6px">${icon('info', 'width="12" height="12"')} Die Spracherkennung macht dein Browser; je nach Browser läuft sie über dessen Anbieter-Server. STRIVON speichert keine Aufnahme.</p>
        <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn primary" data-act="parse" ${st.text.trim() ? '' : 'disabled'}>${icon('check')}Erkennen</button></div>`
        : `<p class="note">Diktat wird von diesem Browser nicht unterstützt. Tipp: Die Mikrofon-Taste deiner Handy-Tastatur funktioniert im Textfeld trotzdem – wechsle dafür zu „Text“.</p>`;
    } else if (st.mode === 'code') {
      body = codeTabHTML(st);
    } else {
      const ai = aiAvailable();
      body = !ai ? `${aiMissingNote('Das Lesen von Fotos')}<p class="small muted" style="margin-top:8px">Alternative: Plan abtippen oder diktieren.</p>`
        : st.imgs === false ? `<p class="note">Bildanalyse ist hier nicht verfügbar. Alternative: Plan abtippen oder diktieren.</p>`
        : `<p class="small muted">Foto oder Screenshot deines Plans – handschriftlich, gedruckt oder aus einer anderen App. Die KI liest nur ab, die Zuordnung zu Übungen macht STRIVON selbst. Danach prüfst du alles.</p>
        <label class="btn primary block pi-photo ${st.busy || st.imgs !== true ? 'disabled' : ''}">${icon('camera')}${st.busy ? 'Wird gelesen …' : 'Foto wählen'}<input type="file" accept="image/*" id="pi-file" hidden ${st.busy || st.imgs !== true ? 'disabled' : ''}></label>
        <div data-slot="bar"></div>
        <p class="tiny" style="margin-top:8px">${icon('lock', 'width="12" height="12"')} Das Foto wird verkleinert (ohne Standortdaten), nur zum Ablesen an Claude gesendet und nicht gespeichert.</p>`;
    }
    return `${pageHead('Eigenen Plan übernehmen', 'Aus Text, Diktat, Foto oder Plan-Code – du prüfst alles, bevor etwas gespeichert wird', '', { r: 'training', label: 'Training' })}
      <div class="seg pi-seg" role="group" aria-label="Eingabeart">${tabs.map(([k, ic, t]) => `<button data-act="mode" data-m="${k}" aria-pressed="${st.mode === k}">${icon(ic, 'width="16" height="16"')}${t}</button>`).join('')}</div>
      <div class="card" style="margin-top:12px">${body}</div>
      ${plan() ? `<p class="small muted" style="margin-top:12px">${icon('info', 'width="14" height="14"')} Dein aktueller Plan wird erst beim Speichern ersetzt; die alte Version bleibt im Planverlauf.</p>` : ''}`;
  }

  // ------------------------------------------------------------ Vorschau
  function optionLabel(id) { const v = app.byId.get(id); return v ? v.name : id; }
  function itemHTML(it, di, ii) {
    const st2 = it.skip ? 'skip' : it.confirmed ? 'sure' : it.match.status;
    const pill = { sure: ['acc', 'check', it.match.best?.remembered ? 'gemerkt' : 'sicher'], unsure: ['warn', 'warn', 'prüfen'], none: ['err', 'x', 'nicht gefunden'], skip: ['', 'x', 'ausgelassen'] }[st2];
    const chosen = it.skip ? '__skip' : (it.variant_id || '');
    const ids = [...new Set([it.variant_id, it.match.best?.id, ...(it.match.alts || []).map(a => a.id)].filter(Boolean))].slice(0, 7);
    return `<div class="pi-item ${st2}" data-d="${di}" data-i="${ii}">
      <div class="row between nowrap"><span class="pi-raw small">${esc(it.raw)}</span><span class="pill ${pill[0]}">${icon(pill[1], 'width="12" height="12"')}${pill[2]}</span></div>
      <div class="row nowrap pi-pick">
        <select class="input" data-pick aria-label="Übung für „${esc(it.name)}“">
          ${!chosen ? '<option value="" selected disabled>Übung wählen …</option>' : ''}
          ${ids.map(id => `<option value="${esc(id)}" ${chosen === id ? 'selected' : ''}>${esc(optionLabel(id))}</option>`).join('')}
          <option value="__search">Andere Übung suchen …</option>
          <option value="__skip" ${chosen === '__skip' ? 'selected' : ''}>Nicht übernehmen</option>
        </select></div>
      <p class="tiny pi-scheme">${esc(schemeText(it))}${it.notes.length ? ` · ${esc(it.notes.join(' '))}` : ''}</p></div>`;
  }
  function previewHTML() {
    const P = st.parsed;
    const stats = reviewStats(P);
    let dry = null;
    try { dry = buildImportedPlan(P, app.byId, { method: st.method, weekdays: { weekdays: P.days.map(d => d.weekday), assumed: false } }); } catch { dry = null; }
    const nEx = P.days.reduce((a, d) => a + d.items.filter(i => !i.skip).length, 0);
    return `${pageHead('Vorschau prüfen', `${P.days.length} ${P.days.length === 1 ? 'Tag' : 'Tage'} · ${nEx} Übungen erkannt`, '', null)}
      <button class="back" data-act="back">${icon('left', 'width="16" height="16"')}Zur Eingabe</button>
      ${stats.unsure || stats.none ? `<p class="note warn">${stats.unsure ? `${stats.unsure} Zuordnung(en) unsicher` : ''}${stats.unsure && stats.none ? ', ' : ''}${stats.none ? `${stats.none} ohne Treffer` : ''} – bitte die markierten Zeilen prüfen.</p>` : `<p class="note">${icon('check', 'width="14" height="14"')} Alle Übungen eindeutig zugeordnet. Kurz drüberschauen und speichern.</p>`}
      <div class="stack" style="margin-top:12px">${P.days.map((d, di) => `<section class="card pi-day">
        <div class="row nowrap pi-dayhead"><input class="input" data-title="${di}" value="${esc(d.title)}" aria-label="Name des Tages" maxlength="60">
          <select class="input pi-wd" data-wd="${di}" aria-label="Wochentag">${WEEKDAYS_LONG.map((w, i) => `<option value="${i}" ${d.weekday === i ? 'selected' : ''}>${w}</option>`).join('')}</select></div>
        <div class="pi-items">${d.items.map((it, ii) => itemHTML(it, di, ii)).join('')}</div>
        ${dry?.days.find(x => x.id === `d${di}`) ? `<p class="tiny" style="margin-top:8px">${icon('clock', 'width="12" height="12"')} ca. ${dry.days.find(x => x.id === `d${di}`).est_min} min (Schätzung)</p>` : ''}
      </section>`).join('')}</div>
      ${P.skipped.length ? `<details class="card" style="margin-top:12px"><summary class="small pi-sum"><b>Nicht übernommen (${P.skipped.length})</b> – Aufwärmen, Notizen, unklare Zeilen</summary><ul class="small muted pi-skipped">${P.skipped.map(s => `<li>${esc(s)}</li>`).join('')}</ul></details>` : ''}
      ${dry ? `<details class="card" style="margin-top:12px"><summary class="small pi-sum"><b>Annahmen</b></summary><ul class="small muted" style="margin:8px 0 0 18px">${dry.rationale.assumptions.map(a => `<li>${esc(a)}</li>`).join('')}</ul></details>` : ''}
      <div class="row between pi-foot"><button class="btn ghost" data-act="back">Zurück</button><button class="btn primary" data-act="save">${icon('check')}Plan speichern</button></div>`;
  }

  // ------------------------------------------------------------ Aktionen
  function setParsed(parsed, method) {
    if (!parsed.days.length) {
      toast(parsed.warnings[0] || 'Kein Plan erkannt. Schreib je Zeile eine Übung, z. B. „Bankdrücken 4x8“.', { type: 'err' });
      return;
    }
    // Vorbelegung: sicher/unsicher → beste Zuordnung; nichts gefunden → leer (muss gewählt oder ausgelassen werden)
    for (const d of parsed.days) for (const it of d.items) it.variant_id = it.match.status === 'none' ? null : it.match.best.id;
    const wds = assignWeekdays(parsed.days.slice(0, 7));
    parsed.days = parsed.days.slice(0, 7);
    parsed.days.forEach((d, i) => { d.weekday = wds.weekdays[i]; });
    st.parsed = parsed; st.method = method;
    draw(); window.scrollTo({ top: 0 });
  }
  function parseText() {
    const t = st.text.trim(); if (!t) return;
    setParsed(parsePlanText(t, app.catalog, { aliases: aliases(), spoken: st.mode === 'voice' }), st.mode === 'voice' ? 'dictation' : 'text');
  }
  function toggleMic() {
    if (isDictating()) { stopDictation(); return; }
    // Diktat über dictation.js: Frist, Stopp-Knopf, kein Einfrieren bei doppelten Ergebnissen (iOS)
    const op = dictate({
      base: st.text ? st.text.replace(/\s*$/, '\n') : '', joiner: '. ', maxMs: 180000, silenceMs: 30000,
      onText: t => { st.text = t; const ta = el.querySelector('#pi-text'); if (ta) ta.value = t; const b = el.querySelector('[data-act="parse"]'); if (b) b.disabled = !t.trim(); },
      onDone: t => { st.listening = false; st.text = t; saveDraft(); if (!st.parsed && st.mode === 'voice') draw(); }
    });
    if (op) { st.listening = true; draw(); }
  }
  async function readPhoto(file) {
    if (!file || st.busy) return;
    st.busy = true; draw();
    const bar = loadingBar(el.querySelector('[data-slot="bar"]'), { label: 'Plan wird vom Foto gelesen …', expect: 18000 });
    try {
      const { blob } = await shrinkImage(file, 1600, 0.85);
      bar.set(0.15);
      const res = await askClaudeJSON(PHOTO_PROMPT, { images: [blob], cache: false });
      const parsed = fromStructured(res, app.catalog, { aliases: aliases() });
      if (!parsed.days.length) throw { code: 'empty' };
      await bar.done();
      st.busy = false;
      setParsed(parsed, 'photo');
    } catch (e) {
      st.busy = false;
      const msg = e?.code === 'empty' ? 'Auf dem Foto wurde kein Trainingsplan erkannt. Schärferes Foto versuchen oder abtippen.' : aiErrorText(e);
      draw();
      const slot = el.querySelector('[data-slot="bar"]');
      if (slot) bar.mount(slot);
      bar.fail(msg);
    }
  }
  function searchSheet(di, ii) {
    const it = st.parsed.days[di].items[ii];
    const list = q => { const n = normalize(q); if (n.length < 2) return '<p class="small muted" style="padding:8px 0">Mindestens 2 Buchstaben …</p>'; const res = app.catalog.filter(v => normalize([v.name, v.name_en, ...(v.synonyms || [])].join(' ')).includes(n)).slice(0, 30); return res.length ? res.map(v => `<button class="li" data-v="${esc(v.id)}"><span class="grow">${esc(v.name)}</span>${icon('plus')}</button>`).join('') : '<p class="small muted" style="padding:8px 0">Keine Übung gefunden.</p>'; };
    const s = openSheet(`<input class="input" type="search" id="pi-q" value="${esc(it.name)}" placeholder="Übung suchen" aria-label="Übung suchen" autocomplete="off"><div class="list" id="pi-res" style="margin-top:8px">${list(it.name)}</div>`, { title: `Übung für „${it.name}“` });
    s.el.querySelector('#pi-q').addEventListener('input', e => { s.el.querySelector('#pi-res').innerHTML = list(e.target.value); });
    s.el.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; it.variant_id = b.dataset.v; it.skip = false; it.confirmed = true; s.close(); draw(); });
    setTimeout(() => s.el.querySelector('#pi-q')?.select(), 60);
  }
  async function save() {
    const P = st.parsed;
    const open = P.days.flatMap(d => d.items).filter(it => !it.skip && !it.variant_id);
    if (open.length) { toast(`${open.length} Zeile(n) ohne Übung – bitte wählen oder „Nicht übernehmen“.`, { type: 'err' }); el.querySelector('.pi-item.none')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    const used = P.days.filter(d => d.items.some(i => !i.skip)).map(d => d.weekday);
    if (new Set(used).size !== used.length) { toast('Zwei Tage liegen auf demselben Wochentag – bitte ändern.', { type: 'err' }); return; }
    const p = buildImportedPlan(P, app.byId, { method: st.method, profile: profile() || {}, weekdays: { weekdays: P.days.map(d => d.weekday), assumed: false } });
    if (!p.days.length) { toast('Keine Übung übrig – nichts zu speichern.', { type: 'err' }); return; }
    if (plan() && !(await confirmDialog('Dein aktueller Plan wird durch den importierten ersetzt. Die alte Version bleibt im Planverlauf, vergangene Trainings bleiben unverändert.', { ok: 'Ersetzen', title: 'Plan ersetzen?' }))) return;
    // Bestätigte Zuordnungen merken, damit derselbe Name nächstes Mal sicher erkannt wird
    const al = { ...aliases() };
    for (const it of P.days.flatMap(d => d.items)) if (!it.skip && it.variant_id && (it.confirmed || it.match.status !== 'sure')) al[norm(it.name)] = it.variant_id;
    store.setMeta('importAliases', al);
    savePlan(p, 'Importiert');
    store.setMeta(DRAFT, null);
    toast('Plan übernommen.', { type: 'ok' });
    location.hash = 'training';
  }

  draw();
  if (aiAvailable()) aiImages().then(ok => { st.imgs = ok; if (st.mode === 'photo' && !st.parsed) draw(); });
  const off = delegate(el, {
    mode: b => { if (isDictating()) stopDictation(); st.mode = b.dataset.m; saveDraft(); draw(); },
    example: () => { st.text = EXAMPLE; saveDraft(); draw(); },
    parse: () => parseText(),
    mic: () => toggleMic(),
    back: () => { st.parsed = null; draw(); },
    save: () => save(),
    codeholen: () => codeHolen(st, draw),
    codezurueck: () => { st.code = null; draw(); setTimeout(() => el.querySelector('#pi-code')?.focus(), 30); },
    codenehmen: () => codeNehmen(st)
  });
  const onInput = e => {
    if (e.target.id === 'pi-code') { st.codeText = e.target.value; const b = el.querySelector('[data-act="codeholen"]'); if (b) b.disabled = !/[A-Za-z0-9]{4}/.test(st.codeText.replace(/[^A-Za-z0-9]/g, '')); }
    if (e.target.id === 'pi-text') { st.text = e.target.value; const b = el.querySelector('[data-act="parse"]'); if (b) b.disabled = !st.text.trim(); }
    const t = e.target.dataset.title; if (t != null && st.parsed) st.parsed.days[t].title = e.target.value.trim() || `Tag ${Number(t) + 1}`;
  };
  const onChange = e => {
    const t = e.target;
    if (t.id === 'pi-text') saveDraft();
    if (t.id === 'pi-file') readPhoto(t.files?.[0]);
    if (t.dataset.wd != null) { st.parsed.days[t.dataset.wd].weekday = Number(t.value); }
    if ('pick' in t.dataset) {
      const box = t.closest('[data-d]'); const di = Number(box.dataset.d), ii = Number(box.dataset.i);
      const it = st.parsed.days[di].items[ii];
      if (t.value === '__search') { searchSheet(di, ii); t.value = it.skip ? '__skip' : (it.variant_id || ''); return; }
      if (t.value === '__skip') { it.skip = true; } else { it.skip = false; it.variant_id = t.value; it.confirmed = true; }
      draw();
    }
  };
  const onKey = e => { if (e.key === 'Enter' && e.target.id === 'pi-code') { e.preventDefault(); codeHolen(st, draw); } };
  el.addEventListener('input', onInput);
  el.addEventListener('change', onChange);
  el.addEventListener('keydown', onKey);
  if (st.mode === 'code' && st.codeText && /[A-Za-z0-9]{4}/.test(st.codeText.replace(/-/g, ''))) codeHolen(st, draw);
  return () => { off(); el.removeEventListener('input', onInput); el.removeEventListener('change', onChange); el.removeEventListener('keydown', onKey); if (isDictating()) stopDictation(); };
}
