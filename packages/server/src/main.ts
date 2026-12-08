// The server that fetches Sources and previews (SPEC §12).
import { serve } from "@hono/node-server";
import type { Preview } from "@sortpile/core";
import { createApp } from "./app.ts";
import { MetadataCache } from "./cache.ts";
import { portFrom } from "./config.ts";
import { createGenericProvider } from "./providers/generic/provider.ts";
import { ProviderQueues } from "./queue.ts";

const port = portFrom(process.env);
const app = createApp({
  cache: new MetadataCache<Preview>(),
  queues: new ProviderQueues(),
  // The generic provider handles only generic keys, so service providers can go anywhere in the list.
  providers: [createGenericProvider()],
});
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`sortpile server on http://localhost:${info.port}`);
});
