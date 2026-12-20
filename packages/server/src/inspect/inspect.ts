// `POST /api/inspect` (SPEC §16.2, §12.2): the real preview code run for one link with a recorder on.
import {
  catalogOfType,
  isCountryCode,
  isPreviewError,
  MAX_PREVIEW_URL_LENGTH,
  neededCatalogQuery,
  normalizeUrl,
  profileUrlOf,
  sourceKinds,
  sourceKindsOfLink,
  typeOfPage,
  typeOfUrl,
  urlOfGenericKey,
  urlOfGogSlugKey,
  type CachedInspectionEntry,
  type CatalogMatch,
  type CatalogQuery,
  type InspectRequest,
  type Inspection,
  type InspectionRouting,
  type ItemType,
  type PreviewResult,
  type SourceKind,
} from "@sortpile/core";
import type { CacheEntry } from "../cache.ts";
import { matchCatalog, type CatalogServices } from "../catalog.ts";
import { PASSWORD_NAME, SESSION_SECRET_NAME } from "../config.ts";
import { SECRET_NAMES, type Env } from "../env.ts";
import {
  cacheKeyOf,
  lookUpPreviews,
  type PreviewServices,
} from "../previews.ts";
import { challengeVerdict } from "./challenge.ts";
import { Recorder, withRecorder } from "./recorder.ts";
import { inspectSource, type SourceServices } from "./sources.ts";

export type InspectServices = PreviewServices &
  CatalogServices &
  SourceServices;

/** A request the endpoint refuses, with its status. */
export interface InspectRefusal {
  readonly error: string;
  readonly status: 400;
}

/** The request body, or why it is refused. */
export function parseInspectRequest(
  body: unknown,
): InspectRequest | InspectRefusal {
  const { url, country, kind } = (
    typeof body === "object" && body !== null ? body : {}
  ) as Record<string, unknown>;
  if (typeof url !== "string" || url.trim() === "") {
    return { error: "The body must be { url, country?, kind? }", status: 400 };
  }
  if (url.length > MAX_PREVIEW_URL_LENGTH) {
    return {
      error: `The URL may be at most ${MAX_PREVIEW_URL_LENGTH} characters`,
      status: 400,
    };
  }
  if (country !== undefined && !isCountryCode(country)) {
    return {
      error: "The country must be a two-letter code, such as RO",
      status: 400,
    };
  }
  if (
    kind !== undefined &&
    !(sourceKinds as readonly unknown[]).includes(kind)
  ) {
    return { error: "The kind must be a Source kind", status: 400 };
  }
  return {
    url,
    ...(country !== undefined && { country }),
    ...(kind !== undefined && { kind: kind as SourceKind }),
  };
}

/** The environment variable that turns debug mode on and holds its token (§16.1). */
export const DEBUG_TOKEN_NAME = "SORTPILE_DEBUG_TOKEN";

/** The secrets of `env` (§12.6), the debug token, the session secret and the shared password, each redacted from an inspection by value. */
function secretsOf(env: Env): string[] {
  return [...SECRET_NAMES, DEBUG_TOKEN_NAME, SESSION_SECRET_NAME, PASSWORD_NAME]
    .map((name) => env[name])
    .filter((value): value is string => value !== undefined);
}

/**
 * Inspects one link. A profile link runs its Source kinds (`inspectSource`); any other, the Item's
 * preview through the providers, their queues and fetch safety, the cache bypassed and never written, and the catalog match afresh. Everything is redacted before it returns.
 */
export async function inspect(
  request: InspectRequest,
  services: InspectServices,
  env: Env = process.env,
): Promise<Inspection | InspectRefusal> {
  const { url, country } = request;
  const kinds = sourceKindsOfLink(url);
  if (request.kind !== undefined && !kinds.includes(request.kind)) {
    return { error: "The link has no Source of that kind", status: 400 };
  }
  const recorder = new Recorder(secretsOf(env));
  if (kinds.length > 0) {
    const key = normalizeUrl(profileUrlOf(url)?.href ?? url);
    const routing: InspectionRouting = {
      url,
      ...keyRouting(key),
      sourceKinds: kinds,
    };
    return inspectSource(routing, request.kind, services, recorder);
  }
  const started = performance.now();
  const key = normalizeUrl(url);
  const provider =
    key === undefined
      ? undefined
      : services.providers.find((p) => p.handles(key));
  const cacheKey =
    key === undefined || provider === undefined
      ? undefined
      : cacheKeyOf(key, provider, country);
  const peeked =
    cacheKey === undefined ? undefined : services.cache.peek(cacheKey);
  const cached: CachedInspectionEntry | undefined =
    cacheKey === undefined || peeked === undefined
      ? undefined
      : {
          key: cacheKey,
          entry: resultOf(peeked.entry),
          ageMs: peeked.ageMs,
          fresh: peeked.fresh,
        };

  const { preview, status, type, catalog } = await withRecorder(
    recorder,
    async () => {
      const previews = await lookUpPreviews([url], services, country);
      const preview: PreviewResult = previews[url] ?? {
        error: "The server gave no preview",
      };
      // Before the catalog match, whose own status would hide the link's.
      const status = recorder.requests.findLast(
        (r) => r.status !== undefined,
      )?.status;
      const type = typeOf(url, preview);
      const query = neededCatalogQuery({
        ...(type !== undefined && { type }),
        targetUrl: url,
        ...(!isPreviewError(preview) &&
          preview.gogProductId !== undefined && {
            catalogQuery: { gogProductId: preview.gogProductId },
          }),
      });
      let catalog: { query: CatalogQuery; match: CatalogMatch } | undefined;
      if (query !== undefined) {
        const [match] = await matchCatalog([query], services);
        catalog = { query, match: match ?? { error: "No match came back" } };
      }
      return { preview, status, type, catalog };
    },
  );

  const { requests, metadata } = recorder;
  const itemCatalog = catalogOfType(type);
  const inspection: Inspection = {
    summary: {
      ...(provider !== undefined && { provider: provider.name }),
      ...(status !== undefined && { status }),
      challenge: challengeVerdict(requests, metadata),
      timeMs: performance.now() - started,
      ...(peeked !== undefined && { cachedAgeMs: peeked.ageMs }),
    },
    result: {
      target: "item",
      preview,
      ...(cached !== undefined && { cached }),
      ...(catalog !== undefined && { catalog }),
    },
    metadata,
    routing: {
      url,
      ...keyRouting(key),
      ...(cacheKey !== undefined && { cacheKey }),
      ...(provider !== undefined && { provider: provider.name }),
      ...(provider?.countryFor !== undefined && {
        country: provider.countryFor(country),
      }),
      ...(type !== undefined && { type }),
      ...(itemCatalog !== undefined && { catalog: itemCatalog }),
    },
    requests,
  };
  return recorder.redacted(inspection);
}

/** A link's key and the page it stands for, as its routing shows them (§16.2.3). */
function keyRouting(
  key: string | undefined,
): Pick<InspectionRouting, "key" | "normalizedUrl"> {
  if (key === undefined) return {};
  const normalizedUrl = urlOfGenericKey(key) ?? urlOfGogSlugKey(key);
  return { ...(normalizedUrl !== undefined && { normalizedUrl }), key };
}

/**
 * The Type an Item of `url` would get (§5.5.1): its URL's, else its page's JSON-LD type through core's
 * table. The owner's own mappings are Settings, which the server never sees (ADR 0002).
 */
function typeOf(url: string, preview: PreviewResult): ItemType | undefined {
  const fromUrl = typeOfUrl(url);
  if (fromUrl !== undefined) return fromUrl;
  if (isPreviewError(preview) || preview.pageType === undefined)
    return undefined;
  return typeOfPage(preview.pageType, {});
}

function resultOf(entry: CacheEntry<PreviewResult>): PreviewResult {
  return entry.ok ? entry.preview : { error: entry.error };
}

/** Tells a refusal from an inspection. */
export function isInspectRefusal(
  value: Inspection | InspectRequest | InspectRefusal,
): value is InspectRefusal {
  return "error" in value && "status" in value;
}
