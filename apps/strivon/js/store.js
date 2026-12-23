// Datenhaltung (Kap. 44, 46): Offline-first.
// Lokaler Cache + Outbox; Cloud = private Ablage des Artifact-Hosts unter data/users/<id>/lists/<coll>.
// Jede Mutation ist idempotent (Dokument-ID), wird lokal sofort gespeichert und später synchronisiert.
// Lösch-Tombstones verhindern Wiederauferstehung gelöschter Datensätze.

import { uid } from './core/util.js';

export const COLLS = ['meta', 'sessions', 'foodlog', 'foods', 'recipes', 'metrics', 'activities', 'xp', 'planversions', 'templates', 'consents', 'myexercises'];
const LS = 'athvx:v1';

function lsGet(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }
function lsDel(k) { try { localStorage.removeItem(k); } catch { /* egal */ } }

class Store {
  constructor() {
    this.data = Object.fromEntries(COLLS.map(c => [c, {}]));
    this.outbox = []; this.tomb = {}; this.synced = {};
    this.listeners = new Set();
    this.status = { mode: 'local', online: navigator.onLine, pending: 0, failed: 0, lastSync: null, error: null, loading: false };
    this.db = null; this.uid = null; this.scope = null; this.unsubs = [];
    this.saveTimers = {};
    this.revs = {}; this.allCache = {}; // Änderungszähler je Sammlung (für zwischengespeicherte Listen)
    addEventListener('online', () => this.wiederOnline());
    // App wieder im Vordergrund: wartende Uploads nicht erst nach dem Backoff schicken
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && this.outbox.some(o => o.retryAt)) { for (const o of this.outbox) delete o.retryAt; this.flush(); } });
    addEventListener('offline', () => { this.status.online = false; this.emit('status'); });
  }

  key(k) { return `${LS}:${this.scope}:${k}`; }

  /** Cache für einen Scope laden (lokal sofort, ohne Netz). */
  loadScope(scope) {
    this.scope = scope;
    for (const c of COLLS) { this.data[c] = lsGet(this.key(c), {}); this.bump(c); }
    this.outbox = lsGet(this.key('_outbox'), []);
    for (const o of this.outbox) delete o.hold; // ältere Versionen hielten Ernährungs-Uploads zurück – jetzt alles frei
    this.tomb = lsGet(this.key('_tomb'), {});
    this.synced = lsGet(this.key('_synced'), {});
    this.status.pending = this.outbox.length;
    lsSet(`${LS}:lastScope`, scope);
    this.emit('*');
  }

  static lastScope() { return lsGet(`${LS}:lastScope`, 'local'); }

  /** Cloud anbinden (private Daten nur für diese Person). */
  async connect(db, userId) {
    if (!db || !userId) { this.status.mode = 'local'; this.emit('status'); return; }
    if (this.scope !== userId) {
      const prevScope = this.scope;
      this.loadScope(userId);
      // Lokale Daten aus "local" nur nach Bestätigung übernehmen (Kontozusammenführung, Kap. 7)
      if (prevScope === 'local' && this.hasLocalData('local')) this.pendingMerge = true;
    }
    this.db = db; this.uid = userId; this.status.mode = 'cloud';
    this.emit('status');
    await this.pull();
    this.subscribe();
    this.flush();
  }

  hasLocalData(scope) {
    return COLLS.some(c => { const v = lsGet(`${LS}:${scope}:${c}`, {}); return v && Object.keys(v).length > 0; });
  }

  /** Lokale (anonyme) Daten in das Konto übernehmen. */
  mergeLocal() {
    for (const c of COLLS) {
      const local = lsGet(`${LS}:local:${c}`, {});
      for (const [id, doc] of Object.entries(local)) {
        const cur = this.data[c][id];
        if (!cur || (doc.updated_at || '') > (cur.updated_at || '')) this.put(c, doc, { keepTime: true });
      }
    }
    this.pendingMerge = false;
  }
  discardLocal() { for (const c of [...COLLS, '_outbox', '_tomb', '_synced']) lsDel(`${LS}:local:${c}`); this.pendingMerge = false; }

  /** Abmelden: Cloud trennen, zum lokalen Modus zurück; forget löscht die Konto-Kopie in diesem Browser. */
  disconnect({ forget = true } = {}) {
    this.unsubs.forEach(u => { try { u(); } catch { /* */ } }); this.unsubs = [];
    const old = this.scope;
    this.db = null; this.uid = null; this.pendingMerge = false;
    if (forget && old && old !== 'local') for (const c of [...COLLS, '_outbox', '_tomb', '_synced']) lsDel(`${LS}:${old}:${c}`);
    Object.assign(this.status, { mode: 'local', error: null, lastSync: null, loading: false });
    this.loadScope('local');
    this.emit('status');
  }

  path(c) { return `data/users/${this.uid}/lists/${c}`; }

  async pull() {
    if (!this.db) return;
    this.status.loading = true; this.emit('status');
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('Zeitüberschreitung')), 10000));
    try {
      for (const c of COLLS) {
        const snap = await Promise.race([this.db.collection(this.path(c)).get(), timeout]);
        this.merge(c, snap, true);
      }
      this.status.lastSync = new Date().toISOString(); this.status.error = null;
    } catch (e) {
      this.status.error = `Synchronisation nicht möglich (${e?.message || e?.code || 'Fehler'}) – zeige gespeicherten Stand.`;
    } finally { this.status.loading = false; this.emit('status'); }
  }

  merge(c, snap, authoritative) {
    const pendingKeys = new Set(this.outbox.filter(o => o.c === c).map(o => o.id));
    const seen = new Set();
    let changed = false;
    for (const d of snap.docs || []) {
      const data = typeof d.data === 'function' ? d.data() : d.data;
      if (!data) continue;
      const id = data.id || d.id;
      seen.add(id);
      if (this.tomb[`${c}/${id}`]) continue;
      if (pendingKeys.has(id)) continue;
      const cur = this.data[c][id];
      if (!cur || (data.updated_at || '') >= (cur.updated_at || '')) {
        if (!cur || JSON.stringify(cur) !== JSON.stringify(data)) { this.data[c][id] = JSON.parse(JSON.stringify(data)); changed = true; }
      }
      this.synced[`${c}/${id}`] = 1;
    }
    for (const id of snap.removed || []) { // Änderungs-Feed des Servers: anderswo gelöscht
      if (pendingKeys.has(id) || !this.data[c][id]) continue;
      delete this.data[c][id]; delete this.synced[`${c}/${id}`]; changed = true;
    }
    if (authoritative && !snap.metadata?.fromCache) {
      for (const id of Object.keys(this.data[c])) {
        if (seen.has(id) || pendingKeys.has(id)) continue;
        if (this.synced[`${c}/${id}`]) { delete this.data[c][id]; delete this.synced[`${c}/${id}`]; changed = true; } // anderswo gelöscht
        else this.queue(c, id, 'set'); // nie hochgeladen → nachholen
      }
    }
    if (changed) { this.bump(c); this.persist(c); lsSet(this.key('_synced'), this.synced); this.emit(c); }
  }

  subscribe() {
    this.unsubs.forEach(u => { try { u(); } catch { /* */ } });
    this.unsubs = [];
    if (!this.db) return;
    for (const c of COLLS) {
      try {
        const u = this.db.collection(this.path(c)).onSnapshot(snap => this.merge(c, snap, false), () => { /* Fehler zeigt pull/flush */ });
        if (typeof u === 'function') this.unsubs.push(u);
      } catch { /* onSnapshot nicht verfügbar */ }
    }
  }

  persist(c) {
    clearTimeout(this.saveTimers[c]);
    this.saveTimers[c] = setTimeout(() => {
      this.saveTimers[c] = null;
      if (!lsSet(this.key(c), this.data[c])) { this.status.error = 'Lokaler Speicher voll – bitte exportieren oder alte Daten löschen.'; this.emit('status'); }
    }, 60);
  }
  /** Ausstehende Speicherungen sofort schreiben (beim Verlassen der Seite) – nur Sammlungen mit offener Änderung. */
  persistNow() { for (const c of COLLS) { if (!this.saveTimers[c]) continue; clearTimeout(this.saveTimers[c]); this.saveTimers[c] = null; lsSet(this.key(c), this.data[c]); } }

  // ---------- Lesen ----------
  /** Alle Dokumente einer Sammlung (neues Array; intern bis zur nächsten Änderung zwischengespeichert). */
  all(c) {
    let a = this.allCache[c];
    if (!a) { a = Object.values(this.data[c] || {}); this.allCache[c] = a; }
    return a.slice();
  }
  /** Änderungszähler: ändert sich bei jeder Änderung der Sammlung (für eigene Zwischenspeicher). */
  rev(c) { return this.revs[c] || 0; }
  bump(c) { this.revs[c] = (this.revs[c] || 0) + 1; this.allCache[c] = null; }
  get(c, id) { return this.data[c]?.[id] || null; }
  meta(k, d = null) { return this.data.meta[k]?.value ?? d; }

  // ---------- Schreiben ----------
  put(c, doc, { keepTime = false, silent = false } = {}) {
    if (!doc.id) doc.id = uid();
    const prev = this.data[c][doc.id];
    const next = { ...doc, updated_at: keepTime && doc.updated_at ? doc.updated_at : new Date().toISOString(), rev: (prev?.rev || 0) + 1 };
    if (!next.created_at) next.created_at = prev?.created_at || next.updated_at;
    this.data[c][doc.id] = next; this.bump(c);
    delete this.tomb[`${c}/${doc.id}`];
    this.persist(c);
    this.queue(c, doc.id, 'set');
    if (!silent) this.emit(c, doc.id);
    return next;
  }
  setMeta(k, value) { return this.put('meta', { id: k, value }); }

  del(c, id) {
    const prev = this.data[c][id];
    if (!prev) return null;
    delete this.data[c][id]; this.bump(c);
    this.tomb[`${c}/${id}`] = new Date().toISOString();
    lsSet(this.key('_tomb'), this.tomb);
    this.persist(c);
    this.queue(c, id, 'delete');
    this.emit(c, id);
    return prev;
  }

  queue(c, id, op) {
    this.outbox = this.outbox.filter(o => !(o.c === c && o.id === id));
    this.outbox.push({ c, id, op, at: Date.now(), tries: 0 });
    lsSet(this.key('_outbox'), this.outbox);
    this.status.pending = this.outbox.length;
    this.emit('status');
    clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => this.flush(), 400);
  }

  /** Wieder verbunden: Wartezeiten (Backoff) der Warteschlange aufheben, sofort hochladen, dann Server-Stand holen.
   *  Konflikte löst der Server je Eintrag: die neuere Änderung (updated_at) gewinnt; ältere kommen als Server-Stand zurück. */
  async wiederOnline() {
    this.status.online = true; this.status.error = null; this.emit('status');
    for (const o of this.outbox) { delete o.retryAt; o.tries = 0; }
    lsSet(this.key('_outbox'), this.outbox);
    await this.flush();
    if (this.db && !this.outbox.length) await this.pull();
  }

  async flush() {
    if (!this.db || this.flushing || !this.outbox.length) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { this.status.online = false; return; } // offline: nichts verbrauchen, „online“ holt es nach
    this.flushing = true;
    try {
      let i = 0;
      while (i < this.outbox.length) {
        const o = this.outbox[i];
        if (o.retryAt && o.retryAt > Date.now()) break;
        try {
          const ref = this.db.doc(`${this.path(o.c)}/${o.id}`);
          if (o.op === 'delete') await ref.delete();
          else {
            const doc = this.data[o.c][o.id];
            if (doc) await ref.set(JSON.parse(JSON.stringify(doc)));
          }
          this.outbox.splice(i, 1);
          if (o.op === 'delete') delete this.synced[`${o.c}/${o.id}`]; else this.synced[`${o.c}/${o.id}`] = 1;
          this.status.lastSync = new Date().toISOString(); this.status.error = null; this.status.failed = 0;
        } catch (e) {
          o.tries++; o.retryAt = Date.now() + Math.min(60000, 1000 * 2 ** o.tries);
          this.status.failed = this.outbox.filter(x => x.tries).length;
          this.status.error = `Upload ausstehend (${e?.code || e?.message || 'Netz'}) – Daten bleiben lokal gesichert.`;
          if (o.tries === 1 && /not_granted|permission|denied/i.test(String(e?.code || e?.message))) this.status.error = 'Keine Schreibrechte in der Cloud – Daten werden lokal gespeichert.';
          setTimeout(() => this.flush(), Math.min(60000, 1000 * 2 ** o.tries));
          break;
        } finally {
          lsSet(this.key('_outbox'), this.outbox); lsSet(this.key('_synced'), this.synced);
          this.status.pending = this.outbox.length; this.emit('status');
        }
      }
    } finally { this.flushing = false; }
  }

  // ---------- Ereignisse ----------
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(c, id) { if (c === '*') COLLS.forEach(k => this.bump(k)); for (const f of this.listeners) { try { f(c, id); } catch (e) { console.error(e); } } }

  // ---------- Export & Löschung (Kap. 45) ----------
  exportAll() {
    const out = { format: 'strivon-export', version: 1, exported_at: new Date().toISOString(), scope: this.status.mode, collections: {} };
    for (const c of COLLS) out.collections[c] = this.all(c);
    return out;
  }

  async wipeAll() {
    const errors = [];
    for (const c of COLLS) {
      for (const id of Object.keys(this.data[c])) {
        if (this.db) { try { await this.db.doc(`${this.path(c)}/${id}`).delete(); } catch (e) { errors.push(`${c}/${id}`); } }
        delete this.data[c][id]; this.bump(c);
      }
    }
    this.outbox = []; this.tomb = {}; this.synced = {};
    for (const c of [...COLLS, '_outbox', '_tomb', '_synced']) lsDel(this.key(c));
    this.status.pending = 0;
    this.emit('*');
    return errors;
  }
}

export const store = new Store();
