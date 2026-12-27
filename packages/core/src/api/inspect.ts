// The shapes of `POST /api/inspect` (SPEC §16.2, §12.2): the debug-only Inspector's request and answer,
// shared by the web app and the server. One answer shape serves Item links and Source links alike.
import type { Catalog, ItemType, SourceKind } from "../model/types.ts";
import { siteOfHost, isHttpProtocol } from "../urls/http.ts";
import type { CatalogMatch, CatalogQuery } from "./catalog.ts";
import { LETTERBOXD_USERNAME } from "./letterboxd.ts";
import { openLibraryShelfOfPath } from "./open-library.ts";
import type { PreviewResult } from "./previews.ts";

export const INSPECT_PATH = "/api/inspect";

/** The header every inspection request carries the server's `SORTPILE_DEBUG_TOKEN` in (§16.1). */
export const DEBUG_TOKEN_HEADER = "x-sortpile-debug-token";

/**
 * Longest raw block of an inspection, in bytes of UTF-8 *(default, §16.2.3)*: a JSON-LD block, an API's
 * JSON, a page's list of `<meta>` tags. A longer one is cut and marked `truncated`.
 */
export const MAX_INSPECTION_BLOCK_BYTES = 256 * 1024;

/** The most parsed rows a Source kind's inspection answers *(default, §16.2.3)*. */
export const MAX_INSPECTION_ROWS = 50;

export interface InspectRequest {
  readonly url: string;
  /** The Store country (§5.7.3), as a two-letter code. */
  readonly country?: string;
  /** For a profile link, the one Source kind to inspect; every kind the link supports when missing. */
  readonly kind?: SourceKind;
}

/** Everything the server got for one link (§16.2.3). */
export interface Inspection {
  readonly summary: InspectionSummary;
  readonly result: InspectionResult;
  readonly metadata: readonly MetadataBlock[];
  readonly routing: InspectionRouting;
  /** Every request made, in the order each was started. */
  readonly requests: readonly RecordedRequest[];
}

export interface InspectionSummary {
  /**
   * The provider that fetched an Item link (`generic`, `steam`, …). Missing when none handles it, and for a
   * Source link, whose kinds `SourceInspectionResult.kinds` lists.
   */
  readonly provider?: string;
  /** The HTTP status of the last of the link's own requests, the catalog match's left out, that got an answer. Missing when none did. */
  readonly status?: number;
  readonly challenge: ChallengeVerdict;
  /** The whole inspection's time, in milliseconds. */
  readonly timeMs: number;
  /** How old the cache's entry for the link's key is, in milliseconds. Missing when it has none. */
  readonly cachedAgeMs?: number;
}

export type InspectionResult = ItemInspectionResult | SourceInspectionResult;

/** An Item link's result: what a Card would show, beside what the cache holds. */
export interface ItemInspectionResult {
  readonly target: "item";
  /** The Preview, with its `providerTags`, or the error a Card would show. Fetched afresh. */
  readonly preview: PreviewResult;
  /** The cache's entry for the key, stale or not. Missing when it has none. Never written by an inspection. */
  readonly cached?: CachedInspectionEntry;
  /** The catalog match (§5.5.4), looked up afresh. Missing when the Item would need none. */
  readonly catalog?: {
    readonly query: CatalogQuery;
    readonly match: CatalogMatch;
  };
}

export interface CachedInspectionEntry {
  /** The cache key: the normalized key, or its Store country's (`country:RO|steam:app:620`). */
  readonly key: string;
  readonly entry: PreviewResult;
  readonly ageMs: number;
  /** Whether the previews endpoint would still answer from it. */
  readonly fresh: boolean;
}

/** A Source link's result: one entry per Source kind inspected (§16.2.2). */
export interface SourceInspectionResult {
  readonly target: "source";
  readonly kinds: readonly SourceKindInspection[];
}

export interface SourceKindInspection {
  readonly kind: SourceKind;
  /** How many Items the Source delivered. Missing when it failed. */
  readonly delivered?: number;
  /** GOG's `total`, when the server sets it (§12.2). */
  readonly total?: number;
  /** The error a Pile would show. */
  readonly error?: string;
  /** The first `MAX_INSPECTION_ROWS` parsed rows, in the Source endpoint's order. */
  readonly rows: readonly SourceRowInspection[];
}

export interface SourceRowInspection {
  /** The row's Item link, which the panel can inspect in turn (§16.3.4). Missing when the row has none. */
  readonly itemUrl?: string;
  /** The row as the Source endpoint answers it. */
  readonly row: Readonly<Record<string, unknown>>;
}

/** Raw text, cut at `MAX_INSPECTION_BLOCK_BYTES`. */
export interface RawBlock {
  readonly text: string;
  /** The length of the whole text, in bytes of UTF-8, before any cut. */
  readonly bytes: number;
  /** Set when `text` was cut. */
  readonly truncated?: true;
}

/**
 * What a page says about itself, or an API's answer (§16.2.3). A page's body is never kept, only its
 * `<head>`-like parts.
 */
export type MetadataBlock = PageMetadataBlock | JsonMetadataBlock;

export interface PageMetadataBlock {
  readonly kind: "page";
  /** The page's URL, after redirects, redacted. */
  readonly url: string;
  /** For a Source link, the kind the page was read for. */
  readonly sourceKind?: SourceKind;
  /** The HTTP status that page came with. */
  readonly status: number;
  /** The text of the document's first `<title>`, outside any `<svg>`. */
  readonly title?: string;
  /** The `href` of the first `<link rel="canonical">`. */
  readonly canonical?: string;
  /** Every `<meta>` tag's attributes, in document order. */
  readonly meta: readonly Readonly<Record<string, string>>[];
  /** Set when `meta` stops short because the tags passed `MAX_INSPECTION_BLOCK_BYTES`. */
  readonly metaTruncated?: true;
  /** Each `<script type="application/ld+json">`, unparsed. */
  readonly jsonLd: readonly RawBlock[];
}

/**
 * An API's or a Source's raw answer. `body` is JSON, but for a Source page that answers other text, such
 * as Letterboxd's feed (XML).
 */
export interface JsonMetadataBlock {
  readonly kind: "json";
  /** The request's URL, redacted. */
  readonly url: string;
  /** For a Source link, the kind the answer was read for. */
  readonly sourceKind?: SourceKind;
  readonly status: number;
  readonly body: RawBlock;
}

/** How the server routes the link (§5.2, §5.5). */
export interface InspectionRouting {
  /** The link as sent. */
  readonly url: string;
  /** The page the key stands for, when it names one. */
  readonly normalizedUrl?: string;
  /** The normalized key (§5.2). Missing for a link that isn't an http or https URL. */
  readonly key?: string;
  /** The cache key the provider's entry lives under. */
  readonly cacheKey?: string;
  readonly provider?: string;
  /** The Store country the provider fetched for, for a provider whose Prices depend on it. */
  readonly country?: string;
  /** The Type an Item of this link would get (§5.5.1): from its URL, else from its page's JSON-LD type. */
  readonly type?: ItemType;
  /** The Catalog that Type implies (§5.5.2). */
  readonly catalog?: Catalog;
  /** For a Source link, the Source kinds it supports. */
  readonly sourceKinds?: readonly SourceKind[];
}

/** One request the server made (§16.2.3), redacted. */
export interface RecordedRequest {
  readonly method: string;
  readonly url: string;
  /** For a Source link, the kind the request was made for. Missing for one that several kinds share, such as Steam's resolve. */
  readonly sourceKind?: SourceKind;
  /** The HTTP status of the last answer. Missing when nothing answered. */
  readonly status?: number;
  /** The URL that gave the last answer, after redirects. */
  readonly finalUrl?: string;
  /** Each redirect followed, in order. */
  readonly redirects?: readonly {
    readonly url: string;
    readonly status: number;
  }[];
  /** The last answer's `Content-Type`. */
  readonly contentType?: string;
  /** Bytes of body read, after decompression. Missing when the body wasn't read. */
  readonly bytes?: number;
  /** Set when the body was longer than what was read. */
  readonly truncated?: true;
  readonly timeMs: number;
  /** The last answer's headers, lower-case, without `set-cookie`. */
  readonly headers: Readonly<Record<string, string>>;
  /** The `<title>` of an HTML answer, error pages included: a bot wall's tells (§16.2.5). */
  readonly title?: string;
  /** Why the request failed, when it did. */
  readonly error?: string;
}

/** The named rules of the challenge verdict (§16.2.5). */
export const CHALLENGE_RULES = [
  /** A status of 401, 403, 429, 503 or 511. */
  "blocking-status",
  /** Cloudflare's `cf-mitigated: challenge` header. */
  "cloudflare-header",
  /** Cloudflare's "Just a moment..." page title. */
  "cloudflare-title",
  /** DataDome's headers or server name on a refusal. */
  "datadome",
  /** Akamai's server name or reference header on a refusal. */
  "akamai",
] as const;
export type ChallengeRule = (typeof CHALLENGE_RULES)[number];

/** One rule that matched one request. */
export interface ChallengeMark {
  readonly rule: ChallengeRule;
  /** The index of the request in `Inspection.requests`. */
  readonly request: number;
  /** What matched, such as `HTTP 403` or `cf-mitigated: challenge`. */
  readonly detail: string;
}

/** Whether a bot wall or a refusal stood in the way. The Inspector only reports it (ADR 0004). */
export interface ChallengeVerdict {
  readonly challenged: boolean;
  readonly marks: readonly ChallengeMark[];
}

/** Letterboxd's own top-level paths, which look like a member's name but aren't one. */
const LETTERBOXD_SITE_PATHS: ReadonlySet<string> = new Set([
  "film",
  "films",
  "lists",
  "members",
  "search",
  "about",
  "journal",
  "pro",
  "settings",
  "activity",
]);

/** The pages under a member's name. Others are Item links (`/ana/film/…`) or the site's (`/director/…`). */
const LETTERBOXD_MEMBER_PAGES: ReadonlySet<string> = new Set([
  "activity",
  "diary",
  "films",
  "followers",
  "following",
  "likes",
  "list",
  "lists",
  "reviews",
  "rss",
  "stats",
  "tags",
  "watchlist",
]);

/** A Letterboxd member's lists and watchlist, which are only ever read from the export (ADR 0004). */
const LETTERBOXD_EXPORT_PAGES: ReadonlySet<string> = new Set([
  "list",
  "lists",
  "watchlist",
]);

/** A link that names its scheme, `https:` or any other. */
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * A link as a URL, `https` when it names no scheme: the Add Source dialogs take `gog.com/u/<name>` too.
 * Undefined when it isn't an http or https URL.
 */
export function profileUrlOf(link: string): URL | undefined {
  const text = link.trim();
  try {
    const url = new URL(HAS_SCHEME.test(text) ? text : `https://${text}`);
    return isHttpProtocol(url.protocol) ? url : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The Source kinds a profile link supports (§16.2.2): a Steam profile's wishlist and library, a GOG
 * profile's library and wishlist, a Letterboxd member's diary, a shelf of an Open Library reading log. A
 * Letterboxd list or watchlist link is `letterboxd-zip`, which nothing fetches. Empty for any other link, a
 * film or game page included.
 */
export function sourceKindsOfLink(link: string): SourceKind[] {
  const url = profileUrlOf(link);
  if (url === undefined) return [];
  const host = siteOfHost(url.hostname);
  // Only the site's own words are compared, and in any case, as the dialogs do.
  const segments = url.pathname
    .toLowerCase()
    .split("/")
    .filter((s) => s !== "");
  const [first, second] = segments;
  // A profile's page, or its wishlist's on the store: `/wishlist/id/<name>`.
  const steamProfile =
    host === "steamcommunity.com"
      ? segments
      : host === "store.steampowered.com" && first === "wishlist"
        ? segments.slice(1)
        : undefined;
  if (steamProfile !== undefined) {
    const [form, profile] = steamProfile;
    return (form === "id" || form === "profiles") && profile !== undefined
      ? ["steam-wishlist", "steam-library"]
      : [];
  }
  if (host === "gog.com") {
    // A language segment may come first: `/en/u/<name>`.
    const at = segments.indexOf("u");
    return at >= 0 && at <= 1 && segments[at + 1] !== undefined
      ? ["gog-library", "gog-wishlist"]
      : [];
  }
  if (host === "letterboxd.com") {
    const isMember =
      first !== undefined &&
      !LETTERBOXD_SITE_PATHS.has(first) &&
      LETTERBOXD_USERNAME.test(first) &&
      (second === undefined || LETTERBOXD_MEMBER_PAGES.has(second));
    if (!isMember) return [];
    return second !== undefined && LETTERBOXD_EXPORT_PAGES.has(second)
      ? ["letterboxd-zip"]
      : ["letterboxd-diary"];
  }
  if (host === "openlibrary.org")
    return openLibraryShelfOfPath(segments) === undefined
      ? []
      : ["openlibrary-shelf"];
  return [];
}
