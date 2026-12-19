// Debug mode (SPEC §16.1): the one part of the Inspector every load holds. Everything else of it is in
// `inspector/`, a chunk `loadInspector` fetches only in debug mode.
import { createContext } from "svelte";
import type { Inspector } from "./inspector/inspector.svelte.ts";

/** The token `npm run dev:debug` gives. Read in development only, so that no build ever holds it. */
const buildToken: string | undefined = import.meta.env.DEV
  ? import.meta.env.VITE_SORTPILE_DEBUG_TOKEN
  : undefined;

/** On under `npm run dev:debug`, or with `?debug` in the page's URL, production builds included. */
export function isDebugMode(): boolean {
  return (
    Boolean(buildToken) || new URLSearchParams(location.search).has("debug")
  );
}

/** Fetches the Inspector's chunk. `country` gives the current Store country (§5.7.3). */
export async function loadInspector(
  country: () => string,
): Promise<Inspector | undefined> {
  try {
    const { createInspector } = await import("./inspector/index.ts");
    return createInspector(country, buildToken || undefined);
  } catch (error) {
    console.error("sortpile could not load the Inspector.", error);
    return undefined;
  }
}

/** The Inspector, for the components that offer it: undefined outside debug mode. */
export const [getInspector, setInspector] = createContext<
  Inspector | undefined
>();
