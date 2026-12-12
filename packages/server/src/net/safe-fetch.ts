// Fetching a page named by a user, without letting that user reach the server's own network (SPEC §12.5).
import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import { pipeline, type Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { isHttpProtocol } from "@sortpile/core";
import { isPublicAddress } from "./addresses.ts";

/** The whole fetch, redirects included, must finish within this many milliseconds. */
export const FETCH_TIMEOUT_MS = 5_000;
/** Only this many bytes of the body are read, after decompression; the rest is never downloaded. */
export const MAX_BODY_BYTES = 1024 * 1024;
/** Most redirects followed. One more is refused. */
export const MAX_REDIRECTS = 3;
/** The only ports connected to. */
export const ALLOWED_PORTS: ReadonlySet<number> = new Set([80, 443]);
/** Names sortpile and nothing about the user. */
export const USER_AGENT = "sortpile (link previews)";
/**
 * The one message for a host that doesn't resolve and a host that resolves to a private address, so a
 * request can't learn which names exist on the server's own network.
 */
export const HOST_REFUSED = "The host is not a reachable public address";
const REDIRECT_STATUSES: ReadonlySet<number> = new Set([
  301, 302, 303, 307, 308,
]);

export interface ResolvedAddress {
  readonly address: string;
  readonly family: 4 | 6;
}

/** Every address a hostname resolves to. An IP address resolves to itself. */
export type Resolver = (
  hostname: string,
) => Promise<readonly ResolvedAddress[]>;

export interface SafeFetchOptions {
  /** Replaceable in tests, which must not touch real DNS. */
  readonly resolve?: Resolver;
  /** Replaceable in tests, so a local test server can stand in for a public one. */
  readonly isAllowedAddress?: (address: string) => boolean;
  readonly allowedPorts?: ReadonlySet<number>;
  readonly timeoutMs?: number;
  readonly maxBytes?: number;
  readonly maxRedirects?: number;
  /** Whether to read a body of this media type (lower-case, without parameters). Others are refused unread. */
  readonly accept?: (mediaType: string) => boolean;
}

export interface FetchedPage {
  /** The URL that answered, after redirects. */
  readonly url: URL;
  /** The `Content-Type` header, or "" when missing. */
  readonly contentType: string;
  /** At most `maxBytes`, decompressed. */
  readonly body: Buffer;
  /** Whether the body was longer than `maxBytes` and was cut. */
  readonly truncated: boolean;
}

/**
 * How a fetch failed:
 * - `refused`: the URL, or a redirect, isn't allowed;
 * - `host`: the hostname doesn't resolve, or not only to public addresses;
 * - `connection`: no response came back, as when the port is closed or TLS fails;
 * - `timeout`: the deadline passed;
 * - `response`: the server answered, but not with a page that could be read.
 */
export type FetchFailure =
  "refused" | "host" | "connection" | "timeout" | "response";

/** A failed fetch. Its message names no IP address, so it can be cached and shown to anyone. */
export class FetchError extends Error {
  readonly failure: FetchFailure;
  /** The HTTP status, for a `response` failure that came from one. */
  readonly status?: number;
  constructor(message: string, failure: FetchFailure, status?: number) {
    super(message);
    this.name = "FetchError";
    this.failure = failure;
    if (status !== undefined) this.status = status;
  }
}

/** Refused before connecting, because the URL or the address it leads to isn't allowed. */
export class RefusedUrlError extends FetchError {
  constructor(message: string, failure: "refused" | "host" = "refused") {
    super(message, failure);
    this.name = "RefusedUrlError";
  }
}

const defaultResolve: Resolver = async (hostname) =>
  (await dnsLookup(hostname, { all: true, order: "verbatim" })).map(
    ({ address, family }) => ({ address, family: family === 6 ? 6 : 4 }),
  );

interface Settings {
  readonly resolve: Resolver;
  readonly isAllowedAddress: (address: string) => boolean;
  readonly allowedPorts: ReadonlySet<number>;
  readonly maxBytes: number;
  readonly maxRedirects: number;
  readonly accept: (mediaType: string) => boolean;
}

/**
 * GETs `url` following at most `maxRedirects` redirects, and reads at most `maxBytes` of the body.
 *
 * Every hop is checked before connecting: the scheme is http or https, the port is allowed, the URL
 * has no user name or password, and every address the hostname resolves to is public. The connection
 * then goes to the address that was checked, never to a second DNS answer, so a hostname can't resolve
 * to a public address for the check and a private one for the connection (DNS rebinding).
 */
export async function safeFetch(
  url: string,
  options: SafeFetchOptions = {},
): Promise<FetchedPage> {
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;
  const settings: Settings = {
    resolve: options.resolve ?? defaultResolve,
    isAllowedAddress: options.isAllowedAddress ?? isPublicAddress,
    allowedPorts: options.allowedPorts ?? ALLOWED_PORTS,
    maxBytes: options.maxBytes ?? MAX_BODY_BYTES,
    maxRedirects: options.maxRedirects ?? MAX_REDIRECTS,
    accept: options.accept ?? (() => true),
  };
  const deadline = new AbortController();
  const timer = setTimeout(
    () =>
      deadline.abort(
        new FetchError(`The page took longer than ${timeoutMs} ms`, "timeout"),
      ),
    timeoutMs,
  );
  try {
    return await fetchFollowing(url, settings, deadline.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFollowing(
  start: string,
  settings: Settings,
  signal: AbortSignal,
): Promise<FetchedPage> {
  let url = allowedUrl(start, settings);
  for (let redirects = 0; ; redirects++) {
    const target = await untilAborted(checkedAddress(url, settings), signal);
    const response = await get(url, target, signal);
    const status = response.statusCode ?? 0;
    const location = response.headers.location;
    if (REDIRECT_STATUSES.has(status) && location !== undefined) {
      response.destroy();
      if (redirects >= settings.maxRedirects) {
        throw new RefusedUrlError(
          `The page redirected more than ${settings.maxRedirects} times`,
        );
      }
      url = allowedUrl(resolveLocation(location, url), settings);
      continue;
    }
    if (status < 200 || status > 299) {
      response.destroy();
      throw new FetchError(
        `The page answered HTTP ${status}`,
        "response",
        status,
      );
    }
    const contentType = response.headers["content-type"] ?? "";
    const mediaType = (contentType.split(";", 1)[0] ?? "").trim().toLowerCase();
    if (!settings.accept(mediaType)) {
      response.destroy();
      throw new FetchError(
        `The page is not HTML (${mediaType || "no type"})`,
        "response",
      );
    }
    const { body, truncated } = await readCapped(
      decoded(response),
      settings.maxBytes,
      signal,
    );
    return { url, contentType, body, truncated };
  }
}

/** Parses and checks a URL without resolving it. */
function allowedUrl(href: string, settings: Settings): URL {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    throw new RefusedUrlError("Not a valid URL");
  }
  if (!isHttpProtocol(url.protocol)) {
    throw new RefusedUrlError("Only http and https URLs are fetched");
  }
  if (url.username !== "" || url.password !== "") {
    throw new RefusedUrlError(
      "URLs with a user name or password are not fetched",
    );
  }
  const port =
    url.port !== "" ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  if (!settings.allowedPorts.has(port)) {
    throw new RefusedUrlError(`Port ${port} is not fetched`);
  }
  url.hash = "";
  return url;
}

function resolveLocation(location: string, base: URL): string {
  try {
    return new URL(location, base).href;
  } catch {
    throw new RefusedUrlError("The page redirected to an invalid URL");
  }
}

/** The address to connect to: the first the hostname resolves to, once every one of them is allowed. */
async function checkedAddress(
  url: URL,
  settings: Settings,
): Promise<ResolvedAddress> {
  const hostname = bare(url.hostname);
  let addresses: readonly ResolvedAddress[];
  try {
    addresses = await settings.resolve(hostname);
  } catch {
    addresses = [];
  }
  const [first] = addresses;
  // One private answer refuses them all: which one gets used is up to the connection.
  if (
    first === undefined ||
    !addresses.every(({ address }) => settings.isAllowedAddress(address))
  ) {
    throw new RefusedUrlError(HOST_REFUSED, "host");
  }
  return first;
}

/** The hostname as the resolver and `http.request` want it: an IPv6 literal without its brackets. */
function bare(hostname: string): string {
  return hostname.startsWith("[") ? hostname.slice(1, -1) : hostname;
}

/** Sends the GET to `target`, which `checkedAddress` approved, and resolves with the response head. */
function get(
  url: URL,
  target: ResolvedAddress,
  signal: AbortSignal,
): Promise<IncomingMessage> {
  // Answers the connection's lookup with the checked address, so no second DNS query is made.
  // (For an IP literal Node skips the lookup and connects to the literal, which is what was checked.)
  const lookup: LookupFunction = (_hostname, options, callback) => {
    if (options.all === true) {
      callback(null, [{ address: target.address, family: target.family }]);
    } else {
      callback(null, target.address, target.family);
    }
  };
  const send = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const request = send({
      method: "GET",
      protocol: url.protocol,
      hostname: bare(url.hostname),
      port: url.port,
      path: `${url.pathname}${url.search}`,
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml",
        "accept-encoding": "gzip, deflate, br",
      },
      lookup,
      agent: false,
      signal,
    });
    request.once("response", resolve);
    request.once("error", (error) =>
      reject(fetchError(error, signal, "connection")),
    );
    request.end();
  });
}

/** An error with a short message: the abort reason, or the network error's code. */
function fetchError(
  error: unknown,
  signal: AbortSignal,
  failure: FetchFailure,
): Error {
  if (signal.aborted && signal.reason instanceof Error) return signal.reason;
  const code = (error as { code?: unknown } | null)?.code;
  return new FetchError(
    `The page could not be fetched${typeof code === "string" ? ` (${code})` : ""}`,
    failure,
  );
}

function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void =>
      reject(fetchError(undefined, signal, "timeout"));
    if (signal.aborted) onAbort();
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", onAbort);
    });
  });
}

/** The body, decompressed when the server compressed it. */
function decoded(response: IncomingMessage): Readable {
  const encoding = (response.headers["content-encoding"] ?? "")
    .trim()
    .toLowerCase();
  const decompress =
    encoding === "gzip" || encoding === "x-gzip"
      ? createGunzip()
      : encoding === "deflate"
        ? createInflate()
        : encoding === "br"
          ? createBrotliDecompress()
          : undefined;
  if (decompress === undefined) return response;
  // Destroying the decompressor, or an error on either side, destroys both.
  return pipeline(response, decompress, () => {});
}

/** Reads until `maxBytes`, then stops, which closes the connection. */
async function readCapped(
  stream: Readable,
  maxBytes: number,
  signal: AbortSignal,
): Promise<{ body: Buffer; truncated: boolean }> {
  const chunks: Buffer[] = [];
  let length = 0;
  let truncated = false;
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      const room = maxBytes - length;
      if (chunk.length >= room) {
        chunks.push(chunk.subarray(0, room));
        length += room;
        truncated = chunk.length > room || !stream.readableEnded;
        break;
      }
      chunks.push(chunk);
      length += chunk.length;
    }
  } catch (error) {
    throw fetchError(error, signal, "response");
  } finally {
    stream.destroy();
  }
  return { body: Buffer.concat(chunks, length), truncated };
}
