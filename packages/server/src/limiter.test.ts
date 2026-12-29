import { describe, expect, it } from "vitest";
import { RequestLimiter } from "./limiter.ts";

const WINDOW_MS = 1000;

function setup(maxRequests = 2) {
  let time = 5000;
  const limiter = new RequestLimiter<string>({
    person: (name) => name,
    maxRequests,
    windowMs: WINDOW_MS,
    now: () => time,
  });
  return { limiter, advance: (ms: number) => (time += ms) };
}

describe("RequestLimiter", () => {
  it("lets a person through up to the limit, then says how long is left", () => {
    const { limiter, advance } = setup();
    expect(limiter.count("ana")).toBeUndefined();
    advance(300);
    expect(limiter.count("ana")).toBeUndefined();
    expect(limiter.count("ana")).toBe(700);
    advance(699);
    expect(limiter.count("ana")).toBe(1);
  });

  it("starts again once the window has passed, refused requests or not", () => {
    const { limiter, advance } = setup(1);
    limiter.count("ana");
    for (let i = 0; i < 5; i++) limiter.count("ana");
    advance(WINDOW_MS);
    expect(limiter.count("ana")).toBeUndefined();
    expect(limiter.count("ana")).toBe(WINDOW_MS);
  });

  it("says the wait without counting", () => {
    const { limiter } = setup(1);
    expect(limiter.waitMs("ana")).toBeUndefined();
    expect(limiter.waitMs("ana")).toBeUndefined();
    expect(limiter.size).toBe(0);
    limiter.count("ana");
    expect(limiter.waitMs("ana")).toBe(WINDOW_MS);
  });

  it("counts each person apart", () => {
    const { limiter } = setup(1);
    expect(limiter.count("ana")).toBeUndefined();
    expect(limiter.count("ana")).toBeDefined();
    expect(limiter.count("bob")).toBeUndefined();
  });

  it("forgets the people whose window has passed", () => {
    const { limiter, advance } = setup();
    for (let i = 0; i < 100; i++) limiter.count(`person ${i}`);
    advance(WINDOW_MS / 2);
    limiter.count("ana");
    expect(limiter.size).toBe(101);
    advance(WINDOW_MS / 2);
    limiter.count("bob");
    expect(limiter.size).toBe(2);
  });
});
