// Community-Regeln (App-Store-Richtlinie 1.2): klare Regeln, Null Toleranz, Melden und Blockieren.
// Wer der Community beitritt, stimmt ihnen zu; gespeichert als Stand-Datum in store.meta('social').regeln.
// Ändern sich die Regeln wesentlich, REGELN_STAND erhöhen – dann wird vor dem nächsten Posten/Chatten erneut gefragt.
export const REGELN_STAND = '2026-12-21';

export const REGELN = [
  ['Respekt', 'Keine Beleidigungen, keine Belästigung, kein Mobbing, keine Drohungen.'],
  ['Kein Hass, keine Gewalt', 'Keine Hetze gegen Menschen wegen Herkunft, Hautfarbe, Religion, Geschlecht, sexueller Orientierung, Behinderung oder Aussehen. Keine Gewalt zeigen oder verherrlichen.'],
  ['Keine Nacktheit', 'Keine Nackt- und keine sexuellen Inhalte – auch nicht in Einmal-Fotos oder im Profilbild.'],
  ['Nichts Illegales', 'Keine illegalen Inhalte, kein Spam, keine Werbung, kein Betrug.'],
  ['Fotos von anderen', 'Fotos von anderen Personen nur mit deren Einverständnis.']
];

export const NULL_TOLERANZ = 'Null Toleranz: Inhalte, die gegen diese Regeln verstoßen, werden gelöscht, und wer dagegen verstößt, wird dauerhaft gesperrt. Anstößige Wörter lehnt STRIVON schon beim Senden ab.';
export const MELDEN = 'Melden und Blockieren: Bei jedem Beitrag, Kommentar, jeder Nachricht und jedem Einmal-Foto kannst du „Melden“ wählen und die Person blockieren – dann siehst du ihre Inhalte nicht mehr und sie kann dir nicht mehr schreiben. Meldungen prüfen wir innerhalb von 24 Stunden.';

/** Hat die Person dem aktuellen Stand der Regeln zugestimmt? (social = store.meta('social')) */
export function regelnAkzeptiert(social) {
  return typeof social?.regeln === 'string' && social.regeln >= REGELN_STAND;
}
