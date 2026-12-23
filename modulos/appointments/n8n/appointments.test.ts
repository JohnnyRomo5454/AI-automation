import { describe, expect, it } from "vitest";
import calcomCreated from "../fixtures/calcom-booking-created.json" with { type: "json" };
import calcomNoShow from "../fixtures/calcom-no-show.json" with { type: "json" };
import calcomRescheduled from "../fixtures/calcom-booking-rescheduled.json" with { type: "json" };
import calendlyCreated from "../fixtures/calendly-invitee-created.json" with { type: "json" };
import flow from "./appointments.json" with { type: "json" };
import { before } from "../../../tests/helpers/n8n.ts";

type Item = { json: Record<string, unknown> };

const names = flow.nodes.map((node) => node.name);

/** Runs the Code nodes with the few n8n variables they use and a fixed clock. */
function runner() {
  const staticData: Record<string, unknown> = {};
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
  const webhook = (now: string, body: unknown) =>
    run("Save the booking (demo CRM)", now, run("Read the booking", now, [{ json: { body } }])).map((item) => item.json);
  const tick = (now: string) => {
    const actions = run("What is due?", now, run("Get appointments (demo CRM)", now));
    const of = (action: string) => actions.filter((item) => item.json.action === action);
    return {
      briefs: run("Alert the salesperson (demo)", now, run("Summarize the notes (demo AI)", now, of("brief"))).map((item) => item.json),
      sent: run("Log note (demo CRM)", now, run("Send (demo)", now, run("Write the message", now, of("message")))).map((item) => item.json),
      tasks: run("Create task (demo CRM)", now, of("task")).map((item) => item.json),
    };
  };
  return { webhook, tick };
}

const MONDAY = "2026-01-05T15:00:00Z";

describe("n8n flow", () => {
  it("connects nodes that exist, and none is left alone", () => {
    const reached = Object.values(flow.connections).flatMap((outputs) => Object.values(outputs).flat(2).map((link) => link.node));
    const connected = [...Object.keys(flow.connections), ...reached];
    expect(connected.filter((name) => !names.includes(name))).toEqual([]);
    const working = flow.nodes.filter((node) => !node.type.endsWith(".stickyNote")).map((node) => node.name);
    expect(working.filter((name) => !connected.includes(name))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("does everything that is due once, with the demo appointments", () => {
    const { tick } = runner();
    const first = tick(MONDAY);
    expect(first.briefs).toMatchObject([{ to: "ana@acme-demo.test", subject: "Before your meeting with Laura" }]);
    expect(first.sent.map((item) => [item.kind, item.to])).toEqual([
      ["reminder", "laura@example.test"],
      ["reminder", "carlos@example.test"],
      ["noShow", "emma@example.test"],
    ]);
    expect(first.sent[1]?.text).toContain("https://calendly.com/reschedulings/demo-1");
    expect(first.tasks.map((item) => item.task)).toEqual([
      "Reschedule: Emma missed the appointment",
      "Did David come to the appointment?",
    ]);
    expect(tick(MONDAY)).toEqual({ briefs: [], sent: [], tasks: [] });
  });

  it("saves bookings from both providers, moves them and marks no-shows", () => {
    const { webhook, tick } = runner();
    tick(MONDAY);
    expect(webhook(MONDAY, calcomCreated)).toEqual([{ id: "calDemo111", action: "booked", known: true }]);
    expect(webhook(MONDAY, calendlyCreated)[0]).toMatchObject({ action: "booked", known: true });
    webhook("2026-01-06T15:00:00Z", calcomRescheduled);
    webhook("2026-01-08T20:00:00Z", { ...calcomNoShow, payload: { ...calcomNoShow.payload, bookingUid: "calDemo222" } });
    const after = tick("2026-01-08T20:10:00Z");
    expect(after.sent).toContainEqual(expect.objectContaining({ kind: "noShow", to: "laura@example.test" }));
  });

  it("does not bring the old time back when the first booking arrives late", () => {
    const { webhook } = runner();
    webhook(MONDAY, calcomCreated);
    webhook(MONDAY, calcomRescheduled);
    expect(webhook(MONDAY, calcomCreated)).toEqual([{ id: "calDemo111", action: "unchanged", known: true }]);
  });

  it("ignores what it does not use, and a booking it does not know", () => {
    const { webhook } = runner();
    expect(webhook(MONDAY, { triggerEvent: "MEETING_ENDED", payload: {} })).toEqual([]);
    expect(webhook(MONDAY, calcomNoShow)).toEqual([{ id: "calDemo111", action: "no_show", known: false }]);
  });

  it("does not repeat a link from another site", () => {
    const { webhook, tick } = runner();
    const forged = { ...calendlyCreated.payload, reschedule_url: "https://evil.test/login" };
    webhook(MONDAY, { ...calendlyCreated, payload: forged });
    const texts = tick("2026-01-06T18:30:00Z").sent.map((item) => String(item.text));
    expect(texts.join(" ")).not.toContain("evil.test");
    expect(texts.join(" ")).toContain("https://cal.com/acme-demo/visit");
  });
});
