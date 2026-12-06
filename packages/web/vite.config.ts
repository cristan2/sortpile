import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

/** The server's default port (packages/server/src/main.ts). In development Vite proxies `/api` to it (SPEC §12.1). */
const SERVER_ORIGIN = `http://127.0.0.1:${process.env["PORT"] ?? 8080}`;

// The web app is a Svelte 5 single-page app with plain CSS (SPEC §2, ADR 0005).
export default defineConfig({
  // No svelte.config.js: the defaults suit.
  plugins: [svelte({ configFile: false })],
  server: { host: "127.0.0.1", proxy: { "/api": SERVER_ORIGIN } },
});
