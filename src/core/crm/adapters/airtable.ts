/**
 * An Airtable base as a light CRM, with a personal access token. Tables, setup and what is not confirmed
 * yet: docs/adapters/airtable.md. The mapping is in tables.ts.
 *
 * Built from the public Web API documentation and tested with simulated responses, not against a real
 * base yet [VERIFICAR].
 */
import { HttpError } from "../../utils/retry.ts";
import { CrmValidationError } from "../types.ts";
import { CrmHttp, type HttpOptions } from "./http.ts";
import { TableCrm, type Row, type TableCrmOptions, type TableRef, type TableStore } from "./tables.ts";

export interface AirtableOptions extends TableCrmOptions, HttpOptions {
  accessToken: string;
  /** Starts with "app". */
  baseId: string;
}

interface AirtableRecord {
  id: string;
  createdTime: string;
  fields: Record<string, unknown>;
}

export class AirtableCrm extends TableCrm {
  readonly provider = "airtable";

  constructor(options: AirtableOptions) {
    if (!options.accessToken.trim()) throw new CrmValidationError("Airtable needs a personal access token");
    if (!/^app[A-Za-z0-9]+$/.test(options.baseId)) throw new CrmValidationError('The Airtable base id starts with "app"');
    super("airtable", options, airtableStore(options));
  }
}

function airtableStore(options: AirtableOptions): TableStore {
  const http = new CrmHttp({
    ...options,
    provider: "airtable",
    baseUrl: `https://api.airtable.com/v0/${options.baseId}`,
    headers: { Authorization: `Bearer ${options.accessToken}` },
    // Five requests a second per base. After a 429 Airtable asks to wait 30 seconds.
    limit: { max: 5, windowMs: 1000 },
    rateLimitWaitMs: 30_000,
  });
  const path = (table: TableRef): string => `/${encodeURIComponent(table.name)}`;
  const row = ({ id, createdTime, fields }: AirtableRecord): Row => ({
    id,
    createdAt: new Date(createdTime).toISOString(),
    // Numbers, checkboxes and dates are read as text, like any other cell.
    values: Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, cell(value)])),
  });

  return {
    async list(table) {
      const found: Row[] = [];
      let offset: string | undefined;
      do {
        const page = await http.get<{ records: AirtableRecord[]; offset?: string }>(path(table), { query: { pageSize: 100, offset } });
        found.push(...page.records.map(row));
        offset = page.offset;
      } while (offset !== undefined);
      return found;
    },

    async get(table, id) {
      if (!/^rec[A-Za-z0-9]+$/.test(id)) return undefined;
      try {
        return row(await http.get<AirtableRecord>(`${path(table)}/${id}`));
      } catch (error) {
        if (error instanceof HttpError && error.status === 404) return undefined;
        throw error;
      }
    },

    async insert(table, values) {
      const fields = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ""));
      // typecast: a column made as number, date or select takes the text.
      return (await http.post<AirtableRecord>(path(table), { body: { fields, typecast: true } })).id;
    },

    async update(table, id, values) {
      const fields = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value === "" ? null : value]));
      await http.patch(path(table), { body: { records: [{ id, fields }], typecast: true } });
    },
  };
}

function cell(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return Array.isArray(value) ? value.map(cell).join(", ") : "";
}
