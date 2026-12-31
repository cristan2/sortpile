import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import svelte from "eslint-plugin-svelte";
import globals from "globals";
import ts from "typescript-eslint";

/** Browser-only and Node-only globals that `packages/core` must not use, since it runs in both (SPEC §14.2). */
const platformGlobals = ["window", "document", "process", "Buffer"];

const coreMessage =
  "packages/core runs in the browser and in Node, so it must not use either one's own APIs (SPEC §14.2).";

export default ts.config(
  {
    ignores: [
      "**/node_modules/",
      "**/dist/",
      "data/",
      "**/test-results/",
      "**/playwright-report/",
      // Claude's worktrees are other checkouts of this repository, linted in their own.
      ".claude/",
    ],
  },
  js.configs.recommended,
  ts.configs.recommended,
  svelte.configs["flat/recommended"],
  prettier,
  svelte.configs["flat/prettier"],
  {
    // Pinned, so that the tsconfig files of other checkouts under .claude/ aren't candidates.
    languageOptions: {
      parserOptions: { tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    // Components, and modules using runes (`*.svelte.ts`), which the Svelte parser reads.
    files: ["**/*.svelte", "**/*.svelte.ts"],
    languageOptions: {
      parserOptions: { parser: ts.parser },
      globals: globals.browser,
    },
  },
  {
    files: ["packages/extension/**/*.svelte"],
    languageOptions: {
      globals: { ...globals.webextensions, SORTPILE_MODE: "readonly" },
    },
  },
  {
    files: ["packages/core/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["node:*"], message: coreMessage }] },
      ],
      "no-restricted-globals": [
        "error",
        ...platformGlobals.map((name) => ({ name, message: coreMessage })),
      ],
    },
  },
  {
    // The app doesn't know who hands it pages (SPEC §18, ADR 0010).
    files: ["packages/web/**/*.{ts,svelte}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@sortpile/extension",
                "@sortpile/extension/*",
                "**/extension/**",
              ],
              message:
                "The web app must not import from the browser extension (ADR 0010).",
            },
          ],
        },
      ],
    },
  },
  {
    // Test files may use Node freely.
    files: ["packages/core/src/**/*.test.ts"],
    rules: { "no-restricted-imports": "off", "no-restricted-globals": "off" },
  },
);
