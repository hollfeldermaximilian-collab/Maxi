import type { Metadata } from "next";

export const metadata: Metadata = { title: "Quellenangaben" };

const SOURCES: { name: string; attribution: string; use: string; href: string }[] = [
  {
    name: "Europäische Zentralbank (EZB)",
    attribution: "Quelle: EZB-Statistiken (ECB statistics)",
    use: "Zinsen, Wechselkurs-Referenzwerte und Wirtschaftsdaten; öffentliche Anzeige mit Quellenangabe.",
    href: "https://www.ecb.europa.eu/stats/ecb_statistics/governance_and_quality_framework/html/usage_policy.en.html",
  },
  {
    name: "Deutsche Bundesbank",
    attribution: "Quelle: Deutsche Bundesbank",
    use: "Statistiken des Europäischen Systems der Zentralbanken; öffentliche Anzeige mit Quellenangabe.",
    href: "https://www.bundesbank.de/de/startseite/benutzerhinweise/nutzungsbedingungen-regelung-fuer-die-weiterverwendung-von-eszb-statistiken-613500",
  },
  {
    name: "U.S. Securities and Exchange Commission (SEC EDGAR)",
    attribution: "Quelle: SEC EDGAR",
    use: "Pflichtveröffentlichungen und Unternehmenskennzahlen US-börsennotierter Unternehmen.",
    href: "https://www.sec.gov/os/accessing-edgar-data",
  },
  {
    name: "Federal Reserve Bank of St. Louis (FRED)",
    attribution: "Quelle: FRED, Federal Reserve Bank of St. Louis",
    use: "Gemeinfreie Wirtschaftsreihen öffentlich (u. a. US-Renditen der Federal Reserve, H.15); urheberrechtlich geschützte Reihen nur für den Betreiber.",
    href: "https://fred.stlouisfed.org/docs/api/terms_of_use.html",
  },
  {
    name: "U.S. Energy Information Administration (EIA)",
    attribution: "Quelle: U.S. Energy Information Administration, über FRED",
    use: "Spotpreise für Rohöl (Brent, WTI) und Erdgas (Henry Hub); gemeinfreie Daten der US-Regierung.",
    href: "https://www.eia.gov/about/copyrights_reuse.php",
  },
  {
    name: "CoinGecko",
    attribution: "Data provided by CoinGecko",
    use: "Kryptowerte (kostenloser Zugang, nicht-kommerzielle Seite) – mit sichtbarer Quellenangabe und Link.",
    href: "https://www.coingecko.com/en/api_terms",
  },
];

export default function QuellenPage() {
  return (
    <article>
      <h1>Quellenangaben</h1>
      <p>
        malinpaulainvestieren zeigt öffentlich nur Daten aus Quellen, deren Nutzungsbedingungen eine Anzeige erlauben. Werte aus anderen
        Quellen erscheinen als „Nur mit lizenzierter Datenquelle verfügbar“ – es werden keine Ersatzwerte angezeigt. Börsenkurse werden
        öffentlich erst angezeigt, wenn ein lizenzierter Kursanbieter angebunden ist.
      </p>
      <h2>Datenquellen</h2>
      <ul>
        {SOURCES.map((s) => (
          <li key={s.name}>
            <strong>{s.name}</strong> – {s.use} Angabe: „{s.attribution}“.{" "}
            <a href={s.href} target="_blank" rel="noopener noreferrer" className="text-accent underline-offset-2 hover:underline">
              Nutzungsbedingungen
            </a>
          </li>
        ))}
      </ul>
      <h2>Private Seite: Yahoo Finance</h2>
      <p>
        Auf der privaten Seite (nur Inhaber und Gäste mit Börsenpass) sind Kurse, Kursverläufe, Geschäftszahlen (Umsatz, Gewinn, Bilanz,
        Cashflow, Aktienanzahl) und Meldungen von Yahoo Finance die Hauptquelle. Genutzt werden nur öffentlich erreichbare Abfragen ohne
        Anmeldung, nicht kommerziell und für einen kleinen, eingeladenen Kreis. Einen Lizenzvertrag mit Yahoo gibt es dafür nicht: Kurse können je
        nach Börse verzögert sein und sind entsprechend gekennzeichnet. Die Marktkapitalisierung wird aus Kurs × Aktienanzahl berechnet und
        nur gezeigt, wenn sie zum Umsatz plausibel passt. Daten: Yahoo Finance / jeweilige Börsen und Unternehmensabschlüsse; Meldungen: die
        jeweils genannten Herausgeber.
      </p>
      <h2>Nachrichten und Quellen-Check</h2>
      <p>
        Nachrichten werden nur mit Titel, Quelle, Zeitpunkt, kurzem Anriss und Link zur Originalquelle angezeigt. Die Rechte an den Inhalten
        liegen bei den jeweiligen Herausgebern (z. B. Nachrichtenagenturen, Zeitungen, Wirtschaftsredaktionen, YouTube-Kanäle von
        Nachrichtensendern).
      </p>
      <p>
        Der Quellen-Check nennt je Wert bis zu drei seriöse, voneinander unabhängige Quellen zum Nachlesen. Die Seriosität ist eine
        Einordnung nach Quellentyp, bekanntem Herausgeber, Autor, Interessenkonflikten, reißerischer Sprache und Bestätigung durch andere
        Quellen – kein Wahrheitsurteil und keine Anlageberatung. Pressemitteilungen gelten als Angaben des Unternehmens, Blogs, Videos und
        Foren als Meinung.
      </p>
    </article>
  );
}
