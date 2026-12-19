import Link from "next/link";

import { cn } from "@/lib/cn";

export function InstrumentLink({
  id,
  ticker,
  name,
  className,
  nameClassName,
}: {
  id: number;
  ticker: string;
  name?: string | null;
  className?: string;
  /** z. B. "hidden sm:inline", um den Zusatz auf schmalen Bildschirmen auszublenden. */
  nameClassName?: string;
}) {
  return (
    <Link
      href={`/instrumente/${id}`}
      className={cn("group inline-flex min-w-0 max-w-full items-baseline gap-2 rounded-sm hover:text-fg", className)}
      title={name ? `${ticker} – ${name}` : ticker}
    >
      <span className="shrink-0 font-medium text-fg group-hover:underline group-hover:underline-offset-2">{ticker}</span>
      {name ? <span className={cn("truncate text-xs text-muted", nameClassName)}>{name}</span> : null}
    </Link>
  );
}
