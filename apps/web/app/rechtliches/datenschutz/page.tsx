import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Datenschutz" };

export default function DatenschutzPage() {
  return (
    <article>
      <h1>Datenschutzhinweise</h1>
      <p className="text-muted">
        Diese Hinweise beschreiben, welche Daten die Informationsseite „malinpaulainvestieren“ verarbeitet. Verantwortlich
        ist der im <Link href="/rechtliches/impressum" className="text-accent hover:underline">Impressum</Link> genannte
        Betreiber. Die Seite ist privat: Zutritt haben nur der Inhaber und Gäste mit einem persönlichen Börsenpass.
      </p>

      <h2>1. Aufruf der Seite</h2>
      <p>
        Beim Aufruf verarbeitet der Server technisch notwendige Angaben (IP-Adresse, Zeitpunkt, aufgerufene Adresse,
        Browserkennung), um die Seite auszuliefern und vor Angriffen zu schützen (Art. 6 Abs. 1 lit. f DSGVO). Die
        Seite wird auf einem gemieteten Server eines Hosting-Anbieters betrieben, der im Auftrag des Betreibers tätig
        ist. Es gibt kein Tracking, keine Analysewerkzeuge und keine Werbung.
      </p>

      <h2>2. Zugang mit Börsenpass (Gäste)</h2>
      <ul>
        <li>
          Der Börsenpass ist ein zufälliger Einmal-Code, den nur der Inhaber vergibt. Gespeichert wird er als Hash; im
          Klartext (verschlüsselt) nur, solange er noch nicht eingelöst ist.
        </li>
        <li>
          Beim Einlösen entsteht ein Gastzugang ohne Namen, E-Mail-Adresse oder Passwort (interne Kennung
          „gast-Nummer“). Der Inhaber kann ihm eine Bezeichnung geben, z. B. einen Vornamen.
        </li>
        <li>
          Gespeichert werden Zeitpunkt des Einlösens, letzte Aktivität sowie eine aus der Browserkennung abgeleitete
          Gerätebezeichnung (z. B. „iPhone · Safari“), damit der Inhaber erkennt, welches Gerät einen Pass nutzt.
        </li>
        <li>
          Das Gerät wird über das Sitzungs-Cookie gemerkt (bis zu 365 Tage, bei jedem Besuch verlängert). Es endet mit
          Abmelden, Löschen der Cookies oder Sperren des Passes durch den Inhaber; ein Pass funktioniert nur einmal.
        </li>
      </ul>
      <p>Zweck: Schutz der privaten Seite vor fremdem Zugriff (Art. 6 Abs. 1 lit. f DSGVO).</p>

      <h2>3. Konto und Anmeldung (Inhaber)</h2>
      <ul>
        <li>Benutzername, E-Mail-Adresse (zur Bestätigung des Kontos und zum Zurücksetzen des Passworts), Rolle, Zeitpunkt der letzten Anmeldung, Zeitpunkt der Zustimmung zu Nutzungsbedingungen und Datenschutzhinweisen.</li>
        <li>Passwort nur als Argon2id-Hash; der Klartext wird nicht gespeichert.</li>
        <li>Zwei-Faktor-Geheimnis verschlüsselt; Wiederherstellungscodes nur als Hash.</li>
        <li>
          Sitzungen: zufälliges Sitzungstoken (gespeichert als Hash), IP-Adresse, Browserkennung, Zeitstempel. Sitzungen
          laufen nach Inaktivität bzw. Höchstdauer ab und lassen sich unter Einstellungen › Sicherheit widerrufen.
        </li>
        <li>
          Sicherheitsprotokoll (Anmeldungen, Fehlversuche, Einstellungsänderungen) mit Zeitpunkt und IP-Adresse – ohne
          Passwörter oder API-Schlüssel.
        </li>
      </ul>
      <p>Zweck: Schutz des Zugangs und Nachvollziehbarkeit sicherheitsrelevanter Vorgänge (Art. 6 Abs. 1 lit. b und f DSGVO).</p>

      <h2>4. Gespeicherte Inhalte</h2>
      <p>
        Selbst gespeicherte Inhalte wie Watchlists, Alarme, Notizen, Musterdepots und Darstellungseinstellungen. Sie
        sind nur für das eigene Konto sichtbar, liegen in der Datenbank des Betreibers und werden nicht an Dritte
        verkauft oder für Werbung genutzt.
      </p>

      <h2>5. Cookies und lokaler Speicher</h2>
      <ul>
        <li>
          <code>mi_session</code> – technisch notwendiges Sitzungs-Cookie nach der Anmeldung bzw. dem Einlösen des
          Börsenpasses (HttpOnly, SameSite=Strict; bei Gästen bis zu 365 Tage gültig).
        </li>
        <li>
          <code>mi_csrf</code> – technisch notwendiges Cookie zum Schutz vor gefälschten Anfragen.
        </li>
        <li>Lokaler Browserspeicher für Darstellung (z. B. Farbschema, Layout). Kein Tracking, keine Analysewerkzeuge, keine Werbe-Cookies.</li>
      </ul>

      <h2>6. Externe Dienste und Links</h2>
      <p>
        Markt-, Nachrichten- und Makrodaten werden serverseitig bei den in den Einstellungen aktivierten Anbietern
        abgerufen. Dabei werden API-Schlüssel des Betreibers verwendet; personenbezogene Nutzerdaten werden dafür nicht
        übermittelt. Bei aktivierter KI-Funktion werden Markt- und Nachrichtentexte sowie Fragen an den Assistenten
        (einschließlich des dafür nötigen Kontexts, z. B. Portfoliobestände) an den konfigurierten KI-Anbieter
        übertragen. Benachrichtigungen per E-Mail oder Web-Push erfolgen nur, wenn sie eingerichtet wurden; dabei
        erhält der jeweilige Zustelldienst die Empfängeradresse bzw. Push-Kennung und den Nachrichtentext.
      </p>
      <p>
        Kurse und Meldungen von Yahoo Finance, Nachrichtenseiten und YouTube-Kanälen ruft der Server ab – ohne
        Nutzerdaten. Links im Quellen-Check und bei Nachrichten führen zu diesen fremden Seiten; erst beim Anklicken
        verbindet sich Ihr Browser dorthin, und es gelten deren Datenschutzhinweise.
      </p>

      <h2>7. Speicherdauer</h2>
      <p>
        Kontodaten bis zur Löschung des Kontos; Gastzugänge, bis der Inhaber den Börsenpass sperrt bzw. auf Wunsch; abgelaufene Sitzungen und Protokolle nach den im Betrieb festgelegten
        Fristen. Sicherungen (Backups) werden gemäß der eingestellten Aufbewahrungsdauer überschrieben.
      </p>

      <h2>8. Ihre Rechte</h2>
      <p>
        Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit und Widerspruch (Art. 15–21 DSGVO) sowie
        Beschwerde bei einer Datenschutzaufsichtsbehörde (Art. 77 DSGVO). Ein vollständiger Datenexport (ZIP/JSON) und
        die Löschung stehen angemeldet unter Einstellungen › Daten zur Verfügung; Gäste wenden sich dafür an den
        Inhaber.
      </p>
    </article>
  );
}
