import type { NextConfig } from "next";

// Das Frontend spricht ausschließlich mit /api/* (gleiche Herkunft). Im Betrieb leitet
// der Reverse Proxy (Caddy) /api/* direkt an die API weiter; in der Entwicklung
// übernimmt das dieses Rewrite. API-Schlüssel gelangen nie in den Browser.
const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:8000";

const config: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  output: "standalone",
  compress: false, // SSE-Stream nicht puffern
  poweredByHeader: false,
  reactStrictMode: true,
  // next dev soll keine AGENTS.md im Projekt anlegen oder pflegen.
  agentRules: false,
  experimental: { agentUpgrade: false },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_INTERNAL_URL}/:path*` }];
  },
};

export default config;
