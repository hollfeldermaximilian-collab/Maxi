# STRIVON als iPhone-App (App Store)

Die iPhone-App ist die bestehende STRIVON-Web-App (`apps/strivon`) in einer nativen Hülle (Capacitor 9, Ordner
`apps/strivon-ios`) mit einem eigenen Swift-Plugin **StrivonNative**. Damit kann die App, was eine Web-App nicht kann:

| Funktion | Wie |
|---|---|
| Apple Health direkt lesen (Schritte, Schlaf, Ruhepuls, HRV, Gewicht, Körperfett, VO₂max, Trainings) | HealthKit, nur lesen, inkl. Hintergrund-Lieferung |
| Mitteilungen (Coach, Erinnerungen an Nahrungsergänzung, neue Chat-Nachrichten) | Apple Push Notification service (APNs) |
| „Mit Apple anmelden“ | nativ; Google-Anmeldung über das sichere Apple-Anmeldefenster |
| Einmal-Fotos in den Freunde-Chats geschützt anzeigen | natives Vollbild: Bildschirmfotos und -aufnahmen bleiben leer, ein Bildschirmfoto wird dem Absender gemeldet |
| Sitzung sicher speichern | iOS-Schlüsselbund |

STRIVON ist **kostenlos**: keine In-App-Käufe, keine Abos, keine Werbung. Testkonten melden sich mit einem
**Testcode** an (Server-Befehl `strivon code neu`).

**Du brauchst keinen Mac.** Gebaut, signiert und zu App Store Connect hochgeladen wird auf GitHub (Workflow
„iOS-App“, Datei `.github/workflows/ios.yml`) mit einem macOS-Rechner von GitHub. Bei jedem Push auf
`apps/strivon-ios/**` oder `apps/strivon/**` prüft der Workflow automatisch, ob die App baut (ohne Signatur).

Feste Namen (überall gleich verwenden):

| Was | Wert |
|---|---|
| Bundle-ID | `de.strivon.app` (änderbar, siehe Schritt 1) |
| URL-Schema der App | `strivon` |
| Server-Adresse in der App | GitHub-Variable `STRIVON_SERVER_URL`, Standard `https://malinpaulainvestieren.com` |

---

## Schritt 1 – App-ID (Identifier) anlegen

1. <https://developer.apple.com/account> → **Certificates, Identifiers & Profiles** → **Identifiers** → **+**.
2. **App IDs** → **App** → Weiter.
3. Beschreibung: `STRIVON`, **Bundle ID: Explicit** → `de.strivon.app`.
   Ist die ID schon vergeben, nimm z. B. `de.<deinname>.strivon` und trage sie später als GitHub-Variable
   `STRIVON_BUNDLE_ID` **und** auf dem Server als `STRIVON_IOS_BUNDLE_ID` ein.
4. Unter **Capabilities** anhaken:
   - **HealthKit** (mit „Background Delivery“, falls angeboten)
   - **Push Notifications**
   - **Sign In with Apple** (als „Primary App ID“)
5. **Continue** → **Register**.

> Hinweis: Mit dem Schlüssel aus Schritt 3 darf GitHub fehlende Profile und Zertifikate selbst anlegen.
> Die Capabilities oben musst du aber einmal selbst setzen.

**Mit Apple anmelden auch im Web?** Wenn du schon eine *Services ID* für die Web-Anmeldung hast:
Identifiers → Services ID → Sign In with Apple → Configure → als Primary App ID `de.strivon.app` wählen.

## Schritt 2 – App in App Store Connect anlegen

1. <https://appstoreconnect.apple.com> → **Apps** → **+** → **Neue App**.
2. Plattform **iOS**, Name **STRIVON** (der Name muss im App Store frei sein, sonst z. B. „STRIVON Fitness“),
   Primärsprache **Deutsch**, Bundle-ID aus Schritt 1, SKU `strivon-ios`, Benutzerzugriff „Voller Zugriff“.
3. Die App ist kostenlos: Der Vertrag „Paid Apps“, Bankdaten und Steuerformulare sind **nicht** nötig.

## Schritt 3 – Schlüssel für GitHub (App-Store-Connect-API)

1. App Store Connect → **Benutzer und Zugriff** → **Integrationen** → **App Store Connect API** → **Team-Schlüssel** → **+**.
2. Name `GitHub Actions`, Zugriff **Admin**.
   Nur „Admin“ darf Zertifikate und Profile automatisch anlegen. Falls Apple fragt: dem Schlüssel bzw. der Rolle
   „Zugriff auf Cloud-verwaltete Verteilungszertifikate“ erlauben.
3. **Schlüssel herunterladen** (`AuthKey_XXXXXXXXXX.p8`). Das geht **nur einmal**, also gut aufbewahren.
4. Notieren: **Schlüssel-ID** (Key ID) und oben auf der Seite die **Aussteller-ID** (Issuer ID).
5. **Team-ID**: <https://developer.apple.com/account> → Mitgliedschaft → „Team ID“ (10 Zeichen).
6. Inhalt der `.p8`-Datei kopieren. Er beginnt mit `-----BEGIN PRIVATE KEY-----` und endet mit `-----END PRIVATE KEY-----`.
   - **iPhone:** Safari lädt die Datei nach **Dateien › Downloads**. Datei lange drücken › **Umbenennen** in
     `AuthKey.txt` › antippen (Vorschau zeigt den Text) › Text markieren › **Alles auswählen** › **Kopieren**.
     Danach die Datei sicher aufbewahren, z. B. in einem Passwort-Manager.
   - **Computer:** die Datei mit einem Texteditor öffnen und alles kopieren.

   Gehen beim Einfügen die Zeilenumbrüche verloren, ist das egal: Der Workflow stellt die Form selbst wieder her.
   Statt des Rohtexts geht auch Base64 als Secret `ASC_KEY_P8_BASE64`.
7. GitHub (geht auch in der GitHub-App bzw. in Safari am iPhone) → Repository **maxi** → **Settings** →
   **Secrets and variables** → **Actions**. Unter **Secrets** (geheim, auch im öffentlichen Repo nicht
   sichtbar) anlegen:

   | Secret | Inhalt |
   |---|---|
   | `ASC_KEY_ID` | Schlüssel-ID |
   | `ASC_ISSUER_ID` | Aussteller-ID |
   | `ASC_KEY_P8` | kompletter Text der `.p8`-Datei (Punkt 6), alternativ `ASC_KEY_P8_BASE64` |
   | `APPLE_TEAM_ID` | Team-ID |

   Unter **Variables** (Reiter „Variables“, nicht geheim, nur wenn abweichend):

   | Variable | Inhalt |
   |---|---|
   | `STRIVON_SERVER_URL` | z. B. `https://malinpaulainvestieren.com` oder deine STRIVON-Domain (nur `https://`, ohne Pfad) |
   | `STRIVON_BUNDLE_ID` | nur falls nicht `de.strivon.app` |

   Fehlt ein Secret, bricht der Upload-Lauf **vor** dem Bauen ab und nennt im Protokoll genau, welches fehlt.

**Niemals** die `.p8`-Datei oder ihren Inhalt ins Repo legen: Das Repo ist öffentlich.

## Schritt 4 – Push-Schlüssel (APNs) für den Server

1. developer.apple.com → **Certificates, Identifiers & Profiles** → **Keys** → **+**.
2. Name `STRIVON Push`, **Apple Push Notifications service (APNs)** anhaken (Umgebung „Sandbox & Production“) →
   Registrieren → **Download** (`AuthKey_YYYYYYYYYY.p8`, nur einmal möglich). Key ID notieren.
3. Datei auf den Server kopieren, z. B. nach `/root/AuthKey_APNS.p8`.
4. Auf dem Server ausführen und den Fragen folgen (Bundle-ID, Team-ID, Key-ID, Pfad zur `.p8`, Umgebung `beide`):
   ```
   malinpaulainvestieren strivon ios
   ```
   Der Befehl übernimmt den Schlüssel in die Server-Einstellungen (`/opt/sharevane/.env`); die `.p8` danach sicher aufbewahren
   und vom Server löschen. Stand prüfen: `malinpaulainvestieren strivon ios stand`, Test-Push:
   `malinpaulainvestieren strivon apns test <deine E-Mail>`.

Diesen Schlüssel braucht nur der Server, **nicht** GitHub.

## Schritt 5 – Server aktualisieren

Auf dem Server `malinpaulainvestieren update` ausführen. Der Server erlaubt dann die Anfragen der App
(Herkunft `capacitor://localhost`), nimmt „Mit Apple anmelden“ und Testcodes aus der App an, stellt die
Freunde-Chats bereit und schickt Mitteilungen per APNs.

Testcodes für Testkonten (Klartext erscheint **nur** im Terminal, nie ins Repo schreiben):
```
malinpaulainvestieren strivon code neu 2 "Apple Review"
malinpaulainvestieren strivon code liste
```

## Schritt 6 – Testversion bauen und hochladen (TestFlight)

1. GitHub → **Actions** → **iOS-App** → **Run workflow** → Branch `main`, Haken bei **hochladen** → **Run**.
2. Der Workflow baut zuerst ohne Signatur zur Prüfung. Danach signiert er mit deinem Schlüssel
   (Zertifikat und Profil legt er selbst an) und lädt den Build zu App Store Connect hoch.
   Die Build-Nummer ist die Laufnummer des Workflows, die Version steht in `apps/strivon-ios/package.json`.
3. Nach 10–30 Minuten erscheint der Build in App Store Connect → **TestFlight**.
   Die Exportfrage zur Verschlüsselung ist schon beantwortet (`ITSAppUsesNonExemptEncryption = NO`: nur HTTPS).
4. **Interne Tester** (bis 100 Personen aus deinem Team) ohne Prüfung: TestFlight → Interne Gruppe → Tester hinzufügen.
   Auf dem iPhone die App **TestFlight** installieren und die Einladung annehmen.
5. **Externe Tester** (Freundinnen und Freunde): Texte und Demo-Zugang stehen fertig in `docs/TESTFLIGHT.md`.

Neue Version: in `apps/strivon-ios/package.json` `"version"` erhöhen (z. B. `1.0.1`), pushen, Workflow mit „hochladen“ starten.

## Schritt 7 – App-Datenschutz (Angaben in App Store Connect)

App → **App-Datenschutz** → „Ja, wir erheben Daten“. Für **jede** Art gilt: „Mit der Identität verknüpft“ = **Ja**,
„Tracking“ = **Nein**, Zweck = **App-Funktionalität**:

| Kategorie | Datentyp | Wofür |
|---|---|---|
| Kontaktinformationen | Name, E-Mail-Adresse | Konto, Anmeldung |
| Gesundheit & Fitness | Gesundheit, Fitness | Health-Werte, Trainings, Körperwerte, Ernährung |
| Benutzerinhalte | E-Mails oder Textnachrichten | Nachrichten in den Freunde-Chats |
| Benutzerinhalte | Fotos oder Videos | Mahlzeiten- und Technikfotos zur Analyse, Profilbild, Einmal-Fotos an Freunde |
| Benutzerinhalte | Sonstige Benutzerinhalte | Community-Beiträge, Fragen an den Coach |
| Kennungen | Benutzer-ID | Konto |

**Nicht** erhoben: Standort, Käufe, Finanzinfos, Kontakte, Browser- und Suchverlauf, Werbedaten, Diagnosedaten
(es gibt kein Absturz-Tracking). Das deckt sich mit `apps/strivon-ios/ios/App/App/PrivacyInfo.xcprivacy`.

**Datenschutzrichtlinie-URL** (Pflicht, auch schon für externe TestFlight-Tester): `https://<deine Domain>/strivon/datenschutz.html`
(öffentlich, ohne Konto lesbar; die Angaben zum Betreiber kommen aus den Server-Einstellungen `STRIVON_LEGAL_*` –
vorher setzen, sonst steht dort ein Platzhalter). Sie nennt:
- dass Fotos und Texte zur Analyse an einen KI-Dienst gehen (Anthropic), nur nach Zustimmung
- dass Gesundheitsdaten nur zur Anzeige im Konto gespeichert und nie für Werbung genutzt werden
- wie Chat-Nachrichten, Profilbilder und Einmal-Fotos gespeichert und gelöscht werden
- wie man das Konto löscht

## Schritt 8 – Store-Eintrag und Einreichen

- **Screenshots:** iPhone 6,9″ (1320 × 2868 px), 3–10 Stück; die App ist nur fürs iPhone (kein iPad nötig).
  Ohne Mac: TestFlight-Build auf einem iPhone Pro Max installieren und Bildschirmfotos machen.
  Alternativ die Web-App im Browser mit Geräte-Emulation 440 × 956 bei 3-fachem Zoom.
- **Beschreibung, Untertitel, Schlüsselwörter, Support-URL** (z. B. deine Domain mit Kontaktadresse), Kategorie
  **Gesundheit und Fitness**, Preis **kostenlos**. Beschreibung und Screenshots zeigen nur, was die App wirklich kann
  (keine GPS-Aufzeichnung, keine Käufe, keine Preise).
- **Altersfreigabe** (App-Informationen → Altersfreigabe): den Fragebogen ehrlich beantworten. Wichtig:
  **Nutzergenerierte Inhalte: ja** (Feed, Kommentare, Profilbilder), **Nachrichten/Chat zwischen Nutzern: ja**
  (Freunde-Chats mit Fotos), **keine** medizinischen Diagnosen, keine Werbung, kein uneingeschränkter Webzugang.
  Die Einstufung berechnet Apple aus den Antworten; mit Chats ist sie eher höher (mindestens 13+).
- **Anmeldung für die Prüfung** (App-Prüfungsinformationen → „Anmeldung erforderlich“): Benutzername `Testcode`,
  Passwort = ein Testcode aus Schritt 5. Den Code nur dort eintragen, **nie** ins Repo.
- **Build** auswählen, **Prüfnotizen** (unten) ausfüllen → **Zur Prüfung einreichen**.

### Prüfnotizen für Apple (Vorlage, auf Englisch einfügen)

> **Sign-in:** On the start screen tap "Mit Testcode anmelden" and enter test code A: <TESTCODE_A>
> (the code is the password of a prepared test account; no e-mail needed). "Sign in with Apple" and e-mail sign-up
> work as well. STRIVON is completely free: no in-app purchases, no subscriptions, no ads.
>
> **Friends and chats:** test account A is already friends with test account B (code <TESTCODE_B>), so the chat
> can be tested right away: Freunde › Chats. One-time photos ("Einmal-Foto") can be opened once per recipient and
> are deleted from our server afterwards; the sender then sees "Angesehen". In the app the photo is shown in a
> native full-screen view: screenshots and screen recordings show a blank image and a screenshot is reported to
> the sender. Chats are only possible between mutual friends.
>
> **User-generated content (1.2):** before joining "Freunde" users must agree to our community rules (no insults,
> harassment, hate, violence, nudity/sexual content or illegal content; zero tolerance – shown again under
> Hilfe › Community-Regeln). Our server rejects objectionable words in names, posts, comments and chat messages.
> Every post, comment, chat message and one-time photo can be reported (flag button / "Melden"), every user can be
> blocked (Freunde › … › Blockieren; blocked users can no longer message you). Reports are reviewed by our
> moderators within 24 hours; offending content is removed and abusive users are banned (their account is deleted
> and cannot sign up again). Contact: <your e-mail>.
>
> **HealthKit:** STRIVON only *reads* the data types the user approves (steps, active energy, walking distance,
> sleep, resting heart rate, HRV, body mass, body fat, VO₂max, workouts). They are shown on the "Gesundheit" screen next to
> the user's training. Data is stored only in the user's own STRIVON account, never used for advertising and never
> shared. To test: Profil › Apple Health › "Mit Apple Health verbinden".
>
> **Account deletion:** Profil › Konto › "Konto löschen" (deletes the account incl. chats, photos and profile picture).
>
> **AI features:** meal photos/text and coach questions are sent to our server and analysed by an AI provider
> (Anthropic) only after the user's explicit consent. Results are estimates, not medical advice.

## Bekannte Grenzen und Prüfrisiken

Abgleich mit den App Review Guidelines (Stand dieser Version) – was erfüllt ist und wo Rückfragen möglich sind:

- **4.2 Mindestfunktion:** Apple lehnt reine „Website-Hüllen“ ab. STRIVON hat echte native Funktionen
  (HealthKit, Push, „Mit Apple anmelden“, geschützte Einmal-Fotos, offline nutzbar). Trotzdem kann es Rückfragen geben.
- **1.2 Nutzerinhalte:** Alle vier Punkte von 1.2 sind umgesetzt: Zustimmung zu Community-Regeln mit Null Toleranz
  beim Beitreten (Bestandsnutzer einmal vor dem nächsten Posten/Chatten), Wortfilter auf dem Server für Namen,
  Beiträge, Kommentare, Pläne, Challenges, Chat-Texte und Gruppennamen, Melden und Blockieren überall, Moderation
  binnen 24 h mit `strivon konto sperren` (Konto gelöscht, Neuanmeldung mit Adresse/Apple-/Google-Kennung/Testcode
  gesperrt) und Kontaktadresse. Chats nur zwischen gegenseitigen Freunden. Grenzen: Der Wortfilter kennt nur eine
  kleine Liste ganzer Wörter; **Bilder** (Einmal-Fotos, Profilbilder) prüft kein automatischer Filter – dafür gibt es
  Melden, Blockieren, die Freundes-Beschränkung und die Moderation. Fragt Apple danach: darauf verweisen.
- **Einmal-Fotos:** Der Schutz vor Bildschirmfotos nutzt das Verhalten sicherer Eingabefelder von iOS (keine eigene
  Apple-Schnittstelle, keine privaten APIs). Findet die App diese Fläche auf einer iOS-Version nicht, meldet das Plugin
  `geschuetzt: false` und die App sagt das an; das Erkennen von Bildschirmfotos (Meldung an den Absender) bleibt.
  Ein zweites Gerät, das den Bildschirm abfotografiert, lässt sich nie verhindern.
- **5.1.1 Konto:** STRIVON braucht ein Konto (Daten liegen auf dem Server, Freunde, Chats, Coach). Konto löschen geht
  in der App (5.1.1(v)). Fragt Apple, warum ein Konto nötig ist: Synchronisierung, Freunde/Chats, Coach-Verlauf.
- **4.8 Mit Apple anmelden** ist angeboten, weil es die Google-Anmeldung gibt.
- **5.1.2 KI und Daten an Dritte:** Die App fragt **vor** dem ersten Senden an den KI-Dienst ausdrücklich und nennt
  den Anbieter.
- **5.1.3 Gesundheit:** Health-Daten nur lesen, nur im eigenen Konto, nie für Werbung, nicht in iCloud.
- **1.4.1 Medizin:** keine Diagnosen; Schätzungen (Kalorien, Werte) sind als solche gekennzeichnet.
- **2.1 Vollständigkeit / 2.3 Angaben:** Der Server muss aktualisiert und erreichbar sein, die Testcodes müssen gültig
  sein und `STRIVON_LEGAL_*` gesetzt (Impressum/Datenschutz ohne Platzhalter). Store-Texte und Screenshots dürfen
  nichts zeigen, was es nicht mehr gibt (Premium, Preise, GPS-Aufzeichnung).
- **Testcodes** schalten nichts Kostenpflichtiges frei (es gibt nichts zu kaufen); sie sind nur Zugangsdaten für
  Testkonten. Richtlinie 3.1.1 betrifft sie daher nicht.
- **Hintergrund-Lieferung von Health-Daten:** iOS weckt die App nur gelegentlich (höchstens stündlich, nach
  eigenem Ermessen). Zuverlässig wird beim Öffnen der App abgeglichen.
- **Push-Umgebung:** `App.entitlements` steht auf `development`; beim Export für App Store Connect setzt Xcode
  automatisch `production`. Der Server braucht deshalb die Umgebung „beide“ (Schritt 4).

## Für Entwickler

```bash
cd apps/strivon-ios
npm ci                         # Node 24
npx cap sync ios               # kopiert ../strivon nach ios/App/App/public, aktualisiert Package.swift
bash scripts/native-config.sh https://malinpaulainvestieren.com
open ios/App/App.xcodeproj     # nur auf einem Mac mit Xcode
```

- Build-Einstellungen: `ios/App/Strivon.xcconfig` (Bundle-ID, Version, Entitlements); jeder Wert lässt sich beim
  `xcodebuild` überschreiben (`STRIVON_BUNDLE_ID=…`, `DEVELOPMENT_TEAM=…`, `CURRENT_PROJECT_VERSION=…`).
- Natives Plugin: `ios/App/App/StrivonNativePlugin.swift` (Vollbild für Einmal-Fotos: `EinmalFoto.swift`),
  registriert in `CapacitorView.swift`.
- Die Web-App erkennt die App an `window.Capacitor.isNativePlatform()` und liest die Server-Adresse aus
  `js/native-config.js` (im Web leer, in der App vom Skript gesetzt).

### Natives Plugin `StrivonNative` (JS: `registerPlugin('StrivonNative')`)

| Methode | Eingabe → Ergebnis |
|---|---|
| `healthVerfuegbar()` | → `{verfuegbar}` |
| `healthErlauben()` | → `{ok}` (iOS verrät nicht, welche Typen erlaubt wurden) |
| `healthLesen({tage})` | 1–14 → `{tage:[{datum, schritte, aktive_energie, gehstrecke_km, schlaf_min, ruhepuls, hrv, gewicht, koerperfett, vo2max}], trainings:[{art, start, ende, distanz_km?, kcal?, quelle}]}` |
| `healthHintergrund({an})` | → `{ok}`; Ereignis `healthGeaendert` `{typ}` |
| `appleAnmelden({nonce})` | → `{identity_token, code, email?, name?}` (an Apple geht sha256(nonce)) |
| `webAnmelden({url, schema})` | → `{url}` (Rückruf `strivon://…`) |
| `tresorSetzen/Lesen/Loeschen({schluessel, wert?})` | Schlüsselbund; Lesen → `{wert│null}` |
| `einmalFotoZeigen({bild, dauer, name, id?})` | `bild` Base64 (JPEG/WebP, mit oder ohne `data:`-Vorsatz), `dauer` 0–60 s (0 = bis zum Schließen) → nach dem Schließen `{geschlossen, gemeldet, geschuetzt, screenshot}` |
| Ereignis `screenshot` | `{id?}` – Bildschirmfoto, während ein Einmal-Foto offen ist |
| Ereignis `aufnahme` | `{aktiv, id?}` – Bildschirmaufnahme startet/endet, während ein Einmal-Foto offen ist (Bild wird dabei ausgeblendet) |

Fehler kommen als abgelehntes Promise mit `code` (z. B. `abgebrochen`, `nicht_verfuegbar`, `bild_ungueltig`, `belegt`).
