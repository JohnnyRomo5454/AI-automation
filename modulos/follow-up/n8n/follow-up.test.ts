import { describe, expect, it } from "vitest";
import flow from "./follow-up.json" with { type: "json" };
import { before } from "../../../tests/helpers/n8n.ts";

type Item = { json: Record<string, unknown> };

const names = flow.nodes.map((node) => node.name);

/** Runs the Code nodes in order, with the few n8n variables they use and a fixed clock. */
function runner() {
  const staticData = {};
  const run = (name: string, now: string, items: Item[] = []): Item[] => {
    const code = flow.nodes.find((node) => node.name === name)?.parameters.jsCode;
    if (code === undefined) throw new Error(`No Code node called ${name}`);
    class FixedDate extends Date {
      constructor(value: string | number = now) {
        super(value);
      }
      static override now(): number {
        return Date.parse(now);
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const execute = new Function("$", "$input", "$getWorkflowStaticData", "Date", code) as (...args: unknown[]) => Item[];
    return execute(before(items), { all: () => items }, () => staticData, FixedDate);
  };
  return (now: string) => {
    const actions = run("What is due?", now, run("Get open leads (demo CRM)", now));
    const of = (action: string) => actions.filter((item) => item.json.action === action);
    const sent = run("Log note (demo CRM)", now, run("Send (demo)", now, run("Write the message (demo AI)", now, of("send"))));
    return { sent: sent.map((item) => item.json), alerts: run("Alert team (demo)", now, of("alert")).map((item) => item.json), waiting: of("wait") };
  };
}

describe("n8n flow", () => {
  it("connects nodes that exist, and none is left alone", () => {
    const reached = Object.values(flow.connections).flatMap((outputs) => Object.values(outputs).flat(2).map((link) => link.node));
    const connected = [...Object.keys(flow.connections), ...reached];
    expect(connected.filter((name) => !names.includes(name))).toEqual([]);
    const working = flow.nodes.filter((node) => !node.type.endsWith(".stickyNote")).map((node) => node.name);
    expect(working.filter((name) => !connected.includes(name))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("sends what is due once, and alerts about forgotten leads", () => {
    const tick = runner();
    const monday = "2026-01-05T16:00:00Z";
    const first = tick(monday);
    expect(first.sent).toMatchObject([{ id: "lead_1", step: 1, steps: 3, writtenBy: "ai" }]);
    expect(first.sent[0]?.note).toContain("Reply STOP");
    expect(first.alerts.map((alert) => alert.alert)).toEqual([
      "No activity on Laura for 25 h. Salesperson: Ana Torres.",
      "No activity on Emma for 5 h. Salesperson: Ana Torres.",
      "Carlos answered 6 h ago and nobody has replied. Salesperson: Ana Torres.",
    ]);
    // The demo leads move with the clock, so only the send is checked again.
    expect(tick(monday)).toMatchObject({ sent: [], alerts: [] });
  });

  it("waits outside business hours", () => {
    const saturday = runner()("2026-01-10T16:00:00Z");
    expect(saturday.sent).toEqual([]);
    expect(saturday.alerts).toEqual([]);
    expect(saturday.waiting).toHaveLength(1);
  });
});
