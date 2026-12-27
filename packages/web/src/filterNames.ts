import type { FilterChoice, FilterField } from "@sortpile/core";

/** The filters' names in the dropdown and on the chips (SPEC §10.2). */
export const FILTER_NAMES: Readonly<Record<FilterField, string>> = {
  released: "Released",
  hasDemo: "Has demo",
  earlyAccess: "Early Access",
  vrSupported: "VR supported",
  vrOnly: "VR only",
  onSale: "On sale",
};

/** What a chip says for an active field: "Has demo", or "Not: Released". */
export function chipText(field: FilterField, choice: FilterChoice): string {
  const name = FILTER_NAMES[field];
  return choice === "include" ? name : `Not: ${name}`;
}
