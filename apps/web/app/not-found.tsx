import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="num text-4xl font-semibold text-muted">404</p>
      <h1 className="text-base font-semibold">Seite nicht gefunden</h1>
      <p className="max-w-sm text-sm text-muted">Die angeforderte Seite existiert nicht oder wurde verschoben.</p>
      <Link href="/" className="text-sm text-accent underline-offset-2 hover:underline">
        Zur Übersicht
      </Link>
    </div>
  );
}
