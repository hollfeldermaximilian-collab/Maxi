import type { Metadata } from "next";

export const metadata: Metadata = { title: "Risikohinweise" };

export default function RisikohinweisePage() {
  return (
    <article>
      <h1>Risikohinweise</h1>
      <p className="rounded border border-warn/40 bg-warn-soft px-3 py-2">
        Keine Anlageberatung. Geldanlagen am Kapitalmarkt sind mit Risiken verbunden – bis hin zum Totalverlust des
        eingesetzten Kapitals.
      </p>

      <h2>Keine Anlageberatung, keine Finanzdienstleistung</h2>
      <p>
        Malin Paula Investieren ist eine reine Informationsseite über Aktien und andere Anlagen. Über die Seite kann nichts gekauft
        oder verkauft werden. Sie erbringt keine Anlageberatung, Anlagevermittlung,
        Finanzportfolioverwaltung oder sonstige Wertpapierdienstleistung im Sinne der Finanzmarktrichtlinie MiFID II
        bzw. des Wertpapierinstitutsgesetzes und des Kreditwesengesetzes und verfügt über keine Erlaubnis der
        Bundesanstalt für Finanzdienstleistungsaufsicht (BaFin). Die Inhalte berücksichtigen weder die persönlichen
        Verhältnisse noch Anlageziele, Erfahrungen, Risikotragfähigkeit oder steuerliche Situation. Eine Prüfung der
        Geeignetheit oder Angemessenheit findet nicht statt.
      </p>

      <h2>Anlagerisiken</h2>
      <ul>
        <li><strong>Totalverlust:</strong> Aktien, Anleihen, Fonds, ETFs, Rohstoffe und insbesondere Kryptowerte können erheblich an Wert verlieren, bis hin zum vollständigen Verlust.</li>
        <li><strong>Kursschwankungen:</strong> Kurse können stark und schnell schwanken. Kryptowerte sind besonders volatil und unterliegen teilweise geringerer Regulierung.</li>
        <li><strong>Emittentenrisiko:</strong> Bei Insolvenz eines Emittenten können Ansprüche ganz oder teilweise entfallen.</li>
        <li><strong>Liquiditätsrisiko:</strong> Wertpapiere lassen sich nicht immer zum gewünschten Zeitpunkt oder Preis verkaufen.</li>
        <li><strong>Währungsrisiko:</strong> Bei Anlagen in Fremdwährung wirken sich Wechselkursänderungen auf den Wert aus.</li>
        <li><strong>Hebel und Derivate:</strong> Gehebelte Produkte können Verluste vervielfachen und über den Einsatz hinausgehen.</li>
        <li><strong>Klumpenrisiko:</strong> Mangelnde Streuung erhöht das Verlustrisiko.</li>
      </ul>

      <h2>Grenzen der Analysen</h2>
      <ul>
        <li>Prognosen, Kursziele und Szenarien sind modellbasierte Spannen und keine Zusagen. Sie sind unsicher und können deutlich verfehlt werden.</li>
        <li>Einordnungen wie „könnte man kaufen“ oder „interessant“ beschreiben das Ergebnis eines Modells. Sie sind kein Versprechen, dass ein Kurs steigt, und keine Aufforderung zum Kauf oder Verkauf.</li>
        <li>Ein Score oder Rang ist keine Erfolgswahrscheinlichkeit. Vergangene Wertentwicklungen sind kein verlässlicher Indikator für künftige Ergebnisse.</li>
        <li>Backtests sind hypothetisch und können Verzerrungen enthalten (z. B. Survivorship Bias, Look-ahead Bias, fehlende Kosten).</li>
        <li>KI-Auswertungen werden automatisiert erstellt und können Fehler, Auslassungen oder falsche Zusammenhänge enthalten.</li>
        <li>Daten können verzögert, unvollständig oder fehlerhaft sein. Datenstand und Quelle sind zu beachten.</li>
        <li>Social-Media-, Video-, Podcast- und Blog-Inhalte gelten als Meinung. Die Seriositätseinordnung ist eine Einschätzung und ersetzt keine eigene Prüfung.</li>
        <li>Steuerliche Werte sind Schätzungen und keine Steuerberatung.</li>
      </ul>

      <h2>Marktmissbrauch</h2>
      <p>
        Einschätzungen und Prognosen werden regelbasiert bzw. automatisiert erzeugt; Methode, Datenstand und Quellen
        werden angegeben. Wer Inhalte weiterverbreitet, unterliegt gegebenenfalls eigenen Pflichten nach der
        Marktmissbrauchsverordnung (MAR), insbesondere zur objektiven Darstellung und Offenlegung von
        Interessenkonflikten. Gerüchte dürfen nicht als Tatsachen verbreitet werden; Marktmanipulation und
        Insiderhandel sind verboten.
      </p>

      <h2>Eigene Verantwortung</h2>
      <p>
        Anlageentscheidungen sollten nur nach eigener Prüfung und gegebenenfalls nach Beratung durch eine zugelassene
        Fachperson getroffen werden. Investieren Sie nur Geld, dessen Verlust Sie tragen können.
      </p>
    </article>
  );
}
