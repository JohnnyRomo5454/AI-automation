/**
 * Booking webhooks, converted to `BookingEvent`.
 * - Cal.com: https://cal.com/help/webhooks
 * - Calendly: https://developer.calendly.com/receive-data-from-scheduled-events-in-real-time-with-webhook-subscriptions
 *
 * Fields marked [VERIFICAR] could not be confirmed in those pages. Events this module does not use give an empty list.
 */
import { InvalidPayloadError, type Attendee, type Booked, type BookingEvent, type BookingProvider } from "./events.ts";

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

const object = (value: unknown): Json => (isObject(value) ? value : {});

const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isObject) : []);

const string = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, 2000) : undefined;

function required(value: unknown, name: string, provider: BookingProvider): string {
  const found = string(value);
  if (found === undefined) throw new InvalidPayloadError(`${provider} payload without ${name}`);
  return found;
}

function date(value: unknown, name: string, provider: BookingProvider): string {
  const found = required(value, name, provider);
  if (Number.isNaN(Date.parse(found))) throw new InvalidPayloadError(`${provider} payload with an invalid ${name}`);
  return new Date(found).toISOString();
}

/** Drops the fields with no value. */
function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
}

function calcomBooking(payload: Json): Booked {
  const [first] = list(payload.attendees);
  const attendee = object(first);
  // Phone is not always on the attendee: booking questions carry it too.
  const answer = object(payload.responses).attendeePhoneNumber;
  const phone = string(attendee.phoneNumber) ?? string(isObject(answer) ? answer.value : answer);
  const location = string(payload.location);
  const bookingId = required(payload.uid, "uid", "calcom");
  return defined<Booked>({
    provider: "calcom",
    action: "booked",
    bookingId,
    previousId: string(payload.rescheduleUid),
    title: string(payload.title) ?? "Appointment",
    startsAt: date(payload.startTime, "startTime", "calcom"),
    endsAt: date(payload.endTime, "endTime", "calcom"),
    // "integrations:..." is an internal name, not a place.
    location: location?.startsWith("integrations:") ? undefined : location,
    attendee: defined<Attendee>({
      name: string(attendee.name),
      email: string(attendee.email),
      phone,
      timeZone: string(attendee.timeZone),
      language: string(object(attendee.language).locale),
    }),
    hostEmail: string(object(payload.organizer).email),
    // [VERIFICAR] name of the field with what the person wrote.
    notes: string(payload.additionalNotes),
  });
}

/** Body of a Cal.com webhook, default payload template. */
export function normalizeCalcom(body: unknown): BookingEvent[] {
  if (!isObject(body) || typeof body.triggerEvent !== "string") {
    throw new InvalidPayloadError("Not a Cal.com webhook: expected triggerEvent and payload");
  }
  const payload = object(body.payload);
  const provider = "calcom";
  switch (body.triggerEvent) {
    case "BOOKING_CREATED":
    case "BOOKING_RESCHEDULED":
      return [calcomBooking(payload)];
    case "BOOKING_CANCELLED":
      return [
        defined<BookingEvent>({
          provider,
          action: "cancelled",
          bookingId: required(payload.uid, "uid", provider),
          reason: string(payload.cancellationReason),
        }),
      ];
    case "BOOKING_NO_SHOW_UPDATED": {
      const attendees = list(payload.attendees);
      if (attendees.length === 0) return []; // Only the host was marked.
      const bookingId = required(payload.bookingUid, "bookingUid", provider);
      const action = attendees.some((item) => item.noShow === true) ? "no_show" : "attended";
      return [{ provider, action, bookingId }];
    }
    default:
      return [];
  }
}

function calendlyBooking(payload: Json): Booked {
  const event = object(payload.scheduled_event);
  const location = object(event.location);
  const [host] = list(event.event_memberships);
  const answers = list(payload.questions_and_answers)
    .map((item) => [string(item.question), string(item.answer)])
    .filter(([, answer]) => answer !== undefined)
    .map(([question, answer]) => `${question ?? "Answer"}: ${answer}`);
  return defined<Booked>({
    provider: "calendly",
    action: "booked",
    bookingId: required(payload.uri, "uri", "calendly"),
    previousId: string(payload.old_invitee),
    title: string(event.name) ?? "Appointment",
    startsAt: date(event.start_time, "start_time", "calendly"),
    endsAt: date(event.end_time, "end_time", "calendly"),
    location: string(location.join_url) ?? string(location.location),
    attendee: defined<Attendee>({
      name: string(payload.name),
      email: string(payload.email),
      phone: string(payload.text_reminder_number),
      timeZone: string(payload.timezone),
    }),
    hostEmail: string(object(host).user_email),
    rescheduleUrl: string(payload.reschedule_url),
    notes: answers.length > 0 ? answers.join("\n") : undefined,
  });
}

/** Body of a Calendly webhook. A reschedule arrives as a cancellation and a new booking, linked by `old_invitee`. */
export function normalizeCalendly(body: unknown): BookingEvent[] {
  if (!isObject(body) || typeof body.event !== "string") {
    throw new InvalidPayloadError("Not a Calendly webhook: expected event and payload");
  }
  const payload = object(body.payload);
  const provider = "calendly";
  switch (body.event) {
    case "invitee.created":
      return [calendlyBooking(payload)];
    case "invitee.canceled":
      return [
        defined<BookingEvent>({
          provider,
          action: "cancelled",
          bookingId: required(payload.uri, "uri", provider),
          reason: payload.rescheduled === true ? "moved to a new time" : string(object(payload.cancellation).reason),
        }),
      ];
    case "invitee_no_show.created":
    case "invitee_no_show.deleted":
      return [
        {
          provider,
          action: body.event === "invitee_no_show.created" ? "no_show" : "attended",
          // [VERIFICAR] shape of this delivery: the invitee may come as `invitee` or be the payload itself.
          bookingId: required(payload.invitee ?? payload.uri, "invitee", provider),
        },
      ];
    default:
      return [];
  }
}
