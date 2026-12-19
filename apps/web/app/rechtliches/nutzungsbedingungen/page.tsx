import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Nutzungsbedingungen" };

export default function NutzungsbedingungenPage() {
  return (
    <article>
      <h1>Nutzungsbedingungen</h1>

      <h2>1. Angebot</h2>
      <p>
        malinpaulainvestieren ist eine Informationsseite über Aktien, Märkte und andere Anlagen. Die Inhalte können ohne Konto
        angesehen werden. Mit einem kostenlosen Konto lassen sich zusätzlich eigene Watchlists, Alarme und
        Einstellungen speichern. Zugangsdaten und Wiederherstellungscodes sind geheim zu halten; Konten dürfen nicht
        weitergegeben werden. Konten, die missbräuchlich genutzt werden, können gesperrt werden.
      </p>

      <h2>2. Keine Anlageberatung</h2>
      <p>
        Alle Inhalte – Kurse, Kennzahlen, Scores, Ranglisten, Investmentideen, KI-Analysen, Prognosen, Backtests und
        Steuerschätzungen – dienen ausschließlich der Information und eigenen Recherche. Sie sind keine Anlageberatung,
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
        <li>Öffentlich angezeigt werden nur Daten, deren Lizenz eine Anzeige erlaubt (siehe <Link href="/rechtliches/quellen" className="text-accent hover:underline">Quellen</Link>). Angezeigte Daten dürfen nicht automatisiert abgerufen, weiterverbreitet oder weiterverkauft werden.</li>
        <li>Datenquellen ohne Lizenzvertrag (z. B. Yahoo Finance) sind standardmäßig deaktiviert und werden öffentlich nie angezeigt.</li>
        <li>Inhalte aus sozialen Medien, Videos, Podcasts und Blogs gelten als Meinung. Die Seriositätseinordnung ist eine Einschätzung, keine Garantie für Richtigkeit.</li>
      </ul>

      <h2>4. Keine Handelsfunktion</h2>
      <p>
        Über die Seite können keine Wertpapiere gekauft oder verkauft werden. Musterdepots und Strategien sind
        simuliert.
      </p>

      <h2>5. Weitergabe von Ergebnissen</h2>
      <p>
        Wer Analysen oder Einschätzungen von dieser Seite selbst öffentlich verbreitet, kann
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
