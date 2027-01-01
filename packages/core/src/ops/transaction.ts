import type { Context } from "../model/ids.ts";
import type { Collection, RecordOf, State } from "../model/state.ts";
import type { Id, Settings, Timestamp } from "../model/types.ts";
import { OperationError } from "./errors.ts";
import type { RestoreOperation, RestorePatch } from "./operation.ts";

const singular: Record<Collection, string> = {
  boards: "Board",
  lists: "List",
  cards: "Card",
  items: "Item",
  sources: "Source",
  piles: "Pile",
};

type Maps = { -readonly [C in Collection]: Record<Id, RecordOf<C>> };
type Previous = { [C in Collection]: Record<Id, RecordOf<C> | null> };
type MutableSettings = { -readonly [K in keyof Settings]: Settings[K] };

/**
 * Equal values, comparing arrays element by element (`cardIds`, `boardOrder`, …) and the objects in them
 * (a Board's `columns`) key by key, so a copied but unchanged Column is no change. Anything else by identity.
 */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
    return false;
  return a.every((value, index) => sameElement(value, b[index]));
}

function sameElement(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  )
    return false;
  if (Array.isArray(a) || Array.isArray(b)) return sameValue(a, b);
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) if (!sameValue(left[key], right[key])) return false;
  return true;
}

/** Whether two versions of a record differ only in `updatedAt`. */
function sameRecord(a: object, b: object): boolean {
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  keys.delete("updatedAt");
  for (const key of keys) if (!sameValue(left[key], right[key])) return false;
  return true;
}

/**
 * Copy-on-write changes to a State. It remembers the first previous value of every record, and of every
 * Settings field, that it touches: that becomes the inverse. A collection's map is copied once, on its
 * first write; untouched records keep their identity, so the old state is never mutated.
 */
export class Transaction {
  readonly ctx: Context;
  /** The time of this operation: every record it creates or changes gets the same timestamp. */
  readonly now: Timestamp;
  readonly #base: State;
  readonly #maps: Partial<Maps> = {};
  readonly #previous: Partial<Previous> = {};
  #settings: Settings;
  readonly #previousSettings: Partial<MutableSettings> = {};

  constructor(base: State, ctx: Context) {
    this.#base = base;
    this.ctx = ctx;
    this.now = ctx.now();
    this.#settings = base.settings;
  }

  #read<C extends Collection>(
    collection: C,
  ): Readonly<Record<Id, RecordOf<C>>> {
    return (this.#maps[collection] ?? this.#base[collection]) as Readonly<
      Record<Id, RecordOf<C>>
    >;
  }

  #write<C extends Collection>(collection: C, id: Id): Record<Id, RecordOf<C>> {
    let map = this.#maps[collection] as Record<Id, RecordOf<C>> | undefined;
    if (map === undefined) {
      map = { ...(this.#base[collection] as Record<Id, RecordOf<C>>) };
      (this.#maps as Record<Collection, unknown>)[collection] = map;
    }
    let previous = this.#previous[collection] as
      Record<Id, RecordOf<C> | null> | undefined;
    if (previous === undefined) {
      previous = {};
      (this.#previous as Record<Collection, unknown>)[collection] = previous;
    }
    if (!Object.hasOwn(previous, id))
      previous[id] = Object.hasOwn(map, id) ? map[id]! : null;
    return map;
  }

  get<C extends Collection>(collection: C, id: Id): RecordOf<C> | undefined {
    const map = this.#read(collection);
    return Object.hasOwn(map, id) ? map[id] : undefined;
  }

  /** The record, or an `unknown-id` error. */
  require<C extends Collection>(collection: C, id: Id): RecordOf<C> {
    const record = this.get(collection, id);
    if (record === undefined) {
      throw new OperationError(
        "unknown-id",
        `No ${singular[collection]} has the id "${id}".`,
      );
    }
    return record;
  }

  /** A new id for a record of this collection. Refuses one already in use, so nothing is overwritten. */
  newId(collection: Collection): Id {
    const id = this.ctx.newId();
    if (this.get(collection, id) !== undefined) {
      throw new OperationError(
        "invalid",
        `The new ${singular[collection]} id "${id}" is in use.`,
      );
    }
    return id;
  }

  /** The collection as it stands, as one record: the State's own object until the first write to it. */
  records<C extends Collection>(
    collection: C,
  ): Readonly<Record<Id, RecordOf<C>>> {
    return this.#read(collection);
  }

  all<C extends Collection>(collection: C): RecordOf<C>[] {
    return Object.values(this.#read(collection));
  }

  /** Stores a record as given, timestamps included. */
  put<C extends Collection>(collection: C, record: RecordOf<C>): void {
    this.#write(collection, record.id)[record.id] = record;
  }

  /** Stores a changed copy of a record and stamps its `updatedAt`. A copy with no change is ignored. */
  update<C extends Collection>(collection: C, record: RecordOf<C>): void {
    const current = this.get(collection, record.id);
    if (current !== undefined && sameRecord(current, record)) return;
    this.put(collection, { ...record, updatedAt: this.now });
  }

  remove(collection: Collection, id: Id): void {
    delete this.#write(collection, id)[id];
  }

  get settings(): Settings {
    return this.#settings;
  }

  /**
   * Changes some Settings fields. Only those are recorded, so undoing an operation restores the fields
   * it changed and leaves the rest (the theme, the open Pile, …) as they are by then. An optional field that
   * was missing is recorded as `undefined`, and setting that, as the undo does, removes it again.
   */
  setSettings(changes: Partial<Settings>): void {
    const next: MutableSettings = { ...this.#settings };
    const previous = this.#previousSettings as Record<string, unknown>;
    for (const key of Object.keys(changes) as (keyof Settings)[]) {
      const value = changes[key];
      if (sameValue(value, next[key])) continue;
      if (!Object.hasOwn(previous, key)) previous[key] = next[key];
      if (value === undefined) delete next[key];
      else (next as Record<string, unknown>)[key] = value;
    }
    this.#settings = next;
  }

  /**
   * The State as it stands, for a function that reads a whole one. Later writes don't show in it: what is
   * kept by a collection's identity (`duplicatesIndex`) would otherwise go stale.
   */
  snapshot(): State {
    const maps = Object.fromEntries(
      Object.entries(this.#maps).map(([collection, map]) => [
        collection,
        { ...map },
      ]),
    ) as Partial<Maps>;
    return { ...this.#base, ...maps, settings: this.#settings };
  }

  /** The new state, and the operation that restores the old one. */
  finish(): { state: State; inverse: RestoreOperation } {
    const state: State = {
      ...this.#base,
      ...this.#maps,
      settings: this.#settings,
    };
    const patch: RestorePatch = {
      ...this.#previous,
      ...(Object.keys(this.#previousSettings).length > 0
        ? { settings: this.#previousSettings }
        : {}),
    };
    return { state, inverse: { kind: "restore", patch } };
  }
}

/** Whether a restore patch changes nothing. */
export function isEmptyPatch(patch: RestorePatch): boolean {
  return Object.values(patch).every(
    (part) => part === undefined || Object.keys(part).length === 0,
  );
}
