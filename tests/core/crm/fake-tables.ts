/**
 * Airtable and Google Sheets, in memory, answering in the shape of their public API documentation. They
 * are not recordings of real accounts.
 */
import { createVerify, generateKeyPairSync } from "node:crypto";
import { CRM_TABLES } from "../../../src/core/index.ts";
import seed from "../../fixtures/sheets/seed.json" with { type: "json" };
import token from "../../fixtures/sheets/token.json" with { type: "json" };
import { FakeServer } from "./fake-server.ts";

export interface AirtableRecord {
  id: string;
  createdTime: string;
  fields: Record<string, unknown>;
}

export class FakeAirtable extends FakeServer {
  readonly tables = new Map<string, Map<string, AirtableRecord>>();
  readonly #now: () => Date;
  #next = 0;

  constructor(now: () => Date = () => new Date()) {
    super("https://api.airtable.com");
    this.#now = now;
    // The same stages and users as the sheet.
    for (const [name, [header, ...rows]] of Object.entries(seed)) {
      for (const [, ...row] of rows) this.add(name, Object.fromEntries(header!.slice(1).map((column, index) => [column, row[index]])));
    }
    const notFound = { status: 404, body: { error: "NOT_FOUND" } };
    const name = (value: string) => decodeURIComponent(value);
    /** Airtable leaves out empty cells. */
    const clean = (fields: Record<string, unknown>) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== "" && value !== null && value !== false));

    this.on("GET", /^\/v0\/appTest1\/([^/]+)$/, ({ query }, [, table]) => {
      const all = [...(this.tables.get(name(table!))?.values() ?? [])];
      const from = Number(query.get("offset") ?? 0);
      // Pages of two, so that every list is read to the end.
      return { body: { records: all.slice(from, from + 2), ...(from + 2 < all.length && { offset: String(from + 2) }) } };
    });
    this.on("GET", /^\/v0\/appTest1\/([^/]+)\/(rec\w+)$/, (_, [, table, id]) => {
      const record = this.tables.get(name(table!))?.get(id!);
      return record ? { body: record } : notFound;
    });
    this.on("POST", /^\/v0\/appTest1\/([^/]+)$/, ({ body }, [, table]) => ({ body: this.add(name(table!), clean(body.fields as Record<string, unknown>)) }));
    this.on("PATCH", /^\/v0\/appTest1\/([^/]+)$/, ({ body }, [, table]) => {
      const records = (body.records as { id: string; fields: Record<string, unknown> }[]).map(({ id, fields }) => {
        const record = this.tables.get(name(table!))!.get(id)!;
        record.fields = clean({ ...record.fields, ...fields });
        return record;
      });
      return { body: { records } };
    });
  }

  add(table: string, fields: Record<string, unknown>, id = `rec${String((this.#next += 1)).padStart(14, "0")}`): AirtableRecord {
    const record = { id, createdTime: this.#now().toISOString(), fields };
    const rows = this.tables.get(table) ?? new Map<string, AirtableRecord>();
    this.tables.set(table, rows.set(id, record));
    return record;
  }
}

const keys = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
/** A key made for each test run, written the way it comes in a .env file. */
export const TEST_PRIVATE_KEY = keys.privateKey.replace(/\n/g, "\\n");

export class FakeSheets extends FakeServer {
  /** One grid per tab: the first row is the header. */
  readonly tabs = new Map<string, string[][]>();
  /** Claims of every signed sign-in. */
  readonly signIns: Record<string, unknown>[] = [];

  constructor() {
    super("https://sheets.googleapis.com");
    for (const table of Object.values(CRM_TABLES)) this.tabs.set(table.name, [["ID", ...Object.values<string>(table.columns)]]);
    for (const [name, rows] of Object.entries(seed)) this.tabs.set(name, structuredClone(rows));

    this.on("GET", /^\/v4\/spreadsheets\/sheet1\/values\/([^/]+)$/, (_, [, range]) => {
      const grid = this.tabs.get(this.#range(range!).tab);
      if (!grid) return { status: 400, body: { error: { message: `Unable to parse range: ${range}` } } };
      // Trailing empty cells are not sent.
      const values = grid.map((row) => row.slice(0, row.reduce((last, value, index) => (value === "" ? last : index + 1), 0)));
      return { body: { range, majorDimension: "ROWS", values } };
    });
    this.on("POST", /^\/v4\/spreadsheets\/sheet1\/values\/([^/]+):append$/, ({ body, query }, [, range]) => {
      if (query.get("valueInputOption") !== "RAW") return { status: 400, body: { error: { message: "valueInputOption" } } };
      this.tabs.get(this.#range(range!).tab)!.push(...(body.values as string[][]));
      return { body: { updates: { updatedRows: 1 } } };
    });
    this.on("POST", /^\/v4\/spreadsheets\/sheet1\/values:batchUpdate$/, ({ body }) => {
      for (const { range, values } of body.data as { range: string; values: string[][] }[]) {
        const { tab, column, line } = this.#range(encodeURIComponent(range));
        const row = this.tabs.get(tab)![line - 1]!;
        while (row.length < column) row.push("");
        row[column] = values[0]![0]!;
      }
      return { body: { totalUpdatedCells: 1 } };
    });
  }

  /** `'Contacts'!C3` */
  #range(encoded: string): { tab: string; column: number; line: number } {
    const match = /^'(.*)'(?:!([A-Z]+)(\d+))?$/.exec(decodeURIComponent(encoded))!;
    const column = [...(match[2] ?? "A")].reduce((total, char) => total * 26 + char.charCodeAt(0) - 64, 0) - 1;
    return { tab: match[1]!.replace(/''/g, "'"), column, line: Number(match[3] ?? 1) };
  }

  /** The sign-in lives on another host, and its request is signed with the service account key. */
  protected override serve(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== "https://oauth2.googleapis.com") return super.serve(input, init);
    const [header, claims, signature] = new URLSearchParams(init?.body as string).get("assertion")!.split(".");
    const valid = createVerify("RSA-SHA256").update(`${header}.${claims}`).verify(keys.publicKey, signature!, "base64url");
    if (!valid) return Promise.resolve(new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }));
    this.signIns.push(JSON.parse(Buffer.from(claims!, "base64url").toString()) as Record<string, unknown>);
    return Promise.resolve(new Response(JSON.stringify(token), { status: 200 }));
  }
}
