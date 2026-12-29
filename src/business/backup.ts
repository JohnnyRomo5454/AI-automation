import { z } from "zod";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, readdirSync, writeFileSync, readFileSync, renameSync, unlinkSync } from "node:fs";
import { join, isAbsolute } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { grantRep, type Business } from "./database.ts";
import type { Ledger } from "./ledger.ts";
const tables = ["business", "accounts", "records", "actions", "monthly", "messages", "history", "schedule", "documents"];
function key(value: string) {
  const result = Buffer.from(value, "base64");
  if (result.length !== 32) throw new Error("Backup key");
  return result;
}
export async function saveExternal(
  app: Business,
  ledger: Ledger,
  slug: string,
  dir: string,
  secret: string,
  date = new Date(),
  manual = false,
  keep = 30,
) {
  if (!isAbsolute(dir) || !existsSync(dir) || !Number.isInteger(keep) || keep < 1 || !/^[a-z][a-z0-9-]{1,50}$/.test(slug))
    throw new Error("Backup target");
  const name =
    slug +
    "." +
    date.toISOString().slice(0, 10) +
    (manual ? "." + date.toISOString().slice(11, 23).replaceAll(":", "-") + "." + randomBytes(4).toString("hex") : "") +
    ".crm";
  const file = join(dir, name);
  const encryptionKey = key(secret);
  if (existsSync(file)) return file;
  const data = await app.db.transaction(async (tx) => {
    await tx.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    const rows: Record<string, string> = {};
    for (const table of tables)
      rows[table] = (
        await tx.query<{ value: string }>(`select coalesce(json_agg(t),'[]')::text value from ${table} t`)
      ).rows[0]!.value;
    return { version: 1, slug, rows, ledger: ledger.snapshot() };
  });
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey, nonce);
  const encrypted = Buffer.concat([nonce, cipher.update(gzipSync(JSON.stringify(data))), cipher.final(), cipher.getAuthTag()]);
  const temporary = file + "." + randomBytes(8).toString("hex");
  writeFileSync(temporary, encrypted, { mode: 0o600, flag: "wx", flush: true });
  renameSync(temporary, file);
  const pattern = new RegExp("^" + slug + "\\.\\d{4}-\\d{2}-\\d{2}(?:\\.\\d{2}-\\d{2}-\\d{2}\\.\\d{3}\\.[a-f0-9]{8})?\\.crm$");
  const files = readdirSync(dir)
    .filter((f) => pattern.test(f) && f.includes(".crm") && f.split(".").length === name.split(".").length)
    .sort();
  for (const old of files.slice(0, -keep)) unlinkSync(join(dir, old));
  return file;
}
export async function loadExternal(app: Business, ledger: Ledger, slug: string, file: string, secret: string) {
  const bytes = readFileSync(file);
  const decipher = createDecipheriv("aes-256-gcm", key(secret), bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(-16));
  const schema = z.object({
    version: z.literal(1),
    slug: z.string(),
    rows: z.record(z.string(), z.string()),
    ledger: z.object({ id: z.uuid(), rows: z.array(z.record(z.string(), z.union([z.string(), z.int()]))) }),
  });
  const data = schema.parse(
    JSON.parse(gunzipSync(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()])).toString()),
  );
  if (data.version !== 1 || data.slug !== slug) throw new Error("Wrong backup");
  await app.migrate();
  await app.db.transaction(async (tx) => {
    if ((await tx.query("select 1 from business")).rows.length) throw new Error("Not empty");
    for (const table of tables) {
      if (table === "records" || table === "messages") await tx.exec("alter table " + table + " disable trigger user");
      await tx.query(
        `insert into ${table} overriding system value select * from json_populate_recordset(null::${table},$1::json)`,
        [data.rows[table]],
      );
      if (table === "records" || table === "messages") await tx.exec("alter table " + table + " enable trigger user");
      if (["records", "messages", "history"].includes(table))
        await tx.query(`select setval(pg_get_serial_sequence('${table}','seq'),coalesce(max(seq),0)+1,false) from ${table}`);
    }
    for (const { id } of (
      await tx.query<{ id: string }>("select id from accounts where id<>'crm_owner' and password is not null")
    ).rows)
      await grantRep(tx, id);
    await tx.exec("update messages set state='uncertain' where state in ('sending','queued')");
    ledger.restore(data.ledger);
  });
}
