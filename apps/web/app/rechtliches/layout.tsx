import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

const PAGES = [
  { href: "/rechtliches/impressum", label: "Impressum" },
  { href: "/rechtliches/datenschutz", label: "Datenschutz" },
  { href: "/rechtliches/nutzungsbedingungen", label: "Nutzungsbedingungen" },
  { href: "/rechtliches/risikohinweise", label: "Risikohinweise" },
  { href: "/rechtliches/quellen", label: "Quellenangaben" },
];

/** Öffentliche Rechtstexte – ohne Anmeldung erreichbar, ohne App-Shell. */
export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
            <ArrowLeft className="size-4" aria-hidden /> Malin Paula Investieren
          </Link>
          <nav aria-label="Rechtliches" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {PAGES.map((p) => (
              <Link key={p.href} href={p.href} className="text-muted hover:text-fg">
                {p.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main
        id="inhalt"
        className="mx-auto max-w-3xl px-4 py-8 text-sm leading-relaxed text-fg [&_h1]:mb-2 [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-8 [&_h2]:text-base [&_h2]:font-semibold [&_li]:mt-1 [&_p]:mt-2 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5"
      >
        {children}
      </main>
    </div>
  );
}
