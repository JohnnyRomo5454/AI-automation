/**
 * The HubSpot endpoints the adapter uses, in memory, answering in the documented shape.
 * Pages are tiny so paging is exercised. It is not a recording of a real account.
 */
import archivedOwners from "../../fixtures/hubspot/archived-owners.json" with { type: "json" };
import pipelines from "../../fixtures/hubspot/deal-pipelines.json" with { type: "json" };
import owners from "../../fixtures/hubspot/owners.json" with { type: "json" };
import { FakeServer, type FakeAnswer } from "./fake-server.ts";

export interface HsRecord {
  id: string;
  properties: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

const PAGE = 2;

export class FakeHubSpot extends FakeServer {
  readonly records: Record<string, Map<string, HsRecord>> = {};
  /** "contacts:12>notes" → ids. */
  readonly links = new Map<string, Set<string>>();
  readonly #now: () => Date;
  #next = 1000;

  constructor(now: () => Date = () => new Date()) {
    super("https://api.hubapi.com");
    this.#now = now;
    const object = "/crm/v3/objects/(contacts|deals|notes|tasks|meetings)";

    this.on("GET", /^\/crm\/v3\/pipelines\/deals$/, () => ({ body: pipelines }));
    this.on("GET", /^\/crm\/v3\/owners$/, ({ query }) => ({ body: query.get("archived") === "true" ? archivedOwners : owners }));
    this.on("GET", /^\/crm\/v4\/objects\/(\w+)\/(\d+)\/associations\/(\w+)$/, ({ query }, [, from, id, to]) => {
      const ids = [...(this.links.get(`${from}:${id}>${to}`) ?? [])];
      return this.#page(ids.map((toObjectId) => ({ toObjectId: Number(toObjectId) })), query.get("after"));
    });
    this.on("POST", /^\/crm\/v3\/objects\/contacts\/search$/, ({ body }) => {
      const groups = body.filterGroups;
      const wanted = body.properties as unknown as string[];
      const found = [...this.#store("contacts").values()].filter((record) =>
        groups.some((group) => group.filters.every((filter) => record.properties[filter.propertyName] === filter.value)),
      );
      return this.#page(found.map((record) => this.#view("contacts", record, wanted)), body.after);
    });
    this.on("POST", new RegExp(`^${object}/batch/read$`), ({ body }, [, type]) => ({
      body: { results: body.inputs.flatMap(({ id }) => {
        const record = this.#store(type!).get(id);
        return record ? [this.#view(type!, record, body.properties as unknown as string[])] : [];
      }) },
    }));
    this.on("POST", new RegExp(`^${object}$`), ({ body }, [, type]) => {
      const { email } = body.properties;
      if (type === "contacts" && email && this.#byEmail(email)) return { status: 409, body: { message: "Contact already exists" } };
      const record = this.add(type!, body.properties);
      for (const link of body.associations ?? []) {
        const other = link.types[0]!.associationTypeId;
        this.link(type!, record.id, other === 3 || other === 202 || other === 204 || other === 200 ? "contacts" : "deals", link.to.id);
      }
      return { status: 201, body: this.#view(type!, record, Object.keys(record.properties)) };
    });
    this.on("GET", new RegExp(`^${object}$`), ({ query }, [, type]) =>
      this.#page([...this.#store(type!).values()].map((record) => this.#view(type!, record, query.get("properties")?.split(","), query.get("associations"))), query.get("after")),
    );
    this.on("GET", new RegExp(`^${object}/([^/]+)$`), ({ query }, [, type, id]) => {
      const record = query.get("idProperty") === "email" ? this.#byEmail(decodeURIComponent(id!)) : this.#store(type!).get(id!);
      return record ? { body: this.#view(type!, record, query.get("properties")?.split(","), query.get("associations")) } : { status: 404, body: { message: "resource not found" } };
    });
    this.on("PATCH", new RegExp(`^${object}/(\\d+)$`), ({ body }, [, type, id]) => {
      const record = this.#store(type!).get(id!);
      if (!record) return { status: 404, body: { message: "resource not found" } };
      Object.assign(record.properties, body.properties);
      record.updatedAt = this.#now().toISOString();
      return { body: this.#view(type!, record, Object.keys(body.properties)) };
    });
  }

  /** Puts a record in as if a person had created it in HubSpot. */
  add(type: string, properties: Record<string, string>, id = String(++this.#next)): HsRecord {
    const at = this.#now().toISOString();
    const record = { id, properties: { ...properties }, createdAt: at, updatedAt: at };
    this.#store(type).set(id, record);
    return record;
  }

  link(from: string, fromId: string, to: string, toId: string): void {
    for (const [key, id] of [[`${from}:${fromId}>${to}`, toId], [`${to}:${toId}>${from}`, fromId]] as const) {
      this.links.set(key, (this.links.get(key) ?? new Set()).add(id));
    }
  }

  #store(type: string): Map<string, HsRecord> {
    return (this.records[type] ??= new Map());
  }

  #byEmail(email: string): HsRecord | undefined {
    return [...this.#store("contacts").values()].find((record) => record.properties.email?.toLowerCase() === email.toLowerCase());
  }

  /** Only the properties asked for come back, like in HubSpot. */
  #view(type: string, record: HsRecord, properties: string[] = [], associations?: string | null): object {
    const linked = (associations ?? "").split(",").filter(Boolean).flatMap((to) => {
      const ids = this.links.get(`${type}:${record.id}>${to}`);
      return ids ? [[to, { results: [...ids].map((id) => ({ id })) }] as const] : [];
    });
    return {
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      properties: Object.fromEntries(properties.map((name) => [name, record.properties[name] ?? null])),
      ...(linked.length > 0 && { associations: Object.fromEntries(linked) }),
    };
  }

  #page(all: object[], after: unknown): FakeAnswer {
    const start = Number(after ?? 0);
    const next = start + PAGE;
    return { body: { results: all.slice(start, next), ...(next < all.length && { paging: { next: { after: String(next) } } }) } };
  }
}
