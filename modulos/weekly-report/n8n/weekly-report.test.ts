import { describe, expect, it } from "vitest";
import flow from "./weekly-report.json" with { type: "json" };
import { before } from "../../../tests/helpers/n8n.ts";

type Item = { json: Record<string, unknown> };

const names = flow.nodes.map((node) => node.name);
const NOW = "2026-01-12T14:00:00Z";

/** Runs a Code node with the input it would get, on a fixed day. */
function run(name: string, items: Item[] = []): Item[] {
  const code = flow.nodes.find((node) => node.name === name)?.parameters.jsCode;
  if (code === undefined) throw new Error(`No Code node called ${name}`);
  class FixedDate extends Date {
    constructor(value: string | number = NOW) {
      super(value);
    }
    static override now(): number {
      return Date.parse(NOW);
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const execute = new Function("$", "$input", "Date", code) as (...args: unknown[]) => Item[];
  return execute(before(items), { all: () => items }, FixedDate);
}

const records = () => run("Get leads and deals (demo CRM)");
const numbers = (items = records()) => run("Count the numbers", items);
const report = (items = records()) => run("Build the report", run("Write the summary (demo AI)", numbers(items)));

describe("n8n flow", () => {
  it("connects nodes that exist, and none is left alone", () => {
    const reached = Object.values(flow.connections).flatMap((outputs) => Object.values(outputs).flat(2).map((link) => link.node));
    const connected = [...Object.keys(flow.connections), ...reached];
    expect(connected.filter((name) => !names.includes(name))).toEqual([]);
    const working = flow.nodes.filter((node) => !node.type.endsWith(".stickyNote")).map((node) => node.name);
    expect(working.filter((name) => !connected.includes(name))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("counts the week", () => {
    expect(numbers()[0]?.json).toMatchObject({
      newLeads: 7,
      previousLeads: 3,
      answerMinutes: 1.5,
      unanswered: 1,
      won: 3,
      wonAmount: "$29,600",
      lost: 1,
      forgotten: [{ name: "Ava Flores" }, { name: "James Young" }, { name: "Harper Lewis" }],
    });
  });

  it("emails the web page and posts five lines and three things to do", () => {
    const built = report();
    const [email] = run("Email the owner (demo)", built);
    const [chat] = run("Post to Slack (demo)", built);
    expect(email?.json.html).toContain("Forgotten leads");
    expect(chat?.json.text).toContain("Ana Torres closed the most: 2 for $19,800.");
    expect(chat?.json.text).toContain("3. ");
    expect(`${String(email?.json.html)}${String(chat?.json.text)}`).not.toMatch(/NaN|undefined/);
  });

  it("works with an empty CRM and escapes what comes from it", () => {
    expect(String(report([])[0]?.json.text)).toContain("No lead is being neglected.");
    const hostile = [{ json: { type: "lead", name: "<b>x</b>", source: "<script>", owner: "a", createdAt: NOW, status: "new", answerMin: null, lastActivityAt: NOW } }];
    expect(String(report(hostile)[0]?.json.html)).not.toContain("<script>");
  });
});
