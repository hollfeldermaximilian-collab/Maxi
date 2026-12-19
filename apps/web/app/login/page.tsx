import type { Metadata } from "next";
import { Suspense } from "react";

import { LoginForm } from "@/components/platform/LoginForm";

export const metadata: Metadata = { title: "Anmeldung" };

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
