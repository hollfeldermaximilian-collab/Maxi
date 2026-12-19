import type { ReactNode } from "react";

import type { Freshness } from "@/lib/types/core";

import { FreshnessBadge } from "./FreshnessBadge";

export function Stat({
  label,
  value,
  change,
  hint,
  freshness,
}: {
  label: ReactNode;
  value: ReactNode;
  change?: ReactNode;
  hint?: ReactNode;
  freshness?: Freshness | null;
}) {
  return (
    <div className="min-w-0">
      <div className="truncate text-xs text-muted">{label}</div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="num text-lg font-semibold text-fg sm:text-xl">{value}</span>
        {change ? <span className="text-sm">{change}</span> : null}
      </div>
      {hint || freshness ? (
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-faint">
          {freshness ? <FreshnessBadge freshness={freshness} compact /> : null}
          {hint ? <span>{hint}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
