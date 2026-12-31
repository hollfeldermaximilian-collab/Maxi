/* Systemeinstellungen öffnen und „Hörst du mich?“.   node system.js <mac|windows|seite|hoeren> [-v] */
/* Teile: mac windows seite hoeren */
process.env.TZ = 'Europe/Berlin';
const { chromium } = require('playwright'), attrappe = require('./attrappe.js'), teil = process.argv[2] || 'mac', viel = process.argv.includes('-v'), seite = 'https://leo.pruef.example/';
let gut = 0, schlecht = 0, b, p; const ok = (n, w, info = '') => { w ? gut++ : schlecht++; if (!w || viel) console.log(`${w ? 'ok' : 'XX'} ${n}${info === '' ? '' : '\n      ' + (typeof info === 'string' ? info : JSON.stringify(info))}`) };
const pause = ms => new Promise(r => setTimeout(r, ms)), an = (f, a) => p.evaluate(f, a), warte = (f, a, ms = 9e3) => p.waitForFunction(f, a, { timeout: ms, polling: 40 }).then(() => true, () => false);
async function neu(huelle) {
  await p?.context().close(); const c = await b.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' }); p = await c.newPage(); p.fehler = []; p.on('pageerror', e => p.fehler.push(e.message));
  await c.route(/^https?:/, x => x.request().url() === seite ? x.fulfill({ path: __dirname + '/seite.html', contentType: 'text/html; charset=utf-8' }) : x.abort());
  await p.addInitScript(() => { localStorage.setItem('ion.eingerichtet', '1'); localStorage.setItem('ion.einst', JSON.stringify({ name: 'Alex Muster', tagesbericht: 'aus', m: { begruesst: 1 } })) });
  await p.addInitScript(attrappe, { ...(huelle ? { huelle } : {}) }); await p.goto(seite); await p.waitForFunction(() => self.__ion && document.body.dataset.z, null, { timeout: 15e3 }); await pause(700)
}
const sag = async (s, ms = 9e3) => { const n = await an(s => { const n = gesagt.length; __ion.frage(s); return n }, s); await warte(n => gesagt.length > n && document.body.dataset.z !== 'denkt', n, ms); await pause(150); return an(n => gesagt.slice(n).join(' '), n) };
const offen = () => an(() => { const L = huelleRufe.filter(r => r[0] === 'adresse.oeffnen').map(r => r[1].url); huelleRufe.length = 0; return L });
async function app(h, W) {
  await neu(h); await offen(); for (const [s, u, t] of W) { const a = await sag(s), L = await offen(); ok(`${h}: ${s}`, L.length === (u ? 1 : 0) && (!u || L[0] === u) && (!t || t.test(a)), [a, L]) }
  for (const s of ['Öffne die Einstellungen', 'Gibt es ein Update?', 'Schalte die Musik aus', 'Verbinde Spotify', 'Verbinde mein Handy', 'Kopple mein Handy', 'Verbinde meinen Mac', 'Was ist Bluetooth?', 'Trenn die Ausgaben nach Monaten', 'Öffne Spotify']) { await sag(s); const L = await offen(); ok(`${h}: nicht gemeint: ${s}`, !L.some(u => /^ms-settings|^x-apple/.test(u)), L); await sag('Abbrechen') } ok(`${h}: keine Fehler`, !p.fehler.length, p.fehler)
}
const M = 'x-apple.systempreferences:com.apple.', W = 'ms-settings:';
const T = {
  mac: () => app('mac', [['Öffne die Bluetooth-Einstellungen', M + 'BluetoothSettings', /Bluetooth sind offen/], ['Zeig mir die WLAN-Einstellungen', M + 'wifi-settings-extension'], ['Öffne die Einstellungen für den Ton', M + 'Sound-Settings.extension'], ['Öffne die Systemeinstellungen', M + 'systempreferences.GeneralSettings'], ['Gibt es macOS-Updates?', M + 'Software-Update-Settings.extension', /sagt mir das nicht/], ['Schalte Bluetooth aus', M + 'BluetoothSettings', /darf ich nicht selbst/], ['Verbinde meine Kopfhörer', M + 'BluetoothSettings', /Koppeln/], ['Ändere den Standardbrowser', M + 'Desktop-Settings.extension', /Standardbrowser/], ['Öffne die Dock-Einstellungen', M + 'Desktop-Settings.extension', /Dock sind/], ['Öffne die Flugmodus-Einstellungen', '', /am Mac keine eigene Seite/], ['Kannst du die Drucker-Einstellungen öffnen?', M + 'Print-Scan-Settings.extension'], ['Wo finde ich die Tastatur-Einstellungen?', M + 'Keyboard-Settings.extension']]),
  windows: () => app('windows', [['Öffne die Bluetooth-Einstellungen', W + 'bluetooth', /Bluetooth sind offen/], ['Zeig mir die WLAN-Einstellungen', W + 'network-wifi'], ['Öffne die Soundeinstellungen', W + 'sound'], ['Öffne die Windows-Einstellungen', W], ['Gibt es Windows-Updates?', W + 'windowsupdate', /sagt mir das nicht/], ['Mach Bluetooth an', W + 'bluetooth', /einschalten darf ich nicht/], ['Kopple mein neues Headset', W + 'bluetooth', /Koppeln/], ['Zeig die Standardprogramme', W + 'defaultapps'], ['Öffne die Autostart-Einstellungen', W + 'startupapps'], ['Öffne die Bildschirmeinstellungen', W + 'display'], ['Öffne die Spielmodus-Einstellungen', W + 'gaming-gamemode'], ['Öffne die AirDrop-Einstellungen', '', /unter Windows keine/]]),
  async seite() { await neu(''); const a = await sag('Öffne die Bluetooth-Einstellungen'); ok('im Browser ehrlich', /nur in der eigenen App/.test(a), a); ok('keine Fehler', !p.fehler.length, p.fehler) },
  async hoeren() {
    await neu('windows'); let a = await sag('Hörst du mich gut?'); ok('getippt oder still', /lese ich dich nur|kein Mikrofon|stumm/.test(a), a);
    const mit = async v => { await an(v => { const L = __ion.sieh('LAUT'); L.ich = () => v; __ion.sieh('stummSchalten')(false, 1); document.body.dataset.z = 'hoert' }, v); await an(() => new Promise(r => { const t = setInterval(() => { document.body.dataset.z = 'hoert' }, 20); setTimeout(() => { clearInterval(t); r() }, 1500) })); return an(() => __ion.sieh('SYSTEMSEITE').hoer()) };
    a = await mit(.6); ok('normal', /klar und deutlich|lese ich dich nur/.test(a), a); await pause(100); await an(() => { __ion.sieh('stummSchalten')(true, 1) }); a = await an(() => __ion.sieh('SYSTEMSEITE').hoer()); ok('stumm', /gerade stumm/.test(a), a); ok('keine Fehler', !p.fehler.length, p.fehler)
  }
};
(async () => { b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); try { await T[teil]() } catch (e) { ok('Ablauf', false, e.stack) } await b.close(); console.log(`${gut} gut, ${schlecht} schlecht`); process.exit(schlecht ? 1 : 0) })();
