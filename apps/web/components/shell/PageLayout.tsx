import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/**
 * Seitenlayout mit optionalem Kontextpanel (Kap. 02): ab xl rechts neben dem Inhalt,
 * darunter unterhalb. Nutzung: <PageLayout context={<…/>} contextTitle="Details">…</PageLayout>
 */
export function PageLayout({
  children,
  context,
  contextTitle = "Kontext",
  className,
}: {
  children: ReactNode;
  context?: ReactNode;
  contextTitle?: string;
  className?: string;
}) {
  if (!context) return <div className={cn("min-w-0", className)}>{children}</div>;
  return (
    <div className={cn("grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]", className)}>
      <div className="min-w-0">{children}</div>
      <aside aria-label={contextTitle} className="min-w-0 border-t border-line pt-4 xl:border-l xl:border-t-0 xl:pl-6 xl:pt-0">
        {context}
      </aside>
    </div>
  );
}
