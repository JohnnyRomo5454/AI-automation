import { describe, expect, it } from "vitest";
import { KeyedQueue, MemoryQueue } from "../../../src/core/index.ts";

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

describe("KeyedQueue", () => {
  const recorder = () => {
    const log: string[] = [];
    const job = (name: string, turns = 1) => async () => {
      log.push(`start ${name}`);
      for (let i = 0; i < turns; i++) await tick();
      log.push(`end ${name}`);
      return name;
    };
    return { log, job };
  };

  it("keeps the jobs of one key in order while the others go on", async () => {
    const queue = new KeyedQueue({ concurrency: 3 });
    const { log, job } = recorder();
    await Promise.all([queue.add(["laura"], job("laura 1", 5)), queue.add(["laura"], job("laura 2")), queue.add(["marco"], job("marco"))]);
    expect(log.indexOf("end laura 1")).toBeLessThan(log.indexOf("start laura 2"));
    expect(log.indexOf("end marco")).toBeLessThan(log.indexOf("end laura 1"));
  });

  it("waits for every key: the same phone or the same email is the same person", async () => {
    const queue = new KeyedQueue({ concurrency: 5 });
    const { log, job } = recorder();
    await Promise.all([queue.add(["a@example.test", "555"], job("both", 4)), queue.add(["555"], job("phone")), queue.add(["a@example.test"], job("email"))]);
    expect(log.slice(0, 2)).toEqual(["start both", "end both"]);
  });

  it("does not let the ones who wait take the places of the others", async () => {
    const queue = new KeyedQueue({ concurrency: 2 });
    const { log, job } = recorder();
    const same = [1, 2, 3].map((n) => queue.add(["laura"], job(`laura ${n}`, 3)));
    await Promise.all([...same, queue.add(["marco"], job("marco"))]);
    expect(log.indexOf("start marco")).toBeLessThan(log.indexOf("start laura 2"));
  });

  it("goes on after a job fails, and forgets the keys that finished", async () => {
    const queue = new KeyedQueue();
    const failed = queue.add(["laura"], () => Promise.reject(new Error("no")));
    const next = queue.add(["laura"], () => 42);
    await expect(failed).rejects.toThrow("no");
    await expect(next).resolves.toBe(42);
    await queue.onIdle();
    await expect(queue.add(["laura"], () => 7)).resolves.toBe(7);
  });

  it("onIdle waits also for the jobs that wait for another one", async () => {
    const queue = new KeyedQueue({ concurrency: 1 });
    const { log, job } = recorder();
    void queue.add(["laura"], job("first", 2));
    void queue.add(["laura"], job("second", 2));
    await queue.onIdle();
    expect(log.at(-1)).toBe("end second");
  });
});
