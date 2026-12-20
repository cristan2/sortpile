import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { BUILT_PORT, DEV_PORT } from "./e2e/ports.ts";

/** Where the server finds the built web app from. */
const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

const PERFORMANCE_TESTS = "**/performance.test.ts";

/**
 * User-flow tests of the web app (SPEC §14.3). Run them with `npm run e2e`.
 *
 * The browser is Microsoft Edge, which Windows ships with, so no browser download is needed. To
 * use another one, set `SORTPILE_E2E_CHANNEL` (for example `chrome`), or `bundled` for the
 * Chromium that `npx playwright install chromium` fetches.
 */
const channel = process.env["SORTPILE_E2E_CHANNEL"] ?? "msedge";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env["CI"]),
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${DEV_PORT}`,
    ...(channel === "bundled" ? {} : { channel }),
    trace: "retain-on-failure",
  },
  projects: [
    // `teardown` rather than `dependencies` on the other side: it starts the timed tests once the
    // flows have finished, whether they passed or not.
    { name: "flows", testIgnore: PERFORMANCE_TESTS, teardown: "performance" },
    // Timed tests run alone and one at a time, so nothing competes with what they measure, and with
    // no trace, whose recording would be measured too. To run only them:
    // `npm run e2e -- --project=performance`.
    {
      name: "performance",
      testMatch: PERFORMANCE_TESTS,
      fullyParallel: false,
      workers: 1,
      use: { trace: "off" },
    },
  ],
  webServer: [
    {
      command: `npm run dev -- --port ${DEV_PORT} --strictPort`,
      url: `http://127.0.0.1:${DEV_PORT}`,
      reuseExistingServer: false,
    },
    {
      command: "npm run build && node packages/server/src/main.ts",
      cwd: REPO_ROOT,
      // No password, even if the shell has one set: the tests don't sign in.
      env: { PORT: String(BUILT_PORT), SORTPILE_PASSWORD: "" },
      url: `http://127.0.0.1:${BUILT_PORT}/api/health`,
      reuseExistingServer: false,
    },
  ],
});
