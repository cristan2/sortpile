// The server that fetches Sources and previews (SPEC §12).
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { portFrom } from "./config.ts";

const port = portFrom(process.env);
serve({ fetch: createApp().fetch, port }, (info) => {
  console.log(`sortpile server on http://localhost:${info.port}`);
});
