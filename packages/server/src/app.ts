import { serveStatic } from "@hono/node-server/serve-static";
import {
  MAX_PREVIEW_URL_LENGTH,
  MAX_PREVIEW_URLS,
  PREVIEWS_PATH,
  type PreviewsResponse,
} from "@sortpile/core";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  lookUpPreviews,
  parsePreviewsRequest,
  type PreviewServices,
} from "./previews.ts";

/** Where the built web app is, relative to the working directory (the repository root). */
export const WEB_DIST = "packages/web/dist";

/** Largest previews request body, in bytes: the most URLs at their longest, with room for JSON's quotes and commas. */
export const MAX_PREVIEWS_BODY_BYTES =
  MAX_PREVIEW_URLS * (MAX_PREVIEW_URL_LENGTH + 4) + 64;

export type AppServices = PreviewServices;

export function createApp(services: AppServices): Hono {
  const app = new Hono();
  app.get("/api/health", (c) => c.json({ ok: true }));
  app.post(
    PREVIEWS_PATH,
    bodyLimit({
      maxSize: MAX_PREVIEWS_BODY_BYTES,
      onError: (c) => c.json({ error: "The request body is too large" }, 413),
    }),
    async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ error: "The body must be JSON" }, 400);
      }
      const request = parsePreviewsRequest(body);
      if ("error" in request) return c.json({ error: request.error }, 400);
      const response: PreviewsResponse = {
        previews: await lookUpPreviews(request.urls, services),
      };
      return c.json(response);
    },
  );
  // Before the web app, so an unknown API path never gets index.html.
  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));
  app.use("/*", serveStatic({ root: WEB_DIST }));
  app.get("/*", serveStatic({ path: `${WEB_DIST}/index.html` }));
  return app;
}
