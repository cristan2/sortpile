import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

// The web app is a Svelte 5 single-page app with plain CSS (SPEC §2, ADR 0005). T1 adds the server beside it.
export default defineConfig({
  // No svelte.config.js: the defaults suit.
  plugins: [svelte({ configFile: false })],
  server: { host: "127.0.0.1" },
});
