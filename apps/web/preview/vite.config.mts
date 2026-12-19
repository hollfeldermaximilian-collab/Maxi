/**
 * Statische Vorschau der Web-App (ohne Server): `npm run preview:build`.
 * Ergebnis in preview/dist – relative Pfade, Hash-Routing, Demo-Aufzeichnung in dist/data/snapshot.json.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

import tailwind from "@tailwindcss/postcss";
import { defineConfig, type Plugin } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "..");

/** Lenkt direkte window.location-/History-Zugriffe der App auf den Hash-Router um. */
function previewRewrites(): Plugin {
  return {
    name: "mi-preview-rewrites",
    enforce: "pre",
    transform(code, id) {
      if (!id.startsWith(web) || id.includes("node_modules") || id.startsWith(here)) return null;
      const out = code
        .replaceAll("window.location.assign(", "(window as any).__miPreview.assign(")
        .replaceAll("window.history.replaceState(", "(window as any).__miPreview.replaceState(")
        .replaceAll("window.location.search", "(window as any).__miPreview.search()")
        .replaceAll("window.location.pathname", "(window as any).__miPreview.pathname()");
      return out === code ? null : { code: out, map: null };
    },
  };
}

export default defineConfig({
  root: here,
  base: "./",
  publicDir: path.join(here, "public"),
  plugins: [previewRewrites()],
  resolve: {
    alias: [
      { find: /^next\/link$/, replacement: path.join(here, "shims/next-link.tsx") },
      { find: /^next\/navigation$/, replacement: path.join(here, "shims/next-navigation.ts") },
      { find: /^@\//, replacement: web + "/" },
    ],
  },
  css: { postcss: { plugins: [tailwind({ base: web })] } },
  oxc: { jsx: { runtime: "automatic", importSource: "react" } },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: path.join(here, "dist"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
    assetsInlineLimit: 0,
    rolldownOptions: {
      onLog(level, log, handler) {
        if (log.code === "MODULE_LEVEL_DIRECTIVE") return; // "use client" ist hier bedeutungslos
        handler(level, log);
      },
    },
  },
});
