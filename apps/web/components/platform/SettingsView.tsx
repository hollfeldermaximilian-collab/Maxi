"use client";
/** Einstellungsseite (Pflichtenheft Kap. 18/02): Reiter, per ?tab= verlinkbar. */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import { SettingsNotifications } from "@/components/alerts/SettingsNotifications";
import { SettingsTax } from "@/components/portfolio/SettingsTax";
import { SettingsScoring } from "@/components/ranking/SettingsScoring";
import { PageHeader, Tabs, type TabItem } from "@/components/ui";
import { PRIVATE_SITE } from "@/lib/access";
import { isAdmin, useSession } from "@/lib/session";

import { AccessCodesTab } from "./settings/AccessCodesTab";
import { AiBudgetTab } from "./settings/AiBudgetTab";
import { AppearanceTab } from "./settings/AppearanceTab";
import { DataTab } from "./settings/DataTab";
import { IntervalsTab } from "./settings/IntervalsTab";
import { KeysTab } from "./settings/KeysTab";
import { PersonalTab } from "./settings/PersonalTab";
import { SecurityTab } from "./settings/SecurityTab";
import { SourcesTab } from "./settings/SourcesTab";
import { UserNotificationsTab } from "./settings/UserNotificationsTab";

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

type SettingsTab = TabItem & { render: () => ReactNode };

/** Registrierte Nutzer: nur eigene Einstellungen (Profil, Sicherheit, Darstellung, Benachrichtigungen, Daten). */
const USER_TABS: SettingsTab[] = [
  { id: "persoenlich", label: "Profil", render: () => <PersonalTab /> },
  { id: "sicherheit", label: "Sicherheit", render: () => <SecurityTab /> },
  { id: "darstellung", label: "Darstellung", render: () => <AppearanceTab /> },
  { id: "benachrichtigungen", label: "Benachrichtigungen", render: () => <UserNotificationsTab /> },
  { id: "daten", label: "Datenexport & Konto löschen", render: () => <DataTab /> },
];

/** Gäste der privaten Seite (Börsenpass): kein Passwort, keine E-Mail – nur Darstellung. */
const GUEST_TABS: SettingsTab[] = [{ id: "darstellung", label: "Darstellung", render: () => <AppearanceTab /> }];

const TABS: SettingsTab[] = [
  ...(PRIVATE_SITE ? [{ id: "zugang", label: "Zugangscodes", render: () => <AccessCodesTab /> }] : []),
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
  const session = useSession();
  const tabs = isAdmin(session) ? TABS : session?.user?.guest ? GUEST_TABS : USER_TABS;
  const requested = params.get("tab") ?? tabs[0].id;
  const active = tabs.find((t) => t.id === requested) ?? tabs[0];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Einstellungen" subtitle="Konto, Sicherheit und persönliche Vorlieben" />
      <Tabs
        ariaLabel="Einstellungsbereiche"
        tabs={tabs.map(({ id, label }) => ({ id, label }))}
        value={active.id}
        onChange={(id) => router.replace(`${pathname}?tab=${id}`, { scroll: false })}
      />
      <div role="tabpanel" aria-labelledby={`tab-${active.id}`} className="pt-2">
        {active.render()}
      </div>
    </div>
  );
}
