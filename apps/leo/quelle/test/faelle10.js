/* Leo heißen auch Menschen: Hier steht einer im Adressbuch. [Satz, soll, Wirkung, Vorbereitung] */
const da = "self.__ion.kontakte.items.some(k=>k.name==='Leo Brandt')||self.__ion.kontakte.setze({name:'Leo Brandt',spitz:'',nummer:'+491715550190'})";
module.exports = [
  ['#neu ⏎ wofür steht leo', 'Learn, Evolve, Optimize', '', da], ['#neu ⏎ wofür steht L.E.O.', '^L\\.E\\.O\\. steht für Learn, Evolve, Optimize'], ['#neu ⏎ was bedeutet dein name', 'Learn, Evolve, Optimize'], ['#neu ⏎ wer bist du', '^L\\.E\\.O\\.'],
  /* er selbst */
  ['#neu ⏎ hallo leo', 'Guten Tag'], ['#neu ⏎ danke leo', '.'], ['#neu ⏎ hey leo, wie spät ist es', '14 Uhr|14:00'], ['#neu ⏎ leo, wie spät ist es', '14 Uhr|14:00'], ['#neu ⏎ leo wie spät ist es', '14 Uhr|14:00'], ['#neu ⏎ wie spät ist es leo', '14 Uhr|14:00'],
  ['#neu ⏎ leo, ruf papa an', 'Papa'], ['#neu ⏎ leo ruf papa an', 'Papa'], ['#neu ⏎ hey leo, papa anrufen', 'Papa'], ['#neu ⏎ leo, papa anrufen', 'Papa'], ['#neu ⏎ hey leo, erinnere mich morgen um acht an den müll', 'Müll'],
  /* der Mensch */
  ['#neu ⏎ ruf leo an', 'Leo'], ['#neu ⏎ ruf bitte leo an', 'Leo'], ['#neu ⏎ hey leo, ruf leo an', 'Leo'], ['#neu ⏎ leo anrufen', 'Leo'], ['#neu ⏎ leo auf dem handy anrufen', 'Leo'], ['#neu ⏎ wie ist die nummer von leo', '0 1 7 1'],
  ['#neu ⏎ schreib leo dass ich später komme', 'Leo'], ['#neu ⏎ schreib leo ⏎ ich komme später', 'Leo'], ['#neu ⏎ leo schreiben dass ich später komme', 'Leo'], ['#neu ⏎ leo hat am 3. mai geburtstag', 'Leo.*3\\. Mai|3\\. Mai.*Leo', "O.fristen.items.some(f=>f.name==='Leo'||/Leo/.test(f.name))"], ['#neu ⏎ wann hat leo geburtstag', '3\\. Mai'],
  ['#neu ⏎ erinnere mich morgen um neun an leo', 'Leo', "O.erinnerungen.items.some(r=>/leo/i.test(r.text))"], ['#neu ⏎ termin mit leo morgen um zehn', 'Leo'],
  ['#neu ⏎ ruf an ⏎ leo', 'Leo'],
  /* „einen Termin“ ist kein Name: nachfragen, und „beim Zahnarzt“ heißt Zahnarzt */
  ['#neu ⏎ trag mir für morgen einen termin um zwölf uhr ein', 'Wie soll der Termin heißen'], ['#neu ⏎ trag mir für morgen einen termin um zwölf uhr ein ⏎ ölwechsel', 'Ölwechsel.*12 Uhr', "O.fristen.items.some(f=>f.name==='Ölwechsel'&&/T12:00/.test(f.datum))"],
  ['#neu ⏎ trag mir für montag einen termin beim zahnarzt um elf uhr ein', 'Zahnarzt.*Montag um 11 Uhr', "O.fristen.items.some(f=>f.name==='Zahnarzt'&&/01-04T11:00/.test(f.datum))"], ['#neu ⏎ leg für dienstag um 9 einen termin mit frau weber an', 'Treffen mit frau weber'],
];
