import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";

describe("app", () => {
  it("answers /api/health", async () => {
    const res = await createApp().request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it.each([
    ["GET", "/api/nope"],
    ["GET", "/api"],
    ["POST", "/api/nope/deeper"],
  ])("answers %s %s with a JSON 404", async (method, path) => {
    const res = await createApp().request(path, { method });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });
});
