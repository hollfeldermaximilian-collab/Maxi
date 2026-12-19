import {
  Activity,
  Bell,
  Bitcoin,
  Bot,
  BrainCircuit,
  Briefcase,
  CalendarDays,
  ChartCandlestick,
  Coins,
  FileText,
  FlaskConical,
  Gauge,
  Globe2,
  Landmark,
  LayoutDashboard,
  Layers,
  Lightbulb,
  ListFilter,
  Newspaper,
  Scale,
  Settings,
  ShieldCheck,
  Star,
  type LucideIcon,
} from "lucide-react";

import { accessFor, allows, type Access, type Viewer } from "@/lib/access";

/** `short`: Kurzlabel für die mobile Leiste. `access` wird aus dem Pfad abgeleitet (lib/access.ts). */
export type NavItem = { href: string; label: string; short?: string; icon: LucideIcon; keywords?: string };

/** Hauptnavigation – Reihenfolge exakt nach Pflichtenheft Kap. 02. */
export const NAV: NavItem[] = [
  { href: "/", label: "Übersicht", icon: LayoutDashboard, keywords: "dashboard start home" },
  { href: "/maerkte", label: "Märkte", icon: Globe2, keywords: "indizes heatmap marktbreite sektoren" },
  { href: "/aktien", label: "Aktien", icon: ChartCandlestick, keywords: "dax mdax s&p nasdaq" },
  { href: "/etfs", label: "ETFs/Fonds", icon: Layers, keywords: "etf fonds" },
  { href: "/krypto", label: "Krypto", icon: Bitcoin, keywords: "bitcoin ethereum crypto" },
  { href: "/rohstoffe", label: "Rohstoffe", icon: Coins, keywords: "gold öl silber commodities" },
  { href: "/devisen-anleihen", label: "Devisen/Anleihen", icon: Landmark, keywords: "fx währungen zinsen bonds" },
  { href: "/ki-analysen", label: "KI-Analysen", icon: BrainCircuit, keywords: "analyse ki marktanalyse" },
  { href: "/ideen", label: "Investmentideen", short: "Ideen", icon: Lightbulb, keywords: "top 10 ranking ideen chancen" },
  { href: "/screener", label: "Screener", icon: ListFilter, keywords: "filter suche" },
  { href: "/wirtschaft", label: "Wirtschaft", icon: Gauge, keywords: "makro inflation zinsen regime stimmung" },
  { href: "/nachrichten", label: "Nachrichten", icon: Newspaper, keywords: "news trends" },
  { href: "/kalender", label: "Kalender", icon: CalendarDays, keywords: "termine earnings dividenden zentralbanken" },
  { href: "/portfolio", label: "Portfolio", icon: Briefcase, keywords: "depot transaktionen steuern risiko" },
  { href: "/watchlists", label: "Watchlists", icon: Star, keywords: "beobachtungsliste" },
  { href: "/strategien", label: "Strategien", icon: FlaskConical, keywords: "backtest musterdepot paper" },
  { href: "/assistent", label: "Assistent", icon: Bot, keywords: "chat frage ki" },
  { href: "/alerts", label: "Alerts", icon: Bell, keywords: "alarme warnungen benachrichtigungen" },
  { href: "/einstellungen", label: "Einstellungen", icon: Settings, keywords: "konto sicherheit schlüssel quellen" },
  { href: "/admin", label: "Admin", icon: ShieldCheck, keywords: "betrieb jobs datenquellen kosten" },
];

/** Sekundärlinks (nicht Teil der Pflicht-Navigation). */
export const SECONDARY: NavItem[] = [
  { href: "/berichte", label: "Berichte", icon: FileText, keywords: "morgen abend wochen bericht" },
  { href: "/vergleich", label: "Vergleich", icon: Scale, keywords: "vergleichen" },
  { href: "/rechtliches/risikohinweise", label: "Rechtliches", icon: Activity, keywords: "impressum datenschutz risikohinweise nutzungsbedingungen" },
];

/** Untere Leiste auf dem Telefon (5 Kernziele; „Mehr“ öffnet die volle Navigation). Nicht erlaubte Ziele
 * werden der Reihe nach durch MOBILE_FALLBACK ersetzt. */
export const MOBILE_PRIMARY = ["/", "/maerkte", "/ideen", "/portfolio"];
const MOBILE_FALLBACK = ["/aktien", "/nachrichten", "/watchlists"];

export function navAccess(item: NavItem): Access {
  return accessFor(item.href.split("?")[0]);
}

/** Einträge, die die Rolle sehen darf. Eigentümer-Bereiche sind für alle anderen unsichtbar. */
export function visibleNav(items: NavItem[], viewer: Viewer): NavItem[] {
  return items.filter((n) => allows(viewer, navAccess(n)));
}

/** Persönliche Einträge, die Besucher sehen, aber erst nach Anmeldung nutzen können. */
export function lockedForVisitor(item: NavItem, viewer: Viewer): boolean {
  return viewer === "besucher" && navAccess(item) === "user";
}

/** Navigation je Rolle: Besucher sehen öffentliche Seiten und – gekennzeichnet – die persönlichen. */
export function navFor(viewer: Viewer): NavItem[] {
  return NAV.filter((n) => navAccess(n) !== "owner" || viewer === "owner");
}

export function mobilePrimary(viewer: Viewer): string[] {
  const fallback = MOBILE_FALLBACK.filter((h) => allows(viewer, accessFor(h)) && !MOBILE_PRIMARY.includes(h));
  return MOBILE_PRIMARY.map((h) => (allows(viewer, accessFor(h)) ? h : fallback.shift() ?? null)).filter((h): h is string => !!h);
}

export function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}
