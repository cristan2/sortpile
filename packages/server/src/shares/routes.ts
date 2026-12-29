// The Share link endpoints (SPEC §13.3): making one is for people let in, reading and deleting one for
// everyone. No request is logged, as its path holds a link's id.
import {
  DELETE_TOKEN_HEADER,
  MAX_ENCRYPTED_COPY_BYTES,
  shareLifetimes,
  SHARES_PATH,
  type ApiErrorResponse,
  type NewShareResponse,
  type ShareLifetime,
  type ShareResponse,
} from "@sortpile/core";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { tooManyRequests } from "../answers.ts";
import type { RequestLimiter } from "../limiter.ts";
import type { NewShare, ShareStore } from "./store.ts";

/** Room for the request's braces, field names, lifetime and hash. */
const JSON_OVERHEAD_BYTES = 256;
/** Largest request body to make a link, in bytes: the largest copy in base64url, 4 characters for 3 bytes. */
export const MAX_NEW_SHARE_BODY_BYTES =
  Math.ceil((MAX_ENCRYPTED_COPY_BYTES * 4) / 3) + JSON_OVERHEAD_BYTES;

const SECONDS_PER_MINUTE = 60;

const tooLarge = (c: Context) =>
  c.json<ApiErrorResponse>({ error: "This Board is too large to share." }, 413);

/** The request to make a link, or undefined when it has the wrong shape. */
function parseNewShare(body: unknown): NewShare | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const { encryptedCopy, lifetimeHours, deleteTokenHash } = body as Record<
    string,
    unknown
  >;
  if (
    typeof encryptedCopy !== "string" ||
    !/^[\w-]+$/.test(encryptedCopy) ||
    !shareLifetimes.includes(lifetimeHours as ShareLifetime) ||
    typeof deleteTokenHash !== "string" ||
    !/^[0-9a-f]{64}$/.test(deleteTokenHash)
  )
    return undefined;
  return {
    encryptedCopy: Buffer.from(encryptedCopy, "base64url"),
    lifetimeHours: lifetimeHours as ShareLifetime,
    deleteTokenHash,
  };
}

/** `GET` and `DELETE` of one link, which need no session. */
export function openShareRoutes(
  shares: ShareStore,
  limiter: RequestLimiter<Context> | undefined,
): Hono {
  const routes = new Hono();
  const path = `${SHARES_PATH}/:id` as const;
  routes.use(path, async (c, next) => {
    c.header("cache-control", "no-store");
    const waitMs = limiter?.count(c);
    return waitMs === undefined ? next() : tooManyRequests(c, waitMs);
  });
  routes.get(path, (c) => {
    const share = shares.get(c.req.param("id"));
    if (share === undefined)
      return c.json<ApiErrorResponse>(
        { error: "This link has expired or was deleted." },
        404,
      );
    return c.json<ShareResponse>({
      encryptedCopy: Buffer.from(share.encryptedCopy).toString("base64url"),
      createdAt: share.createdAt,
      expiresAt: share.expiresAt,
    });
  });
  routes.delete(path, (c) =>
    shares.delete(c.req.param("id"), c.req.header(DELETE_TOKEN_HEADER) ?? "")
      ? c.body(null, 204)
      : c.json<ApiErrorResponse>(
          { error: "Only the browser that made this link can delete it." },
          403,
        ),
  );
  return routes;
}

/** `POST` of a new link. Register it after the gate. */
export function newShareRoute(
  shares: ShareStore,
  limiter: RequestLimiter<Context> | undefined,
): Hono {
  const routes = new Hono();
  routes.post(
    SHARES_PATH,
    bodyLimit({ maxSize: MAX_NEW_SHARE_BODY_BYTES, onError: tooLarge }),
    async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json<ApiErrorResponse>(
          { error: "The body must be JSON" },
          400,
        );
      }
      const share = parseNewShare(body);
      if (share === undefined)
        return c.json<ApiErrorResponse>(
          { error: "The body must be a copy, a lifetime and a hash" },
          400,
        );
      if (share.encryptedCopy.length > MAX_ENCRYPTED_COPY_BYTES)
        return tooLarge(c);
      // Nothing is awaited from here on, so no other request comes between the look and the count.
      const waitMs = limiter?.waitMs(c);
      if (waitMs !== undefined)
        return tooManyRequests(c, waitMs, (seconds) => {
          const minutes = Math.ceil(seconds / SECONDS_PER_MINUTE);
          return `You made too many links in the last hour. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
        });
      const added = shares.add(share);
      if (added === undefined)
        return c.json<ApiErrorResponse>(
          {
            error:
              "There is no room for another shared Board right now. Try again later.",
          },
          507,
        );
      // Only a link that was made counts.
      limiter?.count(c);
      return c.json<NewShareResponse>(added, 201);
    },
  );
  return routes;
}
