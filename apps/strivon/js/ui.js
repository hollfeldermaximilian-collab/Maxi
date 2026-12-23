// UI-Bausteine: Icons, Escaping, Toasts, Sheets, Dialoge, Ringe, Diagramme.
// Alle Nutzer-/Fremddaten werden escaped (esc) bevor sie in HTML-Strings landen.
import { isNative, haptic as nativeHaptic } from './native.js';

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const P = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
  dumbbell: '<path d="M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11"/>',
  food: '<path d="M12 7.6c-1.7-1.1-5.3-1.4-6.6 1.8-1.5 3.6.5 9 3.4 10.6 1.3.7 2.1.2 3.2.2s1.9.5 3.2-.2c2.9-1.6 4.9-7 3.4-10.6-1.3-3.2-4.9-2.9-6.6-1.8z"/><path d="M12 7.6c-.1-1.6.3-3 1.3-4.1"/><path d="M13.4 5.6c.7-1.4 2.2-2 3.6-1.7-.4 1.5-1.8 2.3-3.6 1.7z"/>',
  chat: '<path d="M4.5 5h15A1.5 1.5 0 0 1 21 6.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 3.5V17h-1A1.5 1.5 0 0 1 3 15.5v-9A1.5 1.5 0 0 1 4.5 5z"/><path d="M8 10h8M8 13h5"/>',
  pin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  send: '<path d="M4 12 20 4l-5 16-3-7z"/><path d="m12 13 8-9"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.7 3 2.6 3.5 5.2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  down: '<path d="m5 9 7 7 7-7"/>',
  up: '<path d="m5 15 7-7 7 7"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  cutlery: '<path d="M6.5 3v5.5a2 2 0 0 0 4 0V3M8.5 3v18"/><path d="M17.5 21V3c-2.2 1.4-3.5 4-3.5 7.5V13h3.5"/>',
  timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 1.5M9.5 3h5"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z"/>',
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
  route: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  spark: '<path d="M12 3c.6 3.9 2.6 6 6.5 6.5-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5C9.4 9 11.4 7 12 3z"/><path d="M19 15c.3 1.8 1.2 2.7 3 3-1.8.3-2.7 1.2-3 3-.3-1.8-1.2-2.7-3-3 1.8-.3 2.7-1.2 3-3z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
  share: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2.5h6L16.5 7h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="12.5" r="3.5"/>',
  barcode: '<path d="M4 5v14M7 5v14M10.5 5v14M13 5v14M16.5 5v14M20 5v14"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14"/>',
  upload: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19h14"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
  warn: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4M12 17h.01"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4"/>',
  refresh: '<path d="M19 12a7 7 0 1 1-2-4.9M19 4v4h-4"/>',
  cloud: '<path d="M7 18.5h10a4 4 0 0 0 .6-8A5.5 5.5 0 0 0 7 9.5a4.5 4.5 0 0 0 0 9z"/>',
  offline: '<path d="M3 3l18 18M7 18.5h10M9.4 7.2A5.5 5.5 0 0 1 17.6 10.5a4 4 0 0 1 2.3 6.8M5.3 10.4A4.5 4.5 0 0 0 7 18.5"/>',
  scale: '<rect x="4" y="4" width="16" height="16" rx="4.5"/><rect x="9" y="7.2" width="6" height="3.6" rx="1.2"/>',
  drop: '<path d="M12 3.5s6 6.4 6 10.5a6 6 0 0 1-12 0c0-4.1 6-10.5 6-10.5z"/>',
  flame: '<path d="M12 21c-3.6 0-6-2.5-6-5.8 0-3.4 2.6-5.3 3.6-8.7.2-.7 1-.9 1.5-.4 2.6 2.6 6.9 5.6 6.9 9.4 0 3.1-2.5 5.5-6 5.5z"/><path d="M12 21c-1.5 0-2.6-1.1-2.6-2.6 0-1.6 1.3-2.4 2.1-3.9.9 1 3.1 2.2 3.1 4 0 1.4-1.1 2.5-2.6 2.5z"/>',
  egg: '<path d="M12 3.5c-3.3 0-6.3 5.4-6.3 9.8a6.3 6.3 0 0 0 12.6 0c0-4.4-3-9.8-6.3-9.8z"/><circle cx="12" cy="14" r="2.6"/>',
  grain: '<path d="M12 21V8"/><path d="M12 12.5C9.6 12.5 8 11 8 8.6c2.4 0 4 1.5 4 3.9zM12 12.5c2.4 0 4-1.5 4-3.9-2.4 0-4 1.5-4 3.9zM12 16.8c-2.4 0-4-1.5-4-3.9 2.4 0 4 1.5 4 3.9zM12 16.8c2.4 0 4-1.5 4-3.9-2.4 0-4 1.5-4 3.9zM12 8c-1.2-1-1.6-2.4-1-4.5 1.6.9 2 2.6 1 4.5z"/>',
  olive: '<ellipse cx="10.5" cy="14.5" rx="5.2" ry="6.3" transform="rotate(-22 10.5 14.5)"/><path d="M13.6 8.2c.5-2.3 2.3-3.9 4.9-4-.1 2.4-2 4.2-4.9 4z"/><path d="M8.6 12.2c.4-1 1.1-1.7 2-2.1"/>',
  updown: '<path d="m8 9.5 4-4 4 4M8 14.5l4 4 4-4"/>',
  bolt: '<path d="M13 3 5 13.5h6L10 21l8-10.5h-6z"/>',
  body: '<circle cx="12" cy="4.2" r="1.9"/><path d="M12 7.6v6.4M6.5 6.8 12 9l5.5-2.2M12 14l-3.4 6.4M12 14l3.4 6.4"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  swap: '<path d="M7 4 3.5 7.5 7 11M3.5 7.5H17M17 13l3.5 3.5L17 20M20.5 16.5H7"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  cube: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  bike: '<circle cx="5.8" cy="16" r="3.6"/><circle cx="18.2" cy="16" r="3.6"/><path d="M5.8 16 9 9.5h6.2L18.2 16M9 9.5l3 6.5 3.2-6.5M8 7h2.6M15.2 9.5 14.4 6.5h2.4"/>',
  run: '<circle cx="15" cy="4.2" r="1.9"/><path d="M13.8 7.8 11.2 13.2M11.2 13.2l3.6 2-1.3 4.8M11.2 13.2 8.6 16.8l-3.8.2M13.6 8.4l2.4 2.8 3.2-.6M13.6 8.4l-3.4 1.2-2 2.8"/>',
  swim: '<path d="M3 16.5c1.5 0 2.3-1.2 3.6-1.2s2.1 1.2 3.6 1.2 2.3-1.2 3.6-1.2 2.1 1.2 3.6 1.2 2.3-1.2 3.6-1.2M3 20.5c1.5 0 2.3-1.2 3.6-1.2s2.1 1.2 3.6 1.2 2.3-1.2 3.6-1.2 2.1 1.2 3.6 1.2 2.3-1.2 3.6-1.2"/><circle cx="18" cy="9.2" r="1.9"/><path d="M4.5 12.8 14.6 11M14.6 11 11.8 6.4 7.8 7.6"/>',
  shield: '<path d="M12 3 5 6v5.5c0 4.2 2.9 8 7 9.5 4.1-1.5 7-5.3 7-9.5V6z"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.8-2.4 2.2-2.4 3.8M12 17h.01"/>',
  history: '<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/><path d="M12 8v4l3 2"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="3"/><path d="m4.5 7.5 7.5 6 7.5-6"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  belloff: '<path d="M8.2 6.4A6 6 0 0 1 18 11v4M6 11v5.5l-1.5 2H17"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0M3.5 3.5l17 17"/>',
  reply: '<path d="M9.5 6 4 11.5 9.5 17"/><path d="M4.5 11.5H14a6 6 0 0 1 6 6v1"/>',
  logout: '<path d="M14 4.5H7a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h7"/><path d="M11 12h9.5M17 8.5l3.5 3.5-3.5 3.5"/>'
};
export function icon(name, attrs = '') {
  return `<svg ${/\b(width|class)=/.test(attrs) ? '' : 'class="ico" '}viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${attrs}>${P[name] || P.info}</svg>`;
}
/** Logo STRIVON: „S“ aus zwei Halbkreisen + Schriftzug „strivon“, einfarbig in Textfarbe (currentColor).
 *  WORDMARK: nebeneinander (Leiste, Kopfzeilen), LOGO: gestapelt wie das Original (Start, Anmeldung). */
export const WORDMARK = '<svg class="wm-svg" viewBox="0 0 8110 2088" role="img" aria-label="STRIVON"><title>STRIVON</title><path fill="currentColor" d="M522 0A522 522 0 0 0 522 1044A522 522 0 0 1 522 2088Z"/><path fill="currentColor" transform="translate(1553 2067)" d="M586 21Q443 21 333 -20Q223 -60 154 -137Q85 -213 65 -320L389 -371Q410 -298 460 -261Q510 -224 599 -224Q672 -224 714 -249Q756 -275 756 -317Q756 -356 722 -379Q689 -403 619 -417L424 -455Q258 -487 176 -568Q93 -648 93 -777Q93 -889 154 -968Q214 -1047 324 -1090Q435 -1132 585 -1132Q725 -1132 829 -1094Q932 -1057 996 -988Q1059 -918 1078 -822L770 -773Q755 -829 708 -860Q662 -892 591 -892Q528 -892 484 -866Q441 -841 441 -798Q441 -764 468 -738Q495 -713 567 -699L781 -659Q947 -627 1029 -553Q1110 -479 1110 -357Q1110 -242 1043 -157Q975 -72 857 -26Q739 21 586 21ZM1800 -1118V-859H1102V-1118ZM1250 -1384H1599V-342Q1599 -298 1620 -276Q1641 -255 1688 -255Q1706 -255 1739 -259Q1771 -263 1785 -267L1830 -13Q1771 4 1716 10Q1661 16 1612 16Q1434 16 1342 -67Q1250 -151 1250 -311ZM1887 0V-1118H2225V-914H2237Q2268 -1025 2337 -1079Q2407 -1132 2498 -1132Q2523 -1132 2549 -1129Q2576 -1126 2598 -1120V-816Q2573 -825 2532 -829Q2492 -834 2459 -834Q2395 -834 2344 -806Q2293 -777 2265 -727Q2236 -677 2236 -610V0ZM2655 0V-1118H3004V0ZM2829 -1249Q2754 -1249 2701 -1298Q2648 -1348 2648 -1417Q2648 -1487 2701 -1536Q2754 -1585 2829 -1585Q2903 -1585 2956 -1537Q3010 -1488 3010 -1417Q3010 -1347 2956 -1298Q2903 -1249 2829 -1249ZM3454 0 3049 -1118H3417L3585 -571Q3618 -461 3643 -346Q3668 -231 3694 -103H3630Q3656 -231 3680 -346Q3705 -460 3737 -571L3902 -1118H4265L3858 0ZM4829 21Q4655 21 4528 -51Q4402 -124 4335 -253Q4267 -383 4267 -555Q4267 -728 4335 -858Q4402 -987 4528 -1060Q4655 -1132 4829 -1132Q5005 -1132 5130 -1060Q5256 -987 5323 -858Q5391 -728 5391 -555Q5391 -383 5323 -253Q5256 -124 5130 -51Q5005 21 4829 21ZM4829 -246Q4896 -246 4942 -285Q4988 -324 5012 -394Q5035 -464 5035 -557Q5035 -650 5012 -719Q4988 -789 4942 -827Q4896 -865 4829 -865Q4762 -865 4716 -827Q4670 -789 4646 -719Q4623 -650 4623 -557Q4623 -464 4646 -394Q4670 -324 4716 -285Q4762 -246 4829 -246ZM5835 -638V0H5486V-1118H5815L5821 -836H5806Q5847 -969 5935 -1051Q6022 -1132 6170 -1132Q6287 -1132 6374 -1080Q6461 -1028 6509 -933Q6557 -838 6557 -712V0H6208V-644Q6208 -738 6160 -792Q6112 -845 6026 -845Q5970 -845 5926 -821Q5883 -796 5859 -750Q5835 -704 5835 -638Z"/></svg>';
export const LOGO = '<svg class="logo-stack" viewBox="0 0 6491 9918" role="img" aria-label="STRIVON"><title>STRIVON</title><path fill="currentColor" d="M3246 0A1504 1504 0 0 0 3246 3008A1504 1504 0 0 1 3246 6016Z"/><path fill="currentColor" transform="translate(-65 9897)" d="M586 21Q443 21 333 -20Q223 -60 154 -137Q85 -213 65 -320L389 -371Q410 -298 460 -261Q510 -224 599 -224Q672 -224 714 -249Q756 -275 756 -317Q756 -356 722 -379Q689 -403 619 -417L424 -455Q258 -487 176 -568Q93 -648 93 -777Q93 -889 154 -968Q214 -1047 324 -1090Q435 -1132 585 -1132Q725 -1132 829 -1094Q932 -1057 996 -988Q1059 -918 1078 -822L770 -773Q755 -829 708 -860Q662 -892 591 -892Q528 -892 484 -866Q441 -841 441 -798Q441 -764 468 -738Q495 -713 567 -699L781 -659Q947 -627 1029 -553Q1110 -479 1110 -357Q1110 -242 1043 -157Q975 -72 857 -26Q739 21 586 21ZM1800 -1118V-859H1102V-1118ZM1250 -1384H1599V-342Q1599 -298 1620 -276Q1641 -255 1688 -255Q1706 -255 1739 -259Q1771 -263 1785 -267L1830 -13Q1771 4 1716 10Q1661 16 1612 16Q1434 16 1342 -67Q1250 -151 1250 -311ZM1887 0V-1118H2225V-914H2237Q2268 -1025 2337 -1079Q2407 -1132 2498 -1132Q2523 -1132 2549 -1129Q2576 -1126 2598 -1120V-816Q2573 -825 2532 -829Q2492 -834 2459 -834Q2395 -834 2344 -806Q2293 -777 2265 -727Q2236 -677 2236 -610V0ZM2655 0V-1118H3004V0ZM2829 -1249Q2754 -1249 2701 -1298Q2648 -1348 2648 -1417Q2648 -1487 2701 -1536Q2754 -1585 2829 -1585Q2903 -1585 2956 -1537Q3010 -1488 3010 -1417Q3010 -1347 2956 -1298Q2903 -1249 2829 -1249ZM3454 0 3049 -1118H3417L3585 -571Q3618 -461 3643 -346Q3668 -231 3694 -103H3630Q3656 -231 3680 -346Q3705 -460 3737 -571L3902 -1118H4265L3858 0ZM4829 21Q4655 21 4528 -51Q4402 -124 4335 -253Q4267 -383 4267 -555Q4267 -728 4335 -858Q4402 -987 4528 -1060Q4655 -1132 4829 -1132Q5005 -1132 5130 -1060Q5256 -987 5323 -858Q5391 -728 5391 -555Q5391 -383 5323 -253Q5256 -124 5130 -51Q5005 21 4829 21ZM4829 -246Q4896 -246 4942 -285Q4988 -324 5012 -394Q5035 -464 5035 -557Q5035 -650 5012 -719Q4988 -789 4942 -827Q4896 -865 4829 -865Q4762 -865 4716 -827Q4670 -789 4646 -719Q4623 -650 4623 -557Q4623 -464 4646 -394Q4670 -324 4716 -285Q4762 -246 4829 -246ZM5835 -638V0H5486V-1118H5815L5821 -836H5806Q5847 -969 5935 -1051Q6022 -1132 6170 -1132Q6287 -1132 6374 -1080Q6461 -1028 6509 -933Q6557 -838 6557 -712V0H6208V-644Q6208 -738 6160 -792Q6112 -845 6026 -845Q5970 -845 5926 -821Q5883 -796 5859 -750Q5835 -704 5835 -638Z"/></svg>';
// ---------- Toasts ----------
export function toast(msg, { type = 'info', action = null, ms = 3800 } = {}) {
  const box = document.getElementById('toasts');
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.innerHTML = `${icon(type === 'err' ? 'warn' : type === 'ok' ? 'check' : 'info', 'width="18" height="18"')}<span></span>`;
  t.querySelector('span').textContent = msg;
  if (action) {
    const b = document.createElement('button'); b.className = 'btn small'; b.textContent = action.label;
    b.onclick = () => { action.run(); t.remove(); }; t.appendChild(b); ms = Math.max(ms, 6000);
  }
  box.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

// ---------- Sheet / Modal ----------
let sheetStack = [];
export function openSheet(html, { title = '', onClose = null, wide = false } = {}) {
  const ov = document.getElementById('overlay');
  const lastFocus = document.activeElement;
  ov.hidden = false;
  ov.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}" ${wide ? 'style="width:min(900px,100%)"' : ''}>
    <div class="grab"></div>
    <div class="sheet-head"><h2>${esc(title)}</h2><button class="btn icon small ghost" data-close aria-label="Schließen">${icon('x')}</button></div>
    <div class="sheet-body">${html}</div></div>`;
  const sheet = ov.firstElementChild;
  const close = () => {
    ov.hidden = true; ov.innerHTML = ''; sheetStack = []; document.removeEventListener('keydown', onKey);
    onClose && onClose(); lastFocus && lastFocus.focus && lastFocus.focus();
  };
  const onKey = e => {
    if (e.key === 'Escape') close();
    if (e.key === 'Tab') { // Fokusfalle
      const f = [...sheet.querySelectorAll('button,input,select,textarea,a[href],[tabindex="0"]')].filter(x => !x.disabled && x.offsetParent);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  document.addEventListener('keydown', onKey);
  ov.onclick = e => { if (e.target === ov || e.target.closest('[data-close]')) close(); };
  setTimeout(() => (sheet.querySelector('[autofocus]') || sheet.querySelector('.sheet-body input,.sheet-body button') || sheet).focus?.(), 30);
  sheetStack.push(close);
  return { el: sheet.querySelector('.sheet-body'), close, root: sheet };
}
export function closeSheet() { const c = sheetStack.pop(); c && c(); }

/** Eigener Bestätigungsdialog (window.confirm ist im Artifact-Frame blockiert). */
export function confirmDialog(text, { ok = 'Bestätigen', danger = false, title = 'Bitte bestätigen' } = {}) {
  return new Promise(res => {
    let done = false;
    const s = openSheet(`<p class="muted" style="margin-bottom:18px"></p><div class="row" style="justify-content:flex-end">
      <button class="btn ghost" data-no>Abbrechen</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(ok)}</button></div>`,
      { title, onClose: () => { if (!done) res(false); } });
    s.el.querySelector('p').textContent = text;
    s.el.querySelector('[data-no]').onclick = () => { done = true; res(false); s.close(); };
    s.el.querySelector('[data-yes]').onclick = () => { done = true; res(true); s.close(); };
  });
}

/** Eingabedialog statt window.prompt. */
export function promptDialog(label, value = '', { ok = 'Speichern', title = '', type = 'text' } = {}) {
  return new Promise(res => {
    let done = false;
    const s = openSheet(`<form class="stack"><label class="field"><span>${esc(label)}</span><input class="input" type="${type}" id="pd-in" autofocus></label>
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn ghost" data-no>Abbrechen</button><button class="btn primary">${esc(ok)}</button></div></form>`,
      { title: title || label, onClose: () => { if (!done) res(null); } });
    const inp = s.el.querySelector('input'); inp.value = value;
    s.el.querySelector('[data-no]').onclick = () => { done = true; res(null); s.close(); };
    s.el.querySelector('form').onsubmit = e => { e.preventDefault(); done = true; res(inp.value); s.close(); };
  });
}

// ---------- Diagramme ----------
export function ring(value, { size = 64, stroke = 7, color = 'var(--accent)', label = '', title = '' } = {}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const v = value == null ? 0 : Math.max(0, Math.min(1, value));
  return `<span class="ring" role="img" aria-label="${esc(title)}"><svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="var(--raised)" stroke-width="${stroke}" fill="none"/>
    ${value == null ? '' : `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="${color}" stroke-width="${stroke}" fill="none" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - v)}"/>`}</svg><b style="font-size:${size > 70 ? 20 : 14}px">${esc(label)}</b></span>`;
}

/** Balken: items [{label, value, cls, title}] – Wert null = Lücke (fehlender Tag), nicht 0. */
export function bars(items, { max = null, height = 96 } = {}) {
  const m = max || Math.max(1, ...items.map(i => i.value || 0));
  return `<div class="bars" style="height:${height}px" role="img" aria-label="${esc(items.map(i => `${i.label}: ${i.title || (i.value ?? 'keine Daten')}`).join(', '))}">${items.map(i =>
    `<div class="b ${i.cls || ''}" title="${esc(i.title || '')}"><i class="${i.value == null ? 'gap' : i.plan ? 'plan' : ''}" style="height:${i.value == null ? 12 : Math.max(3, (i.value / m) * (height - 22))}px"></i><span>${esc(i.label)}</span></div>`).join('')}</div>`;
}

/** Liniendiagramm als SVG-String; null-Werte bleiben Lücken. Zeichnet sich bei Resize neu. */
export function lineChart(el, points, { unit = '', color = 'var(--accent)', fmt = v => v, baseline = null } = {}) {
  let lastW = -1; // nur bei geänderter Breite neu zeichnen (der ResizeObserver meldet sich sofort einmal)
  const draw = () => {
    const w = el.clientWidth || 320, h = 180, pl = 36, pr = 10, pt = 12, pb = 24;
    if (w === lastW) return; lastW = w;
    const hasT = points.some(p => p.t != null);
    const vals = points.flatMap(p => [p.v, p.t]).filter(v => v != null);
    if (!vals.length) { el.innerHTML = `<div class="empty small">${icon('info')}Noch keine Werte in diesem Zeitraum.</div>`; return; }
    let lo = Math.min(...vals, baseline ?? Infinity), hi = Math.max(...vals, baseline ?? -Infinity);
    if (lo === hi) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * .12; lo -= pad; hi += pad;
    const x = i => pl + (points.length === 1 ? (w - pl - pr) / 2 : i * (w - pl - pr) / (points.length - 1));
    const y = v => pt + (1 - (v - lo) / (hi - lo)) * (h - pt - pb);
    let d = '', open = false;
    points.forEach((p, i) => { if (p.v == null) { open = false; return; } d += `${open ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`; open = true; });
    let dt = '', ot = false;
    if (hasT) points.forEach((p, i) => { if (p.t == null) { ot = false; return; } dt += `${ot ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.t).toFixed(1)}`; ot = true; });
    const ticks = [lo + pad, (lo + hi) / 2, hi - pad];
    const lbl = [0, Math.floor((points.length - 1) / 2), points.length - 1].filter((v, i, a) => a.indexOf(v) === i);
    el.innerHTML = `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Verlauf ${esc(unit)}">
      ${ticks.map(t => `<line x1="${pl}" x2="${w - pr}" y1="${y(t)}" y2="${y(t)}" style="stroke:var(--line)"/><text x="${pl - 6}" y="${y(t) + 4}" text-anchor="end">${esc(fmt(t))}</text>`).join('')}
      ${baseline != null ? `<line x1="${pl}" x2="${w - pr}" y1="${y(baseline)}" y2="${y(baseline)}" style="stroke:var(--ink3)" stroke-dasharray="4 4"/>` : ''}
      ${hasT ? '' : `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`}
      ${hasT ? `<path d="${dt}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"><title>Trend</title></path>` : ''}
      ${points.map((p, i) => p.v == null ? '' : `<circle cx="${x(i)}" cy="${y(p.v)}" r="${hasT ? 2.6 : 3.2}" fill="${color}"${hasT ? ' fill-opacity=".55"' : ''}><title>${esc(p.label)}: ${esc(fmt(p.v))} ${esc(unit)}${p.t != null ? ` · Trend ${esc(fmt(p.t))}` : ''}</title></circle>`).join('')}
      ${lbl.map(i => `<text x="${x(i)}" y="${h - 6}" text-anchor="middle">${esc(points[i].label)}</text>`).join('')}
    </svg>`;
  };
  draw();
  const ro = new ResizeObserver(draw); ro.observe(el);
  return ro;
}


export function reducedMotion() {
  return document.documentElement.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Kurzes Vibrieren: in der iOS-App über die Taptic Engine (kurz = leicht, lang/Muster = mittel), sonst navigator.vibrate. */
export function haptic(ms = 12) {
  if (isNative()) { nativeHaptic(Array.isArray(ms) || ms >= 40 ? 'MEDIUM' : 'LIGHT'); return; }
  try { navigator.vibrate && navigator.vibrate(ms); } catch { /* nicht verfügbar */ }
}

/** Datei lesen (Text oder DataURL). */
export function readFile(file, as = 'text') {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result); r.onerror = () => rej(r.error);
    as === 'text' ? r.readAsText(file) : as === 'buffer' ? r.readAsArrayBuffer(file) : r.readAsDataURL(file);
  });
}

/** Bild verkleinern und EXIF/Standort entfernen (Neuzeichnen auf Canvas). Gibt { blob, canvas, width, height }. */
export async function shrinkImage(file, max = 1280, quality = .85) {
  let src, w, h, close = () => {};
  if (window.createImageBitmap) {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
    w = src.width; h = src.height; close = () => src.close?.();
  } else {
    const url = URL.createObjectURL(file);
    src = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }).finally(() => URL.revokeObjectURL(url));
    w = src.naturalWidth; h = src.naturalHeight;
  }
  try {
    const s = Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', quality));
    return { blob, canvas: c, width: c.width, height: c.height };
  } finally { close(); }
}
