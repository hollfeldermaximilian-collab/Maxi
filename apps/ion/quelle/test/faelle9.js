/* Kleine Hilfen für jeden Tag. Mittwoch, 30.12.2026, 14:00. [Satz, soll, Wirkung] */
module.exports = [
  /* Parkplatz */
  ['#neu ⏎ merk dir, dass ich auf parkdeck 3 stehe', 'Gemerkt. Das Auto steht auf parkdeck 3'], ['wo habe ich geparkt', '^Auf parkdeck 3\\. Gemerkt um 14'], ['wo steht mein auto', '^Auf parkdeck 3'],
  ['#neu ⏎ ich habe in der goethestraße geparkt', 'Das Auto steht in der goethestraße'], ['wo ist mein auto', '^In der goethestraße', "O.gedaechtnis.items.filter(g=>/^Auto: /.test(g.text)).length===1"], ['#neu ⏎ mein auto steht hinter dem bahnhof', 'steht hinter dem bahnhof'],
  ['#neu ⏎ ich stehe auf rockmusik', '^null$'], ['#neu ⏎ ich stehe im stau', '^null$'], ['#neu ⏎ mein auto muss morgen in die werkstatt', '^null$'],
  /* im Takt */
  ['#neu ⏎ erinner mich alle zwei stunden ans trinken', 'Trinken: Ich erinnere Sie alle 2 Stunden, zwischen 8 und 22 Uhr\\. Zum ersten Mal um 16 Uhr', "O.erinnerungen.items.some(r=>r.takt===72e5)"],
  ['#neu ⏎ erinnere mich jede stunde daran aufzustehen', 'jede Stunde.*um 15 Uhr'], ['#neu ⏎ erinner mich jede halbe stunde ans lüften', 'jede halbe Stunde'], ['#neu ⏎ erinner mich alle fünf minuten ans atmen', 'Ab fünfzehn Minuten'],
  ['#neu ⏎ hör auf mich ans trinken zu erinnern', 'erinnere ich nicht mehr', "!O.erinnerungen.items.some(r=>r.takt&&/trinken/i.test(r.text))"], ['#neu ⏎ erinner mich jeden tag um acht an meine tabletten', 'Täglich um 8 Uhr|kommt täglich'],
  /* Trinkgeld und Teilen */
  ['#neu ⏎ teile 86 euro durch vier personen mit zehn prozent trinkgeld', '94,60\\s€.*23,65\\s€ pro Person'], ['#neu ⏎ 45 euro plus zehn prozent trinkgeld', '49,50\\s€'], ['#neu ⏎ wie viel trinkgeld gibt man bei 40 euro', 'fünf bis zehn Prozent.*2,00\\s€ bis 4,00\\s€.*42,00\\s€'],
  ['#neu ⏎ teile 90 euro durch drei', '30'], ['#neu ⏎ was zahlt jeder bei 100 euro und drei personen', 'gerundet 33,33\\s€ pro Person'], ['#neu ⏎ 64 euro fünfzig zu dritt', '21,50\\s€ pro Person'], ['#neu ⏎ was sind 15 prozent trinkgeld auf 60 euro', '69,00\\s€'],
  /* Umrechnen */
  ['#neu ⏎ wie viel sind 5 meilen in kilometern', '8,047 Kilometer'], ['#neu ⏎ 180 grad in fahrenheit', '356 Grad Fahrenheit'], ['#neu ⏎ 350 fahrenheit in celsius', '176,7'], ['#neu ⏎ wie viel sind 2 meter in zentimetern', '200 Zentimeter'],
  ['#neu ⏎ 200 gramm mehl in tassen', '1,5|1½'], ['#neu ⏎ wie viel wiegt eine tasse mehl', '130 Gramm Mehl'], ['#neu ⏎ wie viel gramm sind zwei esslöffel zucker', '25 Gramm Zucker'], ['#neu ⏎ eine tasse milch in gramm', '260 Gramm Milch'],
  /* Sonne */
  ['#neu ⏎ wann geht die sonne in berlin unter', 'Heute geht die Sonne in Berlin um 16:0\\d Uhr unter'], ['#neu ⏎ wann geht die sonne in münchen morgen auf', 'Morgen geht die Sonne in München um 8:0\\d Uhr auf'], ['#neu ⏎ wann ist sonnenuntergang in hamburg', 'in Hamburg um 16:\\d\\d|in Hamburg um 16'],
  /* Fokus, Notizen */
  ['#neu ⏎ starte eine fokuszeit von 25 minuten', '25 Minuten Fokus'], ['#neu ⏎ ich brauche eine lernzeit von einer stunde', 'Eine Stunde Fokus|1 Stunde Fokus'], ['#neu ⏎ notiz reifen wechseln lassen ⏎ lies meine notizen vor', 'eifen wechseln'],
];
