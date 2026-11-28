/**
 * Vite settings for the web app in src/web (see docs/DESIGN.md). `npm run dev:web` serves the app and
 * proxies /api to the run server. The proxy keeps the Host header (changeOrigin: false), because the server
 * checks it. `npm run build` writes the app to dist/web, where the server serves it in production.
 */

import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** The run server that the dev proxy forwards /api to (the default PORT of the server). */
const RUN_SERVER = "http://127.0.0.1:8787";

export default defineConfig({
  root: fileURLToPath(new URL("./src/web", import.meta.url)),
  plugins: [react()],
  server: {
    proxy: {
      "/api": { target: RUN_SERVER, changeOrigin: false },
    },
  },
  build: {
    outDir: fileURLToPath(new URL("./dist/web", import.meta.url)),
    emptyOutDir: true,
  },
});
