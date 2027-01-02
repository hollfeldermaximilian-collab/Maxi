/* Kleine Hilfen für jeden Tag. Mittwoch, 30.12.2026, 14:00. [Satz, soll, Wirkung] */
module.exports = [
  /* Parkplatz */
  ['#neu ⏎ merk dir, dass ich auf parkdeck 3 stehe', 'Gemerkt. Das Auto steht auf parkdeck 3'], ['wo habe ich geparkt', '^Auf parkdeck 3\\. Gemerkt um 14'], ['wo steht mein auto', '^Auf parkdeck 3'],
  ['#neu ⏎ ich habe in der goethestraße geparkt', 'Das Auto steht in der goethestraße'], ['wo ist mein auto', '^In der goethestraße', "O.gedaechtnis.items.filter(g=>/^Auto: /.test(g.text)).length===1"], ['#neu ⏎ mein auto steht hinter dem bahnhof', 'steht hinter dem bahnhof'],
  ['#neu ⏎ ich stehe auf rockmusik', '^null$'], ['#neu ⏎ ich stehe im stau', '^null$'], ['#neu ⏎ mein auto muss morgen in die werkstatt', '^null$'],
  /* im Takt */
  ['#neu ⏎ erinner mich alle zwei stunden ans trinken', 'Trinken: Ich erinnere dich alle 2 Stunden, zwischen 8 und 22 Uhr\\. Zum ersten Mal um 16 Uhr', "O.erinnerungen.items.some(r=>r.takt===72e5)"],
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
  /* so redet man wirklich */
  ['#neu ⏎ mach nen timer auf 7 minuten für die nudeln', '^Nudeln, 7 Minuten'], ['#neu ⏎ stell mir ne erinnerung um sechs an den müll', 'Müll'], ['#neu ⏎ sag mir in 20 minuten bescheid', 'Timer, 20 Minuten', "O.erinnerungen.items.some(r=>r.art==='timer'&&r.dauer===12e5)"], ['#neu ⏎ sag mir um acht bescheid dass die sendung anfängt', 'Sendung anfängt|sendung anfängt'],
  ['#neu ⏎ erinner mich um acht ⏎ wann ist eigentlich ostern 2027', 'Ostern ist am Sonntag, 28'], ['#neu ⏎ erinner mich um acht ⏎ an den müll', 'Müll'], ['#neu ⏎ such mir eine pizzeria in der nähe', 'Google Maps.*„pizzeria'], ['#neu ⏎ gibt es eine apotheke in meiner nähe', '„apotheke'],
  ['#neu ⏎ ich habe keine milch mehr', 'Milch steht auf der Einkaufsliste|Milch .*drauf'], ['#neu ⏎ wir haben kein waschmittel mehr', 'aschmittel'], ['#neu ⏎ ich habe keine lust mehr', '^null$'], ['#neu ⏎ ich habe keine zeit mehr', '^null$'],
  ['#neu ⏎ wie lange muss ein ei kochen', 'hart zehn'], ['#neu ⏎ wie lange muss ein ei kochen ⏎ hart', '^Ei, 10 Minuten'], ['#neu ⏎ wie lange kochen kartoffeln', 'zwanzig Minuten'], ['#neu ⏎ wie lange braucht ein brief nach berlin', '^null$'],
  ['#neu ⏎ erinner mich an mama anrufen wenn ich zuhause bin', 'Standort verfolge ich nicht'], ['#neu ⏎ erinner mich an die wäsche wenn ich zuhause bin ⏎ um sechs', 'Wäsche|wäsche'],
  ['#neu ⏎ wann beginnt die sommerzeit', '28. März 2027.*von zwei auf drei'], ['#neu ⏎ wann ist die nächste zeitumstellung', '28. März 2027'], ['#neu ⏎ wann beginnt die winterzeit', '31. Oktober 2027.*zurück'], ['#neu ⏎ hörst du mir zu', 'Jedes Wort|bin da|deutlich'], ['#neu ⏎ kopfrechnen 17 mal 23', '391'], ['#neu ⏎ mach dich mal kürzer', 'Kürzer|Kurz'],
  ['#neu ⏎ erinner mich jeden montag an den müll ⏎ ich muss in einer stunde los', '^(?!.*um ich muss)'], ['#neu ⏎ erinner mich jeden montag an den müll ⏎ um sieben', 'ontag.*7 Uhr'],
];
