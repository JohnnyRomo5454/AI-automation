import { describe, expect, it } from "vitest";
import flow from "./staff-hours.json" with { type: "json" };
import { before } from "../../../tests/helpers/n8n.ts";

type Item = { json: Record<string, unknown> };

const names = flow.nodes.map((node) => node.name);
/** Friday, 17:00 in Chicago. */
const NOW = "2026-01-09T23:00:00Z";

/** Runs the Code nodes with the few n8n variables they use, on a day that only the test moves. */
function runner() {
  let time = NOW;
  const staticData = {};
  const run = (name: string, items: Item[] = []): Item[] => {
    const code = flow.nodes.find((node) => node.name === name)?.parameters.jsCode;
    if (code === undefined) throw new Error(`No Code node called ${name}`);
    class FixedDate extends Date {
      constructor(value: string | number = time) {
        super(value);
      }
      static override now(): number {
        return Date.parse(time);
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const execute = new Function("$", "$input", "$getWorkflowStaticData", "Date", code) as (...args: unknown[]) => Item[];
    return execute(before(items), { all: () => items }, () => staticData, FixedDate);
  };
  const receive = (items: Item[]) => run("Save or confirm (demo CRM)", run("Read the message (demo AI)", items)).map((item) => item.json);
  const say = (text: string, from = "+15125550141") => receive([{ json: { body: { from, text } } }]);
  return { run, receive, say, goTo: (moment: string) => void (time = moment) };
}

/** 08:00 in Chicago. */
const MONDAY = "2026-01-12T14:00:00Z";

describe("n8n flow", () => {
  it("connects nodes that exist, and none is left alone", () => {
    const reached = Object.values(flow.connections).flatMap((outputs) => Object.values(outputs).flat(2).map((link) => link.node));
    const connected = [...Object.keys(flow.connections), ...reached];
    expect(connected.filter((name) => !names.includes(name))).toEqual([]);
    const working = flow.nodes.filter((node) => !node.type.endsWith(".stickyNote")).map((node) => node.name);
    expect(working.filter((name) => !connected.includes(name))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("asks, saves on yes and pays only what was confirmed", () => {
    const t = runner();
    const replies = t.receive(t.run("Sample messages (demo)"));
    expect(replies.map((item) => item.reply)).toEqual([
      "Entendí: 8 h · 2026-01-09 · Main St. Responde SÍ para guardarlo, o NO.",
      "Guardado. Gracias.",
      "I understood: 10 h · 2026-01-09 · Oak Avenue. Reply YES to save it, or NO.",
      "Saved. Thank you.",
      "Which project? Send it again naming it.",
    ]);
    t.say("5h Main St");
    t.goTo(MONDAY);
    expect(t.run("Pay of the week").map((item) => item.json)).toEqual([
      { employee: "Diego", hours: 8, overtime: 0, pay: 144 },
      { employee: "Mike", hours: 10, overtime: 0, pay: 220 },
    ]);
  });

  it("adds overtime after 40 hours", () => {
    const t = runner();
    for (let day = 0; day < 5; day += 1) {
      t.say("9h Main St");
      t.say("yes");
    }
    t.goTo(MONDAY);
    expect(t.run("Pay of the week")[0]?.json).toEqual({ employee: "Diego", hours: 45, overtime: 5, pay: 855 });
  });

  it("counts the hours texted on Friday night, once", () => {
    const t = runner();
    t.goTo("2026-01-10T02:30:00Z"); // Friday 20:30 in Chicago.
    t.say("8h Main St");
    t.say("yes");
    t.goTo(MONDAY);
    expect(t.run("Pay of the week")[0]?.json).toMatchObject({ employee: "Diego", hours: 8 });
    t.goTo("2026-01-19T14:00:00Z");
    expect(t.run("Pay of the week")[0]?.json).toMatchObject({ employee: "Diego", hours: 0 });
  });

  it("ignores strangers and discards on no", () => {
    const t = runner();
    expect(t.say("8h Main St", "+19995550000")).toEqual([]);
    t.say("8h Main St");
    expect(t.say("no")[0]?.reply).toBe("Descartado.");
    expect(t.say("sí")[0]?.reply).toBe("No hay nada esperando tu confirmación.");
  });
});
