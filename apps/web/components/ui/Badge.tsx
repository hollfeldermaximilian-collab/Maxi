import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

export type BadgeTone = "neutral" | "positive" | "negative" | "warning" | "info";

const TONES: Record<BadgeTone, string> = {
  neutral: "border border-line text-muted",
  positive: "bg-up-soft text-up",
  negative: "bg-down-soft text-down",
  warning: "bg-warn-soft text-warn",
  info: "bg-accent-soft text-accent",
};

export function Badge({
  tone = "neutral",
  children,
  icon,
  className,
  title,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  icon?: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex h-5 max-w-full items-center gap-1 whitespace-nowrap rounded px-1.5 text-[11px] font-medium leading-none",
        TONES[tone],
        className,
      )}
    >
      {icon ? (
        <span aria-hidden className="inline-flex shrink-0 [&>svg]:size-3">
          {icon}
        </span>
      ) : null}
      <span className="truncate">{children}</span>
    </span>
  );
}
