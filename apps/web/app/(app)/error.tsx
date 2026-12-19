"use client";
import { AlertTriangle, RotateCw } from "lucide-react";
import { useEffect } from "react";

import { Button } from "@/components/ui/Button";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div role="alert" className="flex flex-col items-start gap-3 py-10">
      <div className="flex items-center gap-2 text-warn">
        <AlertTriangle className="size-5" aria-hidden />
        <h1 className="text-base font-semibold">Diese Ansicht konnte nicht geladen werden</h1>
      </div>
      <p className="max-w-prose text-sm text-muted">
        Ein unerwarteter Fehler ist aufgetreten. Andere Bereiche sind nicht betroffen.
        {error.digest ? <span className="num ml-1 text-faint">(Referenz {error.digest})</span> : null}
      </p>
      <Button onClick={reset}>
        <RotateCw aria-hidden /> Erneut versuchen
      </Button>
    </div>
  );
}
