/**
 * Einstieg der statischen Vorschau: dieselben Seiten und Komponenten wie die echte App,
 * aber mit Hash-Router (shims/) und aufgezeichneten Demo-Antworten (mock.ts).
 */
import "./mock";
import "../app/globals.css";
import "./fonts.css";

import { Component, type ComponentType, type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { AppShell } from "@/components/shell/AppShell";
import { InstrumentView } from "@/components/instrument/InstrumentView";
import { getStreamManager } from "@/lib/stream";
import { applyTheme, readThemePref } from "@/lib/theme";

import Dashboard from "../app/(app)/page";
import Admin from "../app/(app)/admin/page";
import Aktien from "../app/(app)/aktien/page";
import Alerts from "../app/(app)/alerts/page";
import Assistent from "../app/(app)/assistent/page";
import Berichte from "../app/(app)/berichte/page";
import Devisen from "../app/(app)/devisen-anleihen/page";
import Einstellungen from "../app/(app)/einstellungen/page";
import Etfs from "../app/(app)/etfs/page";
import Ideen from "../app/(app)/ideen/page";
import Kalender from "../app/(app)/kalender/page";
import KiAnalysen from "../app/(app)/ki-analysen/page";
import Krypto from "../app/(app)/krypto/page";
import Maerkte from "../app/(app)/maerkte/page";
import Nachrichten from "../app/(app)/nachrichten/page";
import Portfolio from "../app/(app)/portfolio/page";
import Rohstoffe from "../app/(app)/rohstoffe/page";
import Screener from "../app/(app)/screener/page";
import Strategien from "../app/(app)/strategien/page";
import Vergleich from "../app/(app)/vergleich/page";
import Watchlists from "../app/(app)/watchlists/page";
import Wirtschaft from "../app/(app)/wirtschaft/page";
import NotFound from "../app/not-found";
import { Providers } from "../app/providers";
import LegalLayout from "../app/rechtliches/layout";
import Datenschutz from "../app/rechtliches/datenschutz/page";
import Impressum from "../app/rechtliches/impressum/page";
import Nutzung from "../app/rechtliches/nutzungsbedingungen/page";
import Risiko from "../app/rechtliches/risikohinweise/page";
import { loadSnapshot, snapshotInfo } from "./mock";
import { useLoc } from "./router";
import Link from "./shims/next-link";

const APP: Record<string, ComponentType> = {
  "/": Dashboard,
  "/maerkte": Maerkte,
  "/aktien": Aktien,
  "/etfs": Etfs,
  "/krypto": Krypto,
  "/rohstoffe": Rohstoffe,
  "/devisen-anleihen": Devisen,
  "/ki-analysen": KiAnalysen,
  "/ideen": Ideen,
  "/screener": Screener,
  "/wirtschaft": Wirtschaft,
  "/nachrichten": Nachrichten,
  "/kalender": Kalender,
  "/portfolio": Portfolio,
  "/watchlists": Watchlists,
  "/strategien": Strategien,
  "/assistent": Assistent,
  "/alerts": Alerts,
  "/einstellungen": Einstellungen,
  "/admin": Admin,
  "/berichte": Berichte,
  "/vergleich": Vergleich,
};
const LEGAL: Record<string, ComponentType> = {
  "/rechtliches/impressum": Impressum,
  "/rechtliches/datenschutz": Datenschutz,
  "/rechtliches/nutzungsbedingungen": Nutzung,
  "/rechtliches/risikohinweise": Risiko,
};

function fmtStand(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
}

function PreviewBanner() {
  return (
    <div
      role="note"
      className="border-b border-line bg-elevated px-4 py-1.5 text-center text-xs leading-relaxed text-muted"
    >
      <span className="font-medium text-fg">Vorschau</span> · ausschließlich synthetische Demo-Daten (keine echten
      Kurse) · nur lesend, nichts wird gespeichert · keine Live-Verbindung · aufgezeichnet {fmtStand(snapshotInfo.recorded_at)}
    </div>
  );
}

class Boundary extends Component<{ children: ReactNode; resetKey: string }, { err: Error | null; key: string }> {
  state = { err: null as Error | null, key: this.props.resetKey };
  static getDerivedStateFromError(err: Error) {
    return { err };
  }
  static getDerivedStateFromProps(p: { resetKey: string }, s: { key: string; err: Error | null }) {
    return p.resetKey !== s.key ? { err: null, key: p.resetKey } : null;
  }
  render() {
    if (this.state.err) {
      if (this.state.err.message === "NEXT_NOT_FOUND") return <NotFound />;
      return (
        <div className="mx-auto max-w-xl p-8 text-sm text-muted">
          Diese Ansicht konnte in der Vorschau nicht dargestellt werden.{" "}
          <Link href="/" className="text-accent underline">
            Zur Übersicht
          </Link>
        </div>
      );
    }
    return this.props.children;
  }
}

function LoginNotice() {
  return (
    <div className="flex min-h-[70dvh] flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-base font-semibold">Anmeldung</h1>
      <p className="max-w-sm text-sm text-muted">
        In der Vorschau bist du automatisch angemeldet. Im echten Betrieb meldest du dich mit Benutzername, Passwort und
        Zwei-Faktor-Code an.
      </p>
      <Link href="/" className="text-sm text-accent underline-offset-2 hover:underline">
        Zur Übersicht
      </Link>
    </div>
  );
}

function Routes() {
  const { pathname } = useLoc();
  let body: ReactNode;
  const inst = /^\/instrumente\/(\d+)$/.exec(pathname);
  if (pathname === "/login") body = <LoginNotice />;
  else if (LEGAL[pathname]) {
    const P = LEGAL[pathname];
    body = (
      <LegalLayout>
        <P />
      </LegalLayout>
    );
  } else if (inst || APP[pathname]) {
    const P = APP[pathname];
    body = <AppShell>{inst ? <InstrumentView key={inst[1]} id={Number(inst[1])} /> : <P />}</AppShell>;
  } else body = <NotFound />;
  return (
    <>
      <PreviewBanner />
      <Boundary resetKey={pathname}>{body}</Boundary>
    </>
  );
}

// Keine Live-Verbindung in der Vorschau: Status dauerhaft „getrennt“ statt Wiederverbindungsversuchen.
{
  const m = getStreamManager() as unknown as { setStatus: (s: string) => void };
  const set = m.setStatus.bind(m);
  m.setStatus = () => set("getrennt");
}

const status = document.getElementById("boot-status");
try {
  applyTheme(readThemePref());
} catch {
  /* Standard bleibt dunkel */
}
loadSnapshot((n) => {
  if (status) status.textContent = `Lade Demo-Daten … ${(n / 1048576).toFixed(1)} MB`;
})
  .then(() => {
    document.getElementById("boot")?.remove();
    createRoot(document.getElementById("root") as HTMLElement).render(
      <StrictMode>
        <Providers>
          <Routes />
        </Providers>
      </StrictMode>,
    );
  })
  .catch((e: Error) => {
    if (status) status.textContent = `Vorschau konnte nicht geladen werden: ${e.message}`;
  });
