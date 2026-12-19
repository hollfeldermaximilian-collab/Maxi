import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Gallery } from "./Gallery";

export const metadata: Metadata = {
  title: "Diagramm-Galerie (Entwicklung)",
  robots: { index: false, follow: false },
};

/** Entwicklungsgalerie aller Diagramme mit synthetischen Beispieldaten – in Produktion nicht erreichbar. */
export default function DiagrammePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Gallery />;
}
