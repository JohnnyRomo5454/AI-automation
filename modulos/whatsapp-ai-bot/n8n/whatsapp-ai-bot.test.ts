import { describe, expect, it } from "vitest";
import flow from "./whatsapp-ai-bot.json" with { type: "json" };
import { before } from "../../../tests/helpers/n8n.ts";

type Item = { json: Record<string, unknown> };

const names = flow.nodes.map((node) => node.name);
/** Tuesday. */
const NOW = "2026-01-13T15:00:00Z";

/** Runs the Code nodes with the few n8n variables they use, on a fixed day. */
function runner() {
  const staticData = {};
  const run = (name: string, items: Item[] = []): Item[] => {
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
    const execute = new Function("$", "$input", "$getWorkflowStaticData", "$execution", "Date", code) as (...args: unknown[]) => Item[];
    return execute(before(items), { all: () => items }, () => staticData, { id: "1" }, FixedDate);
  };
  const receive = (items: Item[]) =>
    ["Read the message", "Understand (demo AI)", "Conversation (demo CRM)"].reduce((data, name) => run(name, data), items).map((item) => item.json);
  let id = 0;
  const say = (text: string, from = "15125550101") => receive([{ json: { body: { id: `m${(id += 1)}`, from, name: "Laura", text } } }])[0];
  return { run, receive, say };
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

  it("books two customers and hands the third to a person", () => {
    const t = runner();
    const replies = t.receive(t.run("Sample messages (demo)"));
    expect(replies.map((item) => item.state)).toEqual(["address", "slot", "confirm", "booked", "address", "slot", "confirm", "booked", "human"]);
    expect(replies[0]?.reply).toContain("The inspection visit is free.");
    expect(replies[3]?.reply).toBe("Booked: 2026-01-14 1:00 PM");
    expect(replies[7]?.reply).toBe("Agendada: 2026-01-14 9:00 AM");
    expect(replies[8]).toMatchObject({ needsPerson: true, reason: "sensitive" });
    expect(t.run("Task for the team (demo)", [{ json: replies[8] ?? {} }])).toEqual([{ json: { task: "Answer on WhatsApp: Max", phone: "+15125550103", reason: "sensitive" } }]);
  });

  it("reads a WhatsApp Cloud API delivery once, and ignores statuses", () => {
    const t = runner();
    const body = { entry: [{ changes: [{ value: { contacts: [{ profile: { name: "Laura" } }], messages: [{ from: "15125550101", id: "wamid.1", type: "text", text: { body: "Hi" } }] } }] }] };
    expect(t.receive([{ json: { body } }])).toMatchObject([{ to: "+15125550101", state: "need" }]);
    expect(t.receive([{ json: { body } }])).toEqual([]);
    expect(t.receive([{ json: { body: { entry: [{ changes: [{ value: { statuses: [{}] } }] }] } } }])).toEqual([]);
  });

  it("does not book a time that was just taken", () => {
    const t = runner();
    for (const from of ["15125550101", "15125550102"]) ["my roof leaks, fix it", "12 Oak Street", "1"].forEach((text) => t.say(text, from));
    expect(t.say("yes", "15125550101")?.state).toBe("booked");
    expect(t.say("yes", "15125550102")).toMatchObject({ state: "slot", booking: null });
  });

  it("asks again once, then a person takes over and the bot is silent", () => {
    const t = runner();
    t.say("hi");
    expect(t.say("asdf")?.reply).toContain("Sorry, I did not get that.");
    expect(t.say("qwer")).toMatchObject({ state: "human", reason: "not_understood" });
    expect(t.say("hello")).toBeUndefined();
    expect(t.say("Do you paint houses?", "15125550109")?.state).toBe("need");
    expect(t.say("Do you paint houses?", "15125550109")).toMatchObject({ reason: "unknown_question" });
  });
});
