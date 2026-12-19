"use client";
/** Darstellung: Farbschema und Hinweis auf die Anpassung der Übersicht. */
import Link from "next/link";

import { Field, Panel, Segmented } from "@/components/ui";
import { usePrefs } from "@/lib/prefs";
import { useThemePref, type ThemePref } from "@/lib/theme";

export function AppearanceTab() {
  const [theme, setTheme] = useThemePref();
  const { setPref } = usePrefs();
  return (
    <div className="flex flex-col gap-6">
      <Panel title="Darstellung">
        <div className="flex max-w-2xl flex-col gap-4 pb-4">
          <Field label="Farbschema" htmlFor="theme" hint="Wird auf diesem Gerät sofort angewendet.">
            <Segmented<ThemePref>
              ariaLabel="Farbschema"
              value={theme}
              onChange={(v) => {
                setTheme(v);
                void setPref("theme", v);
              }}
              options={[
                { value: "dark", label: "Dunkel" },
                { value: "light", label: "Hell" },
                { value: "system", label: "System" },
              ]}
            />
          </Field>
          <p className="text-sm text-muted">
            Module der Übersicht lassen sich direkt auf der Startseite anordnen, ein- und ausblenden:{" "}
            <Link href="/?anpassen=1" className="text-accent hover:underline">
              Übersicht anpassen
            </Link>
            .
          </p>
          <p className="text-sm text-muted">
            Die Anzeige von Quellen und die Mindestseriosität stellen Sie unter „Quellen & Seriosität“ ein.
          </p>
        </div>
      </Panel>
    </div>
  );
}
