import { isCardColor } from "../model/card-color.ts";
import { isCompletionTime } from "../model/completion-time.ts";
import { isUrl } from "../model/item.ts";
import { isRuntime } from "../model/runtime.ts";
import {
  deckCompatibilities,
  itemTypes,
  productKinds,
  storePlatforms,
} from "../model/types.ts";
import {
  SHARED_COPY_VERSION,
  type SharedCard,
  type SharedCompletionTimes,
  type SharedList,
  type SharedStoreFacts,
  type SharedCopy,
} from "./copy.ts";

/** A Share link's copy that can't be opened: a wrong key, damage, another version, or not a copy at all. */
export class SharedCopyError extends Error {
  constructor() {
    // The same for every cause: the view shows one message (§13.4.4), and nothing of the copy is quoted.
    super("This shared copy can't be read.");
    this.name = "SharedCopyError";
  }
}

/** Gives the value as the format has it, or throws a `SharedCopyError`. */
type Read<T> = (value: unknown) => T;

/** One reader per field of `T`, so a field added to the format can't be forgotten here. */
type Fields<T> = { readonly [K in keyof Required<T>]: Read<T[K]> };

const only =
  <T>(test: (value: unknown) => boolean): Read<T> =>
  (value) => {
    if (!test(value)) throw new SharedCopyError();
    return value as T;
  };

const string = only<string>((v) => typeof v === "string");
/** 0 to 100, as a preview's (§2). */
const rating = only<number>((v) => typeof v === "number" && v >= 0 && v <= 100);
const count = only<number>(
  (v) => Number.isSafeInteger(v) && (v as number) >= 0,
);
const boolean = only<boolean>((v) => typeof v === "boolean");
const yes = only<true>((v) => v === true);
const completionTime = only<number>(isCompletionTime);
const runtime = only<number>(isRuntime);
const color = only<NonNullable<SharedCard["color"]>>(isCardColor);

const oneOf = <const T extends string>(allowed: readonly T[]): Read<T> =>
  only<T>((v) => allowed.includes(v as T));

const optional =
  <T>(read: Read<T>): Read<T | undefined> =>
  (value) =>
    value === undefined ? undefined : read(value);

const array =
  <T>(read: Read<T>): Read<readonly T[]> =>
  (value) => {
    if (!Array.isArray(value)) throw new SharedCopyError();
    return value.map((entry) => read(entry));
  };

/** A new object with only the fields named, so that nothing else in the copy gets through. */
const object =
  <T>(fields: Fields<T>): Read<T> =>
  (value) => {
    if (typeof value !== "object" || value === null || Array.isArray(value))
      throw new SharedCopyError();
    const result: Record<string, unknown> = {};
    for (const [key, read] of Object.entries<Read<unknown>>(fields)) {
      const field = read(
        Object.hasOwn(value, key)
          ? (value as Record<string, unknown>)[key]
          : undefined,
      );
      if (field !== undefined) result[key] = field;
    }
    return result as T;
  };

/** An `http` or `https` address, or `undefined` for any other text (§13.4.5). */
const webAddress: Read<string | undefined> = (value) => {
  const address = string(value);
  return isUrl(address) ? address : undefined;
};

/** The Card's fields before its text and Target URL are told apart. */
type CardFields = Omit<SharedCard, "text" | "targetUrl"> & {
  readonly text?: string;
  readonly targetUrl?: string;
};

const cardFields = object<CardFields>({
  text: optional(string),
  targetUrl: optional(string),
  titleOverride: optional(string),
  color: optional(color),
  note: optional(string),
  checked: optional(yes),
  type: optional(oneOf(itemTypes)),
  title: optional(string),
  imageUrl: optional(webAddress),
  site: optional(string),
  authors: optional(array(string)),
  rating: optional(rating),
  ratingLabel: optional(string),
  releaseDate: optional(string),
  runtime: optional(runtime),
  storeFacts: optional(
    object<SharedStoreFacts>({
      platforms: optional(array(oneOf(storePlatforms))),
      deckCompatibility: optional(oneOf(deckCompatibilities)),
      vrOnly: optional(boolean),
      vrSupported: optional(boolean),
      hasDemo: optional(boolean),
      earlyAccess: optional(boolean),
      comingSoon: optional(boolean),
      productKind: optional(oneOf(productKinds)),
    }),
  ),
  completionTimes: optional(
    object<SharedCompletionTimes>({
      hastily: optional(completionTime),
      normally: optional(completionTime),
      completely: optional(completionTime),
      count: optional(count),
    }),
  ),
});

/**
 * A Card has text or a Target URL, exactly one of the two. A Target URL that isn't a web address becomes
 * its text, so that the Card still shows and nothing links to it.
 */
const card: Read<SharedCard> = (value) => {
  const { text, targetUrl, ...rest } = cardFields(value);
  if (targetUrl === undefined) return { ...rest, text: string(text) };
  if (text !== undefined) throw new SharedCopyError();
  return isUrl(targetUrl)
    ? { ...rest, targetUrl }
    : { ...rest, text: targetUrl };
};

const column = object<SharedCopy["columns"][number]>({
  lists: (value) => {
    const lists = array(
      object<SharedList>({
        title: string,
        color: optional(color),
        cards: array(card),
      }),
    )(value);
    if (lists.length === 0) throw new SharedCopyError();
    return lists;
  },
});

const copy = object<SharedCopy>({
  version: only<SharedCopy["version"]>((v) => v === SHARED_COPY_VERSION),
  name: string,
  compact: boolean,
  simple: optional(yes),
  columns: array(column),
});

/**
 * Reads a Share link's copy, which is untrusted: anyone who can sign in can make one (§13.4.5). It throws a
 * `SharedCopyError` on what doesn't fit the format. An address that isn't `http` or `https` is dropped as a
 * picture, and kept as plain text as a Target URL.
 */
export function readSharedCopy(data: unknown): SharedCopy {
  return copy(data);
}
