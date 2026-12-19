// The challenge verdict of an inspection (SPEC §16.2.5): named rules over the recorded requests. It only
// reports a bot wall or a refusal; nothing tries to get past one (ADR 0004).
import type {
  ChallengeMark,
  ChallengeRule,
  ChallengeVerdict,
  MetadataBlock,
  PageMetadataBlock,
  RecordedRequest,
} from "@sortpile/core";

/** The statuses of a refusal, a rate limit or a wall (§16.2.5). */
export const CHALLENGE_STATUSES: ReadonlySet<number> = new Set([
  401, 403, 429, 503, 511,
]);

/** Cloudflare's interstitial page title, with any ellipsis. */
const CLOUDFLARE_TITLE = /^\s*just a moment(\.\.\.|…)?\s*$/i;

/** Whether a status is a 4xx. */
function isRefusal(status: number | undefined): boolean {
  return status !== undefined && status >= 400 && status <= 499;
}

/** One rule: what it finds in a request, or undefined. `title` is the request's page title, if any. */
type Rule = (
  request: RecordedRequest,
  title: string | undefined,
) => string | undefined;

/** The rules, by name, in the order their marks are listed. */
export const RULES: Readonly<Record<ChallengeRule, Rule>> = {
  "blocking-status": ({ status }) =>
    status !== undefined && CHALLENGE_STATUSES.has(status)
      ? `HTTP ${status}`
      : undefined,
  "cloudflare-header": ({ headers }) =>
    headers["cf-mitigated"]?.trim().toLowerCase() === "challenge"
      ? "cf-mitigated: challenge"
      : undefined,
  "cloudflare-title": (_request, title) =>
    title !== undefined && CLOUDFLARE_TITLE.test(title)
      ? `title "${title.trim()}"`
      : undefined,
  // DataDome may mark the pages it lets through too, so only a refusal with its marks counts.
  datadome: ({ status, headers }) => {
    if (!isRefusal(status)) return undefined;
    if (headers["x-datadome"] !== undefined) return "x-datadome header";
    if (headers["x-datadome-cid"] !== undefined) return "x-datadome-cid header";
    if (headers["x-dd-b"] !== undefined) return "x-dd-b header";
    return /datadome/i.test(headers["server"] ?? "")
      ? `server: ${headers["server"]}`
      : undefined;
  },
  // Akamai serves ordinary pages too, so only a refusal from it counts.
  akamai: ({ status, headers }) => {
    if (!isRefusal(status)) return undefined;
    if (/akamaighost/i.test(headers["server"] ?? ""))
      return `server: ${headers["server"]} with HTTP ${status}`;
    return headers["akamai-grn"] !== undefined
      ? `akamai-grn header with HTTP ${status}`
      : undefined;
  },
};

/**
 * Every rule's marks over `requests`. A request's title is its own, or else that of the page recorded at
 * its final URL (`metadata`), since a page read in full records its title there.
 */
export function challengeVerdict(
  requests: readonly RecordedRequest[],
  metadata: readonly MetadataBlock[] = [],
): ChallengeVerdict {
  const marks: ChallengeMark[] = [];
  requests.forEach((request, index) => {
    const title =
      request.title ??
      metadata.find(
        (block): block is PageMetadataBlock =>
          block.kind === "page" &&
          block.url === (request.finalUrl ?? request.url),
      )?.title;
    for (const [rule, find] of Object.entries(RULES) as [
      ChallengeRule,
      Rule,
    ][]) {
      const detail = find(request, title);
      if (detail !== undefined) marks.push({ rule, request: index, detail });
    }
  });
  return { challenged: marks.length > 0, marks };
}
