import { CompanyPanel } from "../src/business/app.ts";
import { message, usage, engine, optionsSchema, runJobs } from "../src/business/engine.ts";
import { MODULE_NAMES } from "../src/client/index.ts";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { PostgresCrm, createCrm } from "../src/core/index.ts";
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
  await db.exec("TRUNCATE messages,monthly,history; DELETE FROM records WHERE kind NOT IN ('Users','Stages')");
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
const panel = new CompanyPanel(app, { name: "Olivo", accent: "#112233" });
const view = (user: string, path = "/") => ({
  role: "owner" as const,
  user,
  en: false,
  url: new URL(path, "https://olivo.test"),
});
const action = (op: string, data: Record<string, string> = {}) => new URLSearchParams({ op, key: randomUUID(), ...data });

it("only exports assigned contacts, deduplicates formatted phones, rolls back malformed imports", async () => {
  const file = new File(
    ["Name,Email,Phone\n=Ana,ana@demo.test,5125550101\nBen,ANA@demo.test,\nCain,,(512) 555-0101"],
    "data.csv",
  );
  for (let i = 0; i < 2; i++) await panel.change({ ...view(owner), file }, action("import", { owner: a }));
  expect(await panel.csv(a)).toContain("'=Ana");
  expect(await panel.csv(b)).not.toContain("ana@demo.test");
  expect(await app.as(owner, (c) => c.listContacts())).toHaveLength(1);
  await expect(panel.change({ ...view(b), file }, action("import"))).rejects.toThrow();
  await expect(
    panel.change({ ...view(owner), file: new File(["Nombre,Email\nAna,x"], "bad.csv") }, action("import")),
  ).rejects.toThrow();
});
it("uses the signed-in principal, rejects forged roles and duplicate/stale replies", async () => {
  const create = action("create", { text: "Laura", owner: b, email: "laura@example.test" });
  const path = await panel.change(view(a), create);
  await panel.change(view(a), create);
  const id = path.split("=")[1]!;
  expect(await app.as(a, (c) => c.listContacts())).toHaveLength(1);
  await expect(panel.render(view(b, path))).rejects.toThrow();
  await expect(panel.change(view(b), action("task", { id, text: "forged" }))).rejects.toThrow();
  await expect(panel.change(view(a), action("job", { id: "crm-cleanup" }))).rejects.toThrow();
  const reply = action("reply", { mode: "human", id, text: "Welcome" });
  await Promise.all([panel.change(view(a), reply), panel.change(view(a), reply)]);
  await expect(panel.change(view(a), action("reply", { id, mode: "human", text: "Again" }))).rejects.toThrow();
  expect(await app.as(a, (_, tx) => usage(tx))).toBe(1);
  expect(await app.as(b, (_, tx) => tx.query("select * from messages").then((r) => r.rows))).toEqual([]);
});
it("warns at 400, counts a key once and blocks the 501st outbound message in SQL", async () => {
  const c = await app.as(a, (crm) => crm.createContact({ firstName: "Ana", ownerId: a }));
  const insert = (start: number, end: number) =>
    app.as(a, (_, tx) =>
      tx.query(
        "insert into messages(delivery,contact,direction,body) select n::text,$1,'out','Hi' from generate_series($2::int,$3::int) n",
        [c.id, start, end],
      ),
    );
  await insert(1, 400);
  expect(await panel.render(view(a))).toContain("Aviso de consumo");
  await insert(401, 500);
  await app.as(a, async (_, tx) => {
    expect(await message(tx, c, "out", "Hi", "500")).toBe(false);
    await message(tx, c, "in", "Thanks", "in");
  });
  await expect(insert(501, 501)).rejects.toThrow();
  expect(await panel.render(view(a))).toContain("Límite alcanzado");
  expect(await app.as(owner, (_, tx) => usage(tx))).toBe(500);
});
it("captures an incoming message once, drafts locally, respects a subsequent opt-out", async () => {
  const form = action("incoming", { text: "Hola", name: "Ana", email: "ana@example.test" });
  const path = await panel.change(view(owner), form);
  await panel.change(view(owner), form);
  expect(await panel.render(view(owner, path))).toContain("Aprobar y enviar");
  await panel.change(view(owner), action("incoming", { text: "BAJA", email: "ana@example.test" }));
  expect(await panel.render(view(owner, path))).toContain("Baja");
  expect(await app.as(owner, (_, tx) => usage(tx))).toBe(0);
});
it("runs scheduled modules, stores the invoice and payment", async () => {
  const path = await panel.change(view(owner), action("create", { text: "Ivy", email: "ivy@example.test" }));
  const id = path.split("=")[1]!;
  await panel.change(view(owner), action("deal", { text: "Roof", amount: "29.09", id }));
  const [deal] = await app.as(owner, (c) => c.listDeals());
  await panel.change(view(owner), action("stage", { id: deal!.id, stage: "Won" }));
  const pdf = await panel.render(view(owner, "/pdf?id=" + deal!.id));
  expect(pdf.toString().slice(0, 4)).toBe("%PDF");
  expect(await panel.render(view(owner, "/tasks"))).not.toContain("crm-doc-");
  await expect(panel.render(view(a, "/pdf?id=" + deal!.id))).rejects.toThrow();
  await panel.change(view(owner), action("paid", { id: deal!.id }));
  expect((await app.as(owner, (c) => c.getDeal(deal!.id))).customFields.paid_amount).toBe(29.09);
  await app.as(owner, (crm, tx) =>
    engine(crm, tx, "Olivo", optionsSchema.parse({ enabled: MODULE_NAMES }), async (w) => {
      expect(Object.keys(w.modules)).toHaveLength(15);
      for (const j of w.jobs) await runJobs(crm, tx, w, "UTC", j.name);
    }),
  );
}, 20000);
it("moves related records without leaving the previous employee access", async () => {
  const c = await app.as(a, (crm) => crm.createContact({ firstName: "Sara", ownerId: a }));
  await app.as(a, async (crm, tx) => {
    const target = { type: "contact" as const, id: c.id };
    await crm.createNote({ target, body: "Test", authorId: a });
    await crm.createTask({ target, title: "Test", assigneeId: a });
    await message(tx, c, "in", "Test", "transfer");
  });
  await expect(panel.change(view(a), action("assign", { id: c.id, owner: b }))).rejects.toThrow();
  await panel.change(view(owner), action("assign", { id: c.id, owner: b }));
  for (const [id, n] of [
    [a, 0],
    [b, 1],
  ] as const)
    await app.as(id, async (crm, tx) => {
      expect(await crm.listContacts()).toHaveLength(n);
      expect(await crm.listTasks()).toHaveLength(n);
      expect((await tx.query("select * from records where kind='Notes'")).rows).toHaveLength(n);
      expect((await tx.query("select * from messages")).rows).toHaveLength(n);
    });
});
it("can replace an expired invitation, deactivate an account and reject its previous session", async () => {
  const email = "eve@olivo.test";
  const old = await app.invite(owner, email, "Eve");
  await db.query("update accounts set expires=now()-interval '1 day' where email=$1", [email]);
  expect(await app.login(email, secret, old)).toBeUndefined();
  const eve = await app.login(email, secret, await app.invite(owner, email, "Eve"));
  await expect(app.deactivate(a, eve!.id)).rejects.toThrow();
  await app.deactivate(owner, eve!.id);
  await expect(panel.render(view(eve!.id))).rejects.toThrow();
  expect(await app.login(email, secret, "")).toBeUndefined();
});
it("manual backup includes changes made after the first automatic copy", async () => {
  const dir = mkdtempSync(join(tmpdir(), "manual-pg-"));
  const early = await app.backup(dir);
  await app.as(a, (crm) => crm.createContact({ firstName: "After", ownerId: a }));
  const fresh = await app.backup(dir, new Date(), true);
  expect(fresh).not.toBe(early);
  await restoreBusiness(fresh, join(dir, "copy"));
  const restored = new Business(new PGlite(join(dir, "copy")));
  try {
    expect(await restored.as(a, (crm) => crm.listContacts())).toMatchObject([{ firstName: "After" }]);
  } finally {
    await restored.db.close();
  }
}, 60000);
it("requires a transaction when selecting PostgreSQL and retains row policies", async () => {
  const env = { CRM_PROVIDER: "postgres" };
  expect(() => createCrm({ env })).toThrow();
  await app.as(a, async (_, tx) => {
    const crm = createCrm({ env, postgres: tx });
    expect(crm).toBeInstanceOf(PostgresCrm);
    await crm.createContact({ firstName: "Laura", ownerId: a });
  });
  expect(await app.as(b, (crm) => crm.listContacts())).toHaveLength(0);
});

it("revokes open proposals when the owner disables the source module", async () => {
  const path = await panel.change(view(owner), action("incoming", { text: "Hola", name: "Ana", email: "ana@demo.test" }));
  const id = path.split("=")[1]!;
  const version = (await db.query<{ seq: string }>("select seq::text from messages")).rows[0]!.seq;
  expect(await panel.render(view(owner, path))).toContain("Aprobar y enviar");
  await panel.change(
    view(owner),
    action("settings", { language: "es", start: "08:00", end: "17:00", zone: "UTC", days: "1,3", "lead-capture": "on" }),
  );
  expect(await panel.render(view(owner, path))).not.toContain("Aprobar y enviar");
  await expect(panel.change(view(owner), action("reply", { id, version, mode: "approve", text: "Hola" }))).rejects.toThrow();
  expect(await app.as(owner, (_, tx) => usage(tx))).toBe(0);
});
