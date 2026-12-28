import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { PostgresCrm } from "../src/core/index.ts";
import { Business, restoreBusiness } from "../src/business/database.ts";
import { crmContract } from "./core/crm/contract.ts";

const db = new PGlite();
const app = new Business(db);
const secret = randomUUID();
const owner = "crm_owner";
let a: string, b: string;
beforeAll(async () => {
  const code = await app.install({ name: "Olivo", accent: "#175249" }, "owner@olivo.test");
  expect(await app.login("owner@olivo.test", secret, "bad")).toBeUndefined();
  expect((await app.login("owner@olivo.test", secret, code))?.role).toBe("owner");
  expect(await app.login("owner@olivo.test", secret, code)).toBeUndefined();
  async function add(name: string) {
    const email = name + "@olivo.test";
    return (await app.login(email, secret, await app.invite(owner, email, name)))!.id;
  }
  a = await add("Ana");
  b = await add("Ben");
}, 60000);
afterAll(async () => db.close(), 30000);
beforeEach(async () => {
  await db.exec("DELETE FROM records WHERE kind NOT IN ('Users','Stages')");
});
crmContract("postgres", () => {
  let time = Date.parse("2026-01-05T10:00:00Z");
  return { crm: new PostgresCrm(db, { now: () => new Date(time) }), advance: (n: number) => void (time += n), missing: "nope" };
});
describe("RLS", () => {
  it("isolates raw queries, parent references, updates and invitations", async () => {
    const contact = await app.as(a, (crm) => crm.createContact({ firstName: "Ana", ownerId: a }));
    await app.as(a, (crm) => crm.createTask({ title: "Visit", target: { type: "contact", id: contact.id } }));
    expect(await app.as(b, (crm) => crm.listTasks())).toEqual([]);
    await app.as(b, async (crm, tx) => {
      expect(await crm.listContacts()).toEqual([]);
      expect((await tx.query("select * from records where id=$1", [contact.id])).rows).toEqual([]);
      expect((await tx.query("update records set data='{}' where id=$1 returning id", [contact.id])).rows).toEqual([]);
    });
    await expect(
      app.as(b, (_, tx) =>
        tx.query("INSERT INTO records(kind,id,data) VALUES('Contacts','fake',$1)", [JSON.stringify({ Owner: a })]),
      ),
    ).rejects.toThrow();
    await expect(
      app.as(b, (_, tx) =>
        tx.query("INSERT INTO records(kind,id,data) VALUES('Tasks','fake',$1)", [
          JSON.stringify({ About: "contact", Record: contact.id }),
        ]),
      ),
    ).rejects.toThrow();
    await expect(app.as(b, (_, tx) => tx.query("select * from accounts"))).rejects.toThrow();
    await expect(app.invite(a, "unauthorized@olivo.test", "X")).rejects.toThrow();
    expect(await app.as(owner, (crm) => crm.listContacts())).toHaveLength(1);
  });
  it("restores credentials, rows and isolation on disk", async () => {
    const dir = mkdtempSync(join(tmpdir(), "olivo-pg-"));
    await app.as(a, (crm) => crm.createContact({ firstName: "Test", ownerId: a }));
    const file = await app.backup(dir);
    const target = join(dir, "pg");
    await restoreBusiness(file, target);
    await expect(restoreBusiness(file, target)).rejects.toThrow();
    const copy = new Business(new PGlite(target));
    try {
      expect((await copy.login("Ana@olivo.test", secret, ""))?.id).toBe(a);
      expect(await copy.as(a, (crm) => crm.listContacts())).toHaveLength(1);
      expect(await copy.as(b, (crm) => crm.listContacts())).toEqual([]);
    } finally {
      await copy.db.close();
    }
  }, 60000);
});
