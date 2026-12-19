import type { Metadata } from "next";
import { Suspense } from "react";

import { SettingsView } from "@/components/platform/SettingsView";

export const metadata: Metadata = { title: "Einstellungen" };

export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <SettingsView />
    </Suspense>
  );
}
