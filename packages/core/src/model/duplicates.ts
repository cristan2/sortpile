// Duplicates (SPEC §5.6, ADR 0006): Items that stand for the same game or film, in any Pile. They are
// never merged; they only share their placement on a Board (see `placement.ts`).
import { normalizeUrl } from "../urls/normalize.ts";
import type { State } from "./state.ts";
import type { Id, Item } from "./types.ts";

/** Starts the key of a catalog entry. No key of a Target URL starts with it. */
const CATALOG_KEY_PREFIX = "catalog:";
/** Starts the key of a Target URL. */
const TARGET_KEY_PREFIX = "target:";

/** An Item's keys by Item object: Items are never changed in place, so a changed Item is a new object. */
const keysByItem = new WeakMap<Item, readonly string[]>();

/**
 * The keys an Item shares with its Duplicates (§5.6.1): its catalog entry's, and its normalized Target
 * URL's (§5.2; a URL that doesn't normalize keeps its trimmed spelling). A Plain-text Item has none, so
 * it has no Duplicates.
 */
export function duplicateKeys(item: Item): readonly string[] {
  const known = keysByItem.get(item);
  if (known !== undefined) return known;
  const keys: string[] = [];
  if (item.targetUrl !== undefined) {
    keys.push(
      TARGET_KEY_PREFIX +
        (normalizeUrl(item.targetUrl) ?? item.targetUrl.trim()),
    );
    const entry = item.catalogEntry;
    if (entry !== undefined)
      keys.push(`${CATALOG_KEY_PREFIX}${entry.catalog}:${entry.id}`);
  }
  keysByItem.set(item, keys);
  return keys;
}

/** Each Item's Duplicates, found without scanning every Item. Built by `duplicatesIndex`. */
export interface DuplicatesIndex {
  /**
   * The Item's Duplicates, without the Item itself, in no particular order. Empty for an Item with
   * none, a Plain-text Item, or an id the index doesn't hold.
   */
  duplicatesOf(itemId: Id): readonly Id[];
  /** The Item and its Duplicates, the Item among them; the Item alone when it has none. */
  withDuplicates(itemId: Id): readonly Id[];
  /** Whether the Item has at least one Duplicate: what the duplicate marker shows (§5.6.4). */
  hasDuplicates(itemId: Id): boolean;
}

const NONE: readonly Id[] = [];

/** The index of each `State.items`: the state is replaced whole on a change, never changed in place. */
const indexByItems = new WeakMap<State["items"], DuplicatesIndex>();

/**
 * The Duplicates index of a state's Items. Two Items are Duplicates when they share a catalog entry or
 * a normalized Target URL (`duplicateKeys`), in any Pile, the same Pile included (§5.6.1), and the
 * relation is followed through: when A shares a catalog entry with B, and B a Target URL with C, all
 * three are Duplicates of each other. Otherwise which copy was placed would decide which others hide,
 * and a Board could hold the same game twice (§3.4).
 *
 * The index is kept per `State.items` object, so asking again for the same Items costs nothing, and a
 * change of Cards, Lists or Boards alone reuses it. A change of Items builds it again in one pass over
 * them; each Item's keys are kept per Item object, so only the Items that changed are normalized again.
 */
export function duplicatesIndex(items: State["items"]): DuplicatesIndex {
  let index = indexByItems.get(items);
  if (index === undefined) {
    index = buildIndex(items);
    indexByItems.set(items, index);
  }
  return index;
}

function buildIndex(items: State["items"]): DuplicatesIndex {
  // Union-find over Item ids: each key joins the Items that hold it with the first one that did.
  const parent = new Map<Id, Id>();
  const root = (id: Id): Id => {
    let r = id;
    for (let p = parent.get(r); p !== undefined && p !== r; p = parent.get(r))
      r = p;
    // Path compression: point every Item on the way straight at the root.
    for (let at = id; at !== r;) {
      const next = parent.get(at)!;
      parent.set(at, r);
      at = next;
    }
    return r;
  };
  const firstWithKey = new Map<string, Id>();
  for (const id in items) {
    const keys = duplicateKeys(items[id]!);
    for (const key of keys) {
      const first = firstWithKey.get(key);
      if (first === undefined) {
        firstWithKey.set(key, id);
        continue;
      }
      if (!parent.has(id)) parent.set(id, id);
      if (!parent.has(first)) parent.set(first, first);
      const a = root(id);
      const b = root(first);
      if (a !== b) parent.set(a, b);
    }
  }
  // Only Items with Duplicates are in `parent`; group them by their root.
  const groups = new Map<Id, Id[]>();
  for (const id of parent.keys()) {
    const r = root(id);
    const group = groups.get(r);
    if (group === undefined) groups.set(r, [id]);
    else group.push(id);
  }
  const groupOf = new Map<Id, readonly Id[]>();
  for (const group of groups.values())
    for (const id of group) groupOf.set(id, group);
  return {
    duplicatesOf: (itemId) =>
      groupOf.get(itemId)?.filter((id) => id !== itemId) ?? NONE,
    withDuplicates: (itemId) => groupOf.get(itemId) ?? [itemId],
    hasDuplicates: (itemId) => groupOf.has(itemId),
  };
}
