"use client";
/** Einstellungsseite (Pflichtenheft Kap. 18/02): Reiter, per ?tab= verlinkbar. */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import { SettingsNotifications } from "@/components/alerts/SettingsNotifications";
import { SettingsTax } from "@/components/portfolio/SettingsTax";
import { SettingsScoring } from "@/components/ranking/SettingsScoring";
import { PageHeader, Tabs, type TabItem } from "@/components/ui";

import { AiBudgetTab } from "./settings/AiBudgetTab";
import { AppearanceTab } from "./settings/AppearanceTab";
import { DataTab } from "./settings/DataTab";
import { IntervalsTab } from "./settings/IntervalsTab";
import { KeysTab } from "./settings/KeysTab";
import { PersonalTab } from "./settings/PersonalTab";
import { SecurityTab } from "./settings/SecurityTab";
import { SourcesTab } from "./settings/SourcesTab";

/** Slot eines anderen Bereichs; liefert er (noch) nichts, erscheint ein Hinweis statt einer leeren Fläche. */
function Slot({ children }: { children: ReactNode }) {
  return (
    <div>
      <div className="peer empty:hidden">{children}</div>
      <p className="hidden text-sm text-muted peer-empty:block">
        Für diesen Bereich sind noch keine Einstellungen verfügbar.
      </p>
    </div>
  );
}

const TABS: (TabItem & { render: () => ReactNode })[] = [
  { id: "sicherheit", label: "Sicherheit", render: () => <SecurityTab /> },
  { id: "darstellung", label: "Darstellung", render: () => <AppearanceTab /> },
  { id: "quellen", label: "Quellen & Seriosität", render: () => <SourcesTab /> },
  { id: "datenquellen", label: "Datenquellen & Schlüssel", render: () => <KeysTab /> },
  { id: "intervalle", label: "Intervalle", render: () => <IntervalsTab /> },
  { id: "ki", label: "KI & Budget", render: () => <AiBudgetTab /> },
  { id: "bewertung", label: "Bewertung", render: () => <Slot><SettingsScoring /></Slot> },
  { id: "benachrichtigungen", label: "Benachrichtigungen", render: () => <Slot><SettingsNotifications /></Slot> },
  { id: "steuern", label: "Steuern", render: () => <Slot><SettingsTax /></Slot> },
  { id: "persoenlich", label: "Persönliches", render: () => <PersonalTab /> },
  { id: "daten", label: "Daten", render: () => <DataTab /> },
];

export function SettingsView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() ?? "/einstellungen";
  const requested = params.get("tab") ?? "sicherheit";
  const active = TABS.find((t) => t.id === requested) ?? TABS[0];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Einstellungen" subtitle="Konto, Sicherheit, Datenquellen und persönliche Vorlieben" />
      <Tabs
        ariaLabel="Einstellungsbereiche"
        tabs={TABS.map(({ id, label }) => ({ id, label }))}
        value={active.id}
        onChange={(id) => router.replace(`${pathname}?tab=${id}`, { scroll: false })}
      />
      <div role="tabpanel" aria-labelledby={`tab-${active.id}`} className="pt-2">
        {active.render()}
      </div>
    </div>
  );
}
