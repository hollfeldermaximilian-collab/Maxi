# STRIVON als iPhone-App (App Store)

Die iPhone-App ist die bestehende STRIVON-Web-App (`apps/strivon`) in einer nativen Hülle (Capacitor 9, Ordner
`apps/strivon-ios`) mit einem eigenen Swift-Plugin **StrivonNative**. Damit kann die App, was eine Web-App nicht kann:

| Funktion | Wie |
|---|---|
| Apple Health direkt lesen (Schritte, Schlaf, Ruhepuls, HRV, Gewicht, Körperfett, VO₂max, Trainings) | HealthKit, nur lesen, inkl. Hintergrund-Lieferung |
| Mitteilungen (Coach, Erinnerungen an Nahrungsergänzung) | Apple Push Notification service (APNs) |
| Premium kaufen | In-App-Käufe über Apple (StoreKit 2) |
| „Mit Apple anmelden“ | nativ; Google-Anmeldung über das sichere Apple-Anmeldefenster |
| GPS-Aufzeichnung bei gesperrtem Bildschirm | Standort im Hintergrund, nur während einer gestarteten Aufzeichnung |
| Sitzung sicher speichern | iOS-Schlüsselbund |

**Du brauchst keinen Mac.** Gebaut, signiert und zu App Store Connect hochgeladen wird auf GitHub (Workflow
„iOS-App“, Datei `.github/workflows/ios.yml`) mit einem macOS-Rechner von GitHub. Bei jedem Push auf
`apps/strivon-ios/**` oder `apps/strivon/**` prüft der Workflow automatisch, ob die App baut (ohne Signatur).

Feste Namen (überall gleich verwenden):

| Was | Wert |
|---|---|
| Bundle-ID | `de.strivon.app` (änderbar, siehe Schritt 1) |
| URL-Schema der App | `strivon` |
| Produkt-IDs | `strivon_premium_monat`, `strivon_premium_jahr`, `strivon_premium_lifetime` |
| Abo-Gruppe | `STRIVON Premium` |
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
   - **In-App Purchase** ist immer an.
5. **Continue** → **Register**.

> Hinweis: Mit dem Schlüssel aus Schritt 3 darf GitHub fehlende Profile und Zertifikate selbst anlegen.
> Die Capabilities oben musst du aber einmal selbst setzen.

**Mit Apple anmelden auch im Web?** Wenn du schon eine *Services ID* für die Web-Anmeldung hast:
Identifiers → Services ID → Sign In with Apple → Configure → als Primary App ID `de.strivon.app` wählen.

## Schritt 2 – App in App Store Connect anlegen

1. <https://appstoreconnect.apple.com> → **Apps** → **+** → **Neue App**.
2. Plattform **iOS**, Name **STRIVON** (der Name muss im App Store frei sein, sonst z. B. „STRIVON Fitness“),
   Primärsprache **Deutsch**, Bundle-ID aus Schritt 1, SKU `strivon-ios`, Benutzerzugriff „Voller Zugriff“.
3. **Wichtig für Käufe:** App Store Connect → **Business** (Verträge, Steuern und Bankdaten):
   Vertrag **„Paid Apps“** annehmen, Bankkonto und Steuerformulare ausfüllen.
   Erst wenn der Vertrag aktiv ist, liefert der App Store die Produkte aus. Vorher zeigt die App keine Preise an.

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

## Schritt 5 – In-App-Käufe anlegen

App Store Connect → deine App → **Monetarisierung**:

1. **Abonnements** → Abo-Gruppe **+** → Referenzname `STRIVON Premium`.
   In der Gruppe zwei Abos anlegen:

   | Referenzname | Produkt-ID | Dauer | Preis |
   |---|---|---|---|
   | Premium Monat | `strivon_premium_monat` | 1 Monat | 9,99 € |
   | Premium Jahr | `strivon_premium_jahr` | 1 Jahr | 84,00 € (gibt es den Preispunkt nicht, den nächstliegenden) |

   Für jedes Abo: Verfügbarkeit (alle Länder oder DACH), **Lokalisierung Deutsch** (Anzeigename z. B.
   „STRIVON Premium – Monat“, Beschreibung „Essen, Ernährungsanalyse und Community“), **Bild zur Prüfung**
   (Screenshot der Premium-Seite der App) und **Prüfhinweis**. Die Abo-Gruppe braucht ebenfalls eine deutsche Lokalisierung.
2. **In-App-Käufe** → **+** → Typ **Nicht-Verbrauchsartikel** → Referenzname „Premium Lifetime“,
   Produkt-ID `strivon_premium_lifetime`, Preis 199,99 €, Lokalisierung und Prüfbild wie oben.
3. Die **ersten** In-App-Käufe müssen zusammen mit einer App-Version eingereicht werden (Schritt 10:
   auf der Versionsseite unter „In-App-Käufe und Abonnements“ hinzufügen).

Hinweis: Das Beta-„Verkauf aus“ des Servers gilt nur für Web-Käufe (Stripe). In der App kassiert Apple; ob
Käufe möglich sind, steuerst du hier über die Verfügbarkeit der Produkte.

## Schritt 6 – Server-Benachrichtigungen von Apple

App Store Connect → App → **App-Informationen** → **App Store Server Notifications**:
- **Version 2**
- Produktions-URL **und** Sandbox-URL: `https://<deine Domain>/konto/abo/apple/benachrichtigung`

So erfährt der Server von Verlängerungen, Kündigungen und Rückerstattungen.

## Schritt 7 – Server aktualisieren

Auf dem Server `malinpaulainvestieren update` ausführen. Der Server erlaubt dann die Anfragen der App
(Herkunft `capacitor://localhost`). Außerdem prüft er Käufe, nimmt „Mit Apple anmelden“ aus der App an und
schickt Mitteilungen per APNs.

## Schritt 8 – Testversion bauen und hochladen (TestFlight)

1. GitHub → **Actions** → **iOS-App** → **Run workflow** → Branch `main`, Haken bei **hochladen** → **Run**.
2. Der Workflow baut zuerst ohne Signatur zur Prüfung. Danach signiert er mit deinem Schlüssel
   (Zertifikat und Profil legt er selbst an) und lädt den Build zu App Store Connect hoch.
   Die Build-Nummer ist die Laufnummer des Workflows, die Version steht in `apps/strivon-ios/package.json`.
3. Nach 10–30 Minuten erscheint der Build in App Store Connect → **TestFlight**.
   Die Exportfrage zur Verschlüsselung ist schon beantwortet (`ITSAppUsesNonExemptEncryption = NO`: nur HTTPS).
4. **Interne Tester** (bis 100 Personen aus deinem Team) ohne Prüfung: TestFlight → Interne Gruppe → Tester hinzufügen.
   Auf dem iPhone die App **TestFlight** installieren und die Einladung annehmen.
5. Käufe in TestFlight laufen im **Sandbox**-Modus, es wird nichts abgebucht.

Neue Version: in `apps/strivon-ios/package.json` `"version"` erhöhen (z. B. `1.0.1`), pushen, Workflow mit „hochladen“ starten.

## Schritt 9 – App-Datenschutz (Angaben in App Store Connect)

App → **App-Datenschutz** → „Ja, wir erheben Daten“. Für **jede** Art gilt: „Mit der Identität verknüpft“ = **Ja**,
„Tracking“ = **Nein**, Zweck = **App-Funktionalität**:

| Kategorie | Datentyp | Wofür |
|---|---|---|
| Kontaktinformationen | Name, E-Mail-Adresse | Konto, Anmeldung |
| Gesundheit & Fitness | Gesundheit, Fitness | Health-Werte, Trainings, Körperwerte, Ernährung |
| Standort | Genauer Standort | GPS-Strecken, nur während einer gestarteten Aufzeichnung |
| Benutzerinhalte | Fotos oder Videos | Mahlzeiten- und Technikfotos zur Analyse |
| Benutzerinhalte | Sonstige Benutzerinhalte | Community-Beiträge, Fragen an den Coach |
| Kennungen | Benutzer-ID | Konto |
| Käufe | Kaufverlauf | Premium |

**Nicht** erhoben: Finanzinfos, Kontakte, Browser- und Suchverlauf, Werbedaten, Diagnosedaten (es gibt kein
Absturz-Tracking). Das deckt sich mit `apps/strivon-ios/ios/App/App/PrivacyInfo.xcprivacy`.

**Datenschutzrichtlinie-URL** (Pflicht): eine öffentlich erreichbare Seite mit deinen Datenschutzhinweisen,
z. B. `https://<deine Domain>/#help` (Hilfe › Rechtliches). Besser ist eine eigene Seite.
Sie muss nennen:
- dass Fotos und Texte zur Analyse an einen KI-Dienst gehen (Anthropic)
- dass Gesundheitsdaten nur zur Anzeige im Konto gespeichert und nie für Werbung genutzt werden
- wie man das Konto löscht

## Schritt 10 – Store-Eintrag und Einreichen

- **Screenshots:** iPhone 6,9″ (1320 × 2868 px), 3–10 Stück; die App ist nur fürs iPhone (kein iPad nötig).
  Ohne Mac: TestFlight-Build auf einem iPhone Pro Max installieren und Bildschirmfotos machen.
  Alternativ die Web-App im Browser mit Geräte-Emulation 440 × 956 bei 3-fachem Zoom.
- **Beschreibung, Untertitel, Schlüsselwörter, Support-URL** (z. B. deine Domain mit Kontaktadresse), Kategorie
  **Gesundheit und Fitness**, Preis **kostenlos** (mit In-App-Käufen).
- **Altersfreigabe:** den Fragebogen ehrlich beantworten. Wichtig: Es gibt **nutzergenerierte Inhalte** (Community)
  und **keine** medizinischen Diagnosen. Rechne mit einer Einstufung um 13+.
- **Build** auswählen, **In-App-Käufe** hinzufügen (Schritt 5), **Prüfnotizen** (unten) ausfüllen → **Zur Prüfung einreichen**.

### Prüfnotizen für Apple (Vorlage, auf Englisch einfügen)

> **Demo account:** review@<your-domain> / <password> (created on our server; Premium is active so all features can
> be reviewed. Create it with `strivon premium review@<domain> lifetime`).
>
> **HealthKit:** STRIVON only *reads* the data types the user approves (steps, active energy, walking distance,
> sleep, resting heart rate, HRV, body mass, body fat, VO₂max, workouts). They are shown on the "Gesundheit" screen next to
> the user's training. Data is stored only in the user's own STRIVON account, never used for advertising and never
> shared. To test: Profil › Apple Health › "Mit Apple Health verbinden".
>
> **Background location:** only used while the user has started a GPS recording (Training › Aufzeichnen), so that a
> run or ride continues to be recorded while the screen is locked. No location is read otherwise.
>
> **In-app purchases:** STRIVON Premium (monthly, yearly subscription, lifetime non-consumable) unlocks nutrition
> tracking/analysis and the community. Training features are free.
> The app offers no other way to unlock Premium. Our website also offers Premium (incl. promo codes). Premium bought
> there is honoured in the app after sign-in (guideline 3.1.3(b), multiplatform). The app contains no links to or
> mentions of external purchasing.
>
> **Account deletion:** Profil › Konto › "Konto löschen".
>
> **User-generated content:** posts can be reported and users can be blocked. Reports are reviewed by our moderators
> within 24 hours. Contact: <your e-mail>.
>
> **AI features:** meal photos/text and coach questions are sent to our server and analysed by an AI provider
> (Anthropic) only after the user's explicit consent. Results are estimates, not medical advice.

## Bekannte Grenzen und Prüfrisiken

- **Erste Prüfung:** Apple lehnt reine „Website-Hüllen“ ab (Richtlinie 4.2). STRIVON hat echte native Funktionen
  (HealthKit, Push, In-App-Käufe, GPS im Hintergrund, offline nutzbar). Trotzdem kann es Rückfragen geben.
- **KI und Daten an Dritte (5.1.2):** Die App muss **vor** dem ersten Senden an den KI-Dienst ausdrücklich fragen
  und den Anbieter nennen.
- **Hintergrund-Lieferung von Health-Daten:** iOS weckt die App nur gelegentlich (höchstens stündlich, nach
  eigenem Ermessen). Zuverlässig wird beim Öffnen der App abgeglichen.
- **GPS im Hintergrund** braucht die Freigabe „Immer“ bzw. „Beim Verwenden“ mit blauem Hinweis. Apple prüft, dass
  der Standort nur während einer Aufzeichnung gelesen wird.
- **Codes** (`strivon code neu …`) sind nur auf der Website einlösbar, nicht in der App (Richtlinie 3.1.1).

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
- Natives Plugin: `ios/App/App/StrivonNativePlugin.swift`, registriert in `CapacitorView.swift`.
- Die Web-App erkennt die App an `window.Capacitor.isNativePlatform()` und liest die Server-Adresse aus
  `js/native-config.js` (im Web leer, in der App vom Skript gesetzt).

### Natives Plugin `StrivonNative` (JS: `registerPlugin('StrivonNative')`)

| Methode | Eingabe → Ergebnis |
|---|---|
| `healthVerfuegbar()` | → `{verfuegbar}` |
| `healthErlauben()` | → `{ok}` (iOS verrät nicht, welche Typen erlaubt wurden) |
| `healthLesen({tage})` | 1–14 → `{tage:[{datum, schritte, aktive_energie, gehstrecke_km, schlaf_min, ruhepuls, hrv, gewicht, koerperfett, vo2max}], trainings:[{art, start, ende, distanz_km?, kcal?, quelle}]}` |
| `healthHintergrund({an})` | → `{ok}`; Ereignis `healthGeaendert` `{typ}` |
| `iapProdukte({ids})` | → `{produkte:[{id, titel, beschreibung, preis, preis_wert, waehrung, typ, zeitraum?}]}` |
| `iapKaufen({id, appAccountToken})` | → `{status:'ok'│'abgebrochen'│'ausstehend', jws?}` |
| `iapWiederherstellen()` | → `{jws:[…]}` |
| `iapVerwalten()` | öffnet „Abos verwalten“ |
| Ereignis `iapAktualisiert` | `{jws}` (Verlängerung, Kauf auf anderem Gerät …) |
| `appleAnmelden({nonce})` | → `{identity_token, code, email?, name?}` (an Apple geht sha256(nonce)) |
| `webAnmelden({url, schema})` | → `{url}` (Rückruf `strivon://…`) |
| `tresorSetzen/Lesen/Loeschen({schluessel, wert?})` | Schlüsselbund; Lesen → `{wert│null}` |

Fehler kommen als abgelehntes Promise mit `code` (z. B. `abgebrochen`, `nicht_verfuegbar`, `iap_fehler`).
