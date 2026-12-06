// The server that fetches Sources and previews (SPEC §12).
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";

/** The port when `PORT` is not set. */
export const DEFAULT_PORT = 8080;

const port = Number(process.env["PORT"] ?? DEFAULT_PORT);
serve({ fetch: createApp().fetch, port }, (info) => {
  console.log(`sortpile server on http://localhost:${info.port}`);
});
