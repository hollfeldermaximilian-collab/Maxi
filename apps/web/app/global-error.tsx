"use client";

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="de" data-theme="dark">
      <body style={{ background: "#090909", color: "#f5f5f5", fontFamily: "system-ui, sans-serif", padding: 32 }}>
        <h1 style={{ fontSize: 18 }}>Malin Paula Investieren konnte nicht geladen werden</h1>
        <p style={{ color: "#a0a0a0", fontSize: 14 }}>Ein schwerwiegender Fehler ist aufgetreten.</p>
        <button onClick={reset} style={{ marginTop: 12, padding: "6px 12px", border: "1px solid #3a3a3a", background: "#111", color: "#f5f5f5", borderRadius: 6 }}>
          Erneut versuchen
        </button>
      </body>
    </html>
  );
}
