import { describe, expect, it, vi } from "vitest";
import {
  AlertFanout, createLogger, HttpError, isRetryableHttpError, MemoryStore, MockAlertChannel, redact, retry,
  RoundRobin, TaskQueue, type LoggerOptions,
} from "../../src/core/utils/index.js";
import { box, table, wrap } from "../../src/core/utils/terminal.js";

describe("logger", () => {
  const setup = (options: LoggerOptions = {}) => {
    const lines: Record<string, unknown>[] = [];
    const now = () => new Date("2026-01-05T15:00:00Z");
    const log = createLogger({ now, write: (l) => void lines.push(JSON.parse(l) as Record<string, unknown>), ...options });
    return { lines, log };
  };

  it("writes JSON lines with level, scope and fields", () => {
    const { lines, log } = setup({ scope: "leads" });
    log.child("dedupe").info("Merged", { contactId: "c1" });
    expect(lines).toEqual([
      { time: "2026-01-05T15:00:00.000Z", level: "info", scope: "leads.dedupe", message: "Merged", contactId: "c1" },
    ]);
  });

  it("respects the minimum level", () => {
    const { lines, log } = setup({ level: "warn" });
    log.debug("a"); log.info("b"); log.warn("c"); log.error("d");
    expect(lines.map((l) => l.message)).toEqual(["c", "d"]);
  });

  it("hides secrets by key and by value, at any depth", () => {
    const { lines, log } = setup();
    log.info("Calling with Bearer abcdef123456", {
      apiKey: "x1", nested: { access_token: "x2", list: [{ password: "x3" }] },
      url: "https://api.test/v1?api_key=x4secret&page=2", note: "key sk-ant-abc123def456ghi",
      inputTokens: 10, email: "laura@example.test",
    });
    const text = JSON.stringify(lines[0]);
    for (const secret of ["abcdef123456", "x1", "x2", "x3", "x4secret", "abc123def456ghi"]) expect(text).not.toContain(secret);
    expect(lines[0]).toMatchObject({ inputTokens: 10, email: "laura@example.test" });
    expect(text).toContain("page=2");
  });

  it("serializes errors and cycles", () => {
    const loop: Record<string, unknown> = { name: "a" };
    loop.self = loop;
    expect(redact(loop)).toEqual({ name: "a", self: "[Circular]" });
    const error = new Error("failed: Bearer abcdef123456", { cause: new HttpError(500) });
    expect(redact(error)).toMatchObject({ name: "Error", message: "failed: Bearer [REDACTED]", cause: { status: 500 } });
  });
});

describe("retry", () => {
  const run = (operation: () => Promise<unknown>, extra = {}) => {
    const waits: number[] = [];
    const promise = retry(operation, { sleep: async (ms) => void waits.push(ms), random: () => 1, ...extra });
    return { promise, waits };
  };

  it("backs off exponentially until it works", async () => {
    const op = vi.fn().mockRejectedValueOnce(new HttpError(503)).mockRejectedValueOnce(new HttpError(429)).mockResolvedValue("ok");
    const { promise, waits } = run(op);
    await expect(promise).resolves.toBe("ok");
    expect(waits).toEqual([500, 1000]);
  });

  it("gives up after the last attempt with the original error", async () => {
    const op = vi.fn().mockRejectedValue(new HttpError(500));
    await expect(run(op, { attempts: 3 }).promise).rejects.toMatchObject({ status: 500 });
    expect(op).toHaveBeenCalledTimes(3);
  });

  it("does not retry errors that will not go away", async () => {
    const op = vi.fn().mockRejectedValue(new HttpError(400));
    await expect(run(op).promise).rejects.toMatchObject({ status: 400 });
    expect(op).toHaveBeenCalledOnce();
  });

  it("applies jitter, the cap and Retry-After", async () => {
    const op = () => Promise.reject(new HttpError(500));
    const jitter = run(op, { random: () => 0.5, maxDelayMs: 800 });
    await expect(jitter.promise).rejects.toThrow();
    expect(jitter.waits).toEqual([250, 400, 400]);
    const patient = run(() => Promise.reject(new HttpError(429, "slow down", 7000)), { attempts: 2 });
    await expect(patient.promise).rejects.toThrow();
    expect(patient.waits).toEqual([7000]);
  });

  it.each([
    [new HttpError(429), true],
    [new HttpError(502), true],
    [new HttpError(404), false],
    [Object.assign(new Error("reset"), { code: "ECONNRESET" }), true],
    [new TypeError("fetch failed", { cause: Object.assign(new Error("dns"), { code: "EAI_AGAIN" }) }), true],
    [new TypeError("x is not a function"), false],
    ["text", false],
    [null, false],
  ])("isRetryableHttpError(%s) is %s", (error, expected) => expect(isRetryableHttpError(error)).toBe(expected));
});

describe("TaskQueue", () => {
  it("runs in order and never above the limit", async () => {
    const queue = new TaskQueue(2);
    let running = 0;
    let peak = 0;
    const started: number[] = [];
    const jobs = [1, 2, 3, 4, 5].map((n) =>
      queue.add(async () => {
        started.push(n);
        peak = Math.max(peak, (running += 1));
        await new Promise((resolve) => setTimeout(resolve, 1));
        running -= 1;
        return n * 10;
      }),
    );
    expect(queue.size).toBe(5);
    await expect(Promise.all(jobs)).resolves.toEqual([10, 20, 30, 40, 50]);
    expect(started).toEqual([1, 2, 3, 4, 5]);
    expect(peak).toBe(2);
  });

  it("keeps going after a failure, and idle waits for everything", async () => {
    const queue = new TaskQueue();
    const done: string[] = [];
    const bad = queue.add(() => { throw new Error("boom"); });
    void queue.add(() => void done.push("second"));
    await expect(bad).rejects.toThrow("boom");
    await queue.idle();
    expect(done).toEqual(["second"]);
    expect(queue.size).toBe(0);
    await expect(queue.idle()).resolves.toBeUndefined();
  });

  it("rejects a silly concurrency", () => expect(() => new TaskQueue(0)).toThrow(RangeError));
});

describe("alerts", () => {
  const alert = { level: "warning", title: "Forgotten lead", message: "2 days" } as const;
  const broken = { name: "slack", send: () => Promise.reject(new Error("down")) };

  it("still delivers when one channel is down", async () => {
    const email = new MockAlertChannel("email");
    await new AlertFanout([broken, email]).send(alert);
    expect(email.sent).toEqual([alert]);
  });
  it("fails when nobody could be notified", async () => {
    await expect(new AlertFanout([broken]).send(alert)).rejects.toThrow(/Forgotten lead/);
  });
});

describe("RoundRobin", () => {
  it("takes turns, also for simultaneous requests", async () => {
    const turns = new RoundRobin();
    expect(await Promise.all([1, 2, 3, 4].map(() => turns.next(["a", "b", "c"])))).toEqual(["a", "b", "c", "a"]);
  });
  it("adapts when people leave or join, and survives a restart", async () => {
    const store = new MemoryStore();
    const turns = new RoundRobin(store);
    expect(await turns.next(["a", "b", "c"])).toBe("a");
    expect(await turns.next(["a", "c"])).toBe("c");
    expect(await new RoundRobin(store).next(["a", "b", "c"])).toBe("b");
    expect(await turns.next([])).toBeUndefined();
  });
});

describe("terminal", () => {
  it("wraps, boxes and aligns", () => {
    vi.stubEnv("NO_COLOR", "1");
    expect(wrap("one two three", 7)).toEqual(["one two", "three"]);
    expect(box(["hi"], (t) => t)).toBe("╭────╮\n│ hi │\n╰────╯");
    expect(table(["A", "B"], [["long", "x"]]).split("\n")[2]).toBe("  long  x");
    vi.unstubAllEnvs();
  });
});
