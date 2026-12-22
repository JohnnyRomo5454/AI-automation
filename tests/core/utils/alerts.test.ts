import { describe, expect, it } from "vitest";
import { Alerts, createLogger, MockAlertChannel, type AlertChannel } from "../../../src/core/index.ts";

const now = () => new Date("2026-01-05T10:00:00Z");
const alert = { level: "warning", title: "Forgotten lead", message: "No activity in 48 h" } as const;

describe("Alerts", () => {
  it("sends to every channel with the time", async () => {
    const slack = new MockAlertChannel("slack");
    const email = new MockAlertChannel("email");
    const result = await new Alerts({ channels: [slack, email], now }).send(alert);
    expect(result).toEqual({ delivered: ["slack", "email"], failed: [] });
    expect(slack.sent).toEqual([{ ...alert, at: "2026-01-05T10:00:00.000Z" }]);
    expect(email.sent).toEqual(slack.sent);
  });

  it("a broken channel is reported and logged, and the others still get the alert", async () => {
    const lines: string[] = [];
    const logger = createLogger({ level: "debug", sink: (line) => lines.push(line) });
    const error = new Error("down");
    const broken: AlertChannel = { name: "sms", send: () => Promise.reject(error) };
    const fine = new MockAlertChannel();
    const result = await new Alerts({ channels: [broken, fine], now, logger }).send(alert);
    expect(result).toEqual({ delivered: ["mock"], failed: [{ channel: "sms", error }] });
    expect(fine.sent).toHaveLength(1);
    expect(lines).toHaveLength(1);
  });
});
