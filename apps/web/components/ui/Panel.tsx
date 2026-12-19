import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/** Abschnitt mit dünner Trennlinie statt Kartenwand. */
export function Panel({
  title,
  actions,
  footer,
  children,
  className,
  id,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
  id?: string;
}) {
  const headingId = id ? `${id}-titel` : undefined;
  return (
    <section id={id} aria-labelledby={title ? headingId : undefined} className={cn("min-w-0 border-t border-line", className)}>
      {title || actions ? (
        <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2.5">
          {title ? (
            <h2 id={headingId} className="truncate text-sm font-medium text-fg">
              {title}
            </h2>
          ) : (
            <span />
          )}
          {/* Aktionen brechen auf schmalen Bildschirmen um, statt die Seite zu verbreitern. */}
          {actions ? <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 text-sm">{actions}</div> : null}
        </div>
      ) : null}
      <div className={cn(!title && !actions && "pt-3")}>{children}</div>
      {footer ? <div className="mt-3 border-t border-line pt-2 text-xs text-muted">{footer}</div> : null}
    </section>
  );
}
