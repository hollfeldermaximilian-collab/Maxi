/** Ersatz für next/link in der Vorschau (Hash-Router). */
import type { AnchorHTMLAttributes, MouseEvent, ReactNode, Ref } from "react";

import { navigate, resolveHref } from "../router";

type Href = string | { pathname?: string; query?: Record<string, unknown> };
type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: Href;
  replace?: boolean;
  scroll?: boolean;
  prefetch?: boolean | null;
  children?: ReactNode;
  ref?: Ref<HTMLAnchorElement>;
};

export default function Link({ href, replace, scroll: _scroll, prefetch: _prefetch, onClick, children, ...rest }: Props) {
  const to = resolveHref(href);
  const external = to === null && typeof href === "string" && /^https?:/i.test(href);
  return (
    <a
      {...rest}
      href={to === null ? (typeof href === "string" ? href : "#") : "#" + to}
      target={external ? "_blank" : rest.target}
      rel={external ? "noopener noreferrer" : rest.rel}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (e.defaultPrevented || to === null) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to, replace);
      }}
    >
      {children}
    </a>
  );
}
