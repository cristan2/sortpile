// The Inspector's recorder (SPEC §16.2): what the real preview code fetched, kept while an inspection runs.
//
// The recorder travels in the async context, not as an argument: the preview code is the same with or
// without one, and code that finds no recorder does exactly what it does without the Inspector.
import { AsyncLocalStorage } from "node:async_hooks";
import {
  MAX_INSPECTION_BLOCK_BYTES,
  type MetadataBlock,
  type RawBlock,
  type RecordedRequest,
  type SourceKind,
} from "@sortpile/core";
import { readPageMetadata } from "../providers/generic/page.ts";

const storage = new AsyncLocalStorage<Recorder>();
const kindStorage = new AsyncLocalStorage<SourceKind>();

/** The recorder of the inspection this code runs for, or undefined outside one. */
export function currentRecorder(): Recorder | undefined {
  return storage.getStore();
}

/** Runs `work` with `recorder` on: every fetch it makes, in any provider or queue, is recorded. */
export function withRecorder<T>(
  recorder: Recorder,
  work: () => Promise<T>,
): Promise<T> {
  return storage.run(recorder, work);
}

/** Runs `work` so that what it records is named as `kind`'s (§16.2.3). */
export function withSourceKind<T>(
  kind: SourceKind,
  work: () => Promise<T>,
): Promise<T> {
  return kindStorage.run(kind, work);
}

/** The Source kind the code runs for, as the property of a request or a block. */
function sourceKindHere(): { sourceKind?: SourceKind } {
  const sourceKind = kindStorage.getStore();
  return sourceKind === undefined ? {} : { sourceKind };
}

/**
 * Query parameters whose value is a key or a token, by name: their values are replaced in every
 * recorded URL. Steam's `key` is one (§12.6).
 */
const SECRET_PARAMS =
  /^(key|api_?key|access_token|token|client_id|client_secret|secret)$/i;
/** What a secret is replaced by. */
export const REDACTED = "[redacted]";
/**
 * Fields of a recorded JSON answer that hold a token, such as Twitch's `access_token` for IGDB: their
 * values become secrets of the inspection, redacted wherever they appear.
 */
const TOKEN_FIELDS: readonly string[] = ["access_token", "refresh_token"];
/**
 * Shortest secret redacted by value. A shorter one would replace ordinary text all over the answer;
 * every real key and token is far longer.
 */
export const MIN_SECRET_LENGTH = 6;

/** Text cut at `MAX_INSPECTION_BLOCK_BYTES` of UTF-8, never inside a character. */
export function rawBlock(text: string): RawBlock {
  const bytes = Buffer.byteLength(text);
  if (bytes <= MAX_INSPECTION_BLOCK_BYTES) return { text, bytes };
  const cut = Buffer.from(text).subarray(0, MAX_INSPECTION_BLOCK_BYTES);
  // A cut through a character leaves an incomplete sequence, which the decoder turns into U+FFFD: drop it.
  const decoded = new TextDecoder().decode(cut).replace(/�$/, "");
  return { text: decoded, bytes, truncated: true };
}

/** A URL with its secret query parameters' values replaced. Text that isn't a URL is kept as it is. */
export function redactUrl(href: string): string {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return href;
  }
  let changed = false;
  for (const name of new Set(url.searchParams.keys())) {
    if (SECRET_PARAMS.test(name)) {
      url.searchParams.set(name, REDACTED);
      changed = true;
    }
  }
  return changed ? url.href : href;
}

/**
 * Response headers as a plain record, lower-case, without `set-cookie`, which may carry a session, and
 * with `location` redacted as a URL.
 */
export function recordedHeaders(
  headers: Iterable<readonly [string, string | readonly string[] | undefined]>,
): Record<string, string> {
  const record: Record<string, string> = {};
  for (const [name, value] of headers) {
    const lower = name.toLowerCase();
    if (lower === "set-cookie" || value === undefined) continue;
    const text = typeof value === "string" ? value : value.join(", ");
    record[lower] = lower === "location" ? redactUrl(text) : text;
  }
  return record;
}

/** What one inspection recorded. Made per inspection, and dropped with its answer: nothing is kept. */
export class Recorder {
  readonly #requests: { startedAt: number; request: RecordedRequest }[] = [];
  readonly metadata: MetadataBlock[] = [];
  readonly #secrets = new Set<string>();

  /** `secrets` are redacted by value from the answer, wherever they appear. */
  constructor(secrets: Iterable<string> = []) {
    for (const secret of secrets) this.addSecret(secret);
  }

  /** Every request recorded so far, in the order each was started, not the order they ended in. */
  get requests(): RecordedRequest[] {
    return this.#requests
      .toSorted((a, b) => a.startedAt - b.startedAt)
      .map(({ request }) => request);
  }

  /** Adds a secret, without the white space around it, which a request header drops too. */
  addSecret(secret: string): void {
    const trimmed = secret.trim();
    if (trimmed.length >= MIN_SECRET_LENGTH) this.#secrets.add(trimmed);
  }

  /** Records a finished request, started at `startedAt` (`performance.now()`). Its URLs are redacted here. */
  request(entry: RecordedRequest, startedAt: number): void {
    const { url, finalUrl, redirects, ...rest } = entry;
    const request: RecordedRequest = {
      ...rest,
      ...sourceKindHere(),
      url: redactUrl(url),
      ...(finalUrl !== undefined && { finalUrl: redactUrl(finalUrl) }),
      ...(redirects !== undefined && {
        redirects: redirects.map((hop) => ({
          ...hop,
          url: redactUrl(hop.url),
        })),
      }),
    };
    this.#requests.push({ startedAt, request });
  }

  /** Records a page's metadata, never its body (§16.2.3), and gives its title. */
  page(url: string, status: number, html: string): string | undefined {
    const facts = readPageMetadata(html);
    const meta: Readonly<Record<string, string>>[] = [];
    let bytes = 0;
    let metaTruncated = false;
    for (const tag of facts.meta) {
      bytes += Buffer.byteLength(JSON.stringify(tag));
      if (bytes > MAX_INSPECTION_BLOCK_BYTES) {
        metaTruncated = true;
        break;
      }
      meta.push(tag);
    }
    this.metadata.push({
      kind: "page",
      url: redactUrl(url),
      ...sourceKindHere(),
      status,
      ...(facts.title !== undefined && {
        title: this.#block(facts.title).text,
      }),
      ...(facts.canonical !== undefined && {
        canonical: this.#block(facts.canonical).text,
      }),
      meta,
      ...(metaTruncated && { metaTruncated: true }),
      jsonLd: facts.jsonLd.map((text) => this.#block(text)),
    });
    return facts.title;
  }

  /**
   * Records an API's raw JSON answer, or a Source page's other raw text. A token it hands out becomes a
   * secret of this inspection.
   */
  json(url: string, status: number, text: string): void {
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === "object" && parsed !== null) {
        for (const field of TOKEN_FIELDS) {
          const value = (parsed as Record<string, unknown>)[field];
          if (typeof value === "string") this.addSecret(value);
        }
      }
    } catch {
      // Not JSON after all: kept as text.
    }
    this.metadata.push({
      kind: "json",
      url: redactUrl(url),
      ...sourceKindHere(),
      status,
      body: this.#block(text),
    });
  }

  /**
   * `value` with every secret in its strings and property names replaced by `REDACTED`. Run on the whole
   * answer before it leaves the server (§16.2.4). It walks the value rather than its JSON text, so a
   * secret that reads as a number or as JSON can't break the answer.
   */
  redacted<T>(value: T): T {
    return this.#redactedValue(value) as T;
  }

  #redactedValue(value: unknown): unknown {
    if (typeof value === "string") return this.#redactedText(value);
    if (Array.isArray(value)) return value.map((v) => this.#redactedValue(v));
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(
        Object.entries(value).map(([name, v]) => [
          this.#redactedText(name),
          this.#redactedValue(v),
        ]),
      );
    }
    return value;
  }

  /** `text` without the secrets: each as it is, as JSON escapes it, and as a URL encodes it. */
  #redactedText(text: string): string {
    // The longest first, so a secret that holds another leaves nothing of itself behind.
    const secrets = [...this.#secrets].sort((a, b) => b.length - a.length);
    for (const secret of secrets) {
      for (const form of [
        secret,
        JSON.stringify(secret).slice(1, -1),
        encodeURIComponent(secret),
      ]) {
        text = text.replaceAll(form, REDACTED);
      }
    }
    return text;
  }

  /** `text` as a block, redacted before it is cut: a cut through a secret would leave its start. */
  #block(text: string): RawBlock {
    return rawBlock(this.#redactedText(text));
  }
}

/** What reading an answer's body adds to its request. */
export type BodyFacts = Pick<
  RecordedRequest,
  "bytes" | "truncated" | "title" | "error"
>;

/** Records what a body says, from a clone of `response`, and gives what to note on its request. */
export type BodyReader = (
  recorder: Recorder,
  response: Response,
  url: string,
) => Promise<BodyFacts>;

/** An API's answer: its size, and its JSON as a block. */
const readJsonBody: BodyReader = async (recorder, response, url) => {
  let text: string;
  try {
    text = await response.clone().text();
  } catch {
    return {};
  }
  if (/\bjson\b/i.test(response.headers.get("content-type") ?? "")) {
    recorder.json(url, response.status, text);
  }
  return { bytes: Buffer.byteLength(text) };
};

/**
 * `fetchFn` recording each request while an inspection runs: its method, URL, status, final URL,
 * headers, size and time, and a JSON answer's body. Outside an inspection it is `fetchFn` itself, called
 * as it would be. For the API providers and the Sources, which fetch with `fetch` rather than `safeFetch`.
 */
export function recordingFetch(
  fetchFn: typeof fetch,
  readBody: BodyReader = readJsonBody,
): typeof fetch {
  return async (input, init) => {
    const recorder = currentRecorder();
    if (recorder === undefined) return fetchFn(input, init);
    const method = (
      init?.method ?? (input instanceof Request ? input.method : "GET")
    ).toUpperCase();
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    // A token got before the inspection, such as IGDB's kept one, is known only from the request it is sent in.
    const bearer = /^Bearer\s+(.+)$/i.exec(
      new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined),
      ).get("authorization") ?? "",
    )?.[1];
    if (bearer !== undefined) recorder.addSecret(bearer);
    const started = performance.now();
    let response: Response;
    try {
      response = await fetchFn(input, init);
    } catch (error) {
      recorder.request(
        {
          method,
          url,
          timeMs: performance.now() - started,
          headers: {},
          error: error instanceof Error ? error.message : String(error),
        },
        started,
      );
      throw error;
    }
    const contentType = response.headers.get("content-type") ?? "";
    const finalUrl = response.url === "" ? url : response.url;
    // Read first: the request's time includes its body.
    const body = await readBody(recorder, response, finalUrl);
    recorder.request(
      {
        method,
        url,
        status: response.status,
        ...(finalUrl !== url && { finalUrl }),
        ...(contentType !== "" && { contentType }),
        ...body,
        timeMs: performance.now() - started,
        headers: recordedHeaders(response.headers),
      },
      started,
    );
    return response;
  };
}
