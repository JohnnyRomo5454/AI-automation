import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import calcomCancelled from "../fixtures/calcom-booking-cancelled.json" with { type: "json" };
import calcomCreated from "../fixtures/calcom-booking-created.json" with { type: "json" };
import calcomRescheduled from "../fixtures/calcom-booking-rescheduled.json" with { type: "json" };
import calcomNoShow from "../fixtures/calcom-no-show.json" with { type: "json" };
import calendlyCanceled from "../fixtures/calendly-invitee-canceled.json" with { type: "json" };
import calendlyCreated from "../fixtures/calendly-invitee-created.json" with { type: "json" };
import calendlyNoShow from "../fixtures/calendly-no-show.json" with { type: "json" };
import {
  InvalidPayloadError,
  normalizeCalcom,
  normalizeCalendly,
  safeLink,
  verifyCalcomSignature,
  verifyCalendlySignature,
} from "./index.ts";

describe("Cal.com", () => {
  it("reads a new booking", () => {
    expect(normalizeCalcom(calcomCreated)).toEqual([
      {
        provider: "calcom",
        action: "booked",
        bookingId: "calDemo111",
        title: "Roof inspection",
        startsAt: "2026-01-07T16:00:00.000Z",
        endsAt: "2026-01-07T17:00:00.000Z",
        location: "742 Demo Street, Austin",
        attendee: {
          name: "Laura Smith",
          email: "laura@example.test",
          phone: "+15125550101",
          timeZone: "America/Chicago",
          language: "en",
        },
        hostEmail: "ana@acme-demo.test",
        notes: "The roof leaks over the kitchen.",
      },
    ]);
  });

  it("links a rescheduled booking to the old one", () => {
    expect(normalizeCalcom(calcomRescheduled)).toMatchObject([{ bookingId: "calDemo222", previousId: "calDemo111" }]);
  });

  it("reads cancellations and no-shows", () => {
    expect(normalizeCalcom(calcomCancelled)).toMatchObject([{ action: "cancelled", reason: "Travelling that day" }]);
    expect(normalizeCalcom(calcomNoShow)).toEqual([{ provider: "calcom", action: "no_show", bookingId: "calDemo111" }]);
    const undone = { ...calcomNoShow, payload: { ...calcomNoShow.payload, attendees: [{ noShow: false }] } };
    expect(normalizeCalcom(undone)).toMatchObject([{ action: "attended" }]);
  });

  it("takes the phone from the booking questions and hides internal locations", () => {
    const payload = {
      ...calcomCreated.payload,
      location: "integrations:daily",
      attendees: [{ name: "Laura", email: "laura@example.test" }],
      responses: { attendeePhoneNumber: { value: "+15125550199" } },
    };
    const [event] = normalizeCalcom({ ...calcomCreated, payload });
    expect(event).toMatchObject({ attendee: { phone: "+15125550199" } });
    expect(event).not.toHaveProperty("location");
  });

  it("ignores other events and rejects broken ones", () => {
    expect(normalizeCalcom({ triggerEvent: "MEETING_ENDED", payload: {} })).toEqual([]);
    expect(() => normalizeCalcom({})).toThrow(InvalidPayloadError);
    expect(() => normalizeCalcom({ triggerEvent: "BOOKING_CREATED", payload: {} })).toThrow("without uid");
    const bad = { ...calcomCreated, payload: { ...calcomCreated.payload, startTime: "soon" } };
    expect(() => normalizeCalcom(bad)).toThrow("invalid startTime");
  });
});

describe("Calendly", () => {
  const id = calendlyCreated.payload.uri;

  it("reads a new booking", () => {
    expect(normalizeCalendly(calendlyCreated)).toMatchObject([
      {
        bookingId: id,
        title: "Visita para presupuesto",
        attendee: { name: "Carlos Méndez", phone: "+525555550102", timeZone: "America/Mexico_City" },
        hostEmail: "ben@acme-demo.test",
        rescheduleUrl: "https://calendly.com/reschedulings/demo-1",
        notes: "¿Qué necesitas?: Quiero cambiar el techo de mi casa.",
      },
    ]);
  });

  it("reads cancellations, reschedules and no-shows", () => {
    expect(normalizeCalendly(calendlyCanceled)).toMatchObject([{ action: "cancelled", reason: "No puedo ese día" }]);
    const moved = { ...calendlyCanceled, payload: { ...calendlyCanceled.payload, rescheduled: true } };
    expect(normalizeCalendly(moved)).toMatchObject([{ reason: "moved to a new time" }]);
    const next = { ...calendlyCreated, payload: { ...calendlyCreated.payload, old_invitee: id, uri: `${id}-new` } };
    expect(normalizeCalendly(next)).toMatchObject([{ bookingId: `${id}-new`, previousId: id }]);
    expect(normalizeCalendly(calendlyNoShow)).toEqual([{ provider: "calendly", action: "no_show", bookingId: id }]);
  });

  it("rejects something else", () => {
    expect(() => normalizeCalendly([])).toThrow(InvalidPayloadError);
    expect(normalizeCalendly({ event: "routing_form_submission.created" })).toEqual([]);
  });
});

describe("signatures", () => {
  const sign = (secret: string, content: string) => createHmac("sha256", secret).update(content).digest("hex");
  const body = JSON.stringify(calcomCreated);

  it("accepts the right Cal.com signature only", () => {
    expect(verifyCalcomSignature(body, sign("secret", body), "secret")).toBe(true);
    expect(verifyCalcomSignature(`${body} `, sign("secret", body), "secret")).toBe(false);
    expect(verifyCalcomSignature(body, "no-secret-provided", "secret")).toBe(false);
    expect(verifyCalcomSignature(body, sign("", body), "")).toBe(false);
  });

  it("checks the Calendly signature and its age", () => {
    const now = new Date("2026-01-05T15:00:00Z");
    const t = now.getTime() / 1000;
    const header = `t=${t},v1=${sign("key", `${t}.${body}`)}`;
    expect(verifyCalendlySignature(body, header, "key", now)).toBe(true);
    expect(verifyCalendlySignature(body, header, "other", now)).toBe(false);
    expect(verifyCalendlySignature(body, header, "key", new Date(now.getTime() + 600_000))).toBe(false);
    expect(verifyCalendlySignature(body, "v1=abc", "key", now)).toBe(false);
  });
});

describe("links", () => {
  it("only repeats https links to allowed hosts", () => {
    const hosts = ["cal.com"];
    expect(safeLink("https://app.cal.com/x", hosts)).toBe("https://app.cal.com/x");
    for (const link of ["http://cal.com/x", "https://cal.com.evil.test/x", "https://evil.test", "https://a:b@cal.com", "x"]) {
      expect(safeLink(link, hosts), link).toBeUndefined();
    }
  });
});
