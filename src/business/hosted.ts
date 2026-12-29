import { Client } from "pg";
import { readFileSync } from "node:fs";
import type { PGlite, Transaction } from "@electric-sql/pglite";

export type Store = Pick<PGlite, "query" | "exec" | "transaction" | "close"> & Partial<Pick<PGlite, "dumpDataDir">>;

// A single direct session holds the tenant lock. Never reconnect inside a transaction.
export async function hosted(address: string, tenant: string, caFile?: string): Promise<Store> {
  const url = new URL(address);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.username ||
    !url.pathname.slice(1) ||
    url.search ||
    !/^[a-z][a-z0-9-]{1,50}$/.test(tenant)
  )
    throw new Error("Invalid direct database URL");
  const client = new Client({
    host: url.hostname,
    port: Number(url.port || 5432),
    database: decodeURIComponent(url.pathname.slice(1)),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    connectionTimeoutMillis: 10000,
    ssl: url.hostname === "127.0.0.1" ? false : { rejectUnauthorized: true, ...(caFile && { ca: readFileSync(caFile, "utf8") }) },
  });
  client.on("error", () => console.error("Database connection lost"));
  await client.connect();
  try {
    if (!(await client.query<{ ok: boolean }>("select pg_try_advisory_lock(594218) ok")).rows[0]?.ok)
      throw new Error("Already in use");
    await client.query(
      "create schema if not exists ioni; set search_path=ioni; set timezone='UTC'; create table if not exists tenant(id boolean primary key default true check(id),slug text not null)",
    );
    await client.query("insert into tenant(slug) values($1) on conflict do nothing", [tenant]);
    if ((await client.query<{ slug: string }>("select slug from tenant")).rows[0]?.slug !== tenant)
      throw new Error("Wrong tenant");
  } catch (e) {
    await client.end();
    throw e;
  }
  let tail = Promise.resolve();
  function serial<T>(work: () => Promise<T>) {
    const result = tail.then(work);
    tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
  let running = Promise.resolve();
  function statement(sql: string, params?: unknown[]) {
    const result = running.then(() => client.query<Record<string, unknown>>(sql, params));
    running = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
  const query = (async (sql: string, params?: unknown[]) => {
    const r = await statement(sql, params);
    return { rows: r.rows, affectedRows: r.rowCount ?? 0, fields: r.fields };
  }) as Transaction["query"];
  const exec = (async (sql: string) => {
    await statement(sql);
    return [];
  }) as Transaction["exec"];

  return {
    query: (sql, args) => serial(() => query(sql, args)),
    exec: (sql) => serial(() => exec(sql)),
    transaction: (work) =>
      serial(async () => {
        await client.query("BEGIN");
        try {
          const result = await work({ query, exec } as Transaction);
          await statement("COMMIT");
          return result;
        } catch (e) {
          await statement("ROLLBACK");
          throw e;
        }
      }),
    close: () => serial(() => client.end()),
  };
}
