import type { Context } from "../model/ids.ts";
import type { Collection, RecordOf, State } from "../model/state.ts";
import type { Id, Settings } from "../model/types.ts";
import { OperationError } from "./errors.ts";
import type { RestoreOperation } from "./operation.ts";

const singular: Record<Collection, string> = {
  boards: "Board",
  lists: "List",
  cards: "Card",
  items: "Item",
  sources: "Source",
};

type Maps = { -readonly [C in Collection]: Record<Id, RecordOf<C>> };
type Previous = { [C in Collection]: Record<Id, RecordOf<C> | null> };

/**
 * Copy-on-write changes to a State. It remembers the first previous value of every record it touches,
 * which becomes the inverse. A collection's map is copied once, on its first write; untouched records
 * keep their identity, so the result is cheap and the old state is never mutated.
 */
export class Transaction {
  readonly ctx: Context;
  readonly #base: State;
  readonly #maps: Partial<Maps> = {};
  readonly #previous: Partial<Previous> = {};
  #settings: Settings;
  #settingsChanged = false;

  constructor(base: State, ctx: Context) {
    this.#base = base;
    this.ctx = ctx;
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

  all<C extends Collection>(collection: C): RecordOf<C>[] {
    return Object.values(this.#read(collection));
  }

  /** Stores a record as given, timestamps included. */
  put<C extends Collection>(collection: C, record: RecordOf<C>): void {
    this.#write(collection, record.id)[record.id] = record;
  }

  /** Stores a changed copy of a record and stamps its `updatedAt`. */
  update<C extends Collection>(collection: C, record: RecordOf<C>): void {
    this.put(collection, { ...record, updatedAt: this.ctx.now() });
  }

  remove(collection: Collection, id: Id): void {
    delete this.#write(collection, id)[id];
  }

  get settings(): Settings {
    return this.#settings;
  }

  set settings(settings: Settings) {
    this.#settings = settings;
    this.#settingsChanged = true;
  }

  /** The new state, and the operation that restores the old one. */
  finish(): { state: State; inverse: RestoreOperation } {
    const state: State = {
      ...this.#base,
      ...this.#maps,
      settings: this.#settings,
    };
    const patch = {
      ...this.#previous,
      ...(this.#settingsChanged ? { settings: this.#base.settings } : {}),
    };
    return { state, inverse: { kind: "restore", patch } };
  }
}
