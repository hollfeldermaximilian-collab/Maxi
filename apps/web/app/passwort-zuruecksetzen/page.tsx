import type { Metadata } from "next";
import { Suspense } from "react";

import { ResetPasswordForm } from "@/components/platform/AccountForms";

export const metadata: Metadata = { title: "Passwort zurücksetzen" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordForm />
    </Suspense>
  );
}
