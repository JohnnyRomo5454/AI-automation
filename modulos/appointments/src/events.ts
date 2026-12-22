/** What every booking provider is converted to. `whatsapp_bot` is the bot of this repo. */
export type BookingProvider = "calcom" | "calendly" | "whatsapp_bot";

export interface Attendee {
  name?: string;
  email?: string;
  phone?: string;
  /** ISO 639-1. */
  language?: string;
  /** IANA name, to write times as the person reads them. */
  timeZone?: string;
}

interface Base {
  provider: BookingProvider;
  /** Id of the booking in the provider. */
  bookingId: string;
}

export interface Booked extends Base {
  action: "booked";
  /** The booking this one replaces, when it was rescheduled. */
  previousId?: string;
  title: string;
  startsAt: string;
  endsAt: string;
  location?: string;
  attendee: Attendee;
  hostEmail?: string;
  rescheduleUrl?: string;
  /** What the person wrote when booking. */
  notes?: string;
}

export interface Cancelled extends Base {
  action: "cancelled";
  reason?: string;
}

export interface Attendance extends Base {
  /** `attended` undoes a no-show marked by mistake. */
  action: "no_show" | "attended";
}

export type BookingEvent = Booked | Cancelled | Attendance;

export class InvalidPayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPayloadError";
  }
}
