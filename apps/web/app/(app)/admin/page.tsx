import type { Metadata } from "next";
import { Suspense } from "react";

import { AdminView } from "@/components/platform/AdminView";

export const metadata: Metadata = { title: "Admin" };

export default function AdminPage() {
  return (
    <Suspense fallback={null}>
      <AdminView />
    </Suspense>
  );
}
