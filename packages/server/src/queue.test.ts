import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GENERIC_MAX_WAITING,
  PROVIDER_LIMITS,
  ProviderQueue,
  QueueFullError,
} from "./queue.ts";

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

  it("frees the slot when a task throws synchronously", async () => {
    const queue = new ProviderQueue({ concurrency: 1, minIntervalMs: 0 });
    const failed = queue.run(() => {
      throw new Error("sync");
    });
    const ok = queue.run(() => Promise.resolve(7));
    await expect(failed).rejects.toThrow("sync");
    await expect(ok).resolves.toBe(7);
  });

  it("applies the concurrency limit and the interval together", async () => {
    const queue = new ProviderQueue({ concurrency: 2, minIntervalMs: 100 });
    const tasks = [controlledTask(), controlledTask(), controlledTask()];
    const results = tasks.map((t) => queue.run(t.task));
    const started = () => tasks.map((t) => t.started.mock.calls.length);
    await vi.advanceTimersByTimeAsync(0);
    expect(started()).toEqual([1, 0, 0]); // The interval holds the second.
    await vi.advanceTimersByTimeAsync(150);
    expect(started()).toEqual([1, 1, 0]); // Both slots are taken.
    tasks[0]?.finish();
    await vi.advanceTimersByTimeAsync(49);
    expect(started()).toEqual([1, 1, 0]); // A slot is free, but it is too soon.
    await vi.advanceTimersByTimeAsync(1);
    expect(started()).toEqual([1, 1, 1]);
    tasks[1]?.finish();
    tasks[2]?.finish();
    await Promise.all(results);
  });

  it.each(Object.entries(PROVIDER_LIMITS))(
    "accepts the limits of %s",
    (_provider, limits) => {
      expect(() => new ProviderQueue(limits)).not.toThrow();
    },
  );

  it("rejects limits that cannot work", () => {
    expect(
      () => new ProviderQueue({ concurrency: 0, minIntervalMs: 0 }),
    ).toThrow(RangeError);
    expect(
      () =>
        new ProviderQueue({ concurrency: 1, minIntervalMs: 0, maxWaiting: -1 }),
    ).toThrow(RangeError);
  });

  it("refuses a task when `maxWaiting` tasks are already waiting", async () => {
    const queue = new ProviderQueue({
      concurrency: 1,
      minIntervalMs: 0,
      maxWaiting: 2,
    });
    let finish = (): void => {};
    const running = queue.run(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const waiting = [queue.run(async () => 1), queue.run(async () => 2)];
    await expect(queue.run(async () => 3)).rejects.toBeInstanceOf(
      QueueFullError,
    );
    finish();
    await running;
    expect(await Promise.all(waiting)).toEqual([1, 2]);
    expect(await queue.run(async () => 4)).toBe(4);
  });

  it("bounds the generic queue", () => {
    expect(PROVIDER_LIMITS.generic.maxWaiting).toBe(GENERIC_MAX_WAITING);
  });
});
