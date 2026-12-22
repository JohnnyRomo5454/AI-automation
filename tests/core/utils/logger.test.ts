import { describe, expect, it } from "vitest";
import { createLogger, redact, type LoggerOptions } from "../../../src/core/index.ts";

function setup(options: LoggerOptions = {}) {
  const lines: string[] = [];
  const logger = createLogger({
    scope: "test",
    level: "debug",
    now: () => new Date("2026-01-05T10:00:00Z"),
    sink: (line) => lines.push(line),
    secrets: [],
    ...options,
  });
  return { logger, lines, last: () => JSON.parse(lines.at(-1) ?? "null") as Record<string, unknown> };
}

describe("createLogger", () => {
  it("writes one JSON line with time, level, scope and data", () => {
    const { logger, lines } = setup();
    logger.info("Lead saved", { leadId: "lead_1" });
    expect(lines).toEqual([
      '{"time":"2026-01-05T10:00:00.000Z","level":"info","scope":"test","msg":"Lead saved","leadId":"lead_1"}',
    ]);
  });

  it("skips lines below the level", () => {
    const { logger, lines } = setup({ level: "warn" });
    logger.debug("a");
    logger.info("b");
    logger.warn("c");
    logger.error("d");
    expect(lines).toHaveLength(2);
  });

  it("child loggers extend the scope and keep context", () => {
    const { logger, last } = setup({ context: { run: 1 } });
    logger.child("crm", { provider: "mock" }).info("ok");
    expect(last()).toMatchObject({ scope: "test:crm", run: 1, provider: "mock" });
  });

  it("does not let data overwrite the reserved fields", () => {
    const { logger, last } = setup();
    logger.error("real", { level: "debug", msg: "fake", time: "never" });
    expect(last()).toMatchObject({ level: "error", msg: "real", time: "2026-01-05T10:00:00.000Z" });
  });

  it("hides known secret values anywhere, including the message", () => {
    const { logger, lines } = setup({ secrets: ["my-private-value"] });
    logger.info("using my-private-value", { url: "https://x.test/my-private-value" });
    expect(lines[0]).not.toContain("my-private-value");
  });
});

describe("redact", () => {
  it("hides sensitive keys at any depth, whatever their spelling", () => {
    const input = {
      headers: { Authorization: "x", "X-Api-Key": "x", cookie: "x" },
      list: [{ client_secret: "x" }, { accessToken: "x" }, { password: 1234 }],
      pwd: "x",
      tokens: ["x"],
    };
    expect(JSON.stringify(redact(input)).match(/\[REDACTED\]/g)).toHaveLength(8);
  });

  it("keeps harmless keys that only look similar", () => {
    const usage = { inputTokens: 10, outputTokens: 5, keyword: "roof", monkey: true };
    expect(redact(usage)).toEqual(usage);
  });

  it.each([
    ["Authorization failed for Bearer abcdef123456", "abcdef123456"],
    ["key sk-demo-1234567890abcdef", "1234567890abcdef"],
    ["GET https://api.test/v1?api_key=abc123&page=2", "abc123"],
    ["login failed, password=hunter2", "hunter2"],
    ["postgres://app:hunter2@db.test/crm", "hunter2"],
  ])("hides secrets inside text: %s", (text, secret) => {
    expect(redact(text)).not.toContain(secret);
  });

  it("keeps the rest of a URL readable", () => {
    expect(redact("https://api.test/v1?api_key=abc123&page=2")).toBe("https://api.test/v1?api_key=[REDACTED]&page=2");
  });

  it("serializes errors with their cause, and redacts them", () => {
    const error = new Error("outer", { cause: new Error("Bearer abcdef123456") });
    expect(redact(error)).toMatchObject({ name: "Error", message: "outer", cause: { message: "[REDACTED]" } });
  });

  it("survives circular references, and does not confuse them with repeated ones", () => {
    const shared = { a: 1 };
    const loop: Record<string, unknown> = { first: shared, second: shared };
    loop.self = loop;
    expect(redact(loop)).toEqual({ first: { a: 1 }, second: { a: 1 }, self: "[Circular]" });
  });

  it("handles dates, bigint, maps and sets", () => {
    const value = { d: new Date(0), bad: new Date("x"), n: 1n, m: new Map([["token", "x"]]), s: new Set([1]) };
    expect(redact(value)).toEqual({
      d: "1970-01-01T00:00:00.000Z",
      bad: null,
      n: "1",
      m: { token: "[REDACTED]" },
      s: [1],
    });
  });
});
