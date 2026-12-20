// Skill-Wege: Schritt-für-Schritt-Progressionen zu Körpergewichts-Skills.
// Eigene Fachtexte. Jede Stufe nennt Übungen aus dem Katalog, ein messbares Kriterium zum Aufsteigen
// und ein Übungsschema für „Jetzt üben“. Kriterium: { type: 'reps'|'time', value, sets } – in einer Einheit erreicht.

const R = (value, sets = 3) => ({ type: 'reps', value, sets });
const T = (value, sets = 3) => ({ type: 'time', value, sets });
const reps = (n, lo, hi, rest = 120) => Array.from({ length: n }, () => ({ type: 'work', reps: [lo, hi], rest, unit: 'reps' }));
const secs = (n, lo, hi, rest = 90) => Array.from({ length: n }, () => ({ type: 'work', reps: [lo, hi], rest, unit: 'sec' }));

export const SKILL_PATHS = [
  {
    id: 'pull_up', name: 'Erster Klimmzug', icon: 'dumbbell', equipment: ['pullup_bar'],
    goal: 'Ein sauberer Klimmzug aus dem ruhigen Hang, Kinn über die Stange – und danach mehrere.',
    intro: 'Klimmzüge scheitern selten an den Armen, sondern an Griffkraft, Schulterblattkontrolle und Kraft im oberen Rücken. Diese Stufen bauen genau das nacheinander auf. Übe 2–3× pro Woche mit mindestens einem Tag Pause dazwischen.',
    steps: [
      { id: 'hang', title: 'Hängen lernen', variants: ['dead_hang'], criterion: T(30), criterionText: '3 × 30 s ruhig hängen',
        how: 'Schulterbreit greifen, Arme lang, Schultern leicht aktiv nach unten ziehen. Ruhig atmen, nicht schaukeln.',
        practice: [{ variant_id: 'dead_hang', sets: secs(3, 20, 30) }] },
      { id: 'scap', title: 'Schulterblätter steuern', variants: ['scap_pull_up'], criterion: R(10), criterionText: '3 × 10 Schulterblatt-Klimmzüge',
        how: 'Im Hang nur die Schulterblätter nach unten und zusammen ziehen, Arme bleiben gestreckt. Der Körper hebt sich ein paar Zentimeter.',
        practice: [{ variant_id: 'scap_pull_up', sets: reps(3, 6, 10, 90) }, { variant_id: 'inverted_row_bar', sets: reps(3, 8, 12, 90) }] },
      { id: 'row', title: 'Kraft im oberen Rücken', variants: ['inverted_row_bar', 'inverted_row_trx', 'inverted_row_rings'], criterion: R(12), criterionText: '3 × 12 umgekehrtes Rudern',
        how: 'Körper gerade wie ein Brett, Brust zur Stange ziehen. Je flacher der Körper, desto schwerer.',
        practice: [{ variant_id: 'inverted_row_bar', sets: reps(3, 8, 12, 90) }, { variant_id: 'pull_up_hold', sets: secs(3, 10, 20) }] },
      { id: 'hold', title: 'Oben halten', variants: ['pull_up_hold'], criterion: T(15), criterionText: '3 × 15 s Kinn über der Stange halten',
        how: 'Mit Kasten oder Sprung in die obere Position, Kinn über der Stange, Ellbogen eng. So lange halten wie sauber möglich.',
        practice: [{ variant_id: 'pull_up_hold', sets: secs(3, 10, 20) }, { variant_id: 'scap_pull_up', sets: reps(2, 8, 10, 90) }] },
      { id: 'negative', title: 'Langsam ablassen', variants: ['pull_up_negative'], criterion: R(5), criterionText: '3 × 5 Negative mit je ~5 s Absenken',
        how: 'Oben starten (Sprung oder Kasten) und so langsam wie möglich bis zu gestreckten Armen absenken. Unten absteigen, neu ansetzen.',
        practice: [{ variant_id: 'pull_up_negative', sets: reps(3, 3, 5, 150) }, { variant_id: 'inverted_row_bar', sets: reps(2, 8, 12, 90) }] },
      { id: 'assisted', title: 'Mit Unterstützung', variants: ['pull_up_band', 'chin_up_band', 'pull_up_assisted', 'chin_up_assisted'], criterion: R(8), criterionText: '3 × 8 mit leichter Unterstützung',
        how: 'Band oder Unterstützungsmaschine so wählen, dass 8 saubere Wiederholungen gerade gehen. Unterstützung nach und nach verringern.',
        practice: [{ variant_id: 'pull_up_band', sets: reps(3, 5, 8, 150) }, { variant_id: 'pull_up_negative', sets: reps(2, 3, 4, 150) }] },
      { id: 'first', title: 'Der erste Klimmzug', variants: ['pull_up', 'chin_up', 'pull_up_neutral'], criterion: R(1, 1), criterionText: '1 sauberer Klimmzug ohne Hilfe',
        how: 'Aus dem ruhigen Hang, erst Schulterblätter runter, dann Ellbogen Richtung Hüfte ziehen. Untergriff (Chin-up) ist für viele zuerst leichter.',
        practice: [{ variant_id: 'chin_up', sets: reps(4, 1, 3, 180) }, { variant_id: 'pull_up_negative', sets: reps(2, 3, 4, 150) }] },
      { id: 'five', title: 'Fünf am Stück', variants: ['pull_up', 'chin_up', 'pull_up_neutral'], criterion: R(5), criterionText: '3 × 5 Klimmzüge',
        how: 'Mehrere Sätze mit wenigen sauberen Wiederholungen sammeln. Jede Woche eine Wiederholung mehr anpeilen.',
        practice: [{ variant_id: 'pull_up', sets: reps(4, 3, 5, 180) }] }
    ]
  },
  {
    id: 'push_up', name: 'Saubere Liegestütze', icon: 'dumbbell', equipment: [],
    goal: '10 saubere Liegestütze am Boden – Körper gerade, Brust bis knapp über den Boden.',
    intro: 'Liegestütze werden über die Neigung leichter oder schwerer. Steige erst auf, wenn die Form bei allen Wiederholungen stimmt: Rumpf fest, Ellbogen etwa 45° vom Körper.',
    steps: [
      { id: 'wall', title: 'An der Wand', variants: ['push_up_wall'], criterion: R(15), criterionText: '3 × 15 an der Wand',
        how: 'Hände schulterbreit an der Wand, ein bis zwei Schritte zurück. Brust zur Wand, Körper bleibt gerade.',
        practice: [{ variant_id: 'push_up_wall', sets: reps(3, 10, 15, 60) }] },
      { id: 'incline', title: 'Erhöht', variants: ['push_up_incline'], criterion: R(12), criterionText: '3 × 12 mit Händen auf der Bank',
        how: 'Hände auf Bank, Tisch oder Stufe. Je tiefer die Auflage, desto näher an der Bodenversion.',
        practice: [{ variant_id: 'push_up_incline', sets: reps(3, 8, 12, 75) }, { variant_id: 'plank', sets: secs(2, 20, 40, 60) }] },
      { id: 'negative', title: 'Langsam ablassen', variants: ['push_up_negative', 'push_up_knee'], criterion: R(8), criterionText: '3 × 8 Negative (3–4 s ablassen)',
        how: 'Aus dem hohen Stütz langsam bis zum Boden absenken, auf den Knien wieder hochkommen.',
        practice: [{ variant_id: 'push_up_negative', sets: reps(3, 5, 8, 90) }, { variant_id: 'push_up_incline', sets: reps(2, 10, 12, 75) }] },
      { id: 'first', title: 'Am Boden', variants: ['push_up'], criterion: R(5), criterionText: '3 × 5 Liegestütze am Boden',
        how: 'Hände etwas breiter als die Schultern, Po in Linie, Brust bis knapp über den Boden.',
        practice: [{ variant_id: 'push_up', sets: reps(4, 3, 6, 90) }] },
      { id: 'ten', title: 'Zehn am Stück', variants: ['push_up'], criterion: R(10), criterionText: '3 × 10 Liegestütze',
        how: 'Wiederholungen langsam steigern. Danach geht es mit erhöhten Füßen oder Archer-Liegestützen weiter.',
        practice: [{ variant_id: 'push_up', sets: reps(3, 8, 12, 90) }] }
    ]
  },
  {
    id: 'handstand', name: 'Handstand', icon: 'body', equipment: [],
    goal: 'Ein freier Handstand für 30 Sekunden.',
    intro: 'Der Handstand braucht kräftige, bewegliche Schultern, belastbare Handgelenke und Körperspannung – Balance kommt zuletzt. Wärme die Handgelenke vor jeder Einheit auf. Lerne früh das sichere Aussteigen: eine Hand versetzen und seitlich abdrehen. Übe auf weichem Untergrund mit Platz um dich herum.',
    steps: [
      { id: 'tension', title: 'Körperspannung', variants: ['hollow_hold', 'plank_high'], criterion: T(30), criterionText: '3 × 30 s Hollow Hold',
        how: 'Rückenlage, Lendenwirbelsäule am Boden, Arme und Beine gestreckt knapp über dem Boden halten.',
        practice: [{ variant_id: 'wrist_circles', sets: secs(1, 30, 45, 15) }, { variant_id: 'hollow_hold', sets: secs(3, 20, 30) }, { variant_id: 'plank_high', sets: secs(2, 30, 45) }] },
      { id: 'pike', title: 'Schultern belasten', variants: ['hspu_pike', 'hspu_pike_elevated'], criterion: R(8), criterionText: '3 × 8 Pike-Liegestütze',
        how: 'Hüfte hoch, Körper als umgedrehtes V, Kopf zwischen die Hände absenken. Erhöhte Füße machen es schwerer.',
        practice: [{ variant_id: 'hspu_pike', sets: reps(3, 6, 8, 120) }, { variant_id: 'hollow_hold', sets: secs(2, 20, 30) }] },
      { id: 'wallwalk', title: 'An die Wand laufen', variants: ['wall_walk'], criterion: R(3), criterionText: '3 × 3 Wall Walks',
        how: 'Aus dem Liegestütz mit den Füßen an der Wand hochlaufen, Hände nähern sich der Wand. Nur so weit, wie es sich sicher anfühlt, kontrolliert zurück.',
        practice: [{ variant_id: 'wrist_mob_quadruped', sets: secs(1, 30, 45, 15) }, { variant_id: 'wall_walk', sets: reps(3, 2, 3, 120) }] },
      { id: 'wall', title: 'Handstand an der Wand', variants: ['handstand_wall'], criterion: T(30), criterionText: '3 × 30 s Bauch zur Wand',
        how: 'Bauch zur Wand, Hände 10–20 cm vor der Wand, Körper lang und gerade, Schultern zu den Ohren schieben.',
        practice: [{ variant_id: 'wrist_circles', sets: secs(1, 30, 45, 15) }, { variant_id: 'handstand_wall', sets: secs(4, 15, 30) }] },
      { id: 'balance', title: 'Balance finden', variants: ['handstand_free'], criterion: T(5, 5), criterionText: '5 × 5 s frei',
        how: 'Mit einem Bein hochschwingen und über die Finger ausbalancieren: Fingerspitzen drücken gegen Überkippen, Handballen gegen Zurückfallen.',
        practice: [{ variant_id: 'handstand_wall', sets: secs(2, 20, 30) }, { variant_id: 'handstand_free', sets: secs(6, 3, 10, 60) }] },
      { id: 'free30', title: '30 Sekunden frei', variants: ['handstand_free'], criterion: T(30, 1), criterionText: '1 × 30 s freier Handstand',
        how: 'Viele kurze, saubere Versuche schlagen wenige lange. Linie halten: Hände, Schultern, Hüfte, Füße übereinander.',
        practice: [{ variant_id: 'handstand_free', sets: secs(6, 10, 30, 60) }] }
    ]
  },
  {
    id: 'muscle_up', name: 'Muscle-up', icon: 'dumbbell', equipment: ['pullup_bar'],
    goal: 'Ein kontrollierter Muscle-up an der Stange (oder an Ringen).',
    intro: 'Der Muscle-up verbindet einen explosiven Klimmzug mit einem Dip. Voraussetzung sind solide Grundlagen; der schwierige Teil ist der Übergang über die Stange. Kipping-Varianten erst, wenn die strikte Kraft da ist.',
    steps: [
      { id: 'base_pull', title: 'Grundlage Ziehen', variants: ['pull_up', 'chin_up'], criterion: R(8), criterionText: '3 × 8 saubere Klimmzüge',
        how: 'Ohne Schwung, voller Bewegungsumfang. Fehlt das noch, zuerst den Skill-Weg „Erster Klimmzug“.',
        practice: [{ variant_id: 'pull_up', sets: reps(4, 5, 8, 150) }] },
      { id: 'base_dip', title: 'Grundlage Drücken', variants: ['dip'], criterion: R(10), criterionText: '3 × 10 Dips',
        how: 'Am Barren bis etwa 90° im Ellbogen absenken und ganz hochdrücken, Schultern weg von den Ohren.',
        practice: [{ variant_id: 'dip', sets: reps(3, 6, 10, 120) }] },
      { id: 'high_pull', title: 'Hoch ziehen', variants: ['chest_to_bar'], criterion: R(5), criterionText: '3 × 5 Brust an die Stange',
        how: 'Explosiv ziehen, bis die Brust die Stange berührt. Das ist die Höhe, die der Übergang braucht.',
        practice: [{ variant_id: 'chest_to_bar', sets: reps(4, 3, 5, 150) }, { variant_id: 'dip', sets: reps(2, 8, 10, 120) }] },
      { id: 'transition', title: 'Übergang üben', variants: ['muscle_up_transition'], criterion: R(5), criterionText: '3 × 5 Übergänge an tiefen Ringen',
        how: 'Ringe auf Hüfthöhe, Füße am Boden: Ringe nah am Körper halten und vom Zug in den Stütz drehen.',
        practice: [{ variant_id: 'muscle_up_transition', sets: reps(3, 4, 6, 120) }, { variant_id: 'chest_to_bar', sets: reps(2, 3, 5, 150) }] },
      { id: 'negative', title: 'Negative Muscle-ups', variants: ['muscle_up_negative'], criterion: R(3), criterionText: '3 × 3 kontrolliert abgelassen',
        how: 'Oben im Stütz starten, langsam über die Stange zurück in den Hang. Übergang bewusst spüren.',
        practice: [{ variant_id: 'muscle_up_negative', sets: reps(3, 2, 3, 180) }, { variant_id: 'chest_to_bar', sets: reps(2, 3, 5, 150) }] },
      { id: 'banded', title: 'Mit Band', variants: ['muscle_up_band'], criterion: R(3), criterionText: '3 × 3 mit Band',
        how: 'Band so wählen, dass drei saubere Wiederholungen gehen. Band schrittweise dünner.',
        practice: [{ variant_id: 'muscle_up_band', sets: reps(4, 2, 3, 180) }] },
      { id: 'first', title: 'Der erste Muscle-up', variants: ['muscle_up_bar', 'muscle_up_rings'], criterion: R(1, 1), criterionText: '1 Muscle-up ohne Hilfe',
        how: 'Explosiv ziehen, Hüfte nah an die Stange, Handgelenke früh über die Stange bringen und in den Stütz drücken.',
        practice: [{ variant_id: 'muscle_up_bar', sets: reps(5, 1, 2, 180) }] }
    ]
  },
  {
    id: 'pistol', name: 'Pistol Squat', icon: 'body', equipment: [],
    goal: 'Eine kontrollierte einbeinige Kniebeuge bis ganz unten – auf beiden Seiten.',
    intro: 'Der Pistol Squat braucht Beinkraft, Gleichgewicht und Beweglichkeit im Sprunggelenk. Übe beide Seiten gleich viel und halte das Knie über dem Fuß.',
    steps: [
      { id: 'split', title: 'Split Squat', variants: ['split_squat_bw'], criterion: R(12), criterionText: '3 × 12 je Seite',
        how: 'Schrittstellung, hinteres Knie senkrecht Richtung Boden, Oberkörper aufrecht.',
        practice: [{ variant_id: 'split_squat_bw', sets: reps(3, 8, 12, 75) }, { variant_id: 'mob_ankle_knee_wall', sets: secs(1, 30, 45, 15) }] },
      { id: 'bulgarian', title: 'Bulgarian Split Squat', variants: ['bulgarian_split_squat_bw'], criterion: R(10), criterionText: '3 × 10 je Seite',
        how: 'Hinterer Fuß auf der Bank, vorderes Bein trägt fast alles. Langsam runter, kräftig hoch.',
        practice: [{ variant_id: 'bulgarian_split_squat_bw', sets: reps(3, 8, 10, 90) }] },
      { id: 'box', title: 'Pistol auf eine Box', variants: ['pistol_box'], criterion: R(6), criterionText: '3 × 6 je Seite',
        how: 'Einbeinig auf eine Box oder Bank setzen und wieder aufstehen. Box mit der Zeit niedriger.',
        practice: [{ variant_id: 'pistol_box', sets: reps(3, 4, 6, 90) }] },
      { id: 'assisted', title: 'Mit Halt', variants: ['pistol_assisted'], criterion: R(6), criterionText: '3 × 6 je Seite mit wenig Hilfe',
        how: 'An Schlingentrainer, Türrahmen oder Stange festhalten und so wenig wie möglich mitziehen.',
        practice: [{ variant_id: 'pistol_assisted', sets: reps(3, 4, 6, 90) }] },
      { id: 'first', title: 'Freier Pistol Squat', variants: ['pistol_squat'], criterion: R(1, 1), criterionText: '1 je Seite ohne Hilfe',
        how: 'Arme nach vorn als Gegengewicht, freies Bein gestreckt nach vorn, langsam bis ganz unten.',
        practice: [{ variant_id: 'pistol_squat', sets: reps(4, 1, 3, 120) }, { variant_id: 'pistol_assisted', sets: reps(2, 5, 6, 90) }] },
      { id: 'five', title: 'Fünf je Seite', variants: ['pistol_squat'], criterion: R(5), criterionText: '3 × 5 je Seite',
        how: 'Kontrolliert und ohne Schwung. Danach als Kraftübung mit Zusatzgewicht weiterführen.',
        practice: [{ variant_id: 'pistol_squat', sets: reps(3, 3, 5, 120) }] }
    ]
  }
];
