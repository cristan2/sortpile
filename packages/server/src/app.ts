import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";

/** Where the built web app is, relative to the working directory (the repository root). */
export const WEB_DIST = "packages/web/dist";

export function createApp(): Hono {
  const app = new Hono();
  app.get("/api/health", (c) => c.json({ ok: true }));
  app.use("/*", serveStatic({ root: WEB_DIST }));
  app.get("/*", serveStatic({ path: `${WEB_DIST}/index.html` }));
  return app;
}
