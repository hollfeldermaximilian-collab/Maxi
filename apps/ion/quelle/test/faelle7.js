/* Im Browser mit verbundenen Diensten: Google Kalender, Gmail, Strava, Apple Health über athletedata. Alles nachgestellt. [Satz, soll, Wirkung] */
const M = w => `mcpRufe.filter(v=>v[1]==='${w}')`;
module.exports = Object.assign([
  ['was steht morgen an', 'Zahnarzt um 9:30 Uhr.*Physiotherapie um 11 Uhr'], ['#neu ⏎ wann habe ich morgen zeit', '^Morgen haben Sie .*bis 9:30 Uhr.*ab 11:45 Uhr'],
  ['#neu ⏎ trag friseur am samstag um zehn ein', 'Friseur.*Samstag um 10 Uhr', "termine.some(t=>t.titel==='Friseur'&&t.d.getHours()===10)&&" + M('create_event') + '.length===1'], ['#neu ⏎ verschieb den friseur auf elf', '11 Uhr', "termine.some(t=>t.titel==='Friseur'&&t.d.getHours()===11)"], ['#neu ⏎ sag den friseur ab', 'gestrichen|abgesagt|gelöscht', "!termine.some(t=>t.titel==='Friseur')"], ['#neu ⏎ sag die physiotherapie ab', '\\?', "termine.some(t=>t.titel==='Physiotherapie')"],
  ['#neu ⏎ neue mails', 'Lena Berger'], ['lies die von lena', 'Freitag um 15 Uhr im Café'], ['antworte ihr dass freitag gut passt', '\\?', M('reply') + '.length===0/*bleib*/'], ['ja', '^Gesendet an', M('reply') + ".length===1&&" + M('reply') + "[0][2].threadId==='w1'"],
  ['#neu ⏎ lies die mail von der buchhaltung', 'Rechnung 4711', M('send_message') + '.length===0&&' + M('reply') + '.length===1'],
  ['#neu ⏎ wann war mein letztes training', 'vor 9 Tagen'], ['#neu ⏎ wie viel habe ich geschlafen', '6 Stunden und 30 Minuten'], ['#neu ⏎ wie viele schritte habe ich heute', 'liefert dieser Dienst nicht'],
  ['#neu ⏎ womit bist du verbunden', 'Google Kalender.*Gmail'], ['#neu ⏎ ruf papa an', 'Papa\\. Ich öffne das Telefon|Papa.*Knopf'], ['#neu ⏎ licht im wohnzimmer aus', 'App auf Ihrem iPhone'], ['#neu ⏎ schreib papa dass ich später komme', 'Fingertipp']
], { opt: { verbunden: ['Google Calendar', 'Gmail', 'Microsoft 365', 'Strava', 'athletedata'] } });
