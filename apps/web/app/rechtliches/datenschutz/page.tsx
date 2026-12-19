import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Datenschutz" };

export default function DatenschutzPage() {
  return (
    <article>
      <h1>Datenschutzhinweise</h1>
      <p className="text-muted">
        Diese Hinweise beschreiben, welche Daten das private Werkzeug „Market Intelligence“ verarbeitet. Verantwortlich
        ist der im <Link href="/rechtliches/impressum" className="text-accent hover:underline">Impressum</Link> genannte
        Betreiber. Bei rein persönlicher Nutzung kann die Haushaltsausnahme (Art. 2 Abs. 2 lit. c DSGVO) greifen; die
        folgenden Angaben gelten unabhängig davon als Transparenzinformation.
      </p>

      <h2>1. Konto und Anmeldung</h2>
      <ul>
        <li>Benutzername, optional eine E-Mail-Adresse, Rolle, Zeitpunkt der letzten Anmeldung.</li>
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

      <h2>2. Nutzungsdaten im Werkzeug</h2>
      <p>
        Selbst eingegebene Inhalte wie Portfolios, Transaktionen, Watchlists, Alarme, Notizen, Strategien und
        Darstellungseinstellungen. Diese Daten liegen in der Datenbank des Betreibers und werden nicht an Dritte
        verkauft oder für Werbung genutzt.
      </p>

      <h2>3. Cookies und lokaler Speicher</h2>
      <ul>
        <li>
          <code>mi_session</code> – technisch notwendiges Sitzungs-Cookie (HttpOnly, SameSite=Strict).
        </li>
        <li>
          <code>mi_csrf</code> – technisch notwendiges Cookie zum Schutz vor gefälschten Anfragen.
        </li>
        <li>Lokaler Browserspeicher für Darstellung (z. B. Farbschema, Layout). Kein Tracking, keine Analysewerkzeuge, keine Werbe-Cookies.</li>
      </ul>

      <h2>4. Externe Dienste</h2>
      <p>
        Markt-, Nachrichten- und Makrodaten werden serverseitig bei den in den Einstellungen aktivierten Anbietern
        abgerufen. Dabei werden API-Schlüssel des Betreibers verwendet; personenbezogene Nutzerdaten werden dafür nicht
        übermittelt. Bei aktivierter KI-Funktion werden Markt- und Nachrichtentexte sowie Fragen an den Assistenten
        (einschließlich des dafür nötigen Kontexts, z. B. Portfoliobestände) an den konfigurierten KI-Anbieter
        übertragen. Benachrichtigungen per E-Mail oder Web-Push erfolgen nur, wenn sie eingerichtet wurden; dabei
        erhält der jeweilige Zustelldienst die Empfängeradresse bzw. Push-Kennung und den Nachrichtentext.
      </p>

      <h2>5. Speicherdauer</h2>
      <p>
        Kontodaten bis zur Löschung des Kontos; abgelaufene Sitzungen und Protokolle nach den im Betrieb festgelegten
        Fristen. Sicherungen (Backups) werden gemäß der eingestellten Aufbewahrungsdauer überschrieben.
      </p>

      <h2>6. Ihre Rechte</h2>
      <p>
        Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit und Widerspruch (Art. 15–21 DSGVO) sowie
        Beschwerde bei einer Datenschutzaufsichtsbehörde (Art. 77 DSGVO). Ein vollständiger Datenexport (ZIP/JSON) und
        die Löschung stehen angemeldet unter Einstellungen › Daten zur Verfügung.
      </p>
    </article>
  );
}
