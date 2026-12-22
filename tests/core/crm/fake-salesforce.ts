/**
 * The Salesforce REST endpoints the adapter uses, in memory, with just enough SOQL. It is written from the
 * usual shape of that API, not from a recording of a real org.
 */
import stages from "../../fixtures/salesforce/stages.json" with { type: "json" };
import token from "../../fixtures/salesforce/token.json" with { type: "json" };
import users from "../../fixtures/salesforce/users.json" with { type: "json" };
import { FakeServer, type FakeAnswer } from "./fake-server.ts";

export type Row = Record<string, unknown> & { Id: string };

const PREFIXES: Record<string, string> = { Contact: "003", Lead: "00Q", Opportunity: "006", Task: "00T", Event: "00U", Note: "002", OpportunityContactRole: "00K" };
const REQUIRED: Record<string, string[]> = {
  Contact: ["LastName"],
  Lead: ["LastName", "Company"],
  Opportunity: ["Name", "StageName", "CloseDate"],
  Note: ["ParentId", "Title"],
  Event: ["StartDateTime", "EndDateTime"],
};
const DATA = "/services/data/v62.0";

export class FakeSalesforce extends FakeServer {
  readonly objects = new Map<string, Map<string, Row>>();
  /** Every query asked, and the forms sent to sign in. */
  readonly queries: string[] = [];
  readonly signIns: URLSearchParams[] = [];
  readonly multiCurrency: boolean;
  readonly #now: () => Date;
  #next = 0;
  /** The rows of each open query, for its next pages. */
  readonly #cursors: Row[][] = [];

  constructor(now: () => Date = () => new Date(), { multiCurrency = false } = {}) {
    super("https://acme.my.salesforce.com");
    this.#now = now;
    this.multiCurrency = multiCurrency;
    for (const [name, rows] of [["OpportunityStage", stages], ["User", users]] as const) {
      this.objects.set(name, new Map((rows as Row[]).map((row) => [row.Id, row])));
    }
    /** Pages of two, so that every query is read to the end. */
    const page = (cursor: number, from: number): FakeAnswer => {
      const rows = this.#cursors[cursor]!;
      const done = from + 2 >= rows.length;
      return { body: { totalSize: rows.length, done, records: rows.slice(from, from + 2), ...(!done && { nextRecordsUrl: `${DATA}/query/${cursor}-${from + 2}` }) } };
    };

    this.on("GET", new RegExp(`^${DATA}/query$`), ({ query }) => {
      const soql = query.get("q")!;
      this.queries.push(soql);
      if (!this.multiCurrency && soql.includes("CurrencyIsoCode")) return { status: 400, body: [{ errorCode: "INVALID_FIELD", message: "No such column 'CurrencyIsoCode'" }] };
      return page(this.#cursors.push(this.#run(soql)) - 1, 0);
    });
    this.on("GET", new RegExp(`^${DATA}/query/(\\d+)-(\\d+)$`), (_, [, cursor, from]) => page(Number(cursor), Number(from)));
    this.on("POST", new RegExp(`^${DATA}/sobjects/(\\w+)$`), ({ body }, [, type]) => {
      const missing = (REQUIRED[type!] ?? []).find((field) => !body[field]);
      if (missing) return { status: 400, body: [{ errorCode: "REQUIRED_FIELD_MISSING", message: `Required fields are missing: [${missing}]` }] };
      return { status: 201, body: { id: this.add(type!, body).Id, success: true, errors: [] } };
    });
    this.on("PATCH", new RegExp(`^${DATA}/sobjects/(\\w+)/(\\w+)$`), ({ body }, [, type, id]) => {
      const row = this.objects.get(type!)?.get(id!);
      if (!row) return { status: 404, body: [{ errorCode: "NOT_FOUND", message: "The requested resource does not exist" }] };
      Object.assign(row, body, { LastModifiedDate: this.#stamp(), ...(body.Status === "Completed" && row.Status !== "Completed" && { CompletedDateTime: this.#stamp() }) });
      return { status: 204 };
    });
  }

  add(type: string, data: Record<string, unknown>, id = `${PREFIXES[type]}${String((this.#next += 1)).padStart(12, "0")}AAA`): Row {
    const at = this.#stamp();
    // Records belong to the user the app runs as, unless told otherwise.
    const row: Row = { OwnerId: "005000000000001AAA", CreatedDate: at, LastModifiedDate: at, ...data, Id: id, ...(data.Status === "Completed" && { CompletedDateTime: at }) };
    const rows = this.objects.get(type) ?? new Map<string, Row>();
    this.objects.set(type, rows.set(id, row));
    return row;
  }

  #stamp(): string {
    return this.#now().toISOString().replace("Z", "+0000");
  }

  #run(soql: string): Row[] {
    const flat = soql.replace(/\(SELECT [^)]*\)/, "roles");
    const match = /^SELECT .*? FROM (\w+)(?: WHERE (.*?))?(?: ORDER BY \w+)?$/.exec(flat)!;
    const [, type, where] = match;
    const conditions = (where ?? "").split(" AND ").filter(Boolean);
    const rows = [...(this.objects.get(type!)?.values() ?? [])].filter((row) =>
      conditions.every((condition) => {
        const [, field, operator, raw] = /^(\w+) (=|!=) (.*)$/.exec(condition)!;
        const wanted = raw === "null" ? null : raw === "true" ? true : raw!.slice(1, -1).replace(/\\(.)/g, "$1");
        // Salesforce compares text without minding capitals.
        const value = typeof row[field!] === "string" ? (row[field!] as string).toLowerCase() : (row[field!] ?? null);
        const same = value === (typeof wanted === "string" ? wanted.toLowerCase() : wanted);
        return operator === "=" ? same : !same;
      }),
    );
    if (type !== "Opportunity") return rows;
    const roles = [...(this.objects.get("OpportunityContactRole")?.values() ?? [])];
    return rows.map((row) => {
      const primary = roles.filter((role) => role.OpportunityId === row.Id && role.IsPrimary === true);
      return { ...row, OpportunityContactRoles: primary.length > 0 ? { records: primary } : null };
    });
  }

  /** The sign-in is a form, not JSON. */
  protected override serve(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.pathname !== "/services/oauth2/token" || url.origin !== "https://acme.my.salesforce.com") return super.serve(input, init);
    this.signIns.push(new URLSearchParams(init?.body as string));
    return Promise.resolve(new Response(JSON.stringify(token), { status: 200 }));
  }
}
