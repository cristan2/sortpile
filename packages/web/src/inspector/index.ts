// The Inspector's chunk (SPEC §16.1.4): everything only it uses is imported from here.
import InspectorPanel from "./InspectorPanel.svelte";
import { Inspector } from "./inspector.svelte.ts";

export function createInspector(
  country: () => string,
  buildToken: string | undefined,
): Inspector {
  return new Inspector(InspectorPanel, country, buildToken);
}
