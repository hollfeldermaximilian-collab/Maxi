import type { Metadata } from "next";
import { Suspense } from "react";

import { RegisterForm } from "@/components/platform/AccountForms";

export const metadata: Metadata = { title: "Registrieren" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <RegisterForm />
    </Suspense>
  );
}
