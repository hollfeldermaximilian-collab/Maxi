// Startkarte „Bestes Wetter heute zum Draußen-Training“ (Zeitfenster mit Temperatur, Regen, Wind).
// Ort nur nach ausdrücklicher Wahl: eigener Standort (Erlaubnis des Geräts, auf ~1 km gerundet) oder eine Stadt.
// Ort und letzte Vorhersage bleiben nur auf diesem Gerät (localStorage), nicht im Konto. Daten: Open-Meteo.com (CC BY 4.0)
// über den STRIVON-Server (strivon_api/wetter.py), damit die Position nicht direkt beim Anbieter landet.
import { icon, esc, openSheet, toast } from '../ui.js';
import { store } from '../store.js';
import { wetterTipp, wetterArt, EMOJI, QUELLE, QUELLE_URL, fensterText, gradText, isoTag, uhr } from '../core/wetter.js';

const ALT_MS = 30 * 60 * 1000;
const k = n => `strivon:wetter:${n}:${store.scope || 'local'}`;
const lesen = n => { try { return JSON.parse(localStorage.getItem(k(n)) || 'null'); } catch { return null; } };
const schreiben = (n, v) => { try { if (v == null) localStorage.removeItem(k(n)); else localStorage.setItem(k(n), JSON.stringify(v)); } catch { /* voll */ } };
const r2 = v => Math.round(Number(v) * 100) / 100;

export const wetterOrt = () => lesen('ort');
const zustand = { laeuft: null, fehler: null };

/** Vorhersage holen (höchstens alle 30 min); gibt true zurück, wenn sich etwas geändert hat. */
async function aktualisieren(force = false) {
  const ort = wetterOrt(); if (!ort) return false;
  const c = lesen('daten');
  if (!force && c && c.lat === ort.lat && c.lon === ort.lon && Date.now() - c.at < ALT_MS) return false;
  if (zustand.laeuft) return zustand.laeuft;
  zustand.laeuft = (async () => {
    try {
      const S = await import('../server.js');
      const d = await S.wetter(ort.lat, ort.lon);
      schreiben('daten', { lat: ort.lat, lon: ort.lon, at: Date.now(), stunden: d.stunden, zeitzone: d.zeitzone });
      zustand.fehler = null;
      return true;
    } catch (e) {
      zustand.fehler = e?.code === 'offline' ? 'Offline – das Wetter braucht Internet.' : (e?.message || 'Wetter gerade nicht verfügbar.');
      return true;
    } finally { zustand.laeuft = null; }
  })();
  return zustand.laeuft;
}

function quelle(c, kurz = false) {
  const stand = c?.at ? ` · Stand ${new Date(c.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : '';
  return `<p class="tiny wt-src">${kurz ? 'Open-Meteo.com' : `<a href="${QUELLE_URL}" target="_blank" rel="noopener" data-wt-src>${QUELLE}</a>`}${kurz ? '' : stand}</p>`;
}

/** render(size) für die Startseite. */
export function wetterKarte(size = 'm') {
  const ort = wetterOrt();
  if (!ort) {
    if (size === 's') return `<section class="card wt-card wt-leer"><p class="kicker">WETTER-TIPP</p><b>Bestes Wetter zum Draußen-Training</b><button class="btn small" data-wt-ort>Ort wählen</button></section>`;
    return `<section class="card wt-card wt-leer"><p class="kicker">WETTER-TIPP</p><h3 style="margin-top:4px">Bestes Wetter heute zum Draußen-Training</h3>
      <p class="small muted" style="margin-top:6px">Zeigt das Zeitfenster mit dem wenigsten Regen und Wind und angenehmer Temperatur. Dafür braucht STRIVON einen ungefähren Ort.</p>
      <div class="row" style="margin-top:10px"><button class="btn small" data-wt-ort>${icon('pin')}Ort wählen</button></div>${quelle(null)}</section>`;
  }
  const c = lesen('daten');
  const fresh = c && c.lat === ort.lat && c.lon === ort.lon;
  const tipp = fresh ? wetterTipp(c.stunden, new Date()) : null;
  const kopf = `<div class="row between nowrap"><p class="kicker">DRAUSSEN-TRAINING</p><button class="linkbtn tiny wt-ortbtn" data-wt-ort aria-label="Ort für den Wetter-Tipp ändern">${icon('pin', 'width="12" height="12"')}${esc(ort.name || 'Standort')}</button></div>`;
  if (!tipp) {
    const msg = zustand.fehler || (fresh ? 'Für heute liegen keine Stunden vor.' : 'Wetter wird geladen …');
    return `<section class="card wt-card">${kopf}<p class="small muted" style="margin-top:8px" aria-live="polite">${esc(msg)}</p>${quelle(fresh ? c : null, size === 's')}</section>`;
  }
  const wann = tipp.wann === 'morgen' ? 'Morgen am besten' : 'Bestes Wetter heute';
  if (!tipp.von) return `<section class="card wt-card wt-mies">${kopf}<b class="wt-time">Heute lieber drinnen</b><p class="small muted">${esc(tipp.gruende.join(', '))} – kein gutes Fenster mehr.</p>${quelle(c, size === 's')}</section>`;
  const temp = tipp.temp ? (Math.round(tipp.temp.min) === Math.round(tipp.temp.max) ? gradText(tipp.temp.min) : `${gradText(tipp.temp.min)}–${gradText(tipp.temp.max)}`) : '–';
  const facts = `<div class="wt-facts"><span><b>${temp}</b>C</span><span><b>${Math.round(tipp.regen_prob)} %</b>Regen</span><span><b>${Math.round(tipp.wind)}</b>km/h Wind</span></div>`;
  const hinweis = tipp.guete === 'mies' ? `<p class="tiny wt-warn">Auch das beste Fenster ist ${esc(tipp.gruende.join(', ') || 'ungemütlich')}.</p>` : tipp.gruende.length ? `<p class="tiny">${esc(tipp.gruende.join(' · '))}</p>` : '';
  const haupt = `<div class="wt-main"><span class="wt-ic" aria-hidden="true">${EMOJI[tipp.art] || '⛅'}</span><div><b class="wt-time">${fensterText(tipp)}</b><span class="small muted">${wann} · ${esc(tipp.text)}</span></div></div>`;
  if (size === 's') return `<section class="card wt-card wt-s" aria-label="${wann}: ${fensterText(tipp)}, ${temp}C, Regen ${Math.round(tipp.regen_prob)} %, Wind ${Math.round(tipp.wind)} km/h"><p class="kicker">${tipp.wann === 'morgen' ? 'MORGEN' : 'DRAUSSEN'}</p><span class="wt-ic" aria-hidden="true">${EMOJI[tipp.art] || '⛅'}</span><b class="wt-time">${fensterText(tipp)}</b><span class="tiny">${temp} · ${Math.round(tipp.regen_prob)} % Regen</span>${quelle(c, true)}</section>`;
  let leiste = '';
  if (size === 'l' || size === 't') {
    const ab = tipp.wann === 'morgen' ? `${tipp.von.slice(0, 10)}T06:00` : `${isoTag(new Date())}T${String(new Date().getHours()).padStart(2, '0')}:00`;
    const st = c.stunden.filter(h => h.zeit >= ab).slice(0, size === 't' ? 8 : 12);
    const inF = h => h.zeit >= tipp.von && h.zeit < tipp.bis;
    leiste = `<div class="wt-hours${size === 't' ? ' wt-vert' : ''}" role="list" aria-label="Stündliche Vorhersage">${st.map(h => `<span role="listitem" class="${inF(h) ? 'best' : ''}" aria-label="${uhr(h.zeit)} Uhr: ${gradText(h.temp)}C, ${wetterArt(h.code).text}, Regen ${Math.round(h.regen_prob ?? 0)} %"><i>${uhr(h.zeit)}</i><span aria-hidden="true">${EMOJI[wetterArt(h.code).art]}</span><b>${gradText(h.temp)}</b><em style="--p:${Math.round(h.regen_prob ?? 0)}%"></em></span>`).join('')}</div>`;
  }
  return `<section class="card wt-card wt-${size}">${kopf}${haupt}${facts}${hinweis}${leiste}${quelle(c, size === 't')}</section>`;
}

/** Nach dem Zeichnen: Knöpfe verbinden, ggf. Vorhersage holen. */
export function wetterMount(body, size) {
  const onClick = e => {
    if (e.target.closest('[data-wt-ort]')) { e.preventDefault(); ortSheet(() => { neu(); aktualisieren(true).then(g => { if (g && !aus) neu(); }); }); }
    const a = e.target.closest('[data-wt-src]');
    if (a) { e.preventDefault(); import('../native.js').then(N => N.openExternal(QUELLE_URL)).catch(() => window.open(QUELLE_URL, '_blank', 'noopener')); }
  };
  const neu = () => { if (body.isConnected) body.innerHTML = wetterKarte(body.closest('.sl-cell')?.dataset.s || size); };
  body.addEventListener('click', onClick);
  let aus = false;
  aktualisieren().then(geaendert => { if (geaendert && !aus) neu(); }).catch(() => {});
  const onOnline = () => aktualisieren(true).then(g => { if (g && !aus) neu(); });
  addEventListener('online', onOnline);
  return () => { aus = true; body.removeEventListener('click', onClick); removeEventListener('online', onOnline); };
}

function ortSetzen(ort) {
  schreiben('ort', ort); schreiben('daten', null); zustand.fehler = null;
}

export function ortSheet(fertig) {
  const ort = wetterOrt();
  const s = openSheet(`<p class="small muted">Für den Wetter-Tipp braucht STRIVON einen ungefähren Ort.</p>
    <button class="btn" data-gps style="margin-top:12px;width:100%">${icon('pin')}Meinen Standort verwenden</button>
    <p class="tiny" style="margin-top:6px">Nur nach deiner Erlaubnis. Die Position wird schon auf dem Gerät auf etwa 1 km gerundet und nur dafür an den STRIVON-Server geschickt, der das Wetter bei Open-Meteo abfragt. Gespeichert wird sie nur auf diesem Gerät – nicht im Konto, nicht auf dem Server.</p>
    <form class="row nowrap" style="margin-top:16px" data-suche><input class="input" name="q" placeholder="Oder Stadt eingeben, z. B. München" autocomplete="address-level2" maxlength="80" aria-label="Stadt"><button class="btn">Suchen</button></form>
    <div class="list" data-treffer style="margin-top:8px"></div>
    ${ort ? `<button class="btn small ghost" data-aus style="margin-top:14px">${icon('x')}Ort vergessen</button>` : ''}`, { title: 'Ort für den Wetter-Tipp' });
  const fertigMit = o => { ortSetzen(o); s.close(); fertig?.(); };
  s.el.querySelector('[data-gps]').onclick = async ev => {
    const b = ev.currentTarget;
    if (!navigator.geolocation) { toast('Standort ist hier nicht verfügbar – bitte eine Stadt eingeben.', { type: 'err' }); return; }
    b.disabled = true; b.textContent = 'Standort wird bestimmt …';
    navigator.geolocation.getCurrentPosition(p => {
      fertigMit({ art: 'gps', lat: r2(p.coords.latitude), lon: r2(p.coords.longitude), name: 'Mein Standort' });
    }, e => {
      b.disabled = false; b.textContent = 'Meinen Standort verwenden';
      toast(e?.code === 1 ? 'Standort nicht erlaubt – du kannst stattdessen eine Stadt eingeben (oder es in den Einstellungen erlauben).' : 'Standort gerade nicht verfügbar – bitte eine Stadt eingeben.', { type: 'err', ms: 6000 });
    }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 30 * 60 * 1000 });
  };
  s.el.querySelector('[data-suche]').onsubmit = async ev => {
    ev.preventDefault();
    const q = ev.currentTarget.q.value.trim(), box = s.el.querySelector('[data-treffer]');
    if (q.length < 2) return;
    box.innerHTML = '<p class="small muted">Suche …</p>';
    try {
      const r = await (await import('../server.js')).wetterOrte(q);
      box.innerHTML = r.orte?.length ? r.orte.map((o, i) => `<button class="li" data-i="${i}"><span class="thumb">${icon('pin')}</span><span class="grow"><span class="ttl">${esc(o.name)}</span>${o.zusatz ? `<br><span class="sub">${esc(o.zusatz)}</span>` : ''}</span>${icon('right')}</button>`).join('') : '<p class="small muted">Nichts gefunden.</p>';
      box.onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; const o = r.orte[Number(b.dataset.i)]; fertigMit({ art: 'stadt', lat: r2(o.lat), lon: r2(o.lon), name: o.name }); };
    } catch (e) { box.innerHTML = `<p class="small muted">${esc(e?.message || 'Suche gerade nicht möglich.')}</p>`; }
  };
  s.el.querySelector('[data-aus]')?.addEventListener('click', () => { ortSetzen(null); s.close(); fertig?.(); toast('Ort vergessen.'); });
}
