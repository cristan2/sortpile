import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProviderQueue } from "./queue.ts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A task that stays running until `finish()` is called. */
function controlledTask() {
  let finish!: () => void;
  const done = new Promise<void>((resolve) => (finish = resolve));
  const started = vi.fn();
  return {
    task: async () => {
      started();
      await done;
    },
    started,
    finish,
  };
}

describe("ProviderQueue", () => {
  it("runs at most `concurrency` tasks at once", async () => {
    const queue = new ProviderQueue({ concurrency: 2, minIntervalMs: 0 });
    const tasks = [controlledTask(), controlledTask(), controlledTask()];
    const results = tasks.map((t) => queue.run(t.task));
    await vi.advanceTimersByTimeAsync(0);
    expect(tasks.map((t) => t.started.mock.calls.length)).toEqual([1, 1, 0]);
    tasks[0]?.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(tasks[2]?.started).toHaveBeenCalledOnce();
    tasks[1]?.finish();
    tasks[2]?.finish();
    await Promise.all(results);
  });

  it("keeps the minimum interval between starts", async () => {
    const queue = new ProviderQueue({ concurrency: 10, minIntervalMs: 100 });
    const starts: number[] = [];
    const t0 = Date.now();
    const all = [1, 2, 3].map(() =>
      queue.run(() => {
        starts.push(Date.now() - t0);
        return Promise.resolve();
      }),
    );
    await vi.advanceTimersByTimeAsync(300);
    await Promise.all(all);
    expect(starts).toEqual([0, 100, 200]);
  });

  it("passes a task's result and its rejection through, and keeps going", async () => {
    const queue = new ProviderQueue({ concurrency: 1, minIntervalMs: 0 });
    const failed = queue.run(() => Promise.reject(new Error("no")));
    const ok = queue.run(() => Promise.resolve(7));
    await expect(failed).rejects.toThrow("no");
    await expect(ok).resolves.toBe(7);
  });

  it("rejects limits that cannot work", () => {
    expect(
      () => new ProviderQueue({ concurrency: 0, minIntervalMs: 0 }),
    ).toThrow(RangeError);
  });
});
