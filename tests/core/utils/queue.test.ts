import { describe, expect, it } from "vitest";
import { MemoryQueue } from "../../../src/core/index.ts";

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe("MemoryQueue", () => {
  it("runs jobs in order, one by one by default", async () => {
    const queue = new MemoryQueue();
    const log: string[] = [];
    const job = (name: string) => async () => {
      log.push(`start ${name}`);
      await tick();
      log.push(`end ${name}`);
      return name;
    };
    await expect(Promise.all([queue.add(job("a")), queue.add(job("b"))])).resolves.toEqual(["a", "b"]);
    expect(log).toEqual(["start a", "end a", "start b", "end b"]);
  });

  it("reaches the concurrency limit and never passes it", async () => {
    const queue = new MemoryQueue({ concurrency: 2 });
    let peak = 0;
    for (let i = 0; i < 6; i++) {
      void queue.add(async () => {
        peak = Math.max(peak, queue.running);
        await tick();
      });
    }
    expect(queue.running).toBe(2);
    expect(queue.waiting).toBe(4);
    await queue.onIdle();
    expect(peak).toBe(2);
    expect(queue.running).toBe(0);
  });

  it("keeps going after a job fails, sync or async", async () => {
    const queue = new MemoryQueue();
    const asyncFail = queue.add(() => Promise.reject(new Error("async")));
    const syncFail = queue.add(() => {
      throw new Error("sync");
    });
    const fine = queue.add(() => 42);
    await expect(asyncFail).rejects.toThrow("async");
    await expect(syncFail).rejects.toThrow("sync");
    await expect(fine).resolves.toBe(42);
  });

  it("onIdle resolves at once when empty, and waits for jobs added meanwhile", async () => {
    const queue = new MemoryQueue();
    await queue.onIdle();
    let nested = false;
    void queue.add(async () => {
      void queue.add(async () => {
        await tick();
        nested = true;
      });
    });
    await queue.onIdle();
    expect(nested).toBe(true);
  });

  it("rejects an invalid concurrency", () => {
    expect(() => new MemoryQueue({ concurrency: 0 })).toThrow(RangeError);
  });
});
