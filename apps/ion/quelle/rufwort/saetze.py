"""Was als „Hey Ion“ gilt und was nicht. Lautschrift nach IPA, damit alle Stimmen dieselben Aussprachen üben."""

# Aussprachen mit Gewicht: deutsch I-on, zusammengezogen Jon, englisch Ei-on
HEY = [('hˈeɪ', 40), ('hˈɛɪ', 22), ('heɪ', 14), ('hˈeː', 8), ('hˈæɪ', 5), ('hɛɪ', 5), ('hˈaɪ', 6)]
ION = [('ˈiːɔn', 30), ('iˈoːn', 9), ('ˈɪoːn', 9), ('ˈiːoːn', 8), ('ˈiːɔːn', 5), ('jˈɔn', 7), ('jˈoːn', 7), ('ˈaɪɔn', 12), ('ˈaɪən', 5), ('ˈaɪɒn', 5), ('ˈiːɒn', 5)]
TRENNER = [(' ', 82), (', ', 14), ('', 4)]
SCHLUSS = [('', 30), ('.', 25), ('!', 25), ('?', 20)]
# für Stimmen, die nur Buchstaben kennen
GESCHRIEBEN = ['Hey Ion', 'Hey, Ion', 'Hey Ion!', 'Hey Ion?', 'Hey Ion.', 'Hey I-on', 'Hey Iohn', 'Hey Iion', 'Hey Ei-on', 'Hey Eion', 'Hey Aion', 'He Ion', 'Hei Ion', 'Hey Jon']

# Namen nach „hey“: links zum Üben, rechts nur zum Prüfen
NAMEN = """Jonas Jan Johnny Johannes Johann Jonathan Joel Jona Joshua Josef Jule Julia Julian Julius Jürgen Jörg Jannik Janina Jasmin Jens Jette Leon Leo Leonie Lea Liam Lina Linus Lion Lian Luis
Luisa Lukas Luka Lena Marion Mario Maria Marlon Simon Timon Noah Theo Elias Emil Emma Mia Ida Ina Ivo Ivan Ilja Inga Ines Isabel Aaron Alina Anton Anna Arno Axel Ben Björn Clara Daniel David Dennis
Dion Elon Erik Eva Fabian Felix Finn Florian Georg Gideon Greta Hannah Hans Heiko Henri Jim Kai Karim Kian Kevin Kilian Konstantin Kim Malte Marie Max Mehmet Miriam Moritz Nico Nina Niklas Nils Ole
Paul Peter Philipp Pia Raphael Robin Ron Samuel Sandra Sarah Sascha Sebastian Sophie Stefan Sven Till Tim Tobias Tom Uwe Valentin Vincent Yannik Yasin Zoe Siri Google Alexa Claude Jarvis""".split()
NAMEN_PRUEF = """Jonte Janosch Jochen Joachim Joana Jolina Leopold Leonard Levi Lennard Liane Iris Irina Igor Isa Ismael Arian Adrian Bastian Christian Damian Damon Edison Jason Janis Milan Milon Nathan Nora
Olivia Oskar Ramon Rihanna Simeon Tristan Viola Yvonne Yunus Zeno Fiona Frieda Carla Bruno Enes Helena Klara Ludwig Magda""".split()

HART = """hey John|hey John, was geht|hey ihr|hey ihr da|hey ihr beiden|hey, ich|hey, ich hab eine Frage|hey, in echt|hey ja|hey jo|hey jetzt|hey ja und|hey jo Mann|hey komm|hey du|hey Leute|hey schon|hey, schon gut
hey schön|hey und|hey ohne|hey oh nein|hey an|hey wie geht's|hey was geht|hey warte|hey nein|hey hör auf|hey stopp|hey guck mal|hey Moment|hey Mann|hey Alter|hey Digga|hey Bro|hey Jungs|hey Mädels|hey Opa|hey Oma
hey Mama|hey Papa|hey immer|hey ist|hey im Ernst|hey, ist hier noch frei|hey, ihr seid zu laut|hey, ich komme gleich|hey, in der Pause|hey Leon, hast du die Hausaufgaben|hey Jonas, warte mal|hey, ja klar|hey, jeder weiß das
hey, übrigens|hey, eigentlich|hey, also|hey, einen Moment|hey, einen Ion|hey, eine Million|hey, ein Stadion|hey|hey hey|hey, hey hey|Ion|Ion, wie ist das Wetter|Ionen|ein Ion|das Ion|bei Ion|bei Ionen|zwei Ionen|drei Ionen
Blei-Ionen|freie Ionen|mit Ion|von Ion|frag Ion|Natrium-Ion|Chlorid-Ion|Calcium-Ionen|Anion|Kation|Kationen und Anionen|Region|Religion|Union|Million|Millionen|Pension|Stadion|Station|Nation|Aktion|Funktion|Position|Version
Vision|Mission|Emotion|Portion|Spion|Legion|Skorpion|Kommunion|Diskussion|Explosion|Information|Situation|Lektion|Rebellion|Bataillon|Medaillon|Neon|Nylon|schon|davon|wovon|hiervon|Telefon|Mikrofon|Balkon|Ballon|Beton
Karton|Pardon|Saison|okay|okay, schon|okay, Jonas|okay, ja|okay, ich|okay, und|Idee|Idee schon|Café|Kaffee|Allee|Schnee|Tee|geh schon|geh jetzt|seh ich|steh auf|he|he du|heh|hä|hä, wie|Heu|heute|heute schon|heiß|heißt es|Hai
Haie|Heinz|Heiko|Hei|High Five|Heino|hi|hi Tom|hi John|hi Leute|hi Leon|hallo|hallo zusammen|hallo John|hallo Leon|ich habe mit Ion geredet|gestern hat Ion gesagt|Ion hat das gemacht|das weiß Ion|sag das Ion|was macht Ion
ob Ion das kann|für Ion|und Ion|dein Ion|kein Ion|sein Ion|klein Ion|Champion|hey Champion|hey Kollege|hey Schatz|hey Süße|hey Fans|hey Freunde|hey Nachbar|hey Boss|hey Chef|hey Coach|hey Doc|hey Dad|hey Mom|hey guys|hey man
hey there|hey you|hey Joe|hey Jude|hey Johnny|hey Jenny|hey jemand|hey jaja|hey jawohl|hey Julia, hör mal|hey, Union gegen Bayern|hey, Religion fällt aus|hey, Physik ist aus|hey, Ionenbindung|hey, Chemie""".replace('\n', '|').split('|')
HART_PRUEF = """hey John, hast du kurz Zeit|hey ihr zwei|hey, ihr da hinten|hey Jungs, los|hey, ich bin's|hey, im Garten|hey, joggen wir|hey, johlt nicht so|hey, yes|hey, jein|hey, wohin|hey, schon wieder|hey, oh|hey, er kommt|hey, er ist da
hey, eben|hey, irgendwie|hey, immerhin|hey, Igel|hey, Iglu|hey, Iphone|hey, Ironman|hey, eilig|hey, Eisen|hey, Eier|hey, Eigentor|hey, einer noch|bei Jonas|bei Johann|zwei Millionen|drei Stationen|frei schon|Blei und Ionen
Kalium-Ion|Kupfer-Ionen|Hydroxid-Ion|ein positives Ion|das negative Ion|mit Ion geredet|Religion und Ethik|Pension am See|Portion Pommes|Kommission|Passion|Ration|Tradition|Produktion|Revolution|okay Jonte|okay, in Ordnung|okay, Iris
geht schon|steht schon|heh, ihr|he, John|hi, Jonas|hi, ihr Lieben|hallo Jan|hallo Ina|Hawaii|Shanghai|vorbei schon|dabei schon|dabei, Jonas|vorbei, John|sei jo|neu schon|Neujahr|Bio und Chemie|Trio|Radio|Studio|Audio|Video|Ohio
hey Trio|hey Radio|hey Video|hey Theo, komm|hey Leon, lauf|hey Lion|hey Noah, hier|hey Simon says|hey Aaron, los|hey Elon Musk|hey ya|hey yo|hey yo, was geht|hey Joni|hey Yoda|hey Jogi""".replace('\n', '|').split('|')

UNTERRICHT = """Schlagt bitte das Buch auf Seite vierundsiebzig auf.|Ein Ion ist ein elektrisch geladenes Teilchen.|Wer kann mir sagen, was ein Kation ist?|Natrium gibt ein Elektron ab und wird zum Ion.|Bei Ionen unterscheiden wir Kationen und Anionen.
Die Ionenbindung hält das Salz zusammen.|Hey, seid mal leise da hinten.|Hey, gib mir meinen Stift zurück.|Leon, hast du die Hausaufgaben dabei?|Herr Schneider, darf ich auf die Toilette?|Frau Weber, ich habe die Aufgabe nicht verstanden.
Kannst du mir mal den Radiergummi geben?|In der Pause gehen wir zum Kiosk.|Ich habe gestern bis Mitternacht gezockt.|Hey, kommst du heute mit ins Freibad?|Das ist doch voll unfair, ich war zuerst dran.|Morgen schreiben wir eine Arbeit in Mathe.
Die Lösung von Aufgabe drei ist zwölf.|Jonas hat schon wieder sein Heft vergessen.|Wie viele Protonen hat ein Chloratom?|Zwei Ionen ziehen sich an, wenn sie entgegengesetzt geladen sind.|Hey Leute, die Stunde fällt aus!|Ich glaube, es regnet gleich.
Mach bitte das Fenster zu.|Wann kommt der Bus nach Hause?|Hast du das neue Video schon gesehen?|Wir treffen uns um vier am Bahnhof.|Was gibt es heute Mittag zu essen?|Kannst du mir bei Physik helfen?|Der Ball liegt im Tor.
Das Spiel endete eins zu eins.|Die Regierung hat ein neues Gesetz beschlossen.|Im Stadion waren fünfzigtausend Menschen.|Die Union fordert eine Diskussion über die Pension.|Eine Million Euro hat die Station gekostet.|Ja, ich komme gleich.
Nein, das habe ich nicht gesagt.|Hallo, hier ist der Pizzaservice.|Guten Morgen, haben Sie gut geschlafen?|Bitte nehmen Sie im Wartezimmer Platz.|Hey, das ist mein Platz.|Hey, Moment mal, so geht das nicht.|Mama, wo ist mein Ladekabel?
Papa, kannst du mich abholen?|Das Handy lädt schon seit einer Stunde.|Die Musik ist viel zu laut.|Kommt jemand mit in die Stadt?|Der Zug hat zehn Minuten Verspätung.|Ich nehme einen Döner mit allem und scharf.|Er wohnt jetzt in Hannover.
Ihr müsst euch beeilen.|Ich habe mit Ion über das Wetter geredet.|Ion kann auch Musik abspielen.|Hast du Ion schon ausprobiert?|Ja, John hat gestern angerufen.|Hey, ist alles in Ordnung bei dir?|Hey, ich wollte dich noch was fragen.""".replace('\n', '|').split('|')
UNTERRICHT_PRUEF = """Heute besprechen wir den Aufbau der Atome.|Das Calcium-Ion ist zweifach positiv geladen.|Ionen leiten in der Schmelze den Strom.|Hey, hör endlich auf zu reden.|Hey, wo ist denn mein Rucksack?|Leonie und Johannes gehen bitte vor die Tür.
Wer hat die Kreide weggenommen?|Bitte tragt euch in die Liste ein.|Die Religion der alten Griechen kannte viele Götter.|Wie heißt die Hauptstadt von Slowenien?|Hey, schreib mir die Lösung nachher.|Ich hatte gestern schon eine Diskussion mit ihm.
Der Beamer funktioniert wieder nicht.|Kannst du das bitte noch einmal erklären?|Wir haben noch fünf Minuten Zeit.|Hey Jungs, wer spielt mit Basketball?|Das war eine richtig gute Aktion.|Ich verstehe die Funktion nicht.|Setzt euch bitte hin und seid ruhig.
Morgen ist schulfrei, oder?|Er hat Ion gefragt und keine Antwort bekommen.|Jon und Jan sind Brüder.|Bei uns gibt es heute Nudeln.|Der Vulkan ist vor drei Millionen Jahren entstanden.|Hey, eigentlich wollte ich früher gehen.""".replace('\n', '|').split('|')

# was nach dem Rufwort kommt
BEFEHLE = """wie ist das Wetter heute?|ruf Papa an.|stell einen Timer auf zehn Minuten.|was steht heute an?|schreib Mama, dass ich später komme.|spiel Musik.|wie spät ist es?|wann fährt der nächste Bus?|erinnere mich um acht an den Müll.
was ist die Hauptstadt von Peru?|mach das Licht aus.|lies meine Nachrichten vor.|bleib dran.|hilf mir bei Mathe.|was ist ein Ion?|trag morgen um drei Zahnarzt ein.|stopp.|weiter.|wie viel ist siebzehn mal vier?|such mir ein Rezept.""".replace('\n', '|').split('|')
