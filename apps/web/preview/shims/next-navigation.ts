/** Ersatz für next/navigation in der Vorschau (Hash-Router). */
import { useMemo } from "react";

import { navigate, useLoc } from "../router";

const router = {
  push: (href: string) => navigate(href),
  replace: (href: string) => navigate(href, true),
  back: () => window.history.back(),
  forward: () => window.history.forward(),
  refresh: () => {},
  prefetch: () => {},
};

export function useRouter() {
  return router;
}

export function usePathname(): string {
  return useLoc().pathname;
}

export function useSearchParams(): URLSearchParams {
  const { search } = useLoc();
  return useMemo(() => new URLSearchParams(search), [search]);
}

export type ReadonlyURLSearchParams = URLSearchParams;

let params: Record<string, string> = {};
export function setParams(p: Record<string, string>) {
  params = p;
}
export function useParams() {
  return params;
}

export function notFound(): never {
  throw new Error("NEXT_NOT_FOUND");
}

export function redirect(href: string): never {
  navigate(href, true);
  throw new Error("NEXT_REDIRECT");
}
