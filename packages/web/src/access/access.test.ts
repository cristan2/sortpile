import { describe, expect, it, vi } from "vitest";
import {
  fetchAccess,
  onSessionEnded,
  SessionEndedError,
  throwIfEnded,
} from "./access.ts";

const STEAM_ID = "76500000000000001";

const answering = (body: unknown, status = 200) =>
  vi.fn(() => Promise.resolve(Response.json(body, { status })));

describe("fetchAccess", () => {
  it("gives how the person got in", async () => {
    for (const body of [
      { access: "open" },
      { access: "password" },
      { access: "steam", steamId: STEAM_ID },
    ])
      expect(await fetchAccess(answering(body))).toEqual(body);
  });

  it("counts a failed request, or an answer that isn't one, as open", async () => {
    const open = { access: "open" };
    for (const fetchFn of [
      () => Promise.reject(new TypeError("offline")),
      answering({ error: "no" }, 500),
      answering({ access: "steam" }),
      answering({ access: "steam", steamId: "someone" }),
      () => Promise.resolve(new Response("<!doctype html>")),
    ])
      expect(await fetchAccess(fetchFn)).toEqual(open);
  });
});

describe("throwIfEnded", () => {
  it("throws for a 401 only, and tells the listeners once", async () => {
    const listener = vi.fn();
    onSessionEnded(listener);
    throwIfEnded(new Response(null, { status: 200 }));
    throwIfEnded(new Response(null, { status: 429 }));
    expect(listener).not.toHaveBeenCalled();
    const ended = new Response(null, { status: 401 });
    expect(() => throwIfEnded(ended)).toThrow(SessionEndedError);
    // `GET /api/session` itself may be the first to find it ended.
    expect(await fetchAccess(answering({}, 401))).toEqual({ access: "open" });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
