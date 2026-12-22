import { describe, expect, it, vi } from "vitest";
import { HttpError, isRetryableHttpError, parseRetryAfter, retry, type RetryOptions } from "../../../src/core/index.ts";

function setup(options: RetryOptions = {}) {
  const waits: number[] = [];
  const settings: RetryOptions = {
    random: () => 1,
    sleep: async (ms) => void waits.push(ms),
    ...options,
  };
  return { waits, settings };
}

const failing = (error: unknown) => vi.fn(() => Promise.reject(error as Error));

describe("retry", () => {
  it("returns the first success and waits longer each time", async () => {
    const { waits, settings } = setup({ baseDelayMs: 100 });
    const fn = vi
      .fn<(attempt: number) => Promise<string>>()
      .mockRejectedValueOnce(new HttpError(503))
      .mockRejectedValueOnce(new HttpError(429))
      .mockResolvedValue("ok");
    await expect(retry(fn, settings)).resolves.toBe("ok");
    expect(fn.mock.calls).toEqual([[1], [2], [3]]);
    expect(waits).toEqual([100, 200]);
  });

  it("throws the last error when attempts run out, without a final wait", async () => {
    const { waits, settings } = setup({ attempts: 3 });
    const fn = failing(new HttpError(500));
    await expect(retry(fn, settings)).rejects.toThrow("HTTP 500");
    expect(fn).toHaveBeenCalledTimes(3);
    expect(waits).toHaveLength(2);
  });

  it("does not retry errors that will not fix themselves", async () => {
    const { settings } = setup();
    const fn = failing(new HttpError(401));
    await expect(retry(fn, settings)).rejects.toThrow("HTTP 401");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("applies jitter between 50% and 100%, and caps the delay", async () => {
    const low = setup({ attempts: 2, baseDelayMs: 100, random: () => 0 });
    await expect(retry(failing(new HttpError(500)), low.settings)).rejects.toThrow();
    expect(low.waits).toEqual([50]);

    const capped = setup({ attempts: 5, baseDelayMs: 100, maxDelayMs: 250 });
    await expect(retry(failing(new HttpError(500)), capped.settings)).rejects.toThrow();
    expect(capped.waits).toEqual([100, 200, 250, 250]);
  });

  it("obeys Retry-After, and gives up if it is too long", async () => {
    const short = setup({ attempts: 2, maxDelayMs: 10 });
    await expect(retry(failing(new HttpError(429, "slow", { retryAfterMs: 7000 })), short.settings)).rejects.toThrow();
    expect(short.waits).toEqual([7000]);

    const long = setup({ maxRetryAfterMs: 1000 });
    const fn = failing(new HttpError(429, "slow", { retryAfterMs: 7000 }));
    await expect(retry(fn, long.settings)).rejects.toThrow("slow");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("reports each retry", async () => {
    const onRetry = vi.fn();
    const error = new HttpError(500);
    const { settings } = setup({ attempts: 2, baseDelayMs: 100, onRetry });
    await expect(retry(failing(error), settings)).rejects.toThrow();
    expect(onRetry.mock.calls).toEqual([[{ error, attempt: 1, delayMs: 100 }]]);
  });

  it("rejects an invalid number of attempts", async () => {
    await expect(retry(async () => 1, { attempts: 0 })).rejects.toThrow(RangeError);
  });
});

describe("isRetryableHttpError", () => {
  const withCode = (code: string) => Object.assign(new Error(code), { code });

  it.each([
    ["429", new HttpError(429), true],
    ["500", new HttpError(500), true],
    ["599", { statusCode: 599 }, true],
    ["400", new HttpError(400), false],
    ["404", { status: 404 }, false],
    ["connection reset", withCode("ECONNRESET"), true],
    ["fetch with a network cause", new TypeError("fetch failed", { cause: withCode("ENOTFOUND") }), true],
    ["fetch without a cause", new TypeError("fetch failed"), true],
    ["fetch with a bad certificate", new TypeError("fetch failed", { cause: withCode("CERT_HAS_EXPIRED") }), false],
    ["timeout", new DOMException("late", "TimeoutError"), true],
    ["cancelled by us", new DOMException("stop", "AbortError"), false],
    ["a bug in the code", new TypeError("x is not a function"), false],
    ["not an object", "ECONNRESET", false],
    ["null", null, false],
  ])("%s", (_, error, expected) => {
    expect(isRetryableHttpError(error)).toBe(expected);
  });
});

describe("parseRetryAfter", () => {
  const now = new Date("2026-01-05T10:00:00Z");
  it.each([
    ["30", 30_000],
    ["Mon, 05 Jan 2026 10:01:00 GMT", 60_000],
    ["Mon, 05 Jan 2026 09:00:00 GMT", 0],
    ["soon", undefined],
    ["", undefined],
    [null, undefined],
  ])("%s", (header, expected) => {
    expect(parseRetryAfter(header, now)).toBe(expected);
  });
});
