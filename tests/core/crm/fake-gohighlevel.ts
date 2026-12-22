/**
 * The GoHighLevel endpoints the adapter uses, in memory, answering in the shape of the public API
 * specification. It is not a recording of a real account.
 */
import customFields from "../../fixtures/gohighlevel/custom-fields.json" with { type: "json" };
import pipelines from "../../fixtures/gohighlevel/pipelines.json" with { type: "json" };
import users from "../../fixtures/gohighlevel/users.json" with { type: "json" };
import { FakeServer, type FakeBody, type FakeRequest } from "./fake-server.ts";

type Row = Record<string, unknown> & { id: string };
interface Field {
  id: string;
  field_value: string;
}

export class FakeGoHighLevel extends FakeServer {
  readonly contacts = new Map<string, Row>();
  readonly opportunities = new Map<string, Row>();
  readonly notes = new Map<string, Row>();
  readonly tasks = new Map<string, Row>();
  readonly events = new Map<string, Row>();
  readonly #now: () => Date;
  #next = 0;

  constructor(now: () => Date = () => new Date()) {
    super("https://services.leadconnectorhq.com");
    this.#now = now;
    const notFound = { status: 404, body: { message: "Not found" } };
    const stamp = () => this.#now().toISOString();

    this.on("GET", /^\/locations\/loc1\/customFields$/, () => ({ body: customFields }));
    this.on("GET", /^\/opportunities\/pipelines$/, () => ({ body: pipelines }));
    this.on("GET", /^\/users\/$/, () => ({ body: users }));

    this.on("GET", /^\/contacts\/search\/duplicate$/, ({ query }) => {
      const found = [...this.contacts.values()].find((row) => (query.has("email") ? row.email === query.get("email") : row.phone === query.get("number")));
      return { body: { contact: found ? { id: found.id } : null } };
    });
    this.on("GET", /^\/contacts\/$/, ({ query }) => {
      const all = [...this.contacts.values()];
      const from = query.has("startAfterId") ? all.findIndex((row) => row.id === query.get("startAfterId")) + 1 : 0;
      const page = all.slice(from, from + Number(query.get("limit")));
      return { body: { contacts: page, meta: { total: all.length, startAfterId: page.at(-1)?.id, startAfter: from + page.length } } };
    });
    this.on("POST", /^\/contacts\/$/, ({ body }) => {
      const row = this.addContact({ ...body, customFields: this.#values([], body.customFields as Field[] | undefined) });
      return { status: 201, body: { contact: row } };
    });
    this.on("GET", /^\/contacts\/([\w-]+)$/, (_, [, id]) => (this.contacts.has(id!) ? { body: { contact: this.contacts.get(id!) } } : { status: 400, body: { message: "Contact not found" } }));
    this.on("PUT", /^\/contacts\/([\w-]+)$/, ({ body }, [, id]) => {
      const row = this.contacts.get(id!);
      if (!row) return notFound;
      Object.assign(row, body, { customFields: this.#values(row.customFields as { id: string; value: string }[], body.customFields as Field[] | undefined), dateUpdated: stamp() });
      return { body: { contact: row } };
    });

    this.on("GET", /^\/opportunities\/search$/, ({ query }) => {
      const all = [...this.opportunities.values()].filter(
        (row) => row.pipelineId === query.get("pipeline_id") && (!query.has("contact_id") || row.contactId === query.get("contact_id")),
      );
      const page = Number(query.get("page"));
      return { body: { opportunities: all.slice((page - 1) * 2, page * 2), meta: { total: all.length, nextPage: page * 2 < all.length ? page + 1 : null } } };
    });
    this.on("POST", /^\/opportunities\/$/, ({ body }) => {
      const id = this.#id("opp");
      const row = { ...body, id, customFields: this.#opportunityValues([], body.customFields as Field[] | undefined), createdAt: stamp(), updatedAt: stamp(), ...(body.status !== "open" && { lastStatusChangeAt: stamp() }) };
      this.opportunities.set(id, row);
      return { status: 201, body: { opportunity: row } };
    });
    this.on("GET", /^\/opportunities\/([\w-]+)$/, (_, [, id]) => (this.opportunities.has(id!) ? { body: { opportunity: this.opportunities.get(id!) } } : notFound));
    this.on("PUT", /^\/opportunities\/([\w-]+)$/, ({ body }, [, id]) => {
      const row = this.opportunities.get(id!);
      if (!row) return notFound;
      const moved = body.status !== undefined && body.status !== row.status;
      Object.assign(row, body, {
        customFields: this.#opportunityValues(row.customFields as { id: string; fieldValue: string }[], body.customFields as Field[] | undefined),
        updatedAt: stamp(),
        ...(moved && { lastStatusChangeAt: stamp() }),
      });
      return { body: { opportunity: row } };
    });

    this.on("GET", /^\/contacts\/([\w-]+)\/notes$/, (_, [, contactId]) => ({ body: { notes: this.#of(this.notes, contactId!) } }));
    this.on("POST", /^\/contacts\/([\w-]+)\/notes$/, ({ body }, [, contactId]) => {
      // Like an app that signs API notes with the token's user.
      const note = { userId: "usrBen02", ...body, id: this.#id("note"), contactId, dateAdded: stamp() };
      this.notes.set(note.id, note);
      return { status: 201, body: { note } };
    });

    this.on("GET", /^\/contacts\/([\w-]+)\/tasks$/, (_, [, contactId]) => ({ body: { tasks: this.#of(this.tasks, contactId!) } }));
    this.on("POST", /^\/contacts\/([\w-]+)\/tasks$/, ({ body }, [, contactId]) => {
      if (!body.title || !body.dueDate || body.completed === undefined) return { status: 422, body: { message: ["title, dueDate and completed are required"] } };
      const task = { ...body, id: this.#id("task"), contactId };
      this.tasks.set(task.id, task);
      return { status: 201, body: { task } };
    });
    this.on("GET", /^\/contacts\/([\w-]+)\/tasks\/([\w-]+)$/, (_, [, , id]) => (this.tasks.has(id!) ? { body: { task: this.tasks.get(id!) } } : notFound));
    this.on("PUT", /^\/contacts\/([\w-]+)\/tasks\/([\w-]+)$/, ({ body }, [, , id]) => {
      const task = this.tasks.get(id!);
      if (!task) return notFound;
      Object.assign(task, body);
      return { body: { task } };
    });
    this.on("POST", /^\/locations\/loc1\/tasks\/search$/, ({ body }) => {
      const all = [...this.tasks.values()].filter((task) => body.completed === undefined || task.completed === body.completed);
      return { body: { tasks: all.slice(body.skip as number, (body.skip as number) + (body.limit as number)) } };
    });

    this.on("POST", /^\/calendars\/events\/appointments$/, (request) => {
      this.#calendarVersion(request);
      const event = { ...request.body, id: this.#id("appt"), dateAdded: stamp() };
      this.events.set(event.id, event);
      return { status: 201, body: event };
    });
    this.on("GET", /^\/calendars\/events\/appointments\/([\w-]+)$/, (request, [, id]) => {
      this.#calendarVersion(request);
      return this.events.has(id!) ? { body: { appointment: this.events.get(id!) } } : notFound;
    });
    this.on("PUT", /^\/calendars\/events\/appointments\/([\w-]+)$/, (request, [, id]) => {
      this.#calendarVersion(request);
      const event = this.events.get(id!);
      if (!event) return notFound;
      Object.assign(event, request.body, { dateUpdated: stamp() });
      return { body: event };
    });
    this.on("GET", /^\/calendars\/events$/, (request) => {
      this.#calendarVersion(request);
      const [from, to] = [Number(request.query.get("startTime")), Number(request.query.get("endTime"))];
      const events = [...this.events.values()].filter((event) => {
        const start = Date.parse(event.startTime as string);
        return event.calendarId === request.query.get("calendarId") && start >= from && start <= to;
      });
      return { body: { events } };
    });
    this.on("GET", /^\/contacts\/([\w-]+)\/appointments$/, (_, [, contactId]) => ({ body: { events: this.#of(this.events, contactId!) } }));
  }

  addContact(data: Record<string, unknown> | FakeBody): Row {
    const row = { customFields: [], tags: [], dateAdded: this.#now().toISOString(), ...data, id: (data.id as string | undefined) ?? this.#id("con") };
    this.contacts.set(row.id, row);
    return row;
  }

  #id(prefix: string): string {
    return `${prefix}${String(++this.#next).padStart(4, "0")}`;
  }

  #of(store: Map<string, Row>, contactId: string): Row[] {
    return [...store.values()].filter((row) => row.contactId === contactId);
  }

  /** Contacts are written with `field_value` and read with `value`. */
  #values(old: { id: string; value: string }[], written: Field[] = []): { id: string; value: string }[] {
    const kept = old.filter((field) => !written.some((item) => item.id === field.id));
    return [...kept, ...written.map(({ id, field_value }) => ({ id, value: field_value }))];
  }

  /** Opportunities are read with `fieldValue`. */
  #opportunityValues(old: { id: string; fieldValue: string }[], written: Field[] = []): { id: string; fieldValue: string }[] {
    const kept = old.filter((field) => !written.some((item) => item.id === field.id));
    return [...kept, ...written.map(({ id, field_value }) => ({ id, fieldValue: field_value }))];
  }

  #calendarVersion(request: FakeRequest): void {
    if (request.headers.Version !== "2021-04-15") throw new Error("Calendar calls use Version 2021-04-15");
  }
}
