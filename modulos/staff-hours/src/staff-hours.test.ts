import { describe, expect, it } from "vitest";
import { Alerts, createLogger, MockAi, MockAlertChannel, MockCrm, type AiAdapter } from "../../../src/core/index.ts";
import example from "../config.example.json" with { type: "json" };
import {
  dayIn,
  entriesCsv,
  matchProject,
  parseConfig,
  periodOf,
  splitMessage,
  splitOvertime,
  StaffHours,
  summaryCsv,
  summaryPdf,
  type StaffHoursOptions,
  type TimeEntry,
} from "./index.ts";

const silent = createLogger({ sink: () => undefined });
const HOUR = 3_600_000;
const MONDAY = Date.parse("2026-01-12T23:00:00Z"); // 17:00 in Chicago.
const DIEGO = "+15125550141";
const MIKE = "+15125550142";

async function setup(config: Record<string, unknown> = {}, options: Partial<StaffHoursOptions> = {}) {
  let time = MONDAY;
  const now = () => new Date(time);
  const crm = new MockCrm({ now, logger: silent });
  const ai = new MockAi();
  const alertLog = new MockAlertChannel();
  const staff = new StaffHours({
    crm,
    ai,
    alerts: new Alerts({ channels: [alertLog], now }),
    config: { ...example, ...config },
    logger: silent,
    now,
    ...options,
  });
  const won = (await crm.listStages()).find((stage) => stage.outcome === "won")!.id;
  const contact = await crm.createContact({ firstName: "Demo" });
  const job = async (title: string) => (await crm.createDeal({ title, contactId: contact.id, amount: 1, currency: "USD", stageId: won })).id;
  const main = await job("Roof replacement, Main St");
  const oak = await job("Gutter repair, Oak Avenue");
  const say = (text: string, from = DIEGO) => staff.handleMessage({ from, text });
  const at = (days: number) => (time = MONDAY + days * 24 * HOUR);
  return { crm, ai, alertLog, staff, main, oak, say, at };
}

describe("understanding a message", () => {
  it.each([
    ["hoy trabajé 8h en la obra de Main St", 8, "2026-01-12"],
    ["ayer 7.5 horas Main St", 7.5, "2026-01-11"],
    ["8 hours yesterday on Main St", 8, "2026-01-11"],
    ["el viernes hice 6h30 en Main St", 6.5, "2026-01-09"],
    ["Main St, 2026-01-08, 4 hrs", 4, "2026-01-08"],
    ["12/31 8h Main St", 8, "2025-12-31"],
    ["31/12 8h en Main St", 8, "2025-12-31"],
    ["8h Main St 12/31/25", 8, "2025-12-31"],
    // It could be January 9 or September 1: only one of them is a day that can still be reported.
    ["1/9 8h Main St", 8, "2026-01-09"],
    ["9/1 8h en Main St", 8, "2026-01-09"],
    ["09/01/2026 8h en Main St", 8, "2026-01-09"],
    // A half, not February 1 or January 2.
    ["8 1/2 hours Main St", 8.5, "2026-01-12"],
    ["8½ h en Main St", 8.5, "2026-01-12"],
  ])("%s", async (text, hours, date) => {
    const t = await setup();
    const result = await t.say(text);
    expect(result).toMatchObject({ status: "confirm", entries: [{ hours, date, dealId: t.main, status: "pending" }] });
  });

  it("reads two jobs in one message", async () => {
    const t = await setup();
    const result = await t.say("6h on Main St and 2.5 hours on Oak Avenue", MIKE);
    expect(result.entries.map((entry) => [entry.hours, entry.dealId])).toEqual([
      [6, t.main],
      [2.5, t.oak],
    ]);
    expect(result.reply).toContain("Reply YES");
    expect(splitMessage("Main St 3h, 2h Oak; 1h shop y 1h Oak")).toEqual(["Main St 3h", "2h Oak", "1h shop", "1h Oak"]);
  });

  it.each([
    ["el lunes 8h y el viernes 9h en Main St", [[8, "2026-01-12"], [9, "2026-01-09"]]],
    ["Friday 8h, Saturday 4h Main St", [[8, "2026-01-09"], [4, "2026-01-10"]]],
    ["8 horas y media en Main St", [[8.5, "2026-01-12"]]],
    ["8h y 30 minutos Main St", [[8.5, "2026-01-12"]]],
    ["8h el 9 de enero en Main St", [[8, "2026-01-09"]]],
    ["8h on Dec 30 Main St", [[8, "2025-12-30"]]],
    ["hoy en la mañana 4h Main St", [[4, "2026-01-12"]]],
  ])("loses no hours: %s", async (text, expected) => {
    const t = await setup({ maxBackdateDays: 30 });
    expect((await t.say(text)).entries.map(({ hours, date }) => [hours, date])).toEqual(expected);
  });

  it("asks which day it was instead of saving it as today", async () => {
    const t = await setup({ maxBackdateDays: 40 });
    t.at(56); // March 9: "3/2" can be March 2 or February 3.
    expect(await t.say("3/2 8h Main St", MIKE)).toMatchObject({ status: "question", reply: expect.stringContaining('"Mar 2"') as string, entries: [] });
    expect(await t.say("3/2 8h en la obra de Main St, gracias")).toMatchObject({ status: "question", reply: expect.stringContaining('"2 de marzo"') as string });
    // Not a day of any month, and a day too far back in both readings.
    expect(await t.say("13/32 8h Main St")).toMatchObject({ status: "question" });
    expect(await t.say("8/7 8h Main St")).toMatchObject({ status: "question" });
    expect(await t.say("Mar 2 8h Main St")).toMatchObject({ status: "confirm", entries: [{ date: "2026-03-02" }] });
  });

  it("reads each date of a message with several days", async () => {
    const t = await setup();
    expect(await t.say("1/8 8h Main St, 1/9 6h Oak Avenue")).toMatchObject({
      status: "confirm",
      entries: [
        { date: "2026-01-08", hours: 8, dealId: t.main },
        { date: "2026-01-09", hours: 6, dealId: t.oak },
      ],
    });
  });

  it("does not take the numbers of a date for the name of a job", async () => {
    const t = await setup();
    await t.crm.updateDeal(t.oak, { title: "Gutter repair, 12 Oak Avenue" });
    expect(await t.say("12/31 8h Main St")).toMatchObject({ entries: [{ dealId: t.main }] });
  });

  it("asks again instead of saving half of a message", async () => {
    const t = await setup();
    for (const text of ["6h on Main St and 2 on Oak Avenue", "8h 4h Main St", "Monday 8h Main St, Tuesday 9h on Elm St", "mañana 8h Main St"]) {
      expect((await t.say(text)).status, text).toBe("question");
    }
  });

  it("takes a polite yes or no, and nothing else", async () => {
    const t = await setup();
    for (const [text, status] of [["Sí, gracias", "saved"], ["👍", "saved"], ["yes please", "saved"], ["no, gracias", "discarded"], ["no, 7h Main St", "confirm"], ["gracias", "question"]] as const) {
      await t.say("1h Main St");
      expect((await t.say(text)).status, text).toBe(status);
    }
  });

  it("checks the 24 hours again when the yes arrives", async () => {
    const t = await setup();
    await t.say("8h Main St");
    await t.staff.log({ employeeId: "diego", hours: 20, project: "Main St" });
    expect((await t.say("sí")).status).toBe("question");
    expect((await t.staff.summary()).totals.regular).toBe(20);
  });

  it("shows the hours of someone taken out of the config", async () => {
    const t = await setup();
    await t.staff.log({ employeeId: "diego", hours: 8, project: "Main St" });
    const without = new StaffHours({ crm: t.crm, ai: t.ai, logger: silent, now: () => new Date(MONDAY), config: { ...example, employees: example.employees.slice(1) } });
    const summary = await without.summary();
    expect(summary).toMatchObject({ employees: [], unlisted: [{ employeeId: "diego", hours: 8 }] });
    expect(summaryCsv(summary)).toContain("diego,NOT IN THE CONFIG: NO RATE");
  });

  it("answers in the worker's language", async () => {
    const t = await setup();
    expect((await t.say("hoy 8h en Main St")).reply).toContain("Responde SÍ");
  });

  it.each([
    ["trabajé en Main St", "¿Cuántas horas?"],
    ["hoy 8 horas", "¿De qué obra?"],
    ["8h en la obra", "¿De qué obra?"],
    ["25h Main St", "más de 24 horas"],
    ["13h Main St y 13h Oak Avenue", "más de 24 horas"],
    ["8h Main St 2026-02-01", "todavía no llega"],
    ["8h Main St 2025-11-01", "muy antiguo"],
  ])("asks again for %s", async (text, reply) => {
    const t = await setup();
    const result = await t.say(text);
    expect(result).toMatchObject({ status: "question", entries: [] });
    expect(result.reply).toContain(reply);
    expect(await t.staff.entries()).toEqual([]);
  });

  it("ignores numbers that are not employees", async () => {
    const t = await setup();
    await expect(t.say("8h Main St", "+19995550000")).resolves.toMatchObject({ status: "ignored", entries: [] });
    await expect(t.say("8h Main St", "nonsense")).resolves.toMatchObject({ status: "ignored" });
  });

  it("knows the words for days", () => {
    expect(dayIn("anteayer", "2026-01-12")).toBe("2026-01-10");
    expect(dayIn("on Monday", "2026-01-12")).toBe("2026-01-12");
    expect(dayIn("8h", "2026-01-12")).toBeUndefined();
  });

  it("picks a project only when one is clearly meant", async () => {
    const t = await setup();
    const projects = await t.staff.projects();
    expect(matchProject("the gutters on oak", projects)?.id).toBe(t.oak);
    expect(matchProject("Main and Oak", projects)).toBeUndefined();
  });

  it("works with the AI off, and when it fails", async () => {
    const off = await setup({ ai: { enabled: false } });
    await expect(off.say("8h Main St")).resolves.toMatchObject({ status: "confirm", entries: [{ hours: 8 }] });
    expect(off.ai.usage().calls).toBe(0);

    const ai: AiAdapter = new MockAi();
    ai.extract = () => Promise.reject(new Error("down"));
    const failing = await setup({}, { ai });
    await expect(failing.say("8h Main St")).resolves.toMatchObject({ status: "confirm", entries: [{ hours: 8 }] });
  });

  it("uses what the AI understood when the words are not the simple ones", async () => {
    const ai: AiAdapter = new MockAi();
    ai.extract = () => Promise.resolve({ hours: 8, date: "2026-01-09" } as never);
    const t = await setup({}, { ai });
    await expect(t.say("eight hours at Main St last week")).resolves.toMatchObject({ entries: [{ hours: 8, date: "2026-01-09" }] });
  });
});

describe("a crew that writes at the same time", () => {
  it("is read together, each person in order, and a customer does not wait for them", async () => {
    const ai: AiAdapter = new MockAi();
    const extract = ai.extract.bind(ai);
    let waiting = 0;
    let most = 0;
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    ai.extract = async (request) => {
      most = Math.max(most, ++waiting);
      await held;
      return extract(request);
    };
    const t = await setup({}, { ai });
    const crew = Promise.all([t.say("8h Main St"), t.say("yes"), t.say("6h Oak Avenue", MIKE)]);
    await expect(t.say("Hi, how much is a repair?", "+15125550199")).resolves.toMatchObject({ status: "ignored" });
    expect(most).toBe(2);
    release();
    expect((await crew).map(({ status }) => status)).toEqual(["confirm", "saved", "confirm"]);
    expect((await t.staff.entries()).map(({ hours, status }) => [hours, status])).toEqual([[8, "confirmed"], [6, "pending"]]);
  });
});

describe("confirming", () => {
  it("pays only after yes", async () => {
    const t = await setup();
    await t.say("8h Main St");
    expect((await t.staff.summary()).employees).toMatchObject([{ regular: 0, pending: 8, pay: 0 }]);
    await expect(t.say("Sí!")).resolves.toMatchObject({ status: "saved" });
    expect((await t.staff.summary()).employees).toMatchObject([{ regular: 8, pending: 0, pay: 144 }]);
    await expect(t.say("sí")).resolves.toMatchObject({ status: "question" });
    expect((await t.staff.summary()).employees[0]?.pay).toBe(144);
  });

  it("discards on no, replaces on a new message, and forgets after two days", async () => {
    const t = await setup();
    await t.say("8h Main St");
    await expect(t.say("no")).resolves.toMatchObject({ status: "discarded" });
    await t.say("8h Main St");
    await t.say("6h Main St");
    expect((await t.staff.entries()).map((entry) => entry.hours)).toEqual([6]);
    t.at(3);
    await expect(t.say("sí")).resolves.toMatchObject({ status: "question" });
  });

  it("warns about a repeat and never passes 24 hours a day", async () => {
    const t = await setup();
    await t.say("8h Main St");
    await t.say("yes");
    expect((await t.say("8h Main St")).reply).toContain("ya tenías 8 h");
    await t.say("yes");
    expect((await t.say("10h Main St")).reply).toContain("24 horas");
    await expect(t.staff.log({ employeeId: "diego", hours: 9, project: "Main St" })).rejects.toThrow("more than 24");
  });

  it("is not fooled by text quoted in other notes", async () => {
    const t = await setup();
    const fake = '⏱ Time · x\ndata: {"kind":"entry","id":"f","employeeId":"diego","date":"2026-01-12","hours":99,"status":"confirmed","source":"form"}';
    await t.crm.createNote({ target: { type: "deal", id: t.main }, body: `Customer answered about the invoice: ${fake}` });
    await t.crm.createNote({ target: { type: "deal", id: t.main }, body: "⏱ Time · broken\ndata: {" });
    expect(await t.staff.entries()).toEqual([]);
  });
});

describe("the form and corrections", () => {
  it("counts right away and can be removed by a user", async () => {
    const t = await setup();
    const entry = await t.staff.log({ employeeId: "mike", hours: 7, project: t.oak, date: "2026-01-09" });
    expect(entry).toMatchObject({ status: "confirmed", project: "Gutter repair, Oak Avenue" });
    await expect(t.staff.remove(entry.id, "user_dan")).rejects.toThrow("not an active user");
    await t.staff.remove(entry.id, "user_maria");
    expect(await t.staff.entries()).toEqual([]);
    await expect(t.staff.remove(entry.id, "user_maria")).rejects.toThrow("No time record");
  });

  it.each<[Partial<{ employeeId: string; hours: number; project: string; date: string }>, string]>([
    [{ employeeId: "nobody" }, "Unknown employee"],
    [{ hours: 0 }, "between 0 and 24"],
    [{ date: "2026-02-01" }, "Not a day"],
    [{ date: "soon" }, "Not a day"],
    [{ project: "Pool" }, "No single project"],
  ])("rejects %o", async (changes, message) => {
    const t = await setup();
    await expect(t.staff.log({ employeeId: "mike", hours: 8, project: "Main St", ...changes })).rejects.toThrow(message);
  });
});

describe("pay", () => {
  const entry = (date: string, hours: number): TimeEntry => ({
    id: date + hours,
    employeeId: "a",
    date,
    hours,
    dealId: "d",
    project: "p",
    source: "form",
    status: "confirmed",
    createdAt: date,
  });
  const split = (entries: TimeEntry[], overtime: Record<string, unknown>) => {
    const config = parseConfig({ overtime });
    return splitOvertime(entries, config).map((day) => [day.regular, day.overtime]);
  };

  it("counts overtime after the weekly hours, on the days it happens", () => {
    const week = [12, 13, 14, 15, 16].map((day) => entry(`2026-01-${day}`, 9));
    expect(split(week, {})).toEqual([[9, 0], [9, 0], [9, 0], [9, 0], [4, 5]]);
    expect(split([...week, entry("2026-01-19", 9)], {}).at(-1)).toEqual([9, 0]);
  });

  it("does not count the same hour twice with daily and weekly overtime", () => {
    const week = [12, 13, 14, 15, 16].map((day) => entry(`2026-01-${day}`, 10));
    week.push(entry("2026-01-17", 4));
    expect(split(week, { daily: 8, weekly: 40 })).toEqual([[8, 2], [8, 2], [8, 2], [8, 2], [8, 2], [0, 4]]);
    expect(split(week, { daily: null, weekly: null }).at(-1)).toEqual([4, 0]);
  });

  it("knows the pay periods", () => {
    const config = parseConfig({ biweeklyAnchor: "2026-01-05" });
    expect(periodOf("weekly", "2026-01-18", config)).toMatchObject({ from: "2026-01-12", to: "2026-01-18" });
    expect(periodOf("biweekly", "2026-01-19", config)).toMatchObject({ from: "2026-01-19", to: "2026-02-01" });
    expect(periodOf("biweekly", "2026-01-04", config)).toMatchObject({ from: "2025-12-22", to: "2026-01-04" });
    expect(periodOf("semimonthly", "2026-02-20", config)).toMatchObject({ from: "2026-02-16", to: "2026-02-28" });
    expect(periodOf("semimonthly", "2026-02-15", config)).toMatchObject({ from: "2026-02-01", to: "2026-02-15" });
  });

  it("keeps the week's overtime when a half month starts in the middle of it", async () => {
    const t = await setup();
    t.at(6);
    for (const day of [12, 13, 14, 15, 16]) await t.staff.log({ employeeId: "diego", hours: 10, project: "Main St", date: `2026-01-${day}` });
    const second = await t.staff.summary("semimonthly", "2026-01-16");
    expect(second.employees).toMatchObject([{ regular: 0, overtime: 10, pay: 270 }]);
  });

  it("exports CSV and PDF", async () => {
    const t = await setup();
    await t.staff.log({ employeeId: "diego", hours: 8, project: "Main St" });
    const summary = await t.staff.summary("biweekly");
    expect(summaryCsv(summary)).toContain("diego,Diego Ramos,2026-01-05,2026-01-18,8,0,18,144,USD,0");
    expect(entriesCsv(await t.staff.entries(), new Map([["diego", "Diego Ramos"]]))).toContain('"Roof replacement, Main St",8,confirmed,form');
    expect((await summaryPdf(summary, "Acme", new Date(MONDAY))).subarray(0, 5).toString()).toBe("%PDF-");
  });
});

describe("daily check", () => {
  it("reports what is missing, too long or unconfirmed to the manager", async () => {
    const t = await setup({ alerts: { maxDailyHours: 10, maxWeeklyHours: 11, missing: true } });
    await t.staff.log({ employeeId: "diego", hours: 12, project: "Main St" });
    await t.say("8h Main St", MIKE);
    t.at(1);
    const alerts = await t.staff.check();
    expect(alerts.map((alert) => [alert.employeeId, alert.type])).toEqual([
      ["diego", "long_day"],
      ["diego", "long_week"],
      ["mike", "unconfirmed"],
      ["sofia", "missing"],
    ]);
    expect(t.alertLog.sent).toMatchObject([{ recipients: ["user_maria"], title: "Hours to check for 2026-01-12" }]);
  });

  it("expects nothing on days off and holidays", async () => {
    const t = await setup({ holidays: ["2026-01-09"] });
    await expect(t.staff.check("2026-01-09")).resolves.toEqual([]);
    await expect(t.staff.check("2026-01-11")).resolves.toEqual([]);
    await t.staff.log({ employeeId: "diego", hours: 3, project: "Main St", date: "2026-01-11" });
    await expect(t.staff.check("2026-01-11")).resolves.toMatchObject([{ type: "day_off" }]);
  });
});

describe("config", () => {
  it("accepts the example and an empty object", () => {
    expect(parseConfig(example).employees).toHaveLength(3);
    expect(parseConfig({})).toMatchObject({ employees: [], overtime: { weekly: 40, daily: null } });
  });

  it.each([
    { employes: [] },
    { employees: [{ id: "a", name: "A", rate: -1 }] },
    { employees: [{ id: "a", name: "A", rate: 1, phone: "12" }] },
    { employees: [{ id: "a", name: "A", rate: 1 }, { id: "a", name: "B", rate: 1 }] },
    { currency: "dollars" },
    { overtime: { multiplier: 0.5 } },
  ])("rejects %o", (config) => {
    expect(() => parseConfig(config)).toThrow("Invalid staff-hours config");
  });
});
