import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";
import {
  BACKGROUND_SCRIPT,
  BRIDGE_SCRIPT,
  manifestOf,
  TARGETS,
  type Mode,
} from "./src/manifest.ts";

/**
 * Builds the extension, one folder for each kind of browser: `node build.ts` makes `dist/firefox` and
 * `dist/chromium`, and `node build.ts --dev` makes `dist/firefox-dev` and `dist/chromium-dev`, which work with
 * a sortpile on this computer instead (SPEC §19.6.2).
 */

const ROOT = import.meta.dirname;
const SCRIPTS = {
  [BACKGROUND_SCRIPT]: "src/background.ts",
  [BRIDGE_SCRIPT]: "src/sortpile/bridge.ts",
};

const mode: Mode = process.argv.includes("--dev")
  ? "development"
  : "production";
const { version } = JSON.parse(
  readFileSync(join(ROOT, "package.json"), "utf8"),
) as { version: string };

await Promise.all(
  TARGETS.map(async (target) => {
    const folder = join(
      ROOT,
      "dist",
      mode === "production" ? target : `${target}-dev`,
    );
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "manifest.json"),
      `${JSON.stringify(manifestOf(target, mode, version), null, 2)}\n`,
    );
    for (const [name, entry] of Object.entries(SCRIPTS)) {
      await build({
        root: ROOT,
        configFile: false,
        logLevel: "warn",
        define: { SORTPILE_MODE: JSON.stringify(mode) },
        build: {
          outDir: folder,
          emptyOutDir: false,
          // Readable, as Mozilla's reviewers and the owner may want to read it.
          minify: false,
          // One file for each script, since a content script can't import another.
          rolldownOptions: {
            input: join(ROOT, entry),
            output: { format: "iife", entryFileNames: name },
          },
        },
      });
    }
    console.log(folder);
  }),
);
