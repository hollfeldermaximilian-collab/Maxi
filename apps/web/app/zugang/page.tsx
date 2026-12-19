import type { Metadata } from "next";
import { Suspense } from "react";

import { AccessCodeForm } from "@/components/platform/AccessCodeForm";

export const metadata: Metadata = { title: "Börsenpass" };

export default function ZugangPage() {
  return (
    <Suspense fallback={null}>
      <AccessCodeForm />
    </Suspense>
  );
}
