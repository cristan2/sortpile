import {
  SHARED_COPY_VERSION,
  type SharedCopy,
  type ShareResponse,
} from "@sortpile/core";
import { describe, expect, it, vi } from "vitest";
import { encryptCopy } from "./encryption.ts";
import { openShare } from "./openShare.ts";

const copy: SharedCopy = {
  version: SHARED_COPY_VERSION,
  name: "Games",
  compact: false,
  columns: [{ lists: [{ title: "Next", cards: [{ text: "Hades" }] }] }],
};

/** A link to `copy`, and a server that answers it, or answers with `response` instead. */
async function link(response?: () => Response) {
  const { encryptedCopy, key } = await encryptCopy(copy);
  const share: ShareResponse = { encryptedCopy, createdAt: 1, expiresAt: 2 };
  const fetchFn = vi.fn<typeof fetch>(async () =>
    response === undefined ? Response.json(share) : response(),
  );
  const open = (hash = `#${key}`, pathname = "/share/abc_-123") =>
    openShare({ pathname, hash }, fetchFn);
  return { open, fetchFn, key };
}

describe("openShare", () => {
  it("opens the copy, with its dates", async () => {
    const { open } = await link();
    expect(await open()).toEqual({
      status: "open",
      copy,
      createdAt: 1,
      expiresAt: 2,
    });
  });

  it("asks the server once, for the id alone, with no key and no cookie", async () => {
    const { open, fetchFn, key } = await link();
    await open();
    expect(fetchFn.mock.calls).toEqual([
      ["/api/shares/abc_-123", { credentials: "omit" }],
    ]);
    expect(JSON.stringify(fetchFn.mock.calls)).not.toContain(key);
  });

  it("is gone without a key or an id, and asks the server nothing", async () => {
    const { open, fetchFn } = await link();
    for (const [hash, path] of [
      ["", undefined],
      ["#", undefined],
      [undefined, "/share/"],
      [undefined, "/share/a/b"],
      [undefined, "/share/%2e%2e"],
    ])
      expect(await open(hash, path)).toEqual({ status: "gone" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("is gone when the server has no copy, or the key is another's", async () => {
    const missing = await link(() => new Response("{}", { status: 404 }));
    expect(await missing.open()).toEqual({ status: "gone" });
    const { open } = await link();
    expect(await open("#AAAAAAAAAAAAAAAAAAAAAA")).toEqual({ status: "gone" });
    expect(await open("#%")).toEqual({ status: "gone" });
  });

  it.each([
    [
      "no connection",
      () => {
        throw new TypeError("Failed to fetch");
      },
    ],
    ["too many requests", () => new Response("{}", { status: 429 })],
    ["a failure", () => new Response("{}", { status: 500 })],
    ["another page", () => new Response("<p>Sign in to this Wi-Fi</p>")],
    ["another shape", () => Response.json({ encryptedCopy: 3 })],
  ])("is unreachable on %s", async (_, response) => {
    const { open } = await link(response);
    expect(await open()).toEqual({ status: "unreachable" });
  });
});
