/**
 * The Zoho CRM v8 endpoints the adapter uses, in memory, answering in the shape of the public
 * documentation. It is not a recording of a real account.
 */
import layouts from "../../fixtures/zoho/layouts.json" with { type: "json" };
import pipeline from "../../fixtures/zoho/pipeline.json" with { type: "json" };
import token from "../../fixtures/zoho/token.json" with { type: "json" };
import users from "../../fixtures/zoho/users.json" with { type: "json" };
import { FakeServer, type FakeAnswer, type FakeBody } from "./fake-server.ts";

export type Row = Record<string, unknown> & { id: string };

type Module = "Contacts" | "Leads" | "Deals" | "Tasks" | "Events" | "Notes";

export class FakeZoho extends FakeServer {
  readonly records: Record<Module, Map<string, Row>> = {
    Contacts: new Map(),
    Leads: new Map(),
    Deals: new Map(),
    Tasks: new Map(),
    Events: new Map(),
    Notes: new Map(),
  };
  /** Tokens asked for, and the form of each request. */
  readonly signIns: URLSearchParams[] = [];
  readonly #now: () => Date;
  #next = 0;

  constructor(now: () => Date = () => new Date()) {
    super("https://www.zohoapis.com");
    this.#now = now;
    const empty: FakeAnswer = { status: 204 };
    /** Zoho writes times with the offset of the account. */
    const stamp = () => new Date(this.#now().getTime() - 6 * 3_600_000).toISOString().replace("Z", "-06:00");
    /** Pages of two, so that every list is read to the end. */
    const page = (rows: Row[], query: URLSearchParams): FakeAnswer => {
      const from = query.has("page_token") ? Number(query.get("page_token")) : (Number(query.get("page") ?? 1) - 1) * 2;
      if (rows.length === 0) return empty;
      const more = from + 2 < rows.length;
      return { body: { data: rows.slice(from, from + 2), info: { more_records: more, ...(more && { next_page_token: String(from + 2) }) } } };
    };
    const all = (module: Module) => [...this.records[module].values()];
    const success = (id: string, status = 200): FakeAnswer => ({ status, body: { data: [{ code: "SUCCESS", details: { id }, message: "done", status: "success" }] } });
    const missingFields = (query: URLSearchParams): FakeAnswer | undefined =>
      query.has("fields") ? undefined : { status: 400, body: { code: "REQUIRED_PARAM_MISSING", message: "fields is required" } };
    /** What Zoho insists on. */
    const refused = (module: Module, data: Row): FakeAnswer | undefined => {
      const required = { Contacts: ["Last_Name"], Leads: ["Last_Name", "Company"], Deals: ["Deal_Name", "Stage", "Closing_Date"], Tasks: ["Subject"], Events: ["Event_Title", "Start_DateTime", "End_DateTime"], Notes: ["Note_Content", "Parent_Id"] }[module];
      const missing = required.find((field) => !data[field]);
      const badOwner = data.Owner !== undefined && typeof data.Owner !== "object";
      return missing || badOwner ? { status: 400, body: { data: [{ code: "MANDATORY_NOT_FOUND", details: { api_name: missing ?? "Owner" }, message: "invalid record", status: "error" }] } } : undefined;
    };

    this.on("GET", /^\/crm\/v8\/settings\/layouts$/, () => ({ body: layouts }));
    this.on("GET", /^\/crm\/v8\/settings\/pipeline$/, ({ query }) => (query.get("layout_id") ? { body: pipeline } : { status: 400, body: { message: "layout_id is required" } }));
    this.on("GET", /^\/crm\/v8\/users$/, ({ query }) => ({ body: query.get("type") === "CurrentUser" ? { users: [users.users[0]] } : users }));

    this.on("GET", /^\/crm\/v8\/(Contacts)\/search$/, ({ query }) => {
      const email = query.get("email")?.toLowerCase();
      return page(all("Contacts").filter((row) => typeof row.Email === "string" && row.Email.toLowerCase() === email), query);
    });
    this.on("GET", /^\/crm\/v8\/(Contacts|Leads|Deals|Tasks|Events)$/, ({ query }, [, module]) => {
      const rows = all(module as Module);
      return missingFields(query) ?? page(query.get("sort_order") === "desc" ? [...rows].reverse() : rows, query);
    });
    this.on("GET", /^\/crm\/v8\/(Contacts|Leads|Deals|Tasks|Events)\/(\d+)$/, (_, [, module, id]) => {
      const row = this.records[module as Module].get(id!);
      return row ? { body: { data: [row] } } : empty;
    });
    this.on("POST", /^\/crm\/v8\/(Contacts|Leads|Deals|Tasks|Events)$/, ({ body }, [, module]) => {
      const data = this.#data(body);
      return refused(module as Module, data) ?? success(this.add(module as Module, data).id, 201);
    });
    this.on("PUT", /^\/crm\/v8\/(Contacts|Leads|Deals|Tasks|Events)\/(\d+)$/, ({ body }, [, module, id]) => {
      const row = this.records[module as Module].get(id!);
      if (!row) return { status: 400, body: { message: "the id given seems to be invalid" } };
      Object.assign(row, this.#data(body), { Modified_Time: stamp() });
      return success(id!);
    });

    this.on("GET", /^\/crm\/v8\/(Contacts|Leads|Deals)\/(\d+)\/Notes$/, ({ query }, [, module, id]) => {
      const rows = all("Notes").filter((row) => {
        const parent = row.Parent_Id as { id: string; module: { api_name: string } };
        return parent.id === id && parent.module.api_name === module;
      });
      return missingFields(query) ?? page(rows, query);
    });
    this.on("POST", /^\/crm\/v8\/(Contacts|Leads|Deals)\/(\d+)\/Notes$/, ({ body }) => {
      const data = this.#data(body);
      return refused("Notes", data) ?? success(this.add("Notes", data).id, 201);
    });
  }

  add(module: Module, data: Record<string, unknown>, id = String((this.#next += 1) + 1000)): Row {
    const at = new Date(this.#now().getTime() - 6 * 3_600_000).toISOString().replace("Z", "-06:00");
    // Zoho gives every record to the user of the token unless told otherwise.
    const row: Row = { Owner: { id: "801" }, Created_Time: at, Modified_Time: at, ...data, id };
    this.records[module].set(id, row);
    return row;
  }

  #data(body: FakeBody): Row {
    return (body.data as Row[])[0]!;
  }

  /** The sign-in lives on another host and is a form, not JSON. */
  protected override serve(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== "https://accounts.zoho.com") return super.serve(input, init);
    this.signIns.push(new URLSearchParams(init?.body as string));
    return Promise.resolve(new Response(JSON.stringify(token), { status: 200 }));
  }
}
