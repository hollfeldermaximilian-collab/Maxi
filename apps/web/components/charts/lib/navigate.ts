"use client";
import { useRouter } from "next/navigation";
import { useCallback } from "react";

/** Navigation für Klicks in SVG-Markierungen (clientseitig, externe Links normal). */
export function useNavigate() {
  const router = useRouter();
  return useCallback(
    (href: string) => {
      if (/^https?:\/\//.test(href)) window.open(href, "_blank", "noopener,noreferrer");
      else router.push(href);
    },
    [router],
  );
}
