// Wissensbasis des STRIVON-Coach: beantwortet Basisfragen zur App ohne KI.
// Nur echte Funktionen – jeder Link zeigt auf eine vorhandene Ansicht. Einträge mit `needs` erscheinen nur, wenn
// diese Ansichten in der App existieren (has(route)); `web` nur in der Webseiten-Version (standalone).
// Ohne DOM, damit es auch in Node getestet werden kann (tests/coachkb.test.mjs).

/** Text vereinfachen: klein, Umlaute ausgeschrieben, nur Buchstaben/Ziffern, einfache Leerzeichen. */
export function norm(s) {
  return ` ${String(s || '').toLowerCase().replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
}

// keys: [Stichwort, Gewicht]. Ein Stichwort mit Leerzeichen muss als Wortfolge vorkommen, sonst genügt ein Wortanfang.
export const KB = [
  { id: 'safety', prio: 3, title: 'Schmerzen oder Beschwerden',
    keys: [['brustschmerz', 6], ['atemnot', 6], ['ohnmacht', 6], ['schwindel', 4], ['schmerz', 4], ['verletz', 4], ['taub', 3], ['geschwollen', 3], ['schwellung', 3]],
    answer: 'Bei Brustschmerz, Atemnot, Schwindel, Ohnmacht oder starkem, plötzlichem Schmerz: Training sofort abbrechen und ärztliche Hilfe holen – im Notfall 112. Ich bin kein Ersatz für eine ärztliche Untersuchung und stelle keine Diagnosen.',
    links: [] },
  { id: 'overview', title: 'So funktioniert STRIVON',
    keys: [['funktioniert', 3], ['wie geht', 2], ['erklaer', 2], ['ueberblick', 3], ['bedien', 3], ['was kann die app', 4], ['die app', 1], ['app', 1], ['anfangen', 2], ['zurecht', 3], ['neu hier', 3], ['hilfe', 1]],
    answer: 'Unten hast du fünf Reiter: Start zeigt deinen Tag (Training, Essen, Fortschritt und „Dein Start“ mit den nächsten Schritten). Training hat deinen Wochenplan, Sportarten, eigene Workouts und alle Übungen. Essen ist dein Ernährungstagebuch mit Suche, Barcode und Kamera, Wasser und Nahrungsergänzung. Verlauf zeigt alle Einheiten, und unter Freunde trainierst du mit anderen. Mich findest du auf jeder Seite – tipp mich an und frag einfach.',
    links: [['#today', 'Start'], ['#training', 'Training'], ['#nutrition', 'Essen'], ['#history', 'Verlauf'], ['#community', 'Freunde']] },
  { id: 'plan_create', title: 'Trainingsplan erstellen',
    keys: [['trainingsplan', 4], ['neuen plan', 4], ['plan erstell', 4], ['plan mach', 3], ['plan bau', 3], ['erstell', 1], ['plan', 1], ['programm', 2]],
    answer: 'Ich stelle dir ein paar kurze Fragen – Ziel, Tage pro Woche, Zeit, Ausrüstung und Schwerpunkt – und baue daraus einen Plan. Du siehst ihn vorher und übernimmst ihn mit einem Tipp.',
    links: [['#training', 'Zum Training']] },
  { id: 'fatloss', title: 'Abnehmen', plan: 'fatloss',
    keys: [['abnehm', 5], ['abzunehm', 5], ['abspeck', 5], ['gewicht verlier', 5], ['fett verlier', 5], ['fettabbau', 5], ['kilo', 2], ['schlank', 3], ['diaet', 3], ['defizit', 3], ['kalorienziel', 4], ['wie viele kalorien', 4]],
    answer: 'Als Trainingsziel gibt es „Abnehmen“ – sag einfach „Erstelle mir einen Trainingsplan“. Der Plan setzt auf Krafttraining, damit deine Muskeln erhalten bleiben; hast du im Profil eine Ausdauersportart gewählt, kommen Ausdauereinheiten dazu. Fürs Essen wählst du im Reiter Essen über das Zahnrad → „Ziele & Anzeige“ das Ziel „Fett verlieren“: STRIVON berechnet einen Richtwert aus Grundumsatz und Aktivität – rund 15 % unter deinem Bedarf, getrennt für Trainings- und Ruhetage und nie unter deinem Grundumsatz. Gespeichert wird erst, wenn du bestätigst. Unter 18 und bei einem BMI unter 20 schlägt STRIVON kein Kaloriendefizit vor. Diätvorschriften oder medizinische Ratschläge gebe ich nicht.',
    links: [['#nutrition', 'Zum Essen']] },
  { id: 'burned', title: 'Verbrannte Kalorien & Budget',
    keys: [['verbrannt', 5], ['verbrenn', 4], ['anrechn', 5], ['angerechnet', 5], ['aktive energie', 5], ['budget', 4], ['mitess', 4], ['kalorien vom sport', 5], ['sport', 2], ['nachess', 3], ['heisshunger', 4], ['fressattack', 5], ['gesundes defizit', 6], ['defizit', 4]],
    answer: 'Im Reiter Essen zählt, was du dich bewegst, zu deinem Kalorienziel dazu: Ziel 2.000 + 500 Bewegung = 2.500 kcal heute. Gezählt wird die aktive Energie des Tages oder – wenn sie größer ist – die Summe deiner Trainings mit Verbrauch, nie beides: Trainings von der Uhr stecken darin schon drin. Der Ring wird rot, wenn du nah an deinem Budget oder drüber bist; gesperrt wird nichts. Im Defizit gilt als allgemeine Faustregel: 500–700 kcal unter deinem Bedarf – so kommst du ans Ziel ohne Heißhunger-Attacken. Verbrauchswerte von Uhren und Apps sind Schätzungen und eher zu hoch; stockt das Abnehmen, iss nicht jede verbrannte Kalorie wieder auf. Ein- und ausschalten: Essen → Zahnrad → „Ziele & Anzeige“ → „Verbrannte Kalorien anrechnen“.',
    app: { answer: 'Im Reiter Essen zählt, was du dich bewegst, zu deinem Kalorienziel dazu: Ziel 2.000 + 500 Bewegung = 2.500 kcal heute. Gezählt wird die aktive Energie aus Apple Health oder – wenn sie größer ist – die Summe deiner Trainings mit Verbrauch, nie beides: Trainings von der Uhr stecken darin schon drin. Der Ring wird rot, wenn du nah an deinem Budget oder drüber bist; gesperrt wird nichts. Im Defizit gilt als allgemeine Faustregel: 500–700 kcal unter deinem Bedarf – so kommst du ans Ziel ohne Heißhunger-Attacken. Verbrauchswerte von Uhren und Apps sind Schätzungen und eher zu hoch; stockt das Abnehmen, iss nicht jede verbrannte Kalorie wieder auf. Ein- und ausschalten: Essen → Zahnrad → „Ziele & Anzeige“ → „Verbrannte Kalorien anrechnen“.' },
    links: [['#nutrition', 'Zum Essen']] },
  { id: 'plan_why', title: 'Wie dein Plan entsteht',
    keys: [['warum', 3], ['aufgebaut', 3], ['entsteht', 3], ['begruend', 3], ['wie wird mein plan', 4]],
    answer: 'Eine regelbasierte Engine wählt aus über 290 Übungsvarianten, passend zu Ziel, Zeit, Ausrüstung, Erfahrung und Einschränkungen. Unter Training → „Warum?“ siehst du alle Gründe, Annahmen und Kompromisse, bei jedem Tag zusätzlich eine Begründung.',
    links: [['#training', 'Plan ansehen']] },
  { id: 'plan_adjust', title: 'Plan anpassen',
    keys: [['aender', 2], ['uebung', 1], ['anpass', 3], ['ersetz', 3], ['tausch', 3], ['austausch', 3], ['wochentag', 3], ['verschieb', 3], ['bearbeit', 2], ['besetzt', 3], ['alternativ', 2], ['saetze aender', 3], ['uebung hinzu', 3], ['uebung entfern', 3]],
    answer: 'Im Reiter Training öffnest du bei einem Tag „Details & bearbeiten“: dort ersetzt du eine Übung, änderst Sätze, fügst Übungen hinzu oder entfernst sie und legst den Tag auf einen anderen Wochentag. Deine Änderungen werden als neue Planversion gespeichert.',
    links: [['#training', 'Zum Plan']] },
  { id: 'start_training', title: 'Training starten und Sätze eintragen',
    keys: [['training start', 4], ['start', 2], ['training', 1], ['loslegen', 3], ['saetze', 2], ['satz', 2], ['gewicht eintrag', 4], ['wiederholung', 2], ['pause', 2], ['protokoll', 2]],
    answer: 'Tippe im Reiter Training oben auf „Starten“ oder beim Tag im Wochenplan auf ▶. Im Training trägst du je Satz Wiederholungen und Gewicht ein; nach einem Satz läuft der Pausentimer (in den Einstellungen abschaltbar). Beim nächsten Mal siehst du, was du zuletzt geschafft hast.',
    links: [['#training', 'Zum Training']] },
  { id: 'workout_create', needs: ['workout'], title: 'Eigenes Workout und eigene Übungen',
    keys: [['workout', 3], ['eigene uebung', 4], ['uebung erstell', 4], ['uebung anleg', 4], ['vorlage', 2]],
    answer: 'Im Reiter Training unter „Erstellen“: „Workout erstellen“ für deine eigene Übungsfolge mit Sätzen, Wiederholungen und Gewicht, „Übung erstellen“ für eine eigene Übung mit Name und Kategorie – die siehst nur du.',
    links: [['#training', 'Zum Training']] },
  { id: 'library', title: 'Übungen & Technik',
    keys: [['uebungen', 3], ['bibliothek', 4], ['3d', 3], ['ausfuehrung', 3], ['anleitung', 3], ['technik', 3], ['wie macht man', 3]],
    answer: 'Unter Training → Sportarten → Übungen findest du alle Übungen mit Anleitung; die Muskelfigur dreht sich in 3D. Mit dem Technik-Check (Start → Coach) bekommst du grobe Hinweise zu Fotos deiner Ausführung, wenn die KI eingerichtet ist.',
    links: [['#library', 'Übungen']] },
  { id: 'sports', needs: ['sport'], title: 'Sportarten',
    keys: [['sportart', 4], ['laufen', 2], ['radfahren', 3], ['rad', 1], ['gehen', 1], ['joggen', 3], ['ausdauer', 2], ['intervall', 2]],
    answer: 'Im Reiter Training tippst du oben auf „Sportarten“ (z. B. Krafttraining, Laufen, Radfahren, Gehen). Jede Sportart zeigt ihre Pläne, Workouts und deinen Verlauf.',
    links: [['#training', 'Zu den Sportarten']] },
  { id: 'food_log', title: 'Essen eintragen',
    keys: [['essen', 2], ['mahlzeit', 3], ['kalorien', 3], ['kcal', 3], ['lebensmittel', 3], ['barcode', 4], ['scann', 3], ['ernaehrung', 2], ['fruehstueck', 2], ['makro', 2], ['protein', 1], ['track', 1], ['eintrag', 1], ['trag', 1]],
    answer: 'Im Reiter Essen tippst du auf das grüne + (rechts unten) oder bei einer Mahlzeit auf +. Dann suchst du ein Lebensmittel oder nimmst die Kamera – für Barcode, Nährwerttabelle oder ein Foto vom Essen. Findet die Suche nichts, kannst du es selbst anlegen oder von der KI auswerten lassen. Oben siehst du Kalorien, Makros und die letzten Tage.',
    links: [['#nutrition', 'Zum Essen']] },
  { id: 'water', title: 'Wasser',
    keys: [['wasser', 4], ['trink', 3]],
    answer: 'Im Reiter Essen tippst du in der Wasser-Leiste auf „+250 ml“ (oder „−“ zum Korrigieren). Antippen der Anzeige öffnet weitere Mengen. Dein Tagesziel änderst du in den Essen-Einstellungen.',
    links: [['#nutrition', 'Zum Essen']] },
  { id: 'supps', title: 'Nahrungsergänzung & Erinnerungen',
    keys: [['nahrungsergaenz', 4], ['supplement', 4], ['kreatin', 4], ['vitamin', 3], ['omega', 3], ['magnesium', 3], ['erinner', 3], ['benachrichtig', 3]],
    answer: 'Im Reiter Essen unter „Nahrungsergänzung“ auf „Einrichten“: Einträge anlegen (z. B. Kreatin, 5 g) und jeden Tag abhaken. Mit der Glocke stellst du eine Erinnerung aufs Handy ein – Uhrzeit und Wochentage wählst du selbst. Sie kommt nur, wenn du an dem Tag noch nicht abgehakt hast.',
    links: [['#nutrition', 'Zum Essen']] },
  { id: 'beginner', title: 'Einstieg ins Krafttraining', plan: 'general', level: 'beginner',
    keys: [['anfaenger', 5], ['einsteiger', 5], ['beginner', 4], ['neuling', 4], ['noch nie', 3], ['erstes mal', 3], ['wie fange', 4]],
    answer: 'Für den Start: 2–3 Ganzkörper-Einheiten pro Woche, je Übung 2–3 Sätze mit 8–12 Wiederholungen und immer 2–3 Wiederholungen Reserve. Technik vor Gewicht – Anleitungen findest du unter Training → Übungen. Lieber 30 Minuten regelmäßig als selten lang.',
    links: [['#library', 'Übungen']] },
  { id: 'progress', title: 'Wann das Gewicht steigern',
    keys: [['steiger', 4], ['progression', 5], ['mehr gewicht', 4], ['schwerer', 3], ['erhoeh', 2], ['plateau', 4], ['stagnier', 4]],
    answer: 'Doppelte Progression: Bleib in deinem Wiederholungsbereich, z. B. 8–12. Schaffst du in allen Sätzen sauber das obere Ende und hättest noch 1–2 Wiederholungen übrig, nimm beim nächsten Mal etwas mehr Gewicht (z. B. 2,5 kg an der Langhantel oder die nächste Kurzhantel) und starte wieder unten im Bereich. Im Training siehst du bei jeder Übung, was du zuletzt geschafft hast.',
    links: [['#training', 'Zum Training']] },
  { id: 'short', title: 'Wenig Zeit oder müde',
    keys: [['wenig zeit', 5], ['weniger zeit', 5], ['keine zeit', 5], ['muede', 4], ['erschoepft', 4], ['schlecht geschlafen', 4], ['kuerzer', 3]],
    answer: 'Auf Start tippst du bei deinem heutigen Training auf „Heute anpassen“ und dann auf „Weniger Zeit“: Du wählst 15, 20, 30 oder 40 Minuten und STRIVON kürzt die Einheit nachvollziehbar – der Kern bleibt, dein Plan ändert sich nicht. Dort findest du auch „Heute auslassen“ und „Auf morgen verschieben“. Sehr müde? Lieber leicht trainieren oder bewusst Pause machen.',
    links: [['#today', 'Zu Start']] },
  { id: 'doms', title: 'Muskelkater',
    keys: [['muskelkater', 6], ['kater', 3]],
    answer: 'Leichter Muskelkater ist normal, besonders am Anfang. Lockere Bewegung tut gut; die betroffenen Muskeln trainierst du wieder, wenn der Kater weitgehend weg ist. Stechende oder sehr starke Schmerzen sind kein Muskelkater – dann abbrechen und ärztlich abklären lassen.',
    links: [] },
  { id: 'rest', title: 'Ruhetage',
    keys: [['ruhetag', 5], ['regeneration', 4], ['erholung', 2], ['jeden tag trainier', 5], ['taeglich trainier', 5], ['pause mach', 3]],
    answer: 'Ruhetage gehören zum Plan: Stärker wirst du in der Erholung. Schlaf gut, iss genug und beweg dich locker – Spazierengehen oder Mobility passt. Wie viele Trainingstage pro Woche du willst, legst du beim Erstellen des Plans fest.',
    links: [] },
  { id: 'motivation', title: 'Motivation',
    keys: [['motivation', 5], ['keine lust', 5], ['motivier', 4], ['faul', 3], ['aufgeben', 4], ['durchhalten', 4]],
    answer: 'Jeder Satz zählt – heute nur 10 Minuten sind mehr als null. Plane feste Tage und halte die Einheiten so kurz, dass sie in deinen Alltag passen; spontan hilft „Heute anpassen“ → „Weniger Zeit“ auf Start. Im Verlauf siehst du, wie viel du schon geschafft hast.',
    links: [['#history', 'Zum Verlauf']] },
  { id: 'health', needs: ['health'], title: 'Schlaf, Ruhepuls & Erholung',
    keys: [['schlaf', 3], ['hrv', 5], ['ruhepuls', 5], ['erholung', 2], ['bereitschaft', 4], ['recovery', 4], ['gesundheit', 4]],
    answer: 'Unter Gesundheit trägst du Schlaf, Ruhepuls, HRV und wie bereit du dich fühlst ein – oder übernimmst Werte aus verbundenen Diensten. Einen Wert aus deinen Daten zeigt STRIVON erst, wenn genug Daten für deine persönliche Basis da sind; vorher wäre er geraten.',
    links: [['#health', 'Gesundheit']] },
  { id: 'calendar', title: 'Kalender & Trainingszeiten',
    keys: [['kalender', 5], ['termin', 3], ['uhrzeit', 3], ['trainingszeit', 5], ['morgen trainier', 3]],
    answer: 'Auf Start unter „Planen“ → „Kalender“ siehst du geplante und erledigte Einheiten; unter „Planen“ → „Trainingszeiten“ legst du Uhrzeiten je Wochentag fest. Das heutige Training verschiebst du auf Start mit „Heute anpassen“ → „Auf morgen verschieben“.',
    links: [['#calendar', 'Kalender']] },
  { id: 'ai', title: 'KI & deine Daten',
    keys: [[' ki ', 4], ['kuenstlich', 4], ['claude', 4], ['anthropic', 5], [' ai ', 3]],
    answer: 'Fragen zur App und Trainingspläne beantworte ich ohne KI. Essensfotos und Nährwerttabellen erkennt die iPhone-App direkt auf dem Gerät – diese Fotos verlassen es nicht. Nur wenn du eine KI-Funktion nutzt (z. B. freie Fragen hier oder „Genauer mit KI“), gehen dein Text bzw. Foto und die nötigen Angaben an Anthropic (Claude). STRIVON speichert keine Inhalte deiner KI-Anfragen. Die KI gibt Schätzungen und Tipps, keine Diagnosen.',
    links: [['#privacy', 'Datenschutz & Daten']] },
  { id: 'style', title: 'Coach-Stil',
    keys: [['coach stil', 5], ['stil', 3], ['strenger', 4], ['lockerer', 4], ['sachlicher', 4], [' ton ', 3]],
    answer: 'Meinen Ton wählst du in der Coach-Ansicht über „Stil“: Locker, Streng oder Sachlich. Das ändert nur, wie ich rede – nie Zahlen, Fakten oder Sicherheitsregeln.',
    links: [['#coach', 'Coach-Ansicht']] },
  { id: 'history', title: 'Verlauf & Fortschritt',
    keys: [['verlauf', 4], ['alte training', 4], ['letzte training', 3], ['bestleistung', 4], ['rekord', 3], ['statistik', 3], ['fortschritt', 3], ['analyse', 3], [' pr ', 2]],
    answer: 'Im Reiter Verlauf stehen alle deine Einheiten; tippe eine an für Details. Unter Training → Fortschritt → Analyse siehst du Muskelreiz, Volumen und Bestleistungen.',
    links: [['#history', 'Zum Verlauf'], ['#analysis', 'Analyse']] },
  { id: 'friends', title: 'Freunde & Community',
    keys: [['freund', 4], ['community', 4], ['challenge', 4], ['teilen', 2], ['gemeinsam', 2], ['mitglied', 2]],
    answer: 'Im Reiter Freunde trittst du der Community mit einem Anzeigenamen bei. Dann findest du Mitglieder, schickst Freundschaftsanfragen und machst bei Challenges mit. Was du teilst, entscheidest du selbst.',
    links: [['#community', 'Zu den Freunden']] },
  { id: 'account', title: 'Konto & deine Daten',
    keys: [['konto', 3], ['daten', 2], ['anderen geraet', 3], ['neuen geraet', 3], ['mehreren geraet', 3], ['geraetewechsel', 3], ['synchron', 3], ['datenschutz', 3], ['sicher', 2], ['passwort', 3], ['abmeld', 3], ['export', 3], ['loesch', 2]],
    answer: 'Deine Daten liegen in deinem STRIVON-Konto auf unserem Server und sind auf jedem Gerät da, an dem du angemeldet bist. Sie werden nicht weitergegeben. Konto, Abmelden und Konto löschen findest du unter Profil → Konto, alles exportieren unter Profil → Datenschutz & Daten.',
    links: [['#konto', 'Konto'], ['#privacy', 'Datenschutz & Daten']] },
  { id: 'install', web: true, app: null, needs: ['install'], title: 'App auf dem Handy',
    keys: [['installier', 4], ['home bildschirm', 4], ['homebildschirm', 4], ['app store', 4], ['iphone', 2], ['android', 2], ['handy', 1]],
    answer: 'STRIVON brauchst du nicht aus dem App Store: Auf dem iPhone öffnest du die Seite in Safari, tippst auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Auf Android geht es über das Menü in Chrome. Die Anleitung Schritt für Schritt findest du unter „App auf dem Handy“.',
    links: [['#install', 'Anleitung']] },
  { id: 'applehealth', appOnly: true, needs: ['applehealth'], title: 'Apple Health',
    keys: [['apple health', 5], ['health', 2], ['apple watch', 4], ['watch', 2], ['schritte', 3], ['schlaf', 2], ['puls', 2]],
    answer: 'Unter Profil → „Fortschritt & Gesundheit“ → „Apple Health“ tippst du einmal auf den Knopf; iOS fragt dich dann, welche Werte STRIVON lesen darf (z. B. Schritte, Schlaf, Ruhepuls, Gewicht, Trainings). Danach holt die App neue Werte beim Öffnen selbst.',
    links: [['#applehealth', 'Apple Health']] },
  { id: 'connections', needs: ['verbindungen'], title: 'Apps & Geräte verbinden',
    keys: [['strava', 5], ['garmin', 5], ['polar', 5], ['fitbit', 5], ['oura', 5], ['whoop', 5], ['withings', 5], ['verbind', 3], [' uhr ', 2]],
    answer: 'Unter Profil → „Fortschritt & Gesundheit“ → „Apps & Geräte“ siehst du, welche Dienste eingerichtet sind, und verbindest sie mit deiner Bestätigung.',
    app: { answer: 'Unter Profil → „Fortschritt & Gesundheit“ → „Apps & Geräte“: Garmin, Polar, Oura, WHOOP & Co. kommen in der App über Apple Health – zwei kurze Schritte. Ist eine direkte Verbindung eingerichtet, verbindest du sie dort mit einem Tipp.' },
    links: [['#verbindungen', 'Verbindungen']] },
  { id: 'settings', title: 'Einstellungen',
    keys: [['einstellung', 3], ['dunkel', 3], ['hell', 2], ['design', 3], ['einheit', 3], [' lb ', 3], ['pfund', 3], ['modul', 3], ['dark mode', 4]],
    answer: 'Tippe auf Start oben rechts auf deinen Buchstaben (Profil) und dann auf „Einstellungen“: Darstellung (Dunkel, Hell, wie System), Training, Einheiten & Studio (kg/lb, km/mi, Stange, Scheiben) sowie Bereiche & Coach (Bereiche ein- und ausschalten).',
    links: [['#einstellungen', 'Einstellungen']] },
  { id: 'free', title: 'Kostenlos',
    keys: [['premium', 5], ['abo', 4], ['kosten', 3], ['kostet', 3], ['preis', 3], ['bezahl', 3], ['gratis', 3], ['kostenlos', 3], ['kaufen', 3], ['gutschein', 4], ['code', 2]],
    answer: 'STRIVON ist komplett kostenlos – Training, Essen, Freunde und der Coach. Es gibt kein Abo und nichts zu kaufen. Hast du einen Testcode bekommen, meldest du dich damit auf der Anmelde-Seite unter „Mit Testcode anmelden“ an.',
    links: [] },
  { id: 'coach_self', title: 'Wer ist Strivon?',
    keys: [['wer bist du', 5], ['was kannst du', 5], ['wie heisst du', 5], ['dein name', 4], ['panther', 4], ['coach', 1], ['strivon coach', 3]],
    answer: 'Ich bin Strivon – ein muskulöser schwarzer Panther mit grünem Stirnband und dein STRIVON-Coach. Ich erkläre dir die App, baue dir einen Trainingsplan und gebe dir Tipps. Wenn die KI eingerichtet ist, beantworte ich auch freie Trainingsfragen und schlage Änderungen am Plan vor – übernommen wird nur, was du bestätigst. Diagnosen stelle ich keine.',
    links: [] },
  { id: 'coach_hide', title: 'Coach ausblenden oder verschieben',
    keys: [['ausblend', 4], ['verstecke', 4], ['nervt', 3], ['position', 3], ['oben rechts', 4], ['unten links', 4], ['woanders', 2]],
    answer: 'In den Coach-Einstellungen (Zahnrad im Coach) oder unter Profil → Einstellungen → Bereiche & Coach: „Coach anzeigen“ ausschalten oder den Platz wählen – unten links oder oben rechts.',
    links: [['#einstellungen-bereiche', 'Bereiche & Coach']] },
  { id: 'tour', title: 'Einführung',
    keys: [['einfuehrung', 5], ['tour', 5], ['rundgang', 5], ['zeig mir', 3], ['nochmal zeigen', 4]],
    answer: 'Die Einführung kannst du dir jederzeit noch einmal ansehen: Profil → Einstellungen → Bereiche & Coach → „Einführung nochmal ansehen“.',
    links: [['#einstellungen-bereiche', 'Bereiche & Coach']] },
  { id: 'hello', title: 'Hallo',
    keys: [[' hallo ', 3], [' hi ', 3], [' hey ', 3], [' servus ', 3], [' moin ', 3], ['guten morgen', 3], ['guten tag', 3], ['guten abend', 3]],
    answer: 'Hey! Schön, dass du da bist. Worum geht’s – dein Training, dein Plan, Essen oder etwas in der App?',
    links: [] },
  { id: 'thanks', title: 'Danke',
    keys: [[' danke ', 3], ['dankeschoen', 3], [' merci ', 3]],
    answer: 'Sehr gern! Wenn noch was ist – tipp mich einfach an.',
    links: [] }
];

/** Einträge, die es in dieser App gibt. opts: { has(route) → bool, web: bool, app: bool (iOS-App) }
 *  In der iOS-App ersetzt e.app einzelne Felder (z. B. die Antwort); e.app === null blendet den Eintrag aus, e.appOnly zeigt ihn nur dort. */
export function available(opts = {}) {
  const has = opts.has || (() => true);
  return KB.filter(e => (!e.web || opts.web !== false) && !(opts.app && e.app === null) && !(e.appOnly && !opts.app) && (e.needs || []).every(r => has(r)))
    .map(e => (opts.app && e.app ? { ...e, ...e.app, app: undefined } : e));
}

/** Passendster Eintrag zu einer Frage oder null. Liefert { entry, score }. */
export function matchKB(text, opts = {}) {
  const t = norm(text);
  const words = t.trim().split(' ').filter(Boolean);
  let best = null;
  for (const e of available(opts)) {
    let score = 0;
    for (const [k, w] of e.keys) {
      const nk = norm(k).trim();
      // ' wort ' = genau dieses Wort · 'zwei worte' = Wortfolge (letztes Wort als Anfang) · sonst Wortanfang
      const hit = k.startsWith(' ') ? words.includes(nk) : nk.includes(' ') ? t.includes(` ${nk}`) : words.some(x => x.startsWith(nk));
      if (hit) score += w;
    }
    if (!score) continue;
    score += e.prio || 0;
    if (!best || score > best.score) best = { entry: e, score };
  }
  return best && best.score >= (opts.min ?? 3) ? best : null;
}

/** Ist das eine Bitte um einen neuen Trainingsplan? */
export function isPlanRequest(text) {
  const t = norm(text);
  if (/ (warum|wieso|weshalb) /.test(t)) return false;
  return /trainingsplan|(neue[nrms]?|eine[nm]?|mir) (\w+ )?plan|plan (erstell|mach|bau|schreib|generier|zusammen)|(erstell|mach|bau|schreib)\w* (\w+ ){0,3}plan/.test(t);
}

// Muskel-Schwerpunkte aus freiem Text (IDs wie im Plan-Generator)
const FOCUS_WORDS = [
  [/brust|bankdr/, ['chest']], [/ruecken|lat|klimmz/, ['back']], [/schulter/, ['shoulders']], [/bizeps/, ['biceps']], [/trizeps/, ['triceps']],
  [/\barme?n?\b/, ['biceps', 'triceps']], [/bauch|core|rumpf|sixpack/, ['core']], [/\bpo\b|gesaess|glute/, ['glutes']],
  [/beine?n?\b|oberschenkel|squat|kniebeug/, ['quads', 'hamstrings']], [/wade/, ['calves']]
];
/** Schwerpunkte aus einem Satz, z. B. „Plan mit Fokus Rücken und Schultern“ → ['back','shoulders'] (höchstens 3). */
export function focusFromText(text) {
  const t = norm(text), out = [];
  for (const [re, ids] of FOCUS_WORDS) if (re.test(t)) for (const id of ids) if (!out.includes(id)) out.push(id);
  return out.slice(0, 3);
}

// Trainingsziel aus freiem Text (Schlüssel wie GOALS in core/plan.js)
const GOAL_WORDS = [[/abnehm|abspeck|fett|gewicht verlier|schlank|kilo/, 'fatloss'], [/muskelaufbau|muskeln? aufbau|masse|hypertroph|muskulos|muskeln/, 'hypertrophy'],
  [/kraft|staerker|maximalkraft/, 'strength'], [/hybrid/, 'hybrid'], [/ausdauer|kondition|laufen|marathon/, 'endurance'], [/fit (werden|bleiben)|fitness|gesund/, 'general']];
/** z. B. „Plan zum Abnehmen“ → 'fatloss'; null, wenn kein Ziel genannt ist. */
export function goalFromText(text) {
  const t = norm(text);
  for (const [re, g] of GOAL_WORDS) if (re.test(t)) return g;
  return null;
}

/** Kurzfassung für die KI: nur Fakten über die App, damit sie nichts Falsches erzählt. */
export function kbContext(opts = {}) {
  return available(opts).map(e => `- ${e.title}: ${e.answer}`).join('\n');
}
