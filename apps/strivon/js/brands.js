// Marken für „Verbundene Apps“: Logo, Name und wie die Daten zu STRIVON kommen.
//
// Logos: Strava, Garmin und Fitbit sind die Zeichen aus Simple Icons (https://simpleicons.org, Lizenz CC0 1.0,
// Version 16.41.0) in den Markenfarben von dort. Die Marken selbst gehören ihren Inhabern; STRIVON zeigt sie nur, um
// die jeweilige Verbindung zu kennzeichnen. Für Polar, WHOOP, Oura, Withings, Suunto und COROS gibt es keine frei
// nutzbare Logodatei – dort steht der Name als schlichter Schriftzug (kein nachgezeichnetes Logo).
// Offizielle Logodateien (aus den Presse-/Partnerbereichen der Anbieter, mit deren Erlaubnis) setzt man hier ein:
// in BRANDS beim jeweiligen Eintrag `svg: '<path …/>'` und `box` (viewBox) ergänzen – logo() nimmt dann die Datei.
import { esc } from './ui.js';

const SI = {
  strava: 'M15.387 17.944l-2.089-4.116h-3.065L15.387 24l5.15-10.172h-3.066m-7.008-5.599l2.836 5.598h4.172L10.463 0l-7 13.828h4.169',
  garmin: 'M6.265 12.024a.289.289 0 0 0-.236-.146h-.182a.289.289 0 0 0-.234.146l-1.449 3.025c-.041.079.004.138.094.138h.335c.132 0 .193-.061.228-.134.037-.073.116-.234.13-.266.02-.045.083-.071.175-.071h1.559c.089 0 .148.016.175.071.018.035.098.179.136.256a.24.24 0 0 0 .234.142h.486c.089 0 .13-.069.098-.132-.034-.061-1.549-3.029-1.549-3.029zm-.914 2.224c-.089 0-.132-.067-.094-.148l.571-1.222c.039-.081.1-.081.136 0l.555 1.222c.037.081-.006.148-.096.148H5.351zm12.105-2.201v3.001c0 .083.073.138.163.138h.396c.089 0 .163-.057.163-.146v-2.998c0-.089-.059-.163-.148-.163h-.411c-.09-.001-.163.054-.163.168zm-6.631 1.88c-.051-.073-.022-.154.063-.181 0 0 .342-.102.506-.25.165-.146.246-.36.246-.636a1 1 0 0 0-.096-.457.787.787 0 0 0-.27-.303 1.276 1.276 0 0 0-.423-.171c-.165-.035-.386-.047-.386-.047a8.81 8.81 0 0 0-.325-.008H8.495a.164.164 0 0 0-.163.163v2.998c0 .089.073.146.163.146h.388c.089 0 .163-.057.163-.146v-1.193s.002 0 .002-.002l.738-.002c.089 0 .205.061.258.134l.766 1.077c.071.096.138.132.228.132h.508c.089 0 .104-.085.073-.128-.032-.038-.794-1.126-.794-1.126zm-.311-.61a1.57 1.57 0 0 1-.213.028 8.807 8.807 0 0 1-.325.006h-.763a.164.164 0 0 1-.163-.163v-.608c0-.089.073-.163.163-.163h.762c.089 0 .236.004.325.006 0 0 .114.004.213.028a.629.629 0 0 1 .24.098.358.358 0 0 1 .126.148.473.473 0 0 1 0 .374.352.352 0 0 1-.126.148.617.617 0 0 1-.239.098zm11.803-1.439c-.089 0-.163.059-.163.146v1.919c0 .089-.051.11-.114.047l-1.921-1.992a.376.376 0 0 0-.276-.118h-.362c-.114 0-.163.061-.163.122v3.068c0 .061.059.12.148.12h.362c.089 0 .152-.049.152-.132l.002-2.021c0-.089.051-.11.114-.045l2.004 2.082a.36.36 0 0 0 .279.116h.272a.164.164 0 0 0 .163-.163v-2.986a.164.164 0 0 0-.163-.163h-.334zm-7.835 1.87c-.043.079-.116.077-.159 0l-.939-1.724a.262.262 0 0 0-.236-.146h-.51a.164.164 0 0 0-.163.163v2.996c0 .089.059.15.163.15h.317c.089 0 .154-.057.154-.142 0-.041.002-2.179.004-2.179.004 0 1.173 2.177 1.173 2.177a.105.105 0 0 0 .189 0s1.179-2.173 1.181-2.173c.004 0 .002 2.11.002 2.173 0 .087.069.142.159.142h.364c.089 0 .163-.045.163-.163V12.04a.164.164 0 0 0-.163-.163h-.488a.265.265 0 0 0-.244.142l-.967 1.729zM0 13.529c0 1.616 1.653 1.697 1.984 1.697 1.098 0 1.561-.297 1.58-.309a.29.29 0 0 0 .152-.264v-1.116a.186.186 0 0 0-.187-.187H2.151c-.104 0-.171.083-.171.187v.116c0 .104.067.187.171.187h.797a.14.14 0 0 1 .14.14v.52c-.157.065-.874.274-1.451.136-.836-.199-.901-.89-.901-1.096 0-.173.053-1.043 1.079-1.13.831-.071 1.378.264 1.384.268.098.051.199.014.254-.089l.104-.209c.043-.085.028-.175-.077-.246-.006-.004-.59-.319-1.494-.319C.055 11.813 0 13.354 0 13.529zm22.134-2.478h-2.165c-.079 0-.148-.039-.187-.108s-.039-.146 0-.215l1.084-1.874a.21.21 0 0 1 .187-.108.21.21 0 0 1 .187.108l1.084 1.874a.203.203 0 0 1 0 .215.22.22 0 0 1-.19.108zm1.488 3.447c.207 0 .378.169.378.378a.379.379 0 0 1-.378.378.379.379 0 0 1-.378-.378.38.38 0 0 1 .378-.378zm.002.7c.173 0 .305-.14.305-.321s-.13-.321-.305-.321-.307.14-.307.321c0 .18.13.321.307.321zm-.146-.543h.169c.102 0 .152.041.152.124 0 .071-.045.122-.114.122l.126.195h-.077l-.124-.195h-.061v.195h-.073v-.441h.002zm.073.189h.085c.055 0 .091-.012.091-.069 0-.051-.045-.065-.091-.065h-.085v.134z',
  fitbit: 'M13.298 1.825c0 .976-.81 1.785-1.786 1.785-.972 0-1.784-.81-1.784-1.785 0-.973.813-1.785 1.784-1.785.976 0 1.786.813 1.786 1.785zm-1.786 3.243c-1.052 0-1.863.81-1.863 1.866 0 1.053.81 1.865 1.865 1.865 1.053 0 1.865-.811 1.865-1.865s-.825-1.866-1.875-1.866h.008zm0 5.029c-1.052 0-1.945.891-1.945 1.945s.894 1.945 1.947 1.945 1.946-.891 1.946-1.945-.894-1.945-1.946-1.945h-.002zm0 5.107c-1.052 0-1.863.81-1.863 1.864s.81 1.866 1.865 1.866c1.053 0 1.865-.811 1.865-1.866 0-.972-.825-1.864-1.875-1.864h.008zm0 5.191c-.972 0-1.784.809-1.784 1.784 0 .97.813 1.781 1.784 1.781.977 0 1.786-.809 1.786-1.784 0-.973-.81-1.781-1.786-1.781zM16.46 4.823c-1.136 0-2.108.977-2.108 2.111 0 1.134.973 2.107 2.108 2.107 1.135 0 2.106-.975 2.106-2.107 0-1.135-.972-2.109-2.106-2.109v-.002zm0 5.03c-1.216 0-2.19.973-2.19 2.19 0 1.216.975 2.187 2.19 2.187 1.215 0 2.189-.971 2.189-2.189 0-1.216-.974-2.188-2.189-2.188zm0 5.108c-1.136 0-2.108.976-2.108 2.107 0 1.135.973 2.109 2.108 2.109 1.135 0 2.106-.976 2.106-2.109s-.971-2.107-2.106-2.107zm5.106-5.353c-1.296 0-2.43 1.055-2.43 2.434 0 1.297 1.051 2.433 2.43 2.433 1.381 0 2.434-1.065 2.434-2.444-.082-1.382-1.135-2.431-2.434-2.431v.008zM6.486 5.312c-.892 0-1.62.73-1.62 1.623 0 .891.729 1.62 1.62 1.62.893 0 1.619-.729 1.619-1.62 0-.893-.727-1.62-1.619-1.62v-.003zm0 5.027c-.973 0-1.703.729-1.703 1.703 0 .975.721 1.703 1.695 1.703s1.695-.73 1.695-1.703c0-.975-.735-1.703-1.71-1.703h.023zm0 5.107c-.892 0-1.62.731-1.62 1.62 0 .895.729 1.623 1.62 1.623.893 0 1.619-.735 1.619-1.635s-.727-1.62-1.619-1.62v.012zm-5.025-4.863c-.813 0-1.461.646-1.461 1.459 0 .81.648 1.459 1.46 1.459.81 0 1.459-.648 1.459-1.459s-.648-1.459-1.458-1.459z'
};

// direkt: Schlüssel der Server-Verbindung (OAuth), falls es eine gibt. health: die App des Herstellers schreibt nach
// Apple Health (dann geht es in der iOS-App auch ohne Server-Freigabe). pfad: wo man das in der Hersteller-App
// einschaltet (Stand Ende 2026; Menünamen ändern sich mit App-Versionen). such: woran man die Quelle in Apple Health
// erkennt (Wortanfänge in Name oder Bundle-ID).
export const BRANDS = {
  garmin: { name: 'Garmin', app: 'Garmin Connect', direkt: null, health: true, pfad: ['Mehr', 'Einstellungen', 'Verbundene Apps', 'Apple Health'], such: ['garmin'], svg: SI.garmin, box: '-0.3 8.6 24.6 7', farbe: '#000000', wort: true },
  strava: { name: 'Strava', app: 'Strava', direkt: 'strava', health: true, pfad: ['Profil', 'Einstellungen', 'Apps, Dienste und Geräte', 'Health'], such: ['strava'], svg: SI.strava, box: '0 0 24 24', farbe: '#FC4C02' },
  polar: { name: 'Polar', app: 'Polar Flow', direkt: 'polar', health: true, pfad: ['Menü', 'Allgemeine Einstellungen', 'Apple Health'], such: ['polar'] },
  whoop: { name: 'WHOOP', app: 'WHOOP', direkt: 'whoop', health: true, pfad: ['Mehr', 'App-Einstellungen', 'Integrationen', 'Apple Health'], such: ['whoop'] },
  oura: { name: 'Oura', app: 'Oura', direkt: 'oura', health: true, pfad: ['Profil', 'Einstellungen', 'Apple Health'], such: ['oura', 'ouraring'] },
  withings: { name: 'Withings', app: 'Withings', direkt: 'withings', health: true, pfad: ['Profil', 'Partner-Apps', 'Health'], such: ['withings', 'health mate', 'healthmate'] },
  suunto: { name: 'Suunto', app: 'Suunto', direkt: null, health: true, pfad: ['Profil', 'Partnerdienste', 'Apple Health'], such: ['suunto'] },
  coros: { name: 'COROS', app: 'COROS', direkt: null, health: true, pfad: ['Profil', 'Einstellungen', 'Drittanbieter-Apps', 'Apple Health'], such: ['coros'] },
  // Slopes (Ski/Snowboard) hat keine offene Schnittstelle, schreibt Ski-Tage aber als Trainings nach Apple Health
  slopes: { name: 'Slopes', app: 'Slopes', direkt: null, health: true, pfad: ['Einstellungen', 'Apple Health', 'Trainings sichern'], such: ['slopes', 'consumedbycode'] },
  fitbit: { name: 'Fitbit', app: 'Fitbit', direkt: 'fitbit', health: false, pfad: null, such: ['fitbit'], svg: SI.fitbit, box: '0 0 24 24', farbe: '#00B0B9' }
};
export const BRAND_ORDER = Object.keys(BRANDS);

/** Name zur Server-Verbindung bzw. Marke (Strava, WHOOP …). */
export const brandName = key => BRANDS[key]?.name || String(key || '');

const HEART = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="#ff375f" d="M12 21s-8.5-5.2-8.5-11.5A4.9 4.9 0 0 1 12 6.6a4.9 4.9 0 0 1 8.5 2.9C20.5 15.8 12 21 12 21z"/></svg>';
const MORE = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g fill="#5a6270"><circle cx="7" cy="7" r="2.6"/><circle cx="17" cy="7" r="2.6"/><circle cx="7" cy="17" r="2.6"/><circle cx="17" cy="17" r="2.6"/></g></svg>';
const FILE = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="#5a6270" stroke-width="1.8" stroke-linejoin="round" d="M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6"/></svg>';

/** Logo-Plakette: echtes Zeichen (SVG) oder der Name als Schriftzug. Sonderfälle: 'apple' (Herz), 'mehr', 'dateien'. */
export function logo(key) {
  if (key === 'apple') return `<span class="cx-logo" style="background:#ffe8ed" aria-hidden="true">${HEART}</span>`;
  if (key === 'mehr') return `<span class="cx-logo" aria-hidden="true">${MORE}</span>`;
  if (key === 'dateien') return `<span class="cx-logo" aria-hidden="true">${FILE}</span>`;
  const b = BRANDS[key];
  if (!b) return '<span class="cx-logo" aria-hidden="true"></span>';
  if (b.svg) {
    const [w, h] = b.wort ? [48, 14] : [26, 26];
    return `<span class="cx-logo" aria-hidden="true"><svg viewBox="${b.box}" width="${w}" height="${h}"><path fill="${b.farbe}" d="${b.svg}"/></svg></span>`;
  }
  return `<span class="cx-logo cx-word" aria-hidden="true">${esc(b.name)}</span>`;
}

const tokens = s => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** Hat diese Marke schon etwas nach Apple Health geschrieben? quellen: [{name, bundle}] aus healthLesen (rein). */
export function brandSeen(quellen, key) {
  const b = BRANDS[key];
  if (!b || !Array.isArray(quellen)) return false;
  return quellen.some(q => {
    const text = `${q?.name || ''} ${q?.bundle || ''}`.toLowerCase();
    const words = tokens(text);
    return b.such.some(s => s.includes(' ') ? text.includes(s) : words.some(w => w.startsWith(s)));
  });
}
