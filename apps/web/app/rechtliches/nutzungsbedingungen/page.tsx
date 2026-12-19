import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Nutzungsbedingungen" };

export default function NutzungsbedingungenPage() {
  return (
    <article>
      <h1>Nutzungsbedingungen</h1>

      <h2>1. Privates Werkzeug</h2>
      <p>
        Market Intelligence ist ein privates Analysewerkzeug für den Eigentümer und von ihm ausdrücklich berechtigte
        Personen. Es gibt keine öffentliche Registrierung. Zugangsdaten und Wiederherstellungscodes sind geheim zu
        halten; Zugänge dürfen nicht weitergegeben werden.
      </p>

      <h2>2. Keine Anlageberatung</h2>
      <p>
        Alle Inhalte – Kurse, Kennzahlen, Scores, Ranglisten, Investmentideen, KI-Analysen, Prognosen, Backtests und
        Steuerschätzungen – dienen ausschließlich der eigenen Information und Recherche. Sie sind keine Anlageberatung,
        keine Anlageempfehlung und keine Aufforderung zum Kauf oder Verkauf. Anlageentscheidungen trifft jede Person
        selbst und auf eigenes Risiko. Siehe die{" "}
        <Link href="/rechtliches/risikohinweise" className="text-accent hover:underline">
          Risikohinweise
        </Link>
        .
      </p>

      <h2>3. Daten und Quellen</h2>
      <ul>
        <li>Daten stammen von Drittanbietern und können verzögert, unvollständig oder fehlerhaft sein. Datenstand und Quelle werden, soweit bekannt, angezeigt.</li>
        <li>Die Lizenzbedingungen der Datenanbieter sind einzuhalten. Abgerufene Daten dürfen nicht öffentlich weiterverbreitet oder weiterverkauft werden.</li>
        <li>Inoffizielle Datenquellen sind standardmäßig deaktiviert und als solche gekennzeichnet.</li>
        <li>Inhalte aus sozialen Medien, Videos, Podcasts und Blogs gelten als Meinung. Die Seriositätseinordnung ist eine Einschätzung, keine Garantie für Richtigkeit.</li>
      </ul>

      <h2>4. Keine Handelsfunktion</h2>
      <p>
        Das Werkzeug führt keine Wertpapieraufträge aus. Musterdepots und Strategien sind simuliert. Eine
        Broker-Anbindung ist standardmäßig deaktiviert.
      </p>

      <h2>5. Weitergabe von Ergebnissen</h2>
      <p>
        Ergebnisse sind für den privaten Gebrauch bestimmt. Wer Analysen oder Empfehlungen öffentlich verbreitet, kann
        eigenen gesetzlichen Pflichten unterliegen (z. B. Offenlegungspflichten für Anlageempfehlungen nach der
        Marktmissbrauchsverordnung) und trägt dafür selbst die Verantwortung.
      </p>

      <h2>6. Verfügbarkeit und Haftung</h2>
      <p>
        Es besteht kein Anspruch auf ständige Verfügbarkeit oder Fehlerfreiheit. Für Entscheidungen auf Grundlage der
        Inhalte wird – soweit gesetzlich zulässig – keine Haftung übernommen.
      </p>
    </article>
  );
}
