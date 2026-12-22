/**
 * The Pipedrive endpoints the adapter uses, in memory, answering in the shape of the public API
 * reference. It is not a recording of a real account.
 */
import dealFields from "../../fixtures/pipedrive/deal-fields.json" with { type: "json" };
import personFields from "../../fixtures/pipedrive/person-fields.json" with { type: "json" };
import pipelines from "../../fixtures/pipedrive/pipelines.json" with { type: "json" };
import stages from "../../fixtures/pipedrive/stages.json" with { type: "json" };
import users from "../../fixtures/pipedrive/users.json" with { type: "json" };
import { FakeServer, type FakeBody } from "./fake-server.ts";

export type Row = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value) : "");

export class FakePipedrive extends FakeServer {
  readonly persons = new Map<string, Row>();
  readonly deals = new Map<string, Row>();
  readonly leads = new Map<string, Row>();
  readonly notes = new Map<string, Row>();
  readonly activities = new Map<string, Row>();
  readonly #now: () => Date;
  #next = 0;

  constructor(now: () => Date = () => new Date()) {
    super("https://acme.pipedrive.com");
    this.#now = now;
    const notFound = { status: 404, body: { success: false, error: "Not found" } };
    const stamp = () => this.#now().toISOString().replace(/\.\d+Z$/, "Z");
    /** API v1 writes times without "T" or zone. */
    const old = () => stamp().replace("T", " ").replace("Z", "");
    const ok = (data: unknown, additional_data?: object) => ({ body: { success: true, data, additional_data } });
    /** Pages of two, so that every list is read to the end. */
    const cursor = (rows: Row[], query: URLSearchParams) => {
      const from = Number(query.get("cursor") ?? 0);
      return ok(rows.slice(from, from + 2), { next_cursor: from + 2 < rows.length ? String(from + 2) : null });
    };
    const offset = (rows: Row[], query: URLSearchParams) => {
      const from = Number(query.get("start") ?? 0);
      const more = from + 2 < rows.length;
      return ok(rows.length === 0 ? null : rows.slice(from, from + 2), { pagination: { more_items_in_collection: more, ...(more && { next_start: from + 2 }) } });
    };
    const where = (rows: Map<string, Row>, query: URLSearchParams, keys: string[]) =>
      [...rows.values()].filter((row) => keys.every((key) => !query.has(key) || String(row[key]) === query.get(key)));
    const known = new Set([...personFields.data, ...dealFields.data].map((field) => field.field_code));
    const unknownField = (body: FakeBody) => Object.keys((body.custom_fields ?? {})).find((key) => !known.has(key));
    const refused = (key: string) => ({ status: 400, body: { success: false, error: `Unknown custom field ${key}` } });

    this.on("GET", /^\/api\/v2\/personFields$/, () => ({ body: personFields }));
    this.on("GET", /^\/api\/v2\/dealFields$/, () => ({ body: dealFields }));
    this.on("GET", /^\/api\/v2\/pipelines$/, () => ({ body: pipelines }));
    this.on("GET", /^\/api\/v2\/stages$/, ({ query }) => ok(stages.data.filter((stage) => String(stage.pipeline_id) === query.get("pipeline_id"))));
    this.on("GET", /^\/api\/v1\/users$/, () => ({ body: users }));
    // The token is Ana's: what has no owner is hers.
    this.on("GET", /^\/api\/v1\/users\/me$/, () => ok(users.data[0]));

    this.on("GET", /^\/api\/v2\/persons$/, ({ query }) => {
      const ids = query.get("ids")?.split(",");
      return cursor(where(this.persons, query, ["owner_id"]).filter((row) => !ids || ids.includes(String(row.id))), query);
    });
    this.on("GET", /^\/api\/v2\/persons\/search$/, ({ query }) => {
      const term = query.get("term")!.toLowerCase();
      const found = [...this.persons.values()].filter((row) => (row.emails as { value: string }[]).some((email) => email.value.toLowerCase() === term));
      return ok({ items: found.map((row) => ({ result_score: 1, item: { id: row.id, type: "person" } })) }, { next_cursor: null });
    });
    this.on("POST", /^\/api\/v2\/persons$/, ({ body }) => {
      const bad = unknownField(body);
      if (bad) return refused(bad);
      const [first, ...rest] = text(body.name).split(" ");
      const person = this.addPerson({ ...(body.name !== undefined && { first_name: first, last_name: rest.join(" ") }), ...body });
      return { status: 201, body: { success: true, data: person } };
    });
    this.on("GET", /^\/api\/v2\/persons\/(\d+)$/, (_, [, id]) => (this.persons.has(id!) ? ok(this.persons.get(id!)) : notFound));
    this.on("PATCH", /^\/api\/v2\/persons\/(\d+)$/, ({ body }, [, id]) => {
      const row = this.persons.get(id!);
      const bad = unknownField(body);
      if (!row || bad) return bad ? refused(bad) : notFound;
      const [first, ...rest] = text(body.name).split(" ");
      Object.assign(row, body, body.name !== undefined && { first_name: first, last_name: rest.join(" ") }, {
        custom_fields: { ...(row.custom_fields as Row), ...(body.custom_fields as Row) },
        update_time: stamp(),
      });
      return ok(row);
    });

    this.on("GET", /^\/api\/v2\/deals$/, ({ query }) => cursor(where(this.deals, query, ["pipeline_id", "person_id", "owner_id"]), query));
    this.on("POST", /^\/api\/v2\/deals$/, ({ body }) => {
      const id = this.#id();
      const row: Row = { owner_id: 901, ...body, id, add_time: stamp(), update_time: stamp(), ...this.#closing(body.status, stamp()) };
      this.deals.set(String(id), row);
      return ok(row);
    });
    this.on("GET", /^\/api\/v2\/deals\/(\d+)$/, (_, [, id]) => (this.deals.has(id!) ? ok(this.deals.get(id!)) : notFound));
    this.on("PATCH", /^\/api\/v2\/deals\/(\d+)$/, ({ body }, [, id]) => {
      const row = this.deals.get(id!);
      if (!row) return notFound;
      const moved = body.status !== undefined && body.status !== row.status;
      Object.assign(row, body, { custom_fields: { ...(row.custom_fields as Row), ...(body.custom_fields as Row) }, update_time: stamp() }, moved && this.#closing(body.status, stamp()));
      return ok(row);
    });

    const leads = (query: URLSearchParams, archived: boolean) =>
      offset(
        where(this.leads, query, ["person_id", "owner_id"]).filter((row) => Boolean(row.is_archived) === archived && Boolean(row.converted) === query.has("converted")),
        query,
      );
    this.on("GET", /^\/api\/v1\/leads$/, ({ query }) => leads(query, false));
    this.on("GET", /^\/api\/v1\/leads\/archived$/, ({ query }) => leads(query, true));
    this.on("POST", /^\/api\/v1\/leads$/, ({ body }) => {
      const lead = this.addLead(body);
      return { status: 201, body: { success: true, data: lead } };
    });
    this.on("GET", /^\/api\/v1\/leads\/([0-9a-f-]+)$/, (_, [, id]) => (this.leads.has(id!) ? ok(this.leads.get(id!)) : notFound));
    this.on("PATCH", /^\/api\/v1\/leads\/([0-9a-f-]+)$/, ({ body }, [, id]) => {
      const row = this.leads.get(id!);
      if (!row) return notFound;
      Object.assign(row, body, { update_time: this.#now().toISOString() });
      return ok(row);
    });

    this.on("GET", /^\/api\/v1\/notes$/, ({ query }) => offset(where(this.notes, query, ["person_id", "deal_id", "lead_id"]), query));
    this.on("POST", /^\/api\/v1\/notes$/, ({ body }) => {
      const id = this.#id();
      // A note of a deal also belongs to the person of the deal.
      const person = body.deal_id === undefined ? undefined : this.deals.get(text(body.deal_id))?.person_id;
      const row: Row = { user_id: 901, ...(person !== undefined && { person_id: person }), ...body, id, add_time: old(), update_time: old() };
      this.notes.set(String(id), row);
      return { status: 201, body: { success: true, data: row } };
    });

    this.on("GET", /^\/api\/v2\/activities$/, ({ query }) => cursor(where(this.activities, query, ["person_id", "deal_id", "lead_id", "owner_id", "done"]), query));
    this.on("POST", /^\/api\/v2\/activities$/, ({ body }) => {
      if ("person_id" in body) return { status: 400, body: { success: false, error: "person_id is set through participants" } };
      const id = this.#id();
      const row: Row = { owner_id: 901, done: false, ...body, id, add_time: stamp(), update_time: stamp(), ...this.#participant(body), ...(body.done === true && { marked_as_done_time: stamp() }) };
      this.activities.set(String(id), row);
      return ok(row);
    });
    this.on("GET", /^\/api\/v2\/activities\/(\d+)$/, (_, [, id]) => (this.activities.has(id!) ? ok(this.activities.get(id!)) : notFound));
    this.on("PATCH", /^\/api\/v2\/activities\/(\d+)$/, ({ body }, [, id]) => {
      const row = this.activities.get(id!);
      if (!row) return notFound;
      const done = body.done === undefined || body.done === row.done ? {} : { marked_as_done_time: body.done ? stamp() : null };
      Object.assign(row, body, done, { update_time: stamp() });
      return ok(row);
    });
  }

  addPerson(data: Row, id: number | string = this.#id()): Row {
    const at = this.#now().toISOString();
    const row: Row = { owner_id: 901, emails: [], phones: [], add_time: at, update_time: at, ...data, custom_fields: { ...(data.custom_fields as Row | undefined) }, id: Number(id) };
    this.persons.set(String(id), row);
    return row;
  }

  addLead(data: Row): Row {
    const id = `adf21080-0e10-11eb-879b-${String(this.#id()).padStart(12, "0")}`;
    const at = this.#now().toISOString();
    const row: Row = { owner_id: 901, is_archived: false, add_time: at, update_time: at, ...data, id };
    this.leads.set(id, row);
    return row;
  }

  #closing(status: unknown, at: string): Row {
    return { won_time: status === "won" ? at : null, lost_time: status === "lost" ? at : null };
  }

  #participant(body: FakeBody): Row {
    const list = body.participants as { person_id: number; primary: boolean }[] | undefined;
    return list ? { person_id: list.find((item) => item.primary)?.person_id } : {};
  }

  #id(): number {
    return (this.#next += 1) + 1000;
  }
}
