// How an inspection records what a Source reads (SPEC §16.2.3). Unlike an API provider's answer, a
// Source's may be a page (GOG's wishlist) or XML (Letterboxd's feed), and may be large.
import { MAX_REFUSAL_BYTES } from "../net/safe-fetch.ts";
import { recordingFetch, type BodyReader } from "./recorder.ts";

/**
 * Most bytes of a Source's answer an inspection reads *(default)*, so one that never ends isn't held whole.
 * The Sources' own limits are lower (`MAX_GOG_PAGE_BYTES`, `MAX_FEED_BYTES`).
 */
export const MAX_SOURCE_RECORDED_BYTES = 4 * 1024 * 1024;

const HTML_TYPES: ReadonlySet<string> = new Set([
  "text/html",
  "application/xhtml+xml",
]);

/** The first `maxBytes` of a clone of `response`'s body, or undefined when it has none. `error` says why it broke off. */
async function startOf(
  response: Response,
  maxBytes: number,
): Promise<{ body: Buffer; truncated: boolean; error?: string } | undefined> {
  const reader = response.clone().body?.getReader();
  if (reader === undefined) return undefined;
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return { body: Buffer.concat(chunks), truncated: false };
      if (length + value.byteLength > maxBytes) {
        chunks.push(value.subarray(0, maxBytes - length));
        // Never awaited: a clone's cancel settles only once the original is cancelled too.
        reader.cancel().catch(() => undefined);
        return { body: Buffer.concat(chunks), truncated: true };
      }
      chunks.push(value);
      length += value.byteLength;
    }
  } catch (error) {
    return {
      body: Buffer.concat(chunks),
      truncated: true,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * A page gives its metadata and title, never its body; a refusal's page only its first
 * `MAX_REFUSAL_BYTES`. Anything else is kept as it came, in a block.
 */
const readSourceBody: BodyReader = async (recorder, response, url) => {
  const contentType = response.headers.get("content-type") ?? "";
  const mediaType = (contentType.split(";", 1)[0] ?? "").trim().toLowerCase();
  const isPage = HTML_TYPES.has(mediaType);
  const read = await startOf(
    response,
    isPage && !response.ok ? MAX_REFUSAL_BYTES : MAX_SOURCE_RECORDED_BYTES,
  );
  if (read === undefined) return {};
  const text = new TextDecoder().decode(read.body);
  let title: string | undefined;
  if (isPage) title = recorder.page(url, response.status, text);
  else recorder.json(url, response.status, text);
  return {
    bytes: read.body.length,
    ...(read.truncated && { truncated: true }),
    ...(title !== undefined && { title }),
    ...(read.error !== undefined && { error: read.error }),
  };
};

/** `fetchFn` for a Source: itself outside an inspection, and recording each request during one. */
export function recordingSourceFetch(fetchFn: typeof fetch): typeof fetch {
  return recordingFetch(fetchFn, readSourceBody);
}
