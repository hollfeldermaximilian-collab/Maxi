/* Satzbau: aus Aufträgen werden Nachrichten, wie man sie selbst schreiben würde. [an, gesprochen, erwartet] */
const { chromium } = require('playwright'), attrappe = require('./attrappe.js');
const B = [
  ['Papa', 'dass ich später komme', 'Ich komme später.'], ['Papa', 'dass ich ihn lieb habe', 'Ich habe dich lieb.'], ['Papa', 'ich liebe ihn', 'Ich liebe dich.'], ['Mama', 'dass ich sie lieb habe', 'Ich habe dich lieb.'],
  ['Papa', 'dass das Paket da ist', 'Das Paket ist da.'], ['Papa', 'dass das paket da ist', 'Das paket ist da.'], ['Mama', 'dass das neue Auto da ist', 'Das neue Auto ist da.'], ['Mama', 'dass alles gut ist', 'Alles ist gut.'],
  ['Papa', 'dass ich später komme weil der Bus ausfällt', 'Ich komme später, weil der Bus ausfällt.'], ['Papa', 'dass ich um acht komme und Pizza mitbringe', 'Ich komme um acht und bringe Pizza mit.'], ['Mama', 'dass ich Brot und Milch mitbringe', 'Ich bringe Brot und Milch mit.'],
  ['Mama', 'dass wir morgen kommen und die Kinder schon müde sind', 'Wir kommen morgen und die Kinder sind schon müde.'], ['Papa', 'dass Tim und ich um drei losfahren', 'Tim und ich fahren um drei los.'],
  ['Papa', 'dass er mich um drei abholen soll', 'Kannst du mich bitte um drei abholen?'], ['Papa', 'er soll mich zurückrufen', 'Kannst du mich bitte zurückrufen?'], ['Lena', 'sie soll Brot mitbringen', 'Kannst du bitte Brot mitbringen?'],
  ['Papa', 'dass er mich um drei abholen kann', 'Du kannst mich um drei abholen.'], ['Mama', 'dass er um drei kommt', 'Er kommt um drei.'], ['Papa', 'dass er sein Handy vergessen hat', 'Du hast dein Handy vergessen.'],
  ['Papa', 'dass ich nicht kommen kann', 'Ich kann nicht kommen.'], ['Papa', 'dass ich morgen nicht kommen kann weil ich arbeiten muss', 'Ich kann morgen nicht kommen, weil ich arbeiten muss.'], ['Lena', 'dass ich mich verspäte', 'Ich verspäte mich.'],
  ['Papa', 'kannst du mich abholen', 'Kannst du mich abholen?'], ['Lena', 'treffen wir uns morgen', 'Treffen wir uns morgen?'], ['Lena', 'bin gleich da', 'Bin gleich da.'], ['Lena', 'hallo Lena, hast du heute Zeit', 'Hallo Lena, hast du heute Zeit?'],
  ['Papa', 'ich bringe ihm die Werkzeuge mit', 'Ich bringe dir die Werkzeuge mit.'], ['Mama', 'dass ich ihr was mitbringe', 'Ich bringe dir was mit.'], ['Mama', 'dass Opa im Krankenhaus ist und ich ihn besuche', 'Opa ist im Krankenhaus und ich besuche ihn.'],
  ['Papa', 'dass ich den Schlüssel habe und ihn mitbringe', 'Ich habe den Schlüssel und bringe ihn mit.'], ['Papa', 'dass ich mich freue auf morgen', 'Ich freue mich auf morgen.'], ['Papa', 'dass ich es schaffe pünktlich zu sein', 'Ich schaffe es pünktlich zu sein.'],
  ['Lena', 'dass ihr morgen kommen könnt', 'Ihr könnt morgen kommen.'], ['Papa', 'wie gesagt ich komme später', 'Wie gesagt ich komme später.'], ['Papa', 'dass die Oma und der Opa kommen', 'Die Oma und der Opa kommen.'], ['Papa', 'dass mein Akku leer ist', 'Mein Akku ist leer.'],
];
const Q = [
  ['Papa', 'ob er mich abholen kann', 'Kannst du mich abholen?'], ['Lena', 'ob sie heute Abend Zeit hat', 'Hast du heute Abend Zeit?'], ['Mama', 'was es zu essen gibt', 'Was gibt es zu essen?'], ['Papa', 'wie es ihm geht', 'Wie geht es dir?'], ['Mama', 'wie es ihr heute geht', 'Wie geht es dir heute?'],
  ['Papa', 'ob ich das Auto haben kann', 'Kann ich das Auto haben?'], ['Papa', 'wann er nach Hause kommt', 'Wann kommst du nach Hause?'], ['Mama', 'wann das Essen fertig ist', 'Wann ist das Essen fertig?'], ['Mama', 'was passiert ist', 'Was ist passiert?'], ['Lena', 'wer morgen kommt', 'Wer kommt morgen?'],
  ['Papa', 'wo mein Ladekabel liegt', 'Wo liegt mein Ladekabel?'], ['Papa', 'ob das Paket da ist', 'Ist das Paket da?'], ['Papa', 'wann er seine Tabletten nimmt', 'Wann nimmst du deine Tabletten?'], ['Lena', 'ob wir morgen kommen sollen', 'Sollen wir morgen kommen?'], ['Lena', 'wie viele Leute kommen', 'Wie viele Leute kommen?'],
  ['Papa', 'ob er mich vom Bahnhof abholt', 'Holst du mich vom Bahnhof ab?'], ['Lena', 'welche Farbe sie mag', 'Welche Farbe magst du?'], ['Papa', 'um wie viel Uhr er kommt', 'Um wie viel Uhr kommst du?'], ['Mama', 'ob ich was mitbringen soll', 'Soll ich was mitbringen?'], ['Papa', 'ob alles gut ist', 'Ist alles gut?'], ['Papa', 'wie lange er noch braucht', 'Wie lange brauchst du noch?'],
];
(async () => {
  const b = await chromium.launch(), c = await b.newContext({ locale: 'de-DE' }), p = await c.newPage(); await c.route(/^https?:/, x => x.abort()); await p.addInitScript(attrappe, {});
  await p.goto('file://' + __dirname + '/seite.html'); await p.waitForTimeout(400);
  const r = await p.evaluate(({ B, Q }) => { const O = self.__orion, t = f => { try { return f() } catch (e) { return 'FEHLER ' + e.message } }; return [...B.map(([a, s, w]) => [t(() => O.botschaft(s, a)), w, s]), ...Q.map(([a, s, w]) => [t(() => O.frageSatz(s, a)), w, s])] }, { B, Q });
  let f = 0; for (const [ist, soll, s] of r) if (ist !== soll) { f++; console.log(`XX ${s}\n   ist:  ${ist}\n   soll: ${soll}`) }
  console.log(`Satzbau: ${r.length - f} richtig, ${f} falsch`); await b.close(); process.exit(f ? 1 : 0)
})();
