import {
  sourceKindsOfLink,
  type Inspection,
  type Source,
  type SourceKind,
} from "@sortpile/core";
import type { Component } from "svelte";
import { linkOfSource } from "./links.ts";
import { loadToken, requestInspection, saveToken } from "./request.ts";

/**
 * The Inspector's state (SPEC §16.3): the panel's fields and the one inspection shown. Nothing of it is
 * stored or undoable. `Panel` is here so that the app can show it without naming this chunk.
 */
export class Inspector {
  /** Collapsed on every load. */
  open = $state(false);
  link = $state("");
  /** The picked Store country; the current one while undefined. */
  countryChoice: string | undefined = $state();
  /** The picked Source kind of a profile link; every kind while undefined. */
  kindChoice: SourceKind | undefined = $state();
  running = $state(false);
  inspection: Inspection | undefined = $state.raw();
  problem: { readonly text: string; readonly off: boolean } | undefined =
    $state.raw();
  #typedToken: string | undefined = $state.raw(loadToken());
  #abort: AbortController | undefined;

  readonly Panel: Component<{ inspector: Inspector }>;
  readonly #country: () => string;
  readonly #buildToken: string | undefined;

  constructor(
    panel: Component<{ inspector: Inspector }>,
    country: () => string,
    buildToken: string | undefined,
  ) {
    this.Panel = panel;
    this.#country = country;
    this.#buildToken = buildToken;
  }

  get country(): string {
    return this.countryChoice ?? this.#country();
  }

  /** The Source kinds the typed link supports (§16.2.2); empty for an Item link. */
  get kinds(): SourceKind[] {
    return sourceKindsOfLink(this.link);
  }

  get needsToken(): boolean {
    return (this.#buildToken ?? this.#typedToken) === undefined;
  }

  /** Whether the token in use was typed here, so it can be typed again. */
  get typedToken(): boolean {
    return this.#buildToken === undefined && this.#typedToken !== undefined;
  }

  toggle(): void {
    this.open = !this.open;
  }

  /** Opens the panel filled in with `link` and inspects it. */
  inspect(link: string, kind?: SourceKind): void {
    this.open = true;
    this.link = link;
    this.kindChoice = kind;
    void this.run();
  }

  /** The profile link of a Source the server fetches, or undefined (§16.3.5). */
  linkOf(source: Source): string | undefined {
    return linkOfSource(source);
  }

  inspectSource(source: Source): void {
    const link = linkOfSource(source);
    if (link !== undefined) this.inspect(link, source.kind);
  }

  /** Keeps the token for this tab, and inspects the link that waited for it. */
  setToken(token: string): void {
    const value = token.trim();
    if (value === "") return;
    saveToken(value);
    this.#typedToken = value;
    void this.run();
  }

  forgetToken(): void {
    saveToken(undefined);
    this.#typedToken = undefined;
    this.problem = undefined;
  }

  /** Inspects the link. One inspection at a time: a new one drops the one still running. */
  async run(): Promise<void> {
    const url = this.link.trim();
    if (url === "") return;
    this.#abort?.abort();
    this.inspection = undefined;
    this.problem = undefined;
    const token = this.#buildToken ?? this.#typedToken;
    // Without a token the panel asks for one, and `setToken` runs this again.
    this.running = token !== undefined;
    if (token === undefined) return;
    const abort = new AbortController();
    this.#abort = abort;
    const { kindChoice } = this;
    const kind =
      kindChoice !== undefined && this.kinds.includes(kindChoice)
        ? kindChoice
        : undefined;
    const outcome = await requestInspection(
      token,
      { url, country: this.country, ...(kind !== undefined && { kind }) },
      abort.signal,
    );
    if (abort.signal.aborted) return;
    this.running = false;
    if ("inspection" in outcome) this.inspection = outcome.inspection;
    else this.problem = { text: outcome.problem, off: outcome.off === true };
  }
}
