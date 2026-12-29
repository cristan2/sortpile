import { fileURLToPath } from "node:url";
import { SHARE_PAGE_PATH, WELCOME_PATH } from "@sortpile/core";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig, loadEnv } from "vite";
import { portFrom } from "../server/src/config.ts";

/** Where the server reads `.env` from. */
const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** The server's origin in development, where Vite proxies `/api` (SPEC §12.1). `PORT` may come from `.env`. */
function serverOrigin(mode: string): string {
  return `http://127.0.0.1:${portFrom(loadEnv(mode, REPO_ROOT, ""))}`;
}

const LANDING_PAGE = "landing.html";
const SHARE_PAGE = "share.html";

// The web app is a Svelte 5 single-page app with plain CSS (SPEC §2, ADR 0005).
export default defineConfig(({ command, mode }) => ({
  // No svelte.config.js: the defaults suit.
  plugins: [svelte({ configFile: false })],
  server: {
    host: "127.0.0.1",
    // Only the dev server proxies, so a bad `PORT` doesn't fail a build.
    ...(command === "serve" && {
      proxy: {
        "/api": serverOrigin(mode),
        // Never proxied: the landing page at the path the server gives it (SPEC §7.10).
        [`^${WELCOME_PATH}/?(\\?|$)`]: { bypass: () => `/${LANDING_PAGE}` },
        // Nor is a Share link's page (SPEC §13.4).
        [`^${SHARE_PAGE_PATH}(/|\\?|$)`]: { bypass: () => `/${SHARE_PAGE}` },
      },
    }),
  },
  // The app, a Share link's page, which shows a Board with the app's components, and the landing page, which
  // has no script.
  build: {
    rolldownOptions: { input: ["index.html", LANDING_PAGE, SHARE_PAGE] },
  },
}));
