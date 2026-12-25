# Jarvis Zentrale (claude.ai-Artefakt)

`index.html` ist die komplette Webfassung von Jarvis: eine Datei, ohne Build. Sie läuft als Artefakt auf claude.ai
und nutzt dort Claude ohne API-Schlüssel. Im gewöhnlichen Browser bleiben die festen Befehle nutzbar.

**Fähigkeiten, die das Artefakt anmelden muss:** `sample` (Bilder, Websuche), `dictation`, `speech`, `tts`, `db`, `user`,
`ui` sowie `mcp` für Spotify und Nexthosting Connect. Werkzeugnamen stehen in `musik()` und `serverLage()`.

**Aufbau des Skripts:** Bild (Canvas-Kern), Töne, Zustand, Speicher, Kontakte, Gespräch und Karten, Erinnerungen,
Dienste, Bordwissen (`bord()`, feste Befehle ohne Modell), Claude (`regeln()`, `werkzeuge()`), Stimme, Gehör, Oberfläche.

**Offen**
- Jarvis telefoniert noch nicht selbst. `auftragKarte()` bereitet Auftrag und Vorstellung vor; angebunden wird dort ein
  Telefondienst als Konnektor (z. B. ElevenLabs mit Twilio). Bedingungen: Jarvis nennt sich zu Beginn als KI, keine
  Aufzeichnung ohne Einwilligung, Anruf nur auf ausdrücklichen Auftrag.
- Erinnerungen melden sich nur bei geöffneter Seite.
- Bildschirm und Apple Health kann nur die iPhone-App (`../App`).
