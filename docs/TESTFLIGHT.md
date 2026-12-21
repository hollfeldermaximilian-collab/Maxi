# STRIVON in TestFlight – Texte zum Einfügen

Für den Test mit Freundinnen und Freunden (externe Tester) will Apple in **App Store Connect → deine App →
TestFlight → Testinformationen** ein paar Angaben. Hier stehen sie fertig zum Kopieren. Platzhalter in `<…>` ersetzen.

Der **erste** Build für externe Tester geht einmal kurz zur Beta-Prüfung bei Apple (meist unter 24 Stunden).
Interne Tester (bis 100 Personen aus deinem eigenen App-Store-Connect-Team) brauchen keine Prüfung.

STRIVON ist kostenlos: keine Käufe, keine Abos, keine Werbung. Testkonten melden sich mit einem **Testcode** an.

---

## 1. Beta-App-Beschreibung (Deutsch)

```
STRIVON ist ein persönlicher Fitness-Begleiter: Trainingspläne für Kraft- und Ausdauertraining, Sätze mit
Wiederholungen und Gewicht erfassen, Fortschritt und Rekorde verfolgen und Laufziele planen.

Dazu: Ernährung mit Kalorien und Makros (Foto, Barcode, Nährwerttabelle), Wasser und Nahrungsergänzung abhaken
mit Erinnerungen, Apple Health (Schritte, Schlaf, Puls, Gewicht, Trainings), der STRIVON-Coach mit Tipps und
Antworten auf deine Fragen sowie Freunde: Feed, Challenges, Pläne teilen und Chats mit Einmal-Fotos.

STRIVON ist kostenlos. Deine Daten liegen verschlüsselt in deinem STRIVON-Konto. Keine Werbung, kein Verkauf von Daten.
STRIVON ersetzt keine ärztliche Beratung.
```

## 2. Was soll getestet werden? (je Build, Deutsch)

```
Danke fürs Testen! Bitte probier vor allem:
1. Anmelden: Konto erstellen, „Mit Apple anmelden“ oder „Mit Testcode anmelden“ (Code bekommst du von mir)
2. Einführung des STRIVON-Coach und ein erstes Training starten
3. Essen: Mahlzeit per Foto oder Barcode erfassen, Wasser und Nahrungsergänzung abhaken
4. Profil › Mit Apple Health verbinden
5. Mitteilungen einschalten (Coach-Nachricht, Erinnerung an Nahrungsergänzung)
6. Freunde: Profilbild wählen, mich als Freund hinzufügen, im Chat schreiben und ein Einmal-Foto schicken
   (es lässt sich nur einmal ansehen, danach steht „Angesehen“ da)

Fehler oder Ideen? In TestFlight einen Screenshot machen und „Feedback senden“ – oder per E-Mail.
```

## 3. Weitere Felder

| Feld | Eintrag |
|---|---|
| E-Mail-Adresse für Feedback | deine E-Mail-Adresse (sehen die Tester) |
| Marketing-URL | leer lassen oder `https://<deine Domain>/` |
| Datenschutzrichtlinien-URL | `https://<deine Domain>/strivon/datenschutz.html` |

## 4. Informationen für die Beta-Prüfung (für Apple)

- **Kontakt:** Vorname, Nachname, Telefon, E-Mail – deine eigenen (sieht nur Apple).
- **Anmeldung erforderlich:** ja → Benutzername `Testcode`, Passwort = Testcode A aus Abschnitt 5.
- **Notizen (Englisch einfügen):**

```
STRIVON is a free fitness app (strength and endurance training plans, workout logging, nutrition tracking,
Apple Health sync, coach tips, friends). No in-app purchases, no subscriptions, no ads.

Sign-in: on the start screen tap "Mit Testcode anmelden" and enter test code A: <TESTCODE_A>
(the code is the password of a prepared test account). Sign in with Apple and e-mail sign-up work as well.

Friends and chats: test account A is already friends with test account B (code <TESTCODE_B>), so the chat can be
tested right away (Freunde › Chats). A one-time photo ("Einmal-Foto") can be opened once per recipient and is then
deleted from our server; the sender sees "Angesehen". In the app it is shown in a native full-screen view where
screenshots and screen recordings stay blank, and a screenshot is reported to the sender.

User-generated content: before joining "Freunde" users must agree to our community rules (zero tolerance for
insults, harassment, hate, violence, nudity/sexual or illegal content; also under Hilfe > Community-Regeln). The
server rejects objectionable words in names, posts, comments and chat messages. Every post, comment, chat message
and one-time photo can be reported ("Melden"), users can be blocked ("Blockieren"); blocked users can no longer
message you. Reports are reviewed by our moderators within 24 hours; offending content is removed and abusive
users are banned (account deleted, no new sign-up with the same e-mail or Apple/Google ID). Contact: <your e-mail>.

HealthKit: read-only (steps, active energy, walking/running distance, sleep, resting heart rate, HRV, weight,
body fat, VO2max, workouts). Data is shown to the user and stored in their own STRIVON account; it is never used
for advertising and never shared or sold. Access: Profile > Connect with Apple Health.
Account deletion: Profil > Konto > "Konto löschen".
The app gives general fitness information only, no medical diagnosis.
```

## 5. Testzugang anlegen (einmal, für Apple)

1. Auf dem Server zwei Testcodes erzeugen. Die Codes erscheinen **nur** im Terminal:
   ```
   malinpaulainvestieren strivon code neu 2 "Apple Review"
   ```
2. In STRIVON mit **Testcode A** anmelden („Mit Testcode anmelden“) und kurz das Onboarding durchklicken.
   Dasselbe mit **Testcode B**, z. B. im Browser auf `https://<deine Domain>/`.
3. Konto A und B unter **Freunde** gegenseitig als Freunde hinzufügen, damit Apple den Chat testen kann.
4. Testcode A in Abschnitt 4 bei „Anmeldung erforderlich“ eintragen, beide Codes in den Notizen ersetzen.
   **Nie** in dieses Repo schreiben (es ist öffentlich). Nach der Prüfung kannst du die Codes sperren:
   `malinpaulainvestieren strivon code liste` und `malinpaulainvestieren strivon code sperren <id>`.

## 6. Freunde einladen

TestFlight → **Externe Tests** → **+** (neue Gruppe, z. B. „Freunde“) → Build hinzufügen → **Tester** → E-Mail-Adressen
eintragen oder **Öffentlichen Link aktivieren** und den Link teilen. Die Freunde installieren die App **TestFlight**
(https://apps.apple.com/app/testflight/id899247664) und tippen auf die Einladung.
Wer keinen Code von dir hat, erstellt einfach ein eigenes Konto.

## 7. Später fürs Einreichen im App Store: Altersfreigabe

App Store Connect → App → **App-Informationen** → **Altersfreigabe**: ehrlich beantworten.
**Nutzergenerierte Inhalte: ja** (Feed, Kommentare, Profilbilder), **Nachrichten/Chat zwischen Nutzern: ja**
(Freunde-Chats mit Fotos), keine medizinischen Diagnosen, keine Werbung, kein uneingeschränkter Webzugang.
Apple berechnet die Einstufung aus den Antworten. Melden und Blockieren gibt es überall, wo Inhalte anderer zu sehen sind.
