// User tags (§2, GLOSSARY): labels the user gives an Item. The Item's own, which the user edits in
// sortpile, live on `Item.userTags`; the ones a Source delivers (a Letterboxd diary entry's Tags) live on
// that Source's origin and are the Source's to change (§4.3). Tags compare without case and surrounding
// spaces, and keep the spelling they first had.
import type { Item } from "./types.ts";

/** What two tags compare by: the same text, without case and surrounding spaces. */
export function tagKey(tag: string): string {
  return tag.trim().toLowerCase();
}

/**
 * The tags of all the lists, trimmed, each once in the spelling it first had, in the order they first
 * come. Blank ones are left out.
 */
export function mergeTags(
  ...lists: readonly (readonly string[] | undefined)[]
): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const list of lists)
    for (const raw of list ?? []) {
      const tag = raw.trim();
      const key = tagKey(tag);
      if (key === "" || seen.has(key)) continue;
      seen.add(key);
      tags.push(tag);
    }
  return tags;
}

/** A comma-separated list of tags (`cinema, imax`) as tags. */
export function splitTags(text: string | undefined): string[] {
  return mergeTags((text ?? "").split(","));
}

/**
 * The tags the Item's Sources delivered, each once: those of its origins, in their order. Not editable
 * in sortpile (§4.3).
 */
export function sourceUserTags(item: Pick<Item, "origins">): string[] {
  return mergeTags(...item.origins.map((origin) => origin.userTags));
}

/** All the Item's User tags: its own, then those its Sources delivered, each once. */
export function allUserTags(
  item: Pick<Item, "userTags" | "origins">,
): string[] {
  return mergeTags(
    item.userTags,
    ...item.origins.map((origin) => origin.userTags),
  );
}

/** Whether the tags hold `tag`, compared by `tagKey`. */
export function hasTag(tags: readonly string[], tag: string): boolean {
  const key = tagKey(tag);
  return tags.some((t) => tagKey(t) === key);
}
