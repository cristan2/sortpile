import { describe, expect, it } from "vitest";
import { createSteamLibraryAdapter, libraryRows } from "./steamLibrary.ts";
import { STEAM_ID_KEY } from "./steamProfile.ts";

/** An invented steamID64. */
const STEAM_ID = "76500000000000001";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** A fake sortpile server that answers every request with `response` and records the URLs. */
function fakeServer(response: () => Response) {
  const urls: string[] = [];
  const fetchFn: typeof fetch = (input) => {
    urls.push(String(input));
    return Promise.resolve(response());
  };
  return { fetch: fetchFn, urls };
}

describe("libraryRows", () => {
  it("lists store pages in delivery order, with no rank", () => {
    expect(libraryRows({ items: [{ appid: 413150 }, { appid: 620 }] })).toEqual(
      [
        { targetUrl: "https://store.steampowered.com/app/413150/" },
        { targetUrl: "https://store.steampowered.com/app/620/" },
      ],
    );
  });
});

describe("steam-library adapter", () => {
  it("delivers games", () => {
    const adapter = createSteamLibraryAdapter();
    expect(adapter.kind).toBe("steam-library");
    expect(adapter.itemType).toBe("game");
  });

  it("suggests a name after the steamID64 only once it is one", () => {
    const adapter = createSteamLibraryAdapter();
    expect(adapter.defaultName({ [STEAM_ID_KEY]: "example-player" })).toBe(
      "Steam library",
    );
    expect(adapter.defaultName({ [STEAM_ID_KEY]: STEAM_ID })).toBe(
      `Steam library: ${STEAM_ID}`,
    );
  });

  it("stores the resolved steamID64 and names the Source after the persona", async () => {
    const server = fakeServer(() =>
      json({ steamId: STEAM_ID, personaName: "Example Player" }),
    );
    const adapter = createSteamLibraryAdapter(server.fetch);
    expect(
      await adapter.resolve?.({ [STEAM_ID_KEY]: "example-player" }),
    ).toEqual({
      config: { [STEAM_ID_KEY]: STEAM_ID },
      name: "Steam library: Example Player",
    });
    expect(server.urls).toEqual(["/api/steam/resolve?profile=example-player"]);
  });

  it("fetches the library as rows", async () => {
    const server = fakeServer(() => json({ items: [{ appid: 620 }] }));
    const adapter = createSteamLibraryAdapter(server.fetch);
    expect(await adapter.fetch({ [STEAM_ID_KEY]: STEAM_ID })).toEqual([
      { targetUrl: "https://store.steampowered.com/app/620/" },
    ]);
    expect(server.urls).toEqual([`/api/steam/library?steamId=${STEAM_ID}`]);
  });

  it("fails with the server's message, such as the missing key's", async () => {
    const adapter = createSteamLibraryAdapter(
      fakeServer(() =>
        json(
          {
            error:
              "This server has no STEAM_API_KEY, so it can't read Steam libraries.",
          },
          503,
        ),
      ).fetch,
    );
    await expect(adapter.fetch({ [STEAM_ID_KEY]: STEAM_ID })).rejects.toThrow(
      "STEAM_API_KEY",
    );
  });
});
