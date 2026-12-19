import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

export function KeyValue({ items, className, columns = 2 }: { items: { label: ReactNode; value: ReactNode; hint?: ReactNode }[]; className?: string; columns?: 1 | 2 | 3 }) {
  return (
    <dl
      className={cn(
        "grid gap-x-6 text-sm",
        columns === 1 && "grid-cols-1",
        columns === 2 && "grid-cols-1 sm:grid-cols-2",
        columns === 3 && "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
        className,
      )}
    >
      {items.map((it, i) => (
        <div key={i} className="flex min-w-0 items-baseline justify-between gap-3 border-b border-line py-1.5">
          <dt className="shrink-0 text-muted">{it.label}</dt>
          <dd className="num min-w-0 truncate text-right text-fg" title={typeof it.hint === "string" ? it.hint : undefined}>
            {it.value}
            {it.hint && typeof it.hint !== "string" ? <span className="ml-1 text-xs text-faint">{it.hint}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}
