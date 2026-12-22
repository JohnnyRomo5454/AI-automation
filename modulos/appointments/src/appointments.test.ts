import { describe, expect, it, vi } from "vitest";
import {
  Alerts,
  createLogger,
  HttpError,
  MockAi,
  MockAlertChannel,
  MockChannel,
  MockCrm,
} from "../../../src/core/index.ts";
import example from "../config.example.json" with { type: "json" };
import calcomCancelled from "../fixtures/calcom-booking-cancelled.json" with { type: "json" };
import calcomCreated from "../fixtures/calcom-booking-created.json" with { type: "json" };
import calcomRescheduled from "../fixtures/calcom-booking-rescheduled.json" with { type: "json" };
import calcomNoShow from "../fixtures/calcom-no-show.json" with { type: "json" };
import calendlyCanceled from "../fixtures/calendly-invitee-canceled.json" with { type: "json" };
import calendlyCreated from "../fixtures/calendly-invitee-created.json" with { type: "json" };
import { Appointments, parseConfig, type AppointmentsOptions } from "./index.ts";

const silent = createLogger({ sink: () => undefined });

/** The demo booking is on Wednesday 2026-01-07, 10:00 to 11:00 in Chicago (16:00Z). */
function setup(options: Partial<AppointmentsOptions> & { at?: string } = {}) {
  const { at = "2026-01-05T15:00:00Z", ...rest } = options;
  let time = Date.parse(at);
  const now = () => new Date(time);
  const crm = new MockCrm({ now, logger: silent });
  const ai = new MockAi();
  const email = new MockChannel("email");
  const whatsapp = new MockChannel("whatsapp");
  const alertLog = new MockAlertChannel();
  const appointments = new Appointments({
    crm,
    ai,
    channels: [email, whatsapp],
    alerts: new Alerts({ channels: [alertLog], now }),
    config: example,
    logger: silent,
    now,
    retry: { sleep: async () => undefined },
    ...rest,
  });
  const goTo = (iso: string) => {
    time = Date.parse(iso);
  };
  const tickAt = (iso: string) => {
    goTo(iso);
    return appointments.tick();
  };
  const notes = () => crm.snapshot().notes.map((note) => note.body);
  const only = () => {
    const all = crm.snapshot().appointments;
    expect(all).toHaveLength(1);
    return all[0]!;
  };
  return { crm, ai, email, whatsapp, alertLog, appointments, goTo, tickAt, notes, only };
}

const noBrief = { ...example, brief: { enabled: false } };

describe("bookings", () => {
  it("creates the contact and the appointment for the host, without a lead", async () => {
    const t = setup();
    await expect(t.appointments.handleCalcom(calcomCreated)).resolves.toMatchObject([{ status: "booked" }]);
    expect(t.only()).toMatchObject({
      title: "Roof inspection",
      startsAt: "2026-01-07T16:00:00.000Z",
      status: "scheduled",
      ownerId: "user_ana",
    });
    expect(t.crm.snapshot().contacts).toMatchObject([
      { firstName: "Laura", lastName: "Smith", phone: "+15125550101", source: "calcom", ownerId: "user_ana" },
    ]);
    expect(t.crm.snapshot().leads).toEqual([]);
    expect(t.notes()[0]).toMatch(/^Appointment booked for Wednesday, January 7.*10:00.*\(calcom\)/);
  });

  it("uses the contact we already know", async () => {
    const t = setup();
    const known = await t.crm.createContact({ firstName: "Laura", email: "laura@example.test", ownerId: "user_ben" });
    await t.appointments.handleCalcom(calcomCreated);
    expect(t.crm.snapshot().contacts).toHaveLength(1);
    expect(t.only().contactId).toBe(known.id);
    await expect(t.crm.getContact(known.id)).resolves.toMatchObject({ ownerId: "user_ben", phone: "+15125550101" });
  });

  it("writes a delivery once, even twice at the same time", async () => {
    const t = setup();
    const results = await Promise.all([
      t.appointments.handleCalcom(calcomCreated),
      t.appointments.handleCalcom(calcomCreated),
    ]);
    expect(results.flat().map((result) => result.status)).toEqual(["booked", "unchanged"]);
    t.only();
  });

  it("moves the same appointment when it is rescheduled", async () => {
    const t = setup();
    await t.appointments.handleCalcom(calcomCreated);
    await expect(t.appointments.handleCalcom(calcomRescheduled)).resolves.toMatchObject([{ status: "rescheduled" }]);
    expect(t.only()).toMatchObject({ startsAt: "2026-01-08T18:00:00.000Z", customFields: { booking_id: "calDemo222" } });
    // A repeated delivery of the reschedule changes nothing.
    await t.appointments.handleCalcom(calcomRescheduled);
    t.only();
  });

  it("does not bring the old time back when the first booking arrives late", async () => {
    const t = setup();
    await t.appointments.handleCalcom(calcomCreated);
    await t.appointments.handleCalcom(calcomRescheduled);
    await expect(t.appointments.handleCalcom(calcomCreated)).resolves.toMatchObject([{ status: "unchanged" }]);
    expect(t.only().startsAt).toBe("2026-01-08T18:00:00.000Z");
    // Moved twice: the two earlier ids are both remembered.
    const third = {
      ...calcomRescheduled,
      payload: { ...calcomRescheduled.payload, uid: "calDemo333", rescheduleUid: "calDemo222", startTime: "2026-01-09T18:00:00Z", endTime: "2026-01-09T19:00:00Z" },
    };
    await t.appointments.handleCalcom(third);
    await t.appointments.handleCalcom(calcomCreated);
    await t.appointments.handleCalcom(calcomRescheduled);
    expect(t.only()).toMatchObject({ startsAt: "2026-01-09T18:00:00.000Z", customFields: { booking_id: "calDemo333" } });
  });

  it("handles a Calendly reschedule in either order", async () => {
    const id = calendlyCreated.payload.uri;
    const cancel = { ...calendlyCanceled, payload: { ...calendlyCanceled.payload, rescheduled: true } };
    const next = {
      ...calendlyCreated,
      payload: {
        ...calendlyCreated.payload,
        uri: `${id}-new`,
        old_invitee: id,
        scheduled_event: { ...calendlyCreated.payload.scheduled_event, start_time: "2026-01-09T18:00:00Z", end_time: "2026-01-09T19:00:00Z" },
      },
    };
    for (const order of [
      [cancel, next],
      [next, cancel],
    ]) {
      const t = setup();
      await t.appointments.handleCalendly(calendlyCreated);
      for (const event of order) await t.appointments.handleCalendly(event);
      expect(t.only()).toMatchObject({ status: "scheduled", startsAt: "2026-01-09T18:00:00.000Z" });
    }
  });

  it("cancels, and a late copy of the booking does not bring it back", async () => {
    const t = setup();
    await t.appointments.handleCalcom(calcomCreated);
    await expect(t.appointments.handleCalcom(calcomCancelled)).resolves.toMatchObject([{ status: "cancelled" }]);
    await t.appointments.handleCalcom(calcomCreated);
    expect(t.only().status).toBe("cancelled");
    expect(t.notes().at(-1)).toBe("Appointment cancelled: Travelling that day");
    expect((await t.tickAt("2026-01-06T16:00:00Z")).reminders).toEqual([]);
  });

  it("says so when it does not know the booking", async () => {
    const t = setup();
    await expect(t.appointments.handleCalcom(calcomCancelled)).resolves.toEqual([{ status: "unknown" }]);
    await expect(t.appointments.handleCalcom({ triggerEvent: "PING" })).resolves.toEqual([{ status: "ignored" }]);
  });
});

describe("reminders", () => {
  it("sends 24 h and 1 h before, once each, in the customer's time zone", async () => {
    const t = setup({ config: noBrief });
    await t.appointments.handleCalcom(calcomCreated);
    expect((await t.tickAt("2026-01-06T15:00:00Z")).reminders).toEqual([]);
    expect((await t.tickAt("2026-01-06T16:00:00Z")).reminders).toMatchObject([{ hoursBefore: 24, channel: "email" }]);
    expect((await t.tickAt("2026-01-06T16:05:00Z")).reminders).toEqual([]);
    expect((await t.tickAt("2026-01-07T15:00:00Z")).reminders).toMatchObject([{ hoursBefore: 1 }]);
    expect(t.email.sent).toHaveLength(2);
    expect(t.email.sent[0]).toMatchObject({ to: "laura@example.test" });
    expect(t.email.sent[0]?.body).toMatch(/Wednesday, January 7.*10:00.*CST[^]*742 Demo Street/);
    expect(t.email.sent[0]?.body).toContain("https://cal.com/acme-demo/visit");
    expect(t.notes().filter((note) => note.startsWith("Reminder sent"))).toHaveLength(2);
  });

  it("sends only the closest reminder when the run was late", async () => {
    const t = setup({ config: noBrief });
    await t.appointments.handleCalcom(calcomCreated);
    expect((await t.tickAt("2026-01-07T15:30:00Z")).reminders).toMatchObject([{ hoursBefore: 1 }]);
    expect((await t.tickAt("2026-01-07T15:45:00Z")).reminders).toEqual([]);
    expect(t.email.sent).toHaveLength(1);
  });

  it("skips reminders that were already past when the person booked", async () => {
    const t = setup({ at: "2026-01-07T15:30:00Z", config: noBrief });
    await t.appointments.handleCalcom(calcomCreated);
    expect((await t.tickAt("2026-01-07T15:35:00Z")).reminders).toEqual([]);
  });

  it("starts over after a reschedule", async () => {
    const t = setup({ config: noBrief });
    await t.appointments.handleCalcom(calcomCreated);
    await t.tickAt("2026-01-06T16:00:00Z");
    await t.appointments.handleCalcom(calcomRescheduled);
    expect((await t.tickAt("2026-01-07T18:00:00Z")).reminders).toMatchObject([{ hoursBefore: 24 }]);
  });

  it("writes in Spanish, with the provider's reschedule link", async () => {
    const t = setup({ config: noBrief });
    await t.appointments.handleCalendly(calendlyCreated);
    await t.tickAt("2026-01-06T18:00:00Z");
    expect(t.email.sent[0]?.body).toContain("Hola Carlos");
    expect(t.email.sent[0]?.body).toContain("https://calendly.com/reschedulings/demo-1");
  });

  it("never repeats a link to an unknown site", async () => {
    const t = setup({ config: noBrief });
    const payload = { ...calendlyCreated.payload, reschedule_url: "https://evil.test/x" };
    await t.appointments.handleCalendly({ ...calendlyCreated, payload });
    await t.tickAt("2026-01-06T18:00:00Z");
    expect(t.email.sent[0]?.body).not.toContain("evil.test");
  });

  it("uses a WhatsApp template with opt-in", async () => {
    const t = setup({ config: { ...noBrief, channels: ["whatsapp"], whatsapp: { optInSources: ["calcom"] } } });
    await t.appointments.handleCalcom(calcomCreated);
    expect((await t.tickAt("2026-01-06T16:00:00Z")).reminders).toMatchObject([
      { channel: "whatsapp", message: { template: { name: "appointment_reminder_en" } } },
    ]);
  });

  it("tells the salesperson when nobody can be reminded", async () => {
    const t = setup({ config: noBrief });
    await t.appointments.handleCalcom(calcomCreated);
    await t.crm.updateContact(t.only().contactId, { doNotContact: true });
    expect((await t.tickAt("2026-01-06T16:00:00Z")).reminders).toEqual([]);
    expect(t.alertLog.sent).toMatchObject([{ title: "Appointment without reminder", recipients: ["user_ana"] }]);
  });

  it("tries again after a failure, and gives up with an alert", async () => {
    const bad = () => new HttpError(400, "bad address");
    const email = new MockChannel("email", { failures: [bad(), bad(), bad()] });
    const t = setup({ channels: [email], config: noBrief });
    await t.appointments.handleCalcom(calcomCreated);
    for (const minute of ["00", "05", "10"]) {
      expect((await t.tickAt(`2026-01-06T16:${minute}:00Z`)).failed).toHaveLength(1);
    }
    expect(t.alertLog.sent).toMatchObject([{ title: "Reminder could not be sent" }]);
    expect((await t.tickAt("2026-01-06T16:15:00Z")).failed).toEqual([]);
    expect((await t.tickAt("2026-01-07T15:00:00Z")).reminders).toMatchObject([{ hoursBefore: 1 }]);
  });

  it("does not remind about an appointment cancelled while the run was working", async () => {
    const t = setup({ config: noBrief });
    await t.appointments.handleCalcom(calcomCreated);
    t.goTo("2026-01-06T16:00:00Z");
    const getContact = t.crm.getContact.bind(t.crm);
    vi.spyOn(t.crm, "getContact").mockImplementationOnce(async (id) => {
      await t.appointments.handleCalcom(calcomCancelled);
      return getContact(id);
    });
    expect((await t.appointments.tick()).reminders).toEqual([]);
    expect(t.email.sent).toEqual([]);
  });
});

describe("pre-appointment brief", () => {
  it("gives the salesperson the facts and a summary of the notes", async () => {
    const t = setup();
    await t.appointments.handleCalcom(calcomCreated);
    const { contactId } = t.only();
    await t.crm.createNote({ target: { type: "contact", id: contactId }, body: "Asked for a price under 9000.", authorId: "user_ana" });
    const report = await t.tickAt("2026-01-06T17:00:00Z");
    expect(report.briefs).toMatchObject([{ ownerId: "user_ana", summarized: true }]);
    const text = report.briefs[0]!.text;
    expect(text).toMatch(/Laura Smith · Wednesday/);
    expect(text).toContain("Summary:");
    expect(text).toContain("9000");
    expect(t.alertLog.sent).toMatchObject([{ level: "info", title: "Before your meeting with Laura", recipients: ["user_ana"] }]);
    expect((await t.tickAt("2026-01-06T18:00:00Z")).briefs).toEqual([]);
  });

  it("lists the latest notes when AI is off or fails", async () => {
    for (const mode of ["off", "fails"] as const) {
      const ai = new MockAi();
      if (mode === "fails") vi.spyOn(ai, "summarize").mockRejectedValue(new Error("down"));
      const t = setup({ ai, config: { ...example, ai: { enabled: mode !== "off" } } });
      await t.appointments.handleCalcom(calcomCreated);
      const [brief] = (await t.tickAt("2026-01-06T17:00:00Z")).briefs;
      expect(brief).toMatchObject({ summarized: false });
      expect(brief?.text).toContain("- Booking form: The roof leaks over the kitchen.");
    }
  });

  it("leaves out what the automation sent", async () => {
    const t = setup();
    await t.appointments.handleCalcom(calcomCreated);
    const { contactId } = t.only();
    const automatic = [
      "Instant reply sent by email: hello",
      'Payment reminder "week" sent by email · INV-1001',
      "⏱ Time · Diego: 8 h on 2026-01-05",
      "Invoice INV-1001 created · 10.00 USD",
    ];
    for (const body of automatic) await t.crm.createNote({ target: { type: "contact", id: contactId }, body });
    const [brief] = (await t.tickAt("2026-01-06T17:00:00Z")).briefs;
    for (const body of automatic) expect(brief?.text).not.toContain(body.slice(0, 7));
  });

  it("keeps a team note that starts like an automatic one", async () => {
    const t = setup();
    await t.appointments.handleCalcom(calcomCreated);
    const { contactId } = t.only();
    const body = "Appointment went badly last year: they want a written quote.";
    await t.crm.createNote({ target: { type: "contact", id: contactId }, body, authorId: "user_ana" });
    const [brief] = (await t.tickAt("2026-01-06T17:00:00Z")).briefs;
    expect(brief?.text).toContain("written quote");
  });
});

describe("no-show", () => {
  const after = "2026-01-07T17:30:00Z";

  it("marks it, creates a task and sends a message to book again, once", async () => {
    const t = setup({ config: noBrief });
    await t.appointments.handleCalcom(calcomCreated);
    t.goTo(after);
    await expect(t.appointments.handleCalcom(calcomNoShow)).resolves.toMatchObject([{ status: "no_show" }]);
    const report = await t.appointments.tick();
    expect(report.noShows).toMatchObject([{ channel: "email" }]);
    expect(t.only().status).toBe("no_show");
    expect(t.crm.snapshot().tasks).toMatchObject([
      { title: "Reschedule: Laura missed the appointment", priority: "high", assigneeId: "user_ana" },
    ]);
    expect(t.email.sent.at(-1)).toMatchObject({ subject: "We missed you" });
    expect(t.email.sent.at(-1)?.body).toContain("https://cal.com/acme-demo/visit");
    expect((await t.appointments.tick()).noShows).toEqual([]);
    expect(t.email.sent).toHaveLength(1);
  });

  it("works the same when a person marks it in the CRM", async () => {
    const t = setup({ config: noBrief });
    await t.appointments.handleCalcom(calcomCreated);
    await t.crm.updateAppointment(t.only().id, { status: "no_show" });
    expect((await t.tickAt(after)).noShows).toHaveLength(1);
  });

  it("asks the salesperson instead of guessing", async () => {
    const t = setup({ config: noBrief });
    await t.appointments.handleCalcom(calcomCreated);
    expect((await t.tickAt("2026-01-07T17:30:00Z")).asked).toEqual([]);
    expect((await t.tickAt("2026-01-07T18:00:00Z")).asked).toHaveLength(1);
    expect((await t.tickAt("2026-01-07T19:00:00Z")).asked).toEqual([]);
    expect(t.only().status).toBe("scheduled");
    expect(t.email.sent).toEqual([]);
    expect(t.crm.snapshot().tasks).toMatchObject([{ title: "Did Laura come? Mark the appointment" }]);
  });

  it("assumes a no-show only when the business asks for it", async () => {
    const t = setup({ config: { ...noBrief, noShow: { assumeAfterMinutes: 30 } } });
    await t.appointments.handleCalcom(calcomCreated);
    expect((await t.tickAt(after)).noShows).toHaveLength(1);
    expect(t.only().status).toBe("no_show");
  });

  it("waits for business hours to write", async () => {
    const t = setup({ config: noBrief });
    await t.appointments.handleCalcom(calcomCreated);
    await t.crm.updateAppointment(t.only().id, { status: "no_show" });
    // 20:00 in Chicago.
    expect((await t.tickAt("2026-01-08T02:00:00Z")).noShows).toMatchObject([{ taskId: "task_1" }]);
    expect(t.email.sent).toEqual([]);
    expect((await t.tickAt("2026-01-08T15:00:00Z")).noShows).toMatchObject([{ channel: "email" }]);
  });

  it("does not write to someone who already booked again", async () => {
    const t = setup({ config: noBrief });
    await t.appointments.handleCalcom(calcomCreated);
    const { id, contactId } = t.only();
    await t.crm.updateAppointment(id, { status: "no_show" });
    await t.crm.createAppointment({ contactId, title: "New visit", startsAt: "2026-01-09T16:00:00Z", endsAt: "2026-01-09T17:00:00Z" });
    await t.tickAt(after);
    expect(t.email.sent.filter((message) => message.subject === "We missed you")).toEqual([]);
  });

  it("can be undone by the provider", async () => {
    const t = setup({ config: noBrief });
    await t.appointments.handleCalcom(calcomCreated);
    await t.appointments.handleCalcom(calcomNoShow);
    const undone = { ...calcomNoShow, payload: { ...calcomNoShow.payload, attendees: [{ noShow: false }] } };
    await expect(t.appointments.handleCalcom(undone)).resolves.toMatchObject([{ status: "attended" }]);
    expect((await t.tickAt(after)).noShows).toEqual([]);
  });

  it("leaves old appointments alone", async () => {
    const t = setup({ config: noBrief });
    await t.appointments.handleCalcom(calcomCreated);
    await t.crm.updateAppointment(t.only().id, { status: "no_show" });
    expect((await t.tickAt("2026-02-01T16:00:00Z")).noShows).toEqual([]);
    expect(t.email.sent).toEqual([]);
  });
});

describe("config", () => {
  it("accepts the example and an empty object", () => {
    expect(parseConfig(example).reminders.hoursBefore).toEqual([24, 1]);
    expect(parseConfig().noShow.assumeAfterMinutes).toBeNull();
  });

  it("rejects typos", () => {
    expect(() => parseConfig({ reminder: {} })).toThrow("Invalid appointments config");
  });
});
