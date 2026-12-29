/* Nachgestellte Umgebung für die Browserprüfung: Claude, Stimme, Gehör, Dienste. Alles erfunden. */
module.exports = opt => {
  const L = {}, H = {};
  const ruf = p => (H[p] || []).forEach(f => f({ docs: Object.entries(L[p] || {}).map(([id, d]) => ({ id, data: () => d })), metadata: { fromCache: false } }));
  const col = p => ({ doc: id => ({ set: async d => { (L[p] ??= {})[id] = d; ruf(p) }, delete: async () => { delete L[p]?.[id]; ruf(p) } }), onSnapshot(f) { (H[p] ??= []).push(f); setTimeout(() => ruf(p), 20) } });
  const z = n => String(n).padStart(2, '0'), tag = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}` };
  const P = 'data/users/u_test/lists/';
  if (opt.einst) L[P + 'einst'] = { haupt: opt.einst };
  self.kontostand = () => L[P + 'einst']?.haupt;
  if (!opt.leer) {
    L[P + 'kontakte'] = { k1: { name: 'Papa', spitz: 'Vater', nummer: '+491715550123', zeit: 1 }, k2: { name: 'Mama', spitz: 'Mutter', nummer: '+491715550124', zeit: 2 }, k3: { name: 'Lena Berger', spitz: '', nummer: '+491715550125', zeit: 3 } };
    L[P + 'aufgaben'] = { a1: { text: 'Hausarbeit abgeben', projekt: 'Schule', frist: tag(1), zeit: 1 }, a2: { text: 'Quellen prüfen', projekt: 'Schule', zeit: 2 }, a4: { text: 'Milch', projekt: 'Einkauf', zeit: 4 }, a5: { text: 'Batterien', projekt: 'Einkauf', zeit: 5 } };
    L[P + 'fristen'] = { f1: { art: 'Vertrag', name: 'Handyvertrag kündigen', datum: tag(5), betrag: 19.99, zeit: 1 }, f2: { art: 'Rechnung', name: 'Stromrechnung', datum: tag(0), zeit: 2 }, f3: { art: 'Geburtstag', name: 'Oma', datum: '1950-' + tag(6).slice(5), zeit: 3 }, f4: { art: 'Termin', name: 'Zahnarzt', datum: tag(1) + 'T09:30', zeit: 4 } };
    L[P + 'buchungen'] = { b1: { zweck: 'Lebensmittel', betrag: 62.4, kat: 'Essen', datum: tag(0), zeit: 1 }, b2: { zweck: 'Bahnticket', betrag: 29, kat: 'Mobilität', datum: tag(0), zeit: 2 } };
    L[P + 'verlauf'] = { g1: { titel: 'Reise nach Wien planen', zuege: [{ role: 'user', content: 'Reise nach Wien planen' }, { role: 'assistant', content: 'Drei Tage genügen.' }], zeit: Date.now() - 9e7 } };
  }
  self.anfragen = []; self.zeiten = []; self.sampleEnde = 0; self.mcpRufe = []; self.gesagt = []; self.speicher = L; self.fehler = {};
  const sample = async (i, o = {}) => {
    anfragen.push({ i, o: Object.keys(o), stufe: o.modelTier, werkzeuge: o.tools?.map(t => t.name), zeit: performance.now() });
    if (self.sampleFehler) throw self.sampleFehler;
    const f = typeof i === 'string' ? i : i.at(-1).content, w = n => o.tools?.find(t => t.name === n);
    let t = self.antwort || 'Davon rate ich ab, Sir. Falls Sie darauf bestehen: das schwierigste Thema zuerst, solange Sie noch ansprechbar sind.';
    if (o.webSearch) t = 'Heute 4 bis 7 Grad, ab dem Nachmittag Regen. Ein Schirm wäre kein Zeichen von Schwäche.';
    if (self.werkzeug && o.tools) { const [n, e] = self.werkzeug; self.werkzeug = null; self.werkErgebnis = await w(n).execute(e, { signal: o.signal }); if (typeof self.werkErgebnis === 'string' && self.antwort == null) t = self.werkErgebnis }
    if (/Übersetz|übersetz/.test(f) && self.uebersetzung) t = self.uebersetzung;
    if (o.webSearch && self.suchantwort) t = self.suchantwort; if (self.denkzeit) await new Promise(r => setTimeout(r, self.denkzeit)); let v = '';
    for (const s of self.inZeichen ? t.match(/[\s\S]{1,3}/g) : t.split(/(?<= )/)) { if (o.signal?.aborted) throw { code: 'cancelled' }; v += s; o.onText?.({ text: v, delta: s }); await new Promise(r => setTimeout(r, self.langsam ?? 6)) }
    self.sampleEnde = performance.now(); return { text: t, sources: o.webSearch ? [{ url: 'https://www.dwd.de/', title: 'DWD' }] : [] };
  };
  sample.json = async (i, o) => { const r = await sample(i, o); return JSON.parse(r.text) };
  sample.limits = async () => ({ maxPromptBytes: 2e5, tools: { maxCount: 32 }, webSearch: { maxSearches: 5 }, images: { maxCount: 4, mediaTypes: ['image/jpeg', 'image/png'] } });
  const daten = {
    vidiq_tiktok_my_post_analytics: { posts: [{ id: '1', title: 'Erster Beitrag', create_time: 2, view_count: 1840, like_count: 96, comment_count: 7 }, { id: '2', title: 'Zweiter Beitrag', create_time: 1, view_count: 920, like_count: 51, comment_count: 3 }], _credits: { used: 5 } },
    search: { entities: [{ name: 'Back In Black', uri: 'spotify:track:x', entity_type: 'MUSIC', creators: [{ name: 'AC/DC' }], url: 'https://open.spotify.com/track/x', playback: { status: 'PLAYABLE', play_uri: 'spotify:nl:x' } }] },
    get_devices: { devices: [{ id: 'd1', name: 'iPhone', type: 'SMARTPHONE', is_active: true }, { id: 'd2', name: 'Wohnzimmer', type: 'SPEAKER', is_active: false }] },
    get_currently_playing: { currently_playing_entity: { name: 'Back In Black', uri: 'spotify:track:x', creators: [{ name: 'AC/DC' }] } }, get_playback_state: { playback_status: 'PLAYING', progress_ms: 6e4, device: { volume_percent: 40 } }, get_queue: { upcoming: [{ entity: { name: 'Thunderstruck', creators: [{ name: 'AC/DC' }] } }] },
    list_services: { services: [{ id: 's1', name: 'Alpha', kind: 'gameserver', status: 'active' }, { id: 's2', name: 'Beta', kind: 'vps', status: 'active' }], domains: [{ id: 'd', name: 'beispiel.de', status: 'active', expires_at: '2027-05-01' }] },
    get_account_overview: { open_invoices: { count: 0 }, balance: { amount: 7, currency: 'EUR' } },
    get_gameserver_live_status: { state: 'running', memory: { percent: 41 }, cpu: { percent_of_limit: 12 }, uptime_seconds: 90000, game: { answers: true, players: 3, max_players: 20 }, warnings: [] },
    get_vps_metrics: { memory_total_bytes: 8e9, summary: { cpu_percent: { avg: 9, peak: 40, last: 7 }, memory_used_bytes: { avg: 3e9, peak: 4e9, last: 3e9 } } },
    list_incidents: { days: 30, incidents: [] }
  };
  const mcp = { callTool: async (s, w, e) => {
    mcpRufe.push([s, w, e]);
    if (fehler[w]) throw fehler[w];
    /* wie in echt: ein Künstlername liefert zuerst den Künstler, dann seine Titel */
    if (w === 'search' && /^nirvana$/i.test(e.prompt)) return { payload: { entities: [{ name: 'Nirvana', uri: 'spotify:artist:n', entity_type: 'PERSON', playback: { status: 'PLAYABLE', play_uri: 'spotify:nl:kuenstler' } }, { name: 'Lithium', uri: 'spotify:track:l', entity_type: 'MUSIC', creators: [{ name: 'Nirvana' }], playback: { status: 'PLAYABLE', play_uri: 'spotify:nl:titel' } }] } };
    if (w === 'vidiq_instagram_my_account_analytics') throw { code: 'tool_error', message: 'no account' };
    if (/^(?:start|stop|restart|create|shutdown)_/.test(w) && s.startsWith('Next')) return { payload: e.confirmation_id ? { status: 'ok' } : { status: 'needs_confirmation', confirmation_id: 'c1', description: 'Neustart des Servers Alpha' } };
    return { payload: daten[w] || { status: 'ACCEPTED' } } } };
  let ts = [], ton = [];
  /* Die Stimme spricht Zeile für Zeile, wie die echte */
  const tts = {
    reihe: [], add: async (l, o) => { if (self.ttsFehler) throw self.ttsFehler; for (const v of l) { gesagt.push(v.text); zeiten.push(performance.now()); tts.reihe.push(v) } tts.opt = o; tts.los() },
    los() { if (tts.uhr) return; const v = tts.reihe.shift(); if (!v) { if (tts.an) { tts.an = false; ts.forEach(f => f({ state: 'idle', reason: 'completed' })) } return } if (!tts.an) { tts.an = true; ts.forEach(f => f({ state: 'speaking' })) } tts.lf?.forEach(f => f({ line: 0, id: v.id })); const d = self.jeZeichen ? v.text.length * self.jeZeichen : self.redet ?? Math.min(400, v.text.length * 4); tts.hall?.(v.text, d); tts.uhr = setTimeout(() => { tts.uhr = 0; tts.los() }, d) },
    stop: async r => { if (tts.uhr) self.stoppZeit = performance.now(); clearTimeout(tts.uhr); tts.uhr = 0; tts.reihe = []; if (tts.an) { tts.an = false; ts.forEach(f => f({ state: 'idle', reason: r || 'stopped' })) } },
    onState: f => { ts.push(f) }, onLine: f => { (tts.lf ??= []).push(f) }, onPosition() { }, onSound: f => { ton.push(f) }, languages: () => ['de', 'en', 'es', 'fr', 'it'], voices: () => ['buttery', 'airy', 'glassy', 'rounded'],
    soundButton: async p => { if (!opt.tonknopf) return false; const b = document.createElement('button'); b.textContent = 'Ton'; b.id = 'claudeton'; b.style.cssText = 'width:44px;height:44px'; b.onclick = () => { tts.offen = !tts.offen; ton.forEach(f => f({ drawn: true, on: tts.offen })) }; p.append(b); ton.forEach(f => f({ drawn: true, on: false })); return true }
  };
  self.ttsAttrappe = tts;
  /* Bildschirm wach halten: im echten Betrachter verboten */
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { if (opt.schirm === false) throw new DOMException('Verboten', 'NotAllowedError'); return { addEventListener() { }, release: async () => { } } } } });
  /* Gehör: ein Lauf mit wachsender Ergebnisliste wie im Browser. Was ohne offenes Mikrofon gesagt wird, ist verloren.
     satz: ein höflicher Nutzer wartet, bis Ion zuhört; „!not-allowed“ löst einen Fehler aus. raum(text): jemand spricht einfach, auch dazwischen.
     echo(wort): so hört das Mikrofon Ions eigene Stimme. artig: 'safari' endet nach jeder Pause, 'android' liefert wachsende Mehrfachtexte. */
  self.satz = []; self.ohren = 0; self.doppel = 0; self.verloren = []; self.gehoertes = []; let ohr = null;
  self.raum = async (t, wort = 90) => { for (const w of t.split(' ')) { self.wortZuletzt = performance.now(); if (ohr?.offen) ohr.wort(w); else verloren.push(w); await new Promise(r => setTimeout(r, wort)) } };
  tts.hall = (text, d) => { if (!self.echo) return; const w = text.split(' '); w.forEach((x, i) => setTimeout(() => { if ((tts.an || performance.now() - self.stoppZeit < 60) && ohr?.offen) { const h = self.echo(x, i); if (h) ohr.wort(h) } }, d / w.length * i + 60)) };
  class Ohr {
    start(spur) { if (this.an) throw new DOMException('läuft schon', 'InvalidStateError'); if (ohr) doppel++; ohren++; self.ohrLang = this.lang; self.ohrSpur = spur || null; this.an = true; this.zu = true; this.l = []; ohr = this; setTimeout(() => { if (this.an) { this.offen = true; this.onstart?.() } }, 10); this.t = setTimeout(() => this.hoeflich(), self.pause ?? 200) }
    hoeflich() {
      const b = document.body.dataset, dran = b.z === 'hoert' || b.z === 'ruhe' && b.ohr === 'bereit', s = satz[0]?.[0] === '!' || satz.length && dran ? satz.shift() : null;
      if (!s) return void (this.t = setTimeout(() => this.hoeflich(), 60)); if (s[0] === '!') { this.onerror?.({ error: s.slice(1) }); return this.aus() }
      const w = s.split(' '); let i = 0; const teil = () => { const f = ++i >= w.length; if (f) self.ohrFertig = performance.now(); this.wort(w[i - 1], f); if (this.an) this.t = setTimeout(f ? () => this.hoeflich() : teil, f ? self.pause ?? 200 : self.wortpause ?? 40) }; teil()
    }
    wort(w, f) { clearTimeout(this.s); if (this.zu) { this.l.push([]); this.zu = false } this.l.at(-1).push(w); gehoertes.push(w); if (f) this.zu = true; else this.s = setTimeout(() => { this.zu = true; this.melde(); if (self.artig === 'safari') this.aus() }, self.nachklang ?? 350); this.melde() }
    melde() { const g = (t, f) => Object.assign([{ transcript: t }], { isFinal: f }), l = this.l; this.onresult?.({ results: self.artig === 'android' ? l.flatMap(w => w.map((_, i) => g(w.slice(0, i + 1).join(' '), true))) : l.map((w, i) => g(w.join(' '), i < l.length - 1 || this.zu)) }) }
    aus() { if (!this.an) return; this.an = this.offen = false; clearTimeout(this.t); clearTimeout(this.s); if (ohr === this) ohr = null; this.onend?.() }
    stop() { setTimeout(() => this.aus(), 20) } abort() { clearTimeout(this.t); this.offen = false; setTimeout(() => this.aus(), 8) }
  }
  /* ein Dienst, der sich Zeit lässt */
  const gleich = mcp.callTool; mcp.callTool = async (...a) => { const r = await gleich(...a); if (self.mcpLangsam) await new Promise(ja => setTimeout(ja, self.mcpLangsam)); return r };
  self.ohrJetzt = () => !!ohr?.offen; self.ohrKappen = f => { if (f) ohr?.onerror?.({ error: f }); ohr?.aus() };
  if (opt.sr !== false) self.SpeechRecognition = self.webkitSpeechRecognition = Ohr; else { delete self.SpeechRecognition; delete self.webkitSpeechRecognition; try { Object.defineProperty(self, 'webkitSpeechRecognition', { value: undefined, configurable: true }); Object.defineProperty(self, 'SpeechRecognition', { value: undefined, configurable: true }) } catch { } }
  navigator.getBattery = async () => ({ level: opt.akku ?? .64, charging: false, addEventListener() { } });
  const da = { sample, mcp, tts, downloads: { save: async x => { (self.gesichert ??= []).push(x.filename) } }, db: { collection: col }, user: { id: async () => 'u_test' }, permissions: { state: async () => opt.erlaubnis || 'prompt' } };
  for (const k of opt.ohne || []) delete da[k];
  self.claude = opt.ohneClaude ? undefined : { use: async n => { if (da[n]) return da[n]; return null } };
};
