import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SourceCheckBody, type SourceCheckItem, type SourceCheckResponse } from "./SourceCheck";

const item = (id: number, source: string, extra: Partial<SourceCheckItem> = {}): SourceCheckItem => ({
  id,
  title: `Meldung ${id}`,
  url: `https://example.org/${id}`,
  source,
  via: null,
  media_type_label: "Artikel",
  kind: "unabhaengig",
  language: "de",
  published_at: "2026-12-18T10:00:00Z",
  received_at: "2026-12-18T10:00:00Z",
  credibility: { score: 82, label: "hoch", factors: ["Quellentyp: Artikel"] },
  named_in_title: true,
  confirmed_by: [],
  ...extra,
});

describe("Quellen-Check", () => {
  it("zeigt drei Quellen mit Links, Einordnung und Hinweisen", () => {
    const d: SourceCheckResponse = {
      available: true,
      window_days: 14,
      verdict: { level: "gut", text: "Gut belegt: drei seriöse, voneinander unabhängige Quellen.", count: 3 },
      sources: [
        item(1, "Reuters", {
          via: "Yahoo Finance",
          language: "en",
          confirmed_by: ["Handelsblatt"],
          questions: ["Gefunden über Yahoo Finance"],
        }),
        item(2, "Handelsblatt"),
        item(3, "FAZ"),
      ],
      company: [item(4, "EQS", { kind: "firma", media_type_label: "Pressemitteilung" })],
      opinion: [
        item(5, "Motley Fool", { kind: "meinung", media_type_label: "Blog", credibility: { score: 40, label: "niedrig", factors: [] } }),
      ],
      weaker: [],
      price: {
        provider: "yahoo_public",
        attribution: null,
        as_of: "2026-12-18T10:00:00Z",
        label: "verzögert",
        unofficial: true,
        delay_minutes: 15,
        check_links: [{ label: "Yahoo Finance: SIE.DE", url: "https://finance.yahoo.com/quote/SIE.DE" }],
      },
      method: ["Gezählt werden nur unabhängige Quellen."],
    };
    render(<SourceCheckBody d={d} />);
    expect(screen.getByText(/Gut belegt/)).toBeTruthy();
    const list = screen.getByRole("list", { name: "Seriöse, unabhängige Quellen" });
    expect(list.querySelectorAll(":scope > li")).toHaveLength(3);
    const link = screen.getByRole("link", { name: /Meldung 1/ });
    expect(link.getAttribute("href")).toBe("https://example.org/1");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.getByText(/Reuters · Artikel · .* · über Yahoo Finance · EN/)).toBeTruthy();
    expect(screen.getByText(/Ebenfalls berichtet von: Handelsblatt/)).toBeTruthy();
    expect(screen.getByText("Angaben des Unternehmens")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Yahoo Finance: SIE.DE" }).getAttribute("href")).toBe("https://finance.yahoo.com/quote/SIE.DE");
    expect(screen.getByText("Yahoo Finance")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/inoffiziell/i);
  });

  it("sagt ehrlich, wenn keine seriöse Quelle vorliegt", () => {
    render(
      <SourceCheckBody
        d={{ available: true, verdict: { level: "keine", text: "Keine seriöse, unabhängige Quelle.", count: 0 }, sources: [] }}
      />,
    );
    expect(screen.getByText(/Keine seriöse/)).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Seriöse, unabhängige Quellen" })).toBeNull();
  });
});
