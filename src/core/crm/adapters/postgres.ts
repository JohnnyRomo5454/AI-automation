import { randomUUID } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";
import { TableCrm, type Row, type TableStore } from "./tables.ts";
import type { HostedCrmOptions } from "./hosted.ts";
import { convert } from "./local.ts";

type Sql = Pick<Transaction, "query">;
function rows(db: Sql): TableStore {
  async function read(kind: string, id?: string) {
    const result = await db.query<Row>(
      `select id, data as values from records r where kind=$1 and not (data ? '_archived')
       and ($2::text is null or id=$2)
       and not exists (select 1 from records parent where parent.id=coalesce(r.data->>'Contact',r.data->>'Record')
          and parent.data ? '_archived') order by seq`,
      [kind, id ?? null],
    );
    return result.rows.map((r) => ({ id: r.id, values: convert(kind, r.values, false) }));
  }
  return {
    list: ({ name }) => read(name),
    get: async ({ name }, id) => (await read(name, id))[0],
    async insert({ name }, values) {
      const id = randomUUID();
      await db.query("insert into records(kind,id,data) values($1,$2,$3)", [
        name,
        id,
        JSON.stringify(convert(name, values, true)),
      ]);
      return id;
    },
    async update({ name }, id, values) {
      const r = await db.query("update records set data=data || $3::jsonb where kind=$1 and id=$2 returning id", [
        name,
        id,
        JSON.stringify(convert(name, values, true)),
      ]);
      if (!r.rows.length) throw new Error("Record unavailable");
    },
  };
}

/** Use one instance per transaction. Never share cached users across principals. */
export class PostgresCrm extends TableCrm {
  readonly provider = "postgres";
  constructor(db: Sql, options: HostedCrmOptions = {}) {
    super("postgres", options, rows(db));
  }
}
