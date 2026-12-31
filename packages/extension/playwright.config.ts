import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { SORTPILE_PORT } from "./e2e/ports.ts";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

/**
 * Tests of the extension with a real sortpile: `npm run e2e:extension`. They are apart from `npm run e2e`, since
 * only Playwright's full Chromium, a download of its own, can load an extension.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env["CI"]),
  reporter: "list",
  timeout: 15_000,
  webServer: [
    {
      command:
        "npm run build:extension -- --dev && npm run build && node packages/server/src/main.ts",
      cwd: REPO_ROOT,
      env: {
        PORT: String(SORTPILE_PORT),
        SORTPILE_SESSION_SECRET: "",
        SORTPILE_PASSWORD: "",
      },
      url: `http://127.0.0.1:${SORTPILE_PORT}/api/health`,
      reuseExistingServer: false,
    },
  ],
});
