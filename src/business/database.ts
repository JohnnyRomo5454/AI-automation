import { PGlite, type Transaction } from "@electric-sql/pglite";
import { randomBytes, scryptSync, createHash, timingSafeEqual } from "node:crypto";
import { readFileSync, existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FieldError } from "./fields.ts";
import { z } from "zod";
import { PostgresCrm, DEMO_STAGES, createLogger } from "../core/index.ts";

export const brandSchema = z.object({
  name: z.string().trim().min(1).max(80),
  accent: z.string().regex(/^#[a-f\d]{6}$/i),
  logo: z
    .string()
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/)
    .optional(),
});
export type Brand = z.infer<typeof brandSchema>;
export type Person = { epoch: number; id: string; name: string; role: "owner" | "staff" };
const logger = createLogger({ sink: () => undefined });
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
function password(value: string, salt = randomBytes(16).toString("hex")) {
  return salt + ":" + scryptSync(z.string().min(14).max(200).parse(value), salt, 32).toString("hex");
}
export class Business {
  constructor(readonly db: PGlite) {}
  async migrate() {
    await this.db.exec("CREATE TABLE IF NOT EXISTS migrations (version integer PRIMARY KEY)");
    for (const [i, file] of ["001.sql", "002.sql", "003.sql"].entries()) {
      if ((await this.db.query("SELECT 1 FROM migrations WHERE version=$1", [i + 1])).rows.length) continue;
      await this.db.transaction(async (tx) => {
        await tx.exec(readFileSync(new URL(file, import.meta.url), "utf8"));
        await tx.query("INSERT INTO migrations VALUES ($1)", [i + 1]);
      });
    }
  }
  async install(brand: Brand, email: string) {
    await this.migrate();
    return this.db.transaction(async (tx) => {
      await tx.query("INSERT INTO business(brand) VALUES($1)", [JSON.stringify(brandSchema.parse(brand))]);
      for (const s of DEMO_STAGES)
        await tx.query("INSERT INTO records(kind,id,data) VALUES('Stages',$1,$2)", [
          s.id,
          JSON.stringify({ Name: s.name, Order: String(s.order), Outcome: s.outcome }),
        ]);
      return this.issue(tx, "crm_owner", email, brand.name);
    });
  }
  private async issue(tx: Transaction, id: string, email: string, name: string) {
    const code = randomBytes(32).toString("hex");
    const issued = await tx.query(
      "INSERT INTO accounts(id,email,name,invitation,expires) VALUES($1,$2,$3,$4,now()+interval '48 hours') ON CONFLICT(email) DO UPDATE SET name=excluded.name,invitation=excluded.invitation,expires=excluded.expires WHERE accounts.password IS NULL AND accounts.expires<=now() RETURNING id",
      [id, z.email().parse(email.trim().toLowerCase()), z.string().trim().min(1).max(80).parse(name), digest(code)],
    );
    if (!issued.rows.length) throw new Error("Already invited");
    return code;
  }
  async invite(by: string, email: string, name: string) {
    return this.db.transaction(async (tx) => {
      await this.requireOwner(tx, by);
      return this.issue(tx, "rep_" + randomBytes(12).toString("hex"), email, name);
    });
  }
  async deactivate(by: string, id: string) {
    await this.db.transaction(async (tx) => {
      await this.requireOwner(tx, by);
      if (!/^rep_[a-f0-9]{24}$/.test(id)) throw new Error();
      await tx.query("update accounts set active=false,epoch=epoch+1,invitation=null where id=$1", [id]);
      await tx.query(`update records set data=data || '{"Active":"false"}'::jsonb where id=$1 and kind='Users'`, [id]);
    });
  }
  private async reset(tx: Transaction, id: string) {
    const code = randomBytes(32).toString("hex");
    const result = await tx.query(
      "UPDATE accounts SET invitation=$2,expires=now()+interval '30 minutes',password=null,active=true,epoch=epoch+1 WHERE id=$1 returning id",
      [id, digest(code)],
    );
    if (!result.rows.length) throw new Error();
    await tx.query(`update records set data=data || '{"Active":"false"}'::jsonb where id=$1 and kind='Users'`, [id]);
    return code;
  }
  resetOwner() {
    return this.db.transaction((tx) => this.reset(tx, "crm_owner"));
  }
  recover(by: string, id: string) {
    return this.db.transaction(async (tx) => {
      await this.requireOwner(tx, by);
      if (!/^rep_[a-f0-9]{24}$/.test(id)) throw new Error();
      return this.reset(tx, id);
    });
  }
  async changePassword(id: string, current: string, next: string) {
    await this.db.transaction(async (tx) => {
      const saved = (
        await tx.query<{ password: string }>("SELECT password FROM accounts WHERE id=$1 AND active FOR UPDATE", [id])
      ).rows[0]?.password;
      if (
        !saved ||
        current.length < 14 ||
        current.length > 200 ||
        !timingSafeEqual(Buffer.from(password(current, saved.split(":")[0])), Buffer.from(saved))
      )
        throw new FieldError("Contraseña actual incorrecta", "Current password is incorrect");
      if (next === current || next.length < 14 || next.length > 200)
        throw new FieldError("Usa otra contraseña de 14 a 200 caracteres", "Choose a different password of 14 to 200 characters");
      await tx.query("UPDATE accounts SET password=$1,epoch=epoch+1 where id=$2", [password(next), id]);
    });
  }
  async requireOwner(tx: Transaction, id: string) {
    if (id !== "crm_owner" || !(await this.person(tx, id))) throw new Error("Denied");
  }
  async person(tx: Pick<Transaction, "query">, id: string): Promise<Person | undefined> {
    const [p] = (
      await tx.query<{ name: string; epoch: number }>(
        "SELECT name,epoch FROM accounts WHERE id=$1 AND active AND password IS NOT NULL",
        [id],
      )
    ).rows;
    return p ? { id, epoch: p.epoch, name: p.name, role: id === "crm_owner" ? "owner" : "staff" } : undefined;
  }
  async login(email: string, value: string, code: string) {
    if (value.length < 14 || value.length > 200) return;
    return this.db.transaction(async (tx) => {
      const [a] = (
        await tx.query<{ id: string; name: string; password: string | null; email: string }>(
          "SELECT id,name,email,password FROM accounts WHERE email=$1 AND active FOR UPDATE",
          [email.trim().toLowerCase()],
        )
      ).rows;
      const hash = password(value, a?.password?.split(":")[0]);
      if (!a) return;
      if (code) {
        const r = await tx.query(
          "UPDATE accounts SET password=$3,invitation=NULL WHERE id=$1 AND invitation=$2 AND expires>now() AND password IS NULL RETURNING id",
          [a.id, digest(code), hash],
        );
        if (!r.rows.length) return;
        if (a.id !== "crm_owner") {
          if (!/^rep_[a-f0-9]{24}$/.test(a.id)) throw new Error();
          if (!(await tx.query("select 1 from pg_roles where rolname=$1", [a.id])).rows.length)
            await tx.exec("CREATE ROLE " + a.id + " NOLOGIN NOBYPASSRLS IN ROLE crm_team");
        }
        await tx.query(
          "INSERT INTO records(kind,id,data) VALUES('Users',$1,$2) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
          [a.id, JSON.stringify({ Name: a.name, Email: a.email, Active: "true", Role: a.id === "crm_owner" ? "admin" : "rep" })],
        );
      } else if (!a.password || !timingSafeEqual(Buffer.from(hash), Buffer.from(a.password))) return;
      return this.person(tx, a.id);
    });
  }
  async as<T>(id: string, work: (crm: PostgresCrm, tx: Transaction, p: Person) => Promise<T>) {
    return this.db.transaction(async (tx) => {
      const p = await this.person(tx, id);
      if (!p || !/^(crm_owner|rep_[a-f0-9]{24})$/.test(p.id)) throw new Error("Denied");
      await tx.exec("SET LOCAL ROLE " + p.id);
      return work(new PostgresCrm(tx, { logger }), tx, p);
    });
  }
  async brand() {
    return brandSchema.parse((await this.db.query<{ brand: Brand }>("SELECT brand FROM business")).rows[0]?.brand);
  }
  async backup(dir: string, date = new Date(), manual = false) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(
      dir,
      (manual
        ? date.toISOString().replaceAll(":", "-") + "-" + randomBytes(4).toString("hex")
        : date.toISOString().slice(0, 10)) + ".tar.gz",
    );
    if (!existsSync(file)) {
      const data = await this.db.dumpDataDir("gzip");
      writeFileSync(file + ".partial", Buffer.from(await data.arrayBuffer()), { mode: 0o600 });
      renameSync(file + ".partial", file);
    }
    return file;
  }
}
export async function restoreBusiness(file: string, dir: string) {
  if (existsSync(dir)) throw new Error("Use a new destination");
  const temp = dir + ".restore-" + randomBytes(6).toString("hex");
  const db = new PGlite(temp, { loadDataDir: new Blob([new Uint8Array(readFileSync(file))]) });
  try {
    await new Business(db).brand();
    await db.query("SELECT count(*) FROM records");
    await db.exec("CHECKPOINT");
  } finally {
    await db.close();
  }
  renameSync(temp, dir);
}
