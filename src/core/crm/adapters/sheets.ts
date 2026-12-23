/**
 * A Google Sheet as a light CRM, with a service account. Tabs, setup and what is not confirmed yet:
 * docs/adapters/sheets.md. The mapping is in tables.ts.
 *
 * Built from the public Sheets API documentation and tested with simulated responses, not against a real
 * spreadsheet yet [VERIFICAR].
 */
import { createSign, randomUUID } from "node:crypto";
import { CrmValidationError } from "../types.ts";
import { CrmHttp, type HttpOptions } from "./http.ts";
import { AccessToken, requestToken } from "./oauth.ts";
import { TableCrm, type Row, type TableCrmOptions, type TableRef, type TableStore } from "./tables.ts";

export interface SheetsOptions extends TableCrmOptions, HttpOptions {
  /** The `client_email` of the service account. The sheet is shared with it. */
  clientEmail: string;
  /** Its `private_key`. Line breaks may be written as "\n". */
  privateKey: string;
  spreadsheetId: string;
}

/** The column that identifies a row, in every tab. */
export const SHEETS_ID_COLUMN = "ID";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
/** Reads are reused this long: the API allows 60 a minute. Our own writes are seen at once. */
const CACHE_MS = 5000;

export class GoogleSheetsCrm extends TableCrm {
  readonly provider = "sheets";

  constructor(options: SheetsOptions) {
    if (![options.clientEmail, options.privateKey].every((value) => value.trim())) {
      throw new CrmValidationError("Google Sheets needs the email and private key of a service account");
    }
    if (!/^[A-Za-z0-9_-]+$/.test(options.spreadsheetId)) throw new CrmValidationError("The sheet id is the long part of its address, between /d/ and /edit");
    super("sheets", options, sheetsStore(options));
  }
}

/** The signed request a service account trades for an access token. */
function assertion(email: string, privateKey: string, now: number): string {
  const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString("base64url");
  const iat = Math.floor(now / 1000);
  const claims = { iss: email, scope: "https://www.googleapis.com/auth/spreadsheets", aud: TOKEN_URL, iat, exp: iat + 3600 };
  const signed = `${part({ alg: "RS256", typ: "JWT" })}.${part(claims)}`;
  try {
    return `${signed}.${createSign("RSA-SHA256").update(signed).sign(privateKey.replace(/\\n/g, "\n"), "base64url")}`;
  } catch {
    // The reason could repeat part of the key.
    throw new CrmValidationError("GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY is not a valid private key");
  }
}

/** 0 → A, 26 → AA. */
function letter(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : letter(Math.floor(index / 26) - 1) + letter(index % 26);
}

interface Sheet {
  /** Where each column is. */
  columns: Map<string, number>;
  width: number;
  /** `line` is the row number on screen. */
  rows: (Row & { line: number })[];
}

function sheetsStore(options: SheetsOptions): TableStore {
  const clock = options.clock?.now ?? Date.now;
  const token = new AccessToken(async () => {
    const form = { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: assertion(options.clientEmail, options.privateKey, (options.now ?? (() => new Date()))().getTime()) };
    const body = await requestToken("sheets", TOKEN_URL, form, "the service account email and private key", options);
    return { value: body.access_token as string, expiresInMs: Number(body.expires_in ?? 3600) * 1000 };
  }, clock);
  const http = new CrmHttp({
    ...options,
    provider: "sheets",
    baseUrl: `https://sheets.googleapis.com/v4/spreadsheets/${options.spreadsheetId}`,
    auth: { header: async () => ({ Authorization: `Bearer ${(await token.get()).value}` }), expired: () => token.reset() },
    limit: { max: 60, windowMs: 60_000 },
  });

  const cache = new Map<string, { at: number; sheet: Promise<Sheet> }>();
  /** One at a time: two readers must not give a new row two ids. */
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work, work);
    queue = run.catch(() => undefined);
    return run;
  };

  const tab = (table: TableRef): string => `'${table.name.replace(/'/g, "''")}'`;
  const values = (range: string): string => `/values/${encodeURIComponent(range)}`;
  /** RAW: a message that starts with "=" stays text and is never run as a formula. */
  const write = (data: { range: string; values: string[][] }[]) => http.post("/values:batchUpdate", { body: { valueInputOption: "RAW", data } });

  async function load(table: TableRef): Promise<Sheet> {
    const answer = await http.get<{ values?: string[][] }>(values(tab(table)));
    const [header = [], ...lines] = answer.values ?? [];
    const columns = new Map(header.map((name, index) => [String(name).trim().toLowerCase(), index]));
    const missing = [SHEETS_ID_COLUMN, ...table.columns].filter((name) => !columns.has(name.toLowerCase()));
    if (missing.length > 0) throw new CrmValidationError(`Add these columns to the first row of the "${table.name}" tab: ${missing.join(", ")}`);
    const at = (line: string[], name: string): string => String(line[columns.get(name.toLowerCase())!] ?? "");

    const rows = lines.flatMap((line, index) => {
      if (!line.some((value) => String(value).trim() !== "")) return [];
      return [{ id: at(line, SHEETS_ID_COLUMN).trim(), line: index + 2, values: Object.fromEntries(table.columns.map((name) => [name, at(line, name)])) }];
    });

    // A row typed by hand gets its id the first time it is read. So does a copy of a row, which brings the
    // id of the original: the first one keeps it.
    const seen = new Set<string>();
    const unnamed = rows.filter((row) => {
      const taken = row.id === "" || seen.has(row.id);
      seen.add(row.id);
      return taken;
    });
    if (unnamed.length > 0) {
      for (const row of unnamed) row.id = newId();
      const column = letter(columns.get(SHEETS_ID_COLUMN.toLowerCase())!);
      await write(unnamed.map((row) => ({ range: `${tab(table)}!${column}${row.line}`, values: [[row.id]] })));
    }
    return { columns, width: header.length, rows };
  }

  /** `fresh` reads again: before writing, because people move rows. */
  function read(table: TableRef, fresh = false): Promise<Sheet> {
    const cached = cache.get(table.name);
    if (!fresh && cached && clock() - cached.at < CACHE_MS) return cached.sheet;
    const sheet = inTurn(() => load(table));
    cache.set(table.name, { at: clock(), sheet });
    sheet.catch(() => cache.delete(table.name));
    return sheet;
  }

  return {
    async list(table) {
      return (await read(table)).rows;
    },

    async get(table, id) {
      return (await read(table)).rows.find((row) => row.id === id);
    },

    async insert(table, data) {
      const { columns, width } = await read(table);
      const id = newId();
      const line = Array<string>(width).fill("");
      for (const [name, value] of Object.entries({ [SHEETS_ID_COLUMN]: id, ...data })) line[columns.get(name.toLowerCase())!] = value;
      await http.post(`${values(tab(table))}:append`, { query: { valueInputOption: "RAW", insertDataOption: "INSERT_ROWS" }, body: { values: [line] } });
      cache.delete(table.name);
      return id;
    },

    async update(table, id, data) {
      const { columns, rows } = await read(table, true);
      const row = rows.find((item) => item.id === id);
      if (!row) throw new CrmValidationError(`The row ${id} is no longer in the "${table.name}" tab`);
      // Only the cells that change are written: formulas in other columns stay.
      await write(Object.entries(data).map(([name, value]) => ({ range: `${tab(table)}!${letter(columns.get(name.toLowerCase())!)}${row.line}`, values: [[value]] })));
      cache.delete(table.name);
    },
  };
}

const newId = (): string => `id_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
