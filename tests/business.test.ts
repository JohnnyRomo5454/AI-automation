import { CompanyPanel } from "../src/business/app.ts";
import { message, usage, engine, optionsSchema, runJobs } from "../src/business/engine.ts";
import { MODULE_NAMES } from "../src/client/index.ts";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { PostgresCrm, createCrm } from "../src/core/index.ts";
import { Business, restoreBusiness } from "../src/business/database.ts";
import { crmContract } from "./core/crm/contract.ts";

import { hosted } from "../src/business/hosted.ts";
const port = process.env.TEST_EPHEMERAL_PG_PORT;
const database = process.env.TEST_EPHEMERAL_PG_DB;
if (port && !/^test_[a-f0-9]{20}$/.test(database ?? "")) throw new Error("Disposable database required");
const address = "postgresql://operator@127.0.0.1:" + Number(port) + "/" + database;
const db = port ? await hosted(address, "olivo") : new PGlite();
const app = new Business(db);
const secret = randomUUID();
const owner = "crm_owner";
let a: string, b: string;
beforeAll(async () => {
  const code = await app.install({ name: "Olivo", accent: "#175249" }, "owner@olivo.test", "America/Chicago");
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
afterAll(async () => {
  await db.close();
  if (port) await expect(hosted(address, "other")).rejects.toThrow("Wrong tenant");
}, 30000);
beforeEach(async () => {
  await db.exec("TRUNCATE messages,monthly,history; DELETE FROM records WHERE kind NOT IN ('Users','Stages')");
});
it("4 installs the selected business time zone for both roles", async () => {
  for (const id of [a, owner])
    expect(await app.as(id, async (_, tx) => (await tx.query("select zone from panel_zone")).rows)).toEqual([
      { zone: "America/Chicago" },
    ]);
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
  it.skipIf(!!port)(
    "restores credentials, rows and isolation on disk",
    async () => {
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
    },
    60000,
  );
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
it.skipIf(!!port)(
  "manual backup includes changes made after the first automatic copy",
  async () => {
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
  },
  60000,
);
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

describe("delivery regressions", () => {
  beforeEach(async () => {
    await db.exec("UPDATE business SET settings='{}'");
  });
  const create = async () =>
    (await panel.change(view(a), action("create", { text: "Test", email: "test@olivo.test" }))).split("=")[1]!;
  it("1 resumes a stopped installation with a stale PID", async () => {
    const { writeFileSync } = await import("node:fs");
    const dir = mkdtempSync(join(tmpdir(), "pid-"));
    const lock = join(dir, "running.lock");
    writeFileSync(lock, "2147483646");
    const { acquire } = await import("../src/business/lock.ts");
    const release = acquire(lock);
    expect(() => acquire(lock)).toThrow();
    release();
  });
  it("2 recovers staff, rotates their password and invalidates old credentials", async () => {
    const email = "reset@olivo.test";
    const u = await app.login(email, secret, await app.invite(owner, email, "Em"));
    await app.deactivate(owner, u!.id);
    await expect(app.recover(a, u!.id)).rejects.toThrow();
    const code = await app.recover(owner, u!.id);
    const next = randomUUID();
    expect(await app.login(email, next, code)).toBeTruthy();
    await app.changePassword(u!.id, next, secret);
    expect(await app.login(email, next, "")).toBeUndefined();
    expect(await app.login(email, secret, "")).toBeTruthy();
  });
  it("3 edits and archives all four entities with RLS", async () => {
    const id = await create();
    for (const [op, kind] of [
      ["task", "Tasks"],
      ["deal", "Deals"],
      ["appointment", "Appointments"],
      ["create", "Contacts"],
    ] as const) {
      if (op !== "create")
        await panel.change(view(a), action(op, { text: "Before", id, amount: "52", date: "2029-05-04T10:30" }));
      const key = (await db.query<{ id: string }>("select id from records where kind=$1", [kind])).rows[0]!.id;
      const edit = action("edit", {
        kind,
        id: key,
        text: "After",
        email: "after@olivo.test",
        amount: "21",
        date: "2029-05-05T12:00",
      });
      await expect(panel.change(view(b), edit)).rejects.toThrow();
      await panel.change(view(a), edit);
      expect((await db.query<{ d: string }>("select data::text as d from records where id=$1", [key])).rows[0]?.d).toContain(
        "After",
      );
      await panel.change(view(a), action("archive", { kind, id: key }));
      const visible = await app.as(a, async (c) => {
        const list = {
          Tasks: () => c.listTasks(),
          Appointments: () => c.listAppointments(),
          Deals: () => c.listDeals(),
          Contacts: () => c.listContacts(),
        };
        return (await list[kind]()).length;
      });
      expect(visible).toBe(0);
    }
  });
  it("4 saves local time and duration, rejects DST gaps and folds", async () => {
    const id = await create();
    await db.exec(`update business set settings='{"zone":"America/New_York"}'`);
    const book = (date: string) => panel.change(view(a), action("appointment", { id, text: "Visit", date, duration: "45" }));
    await book("2027-01-10T10:00");
    expect(await app.as(a, (c) => c.listAppointments())).toMatchObject([
      { startsAt: "2027-01-10T15:00:00.000Z", endsAt: "2027-01-10T15:45:00.000Z" },
    ]);
    for (const date of ["2027-03-14T02:30", "2027-11-07T01:30"]) await expect(book(date)).rejects.toThrow();
  });
  it("5 invoices staff wins exactly once", async () => {
    await panel.change(view(a), action("deal", { text: "Visit", id: await create(), amount: "35" }));
    const [d] = await app.as(a, (c) => c.listDeals());
    for (let i = 0; i < 2; i++) await panel.change(view(a), action("stage", { id: d!.id, stage: "Won" }));
    expect((await app.as(a, (c) => c.getDeal(d!.id))).customFields.invoice_number).toBeTruthy();
  });
  it("6 five bad logins do not lock out a different account", async () => {
    const { panelServer } = await import("../src/panel/server.ts");
    const server = panelServer(panel, "http://127.0.0.1:4381");
    await new Promise<void>((resolve) => server.listen(4381, "127.0.0.1", resolve));
    try {
      const login = async (email: string) =>
        (
          await fetch("http://127.0.0.1:4381/login", {
            method: "POST",
            redirect: "manual",
            headers: { origin: "http://127.0.0.1:4381", "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ email, password: secret }),
          })
        ).status;
      for (let i = 0; i < 5; i++) expect(await login("missing@demo.test")).toBe(401);
      expect(await login("missing@demo.test")).toBe(429);
      expect(await login("owner@olivo.test")).toBe(303);
    } finally {
      server.close();
    }
  });
  it("7 accepts grouped USD and reports the field", async () => {
    const id = await create();
    const save = (amount: string) => panel.change(view(a), action("deal", { text: "Visit", id, amount }));
    await save("1,500");
    expect((await app.as(a, (c) => c.listDeals()))[0]?.amount).toBe(1500);
    await expect(save("1,20.3")).rejects.toThrow(/importe/i);
  });
  it("8 accepts international formatting outside the sample area", async () => {
    await db.exec(`update business set settings='{"enabled":["lead-capture","appointments","whatsapp-ai-bot"]}'`);
    await panel.change(view(owner), action("whatsapp", { phone: "+1 (212) 555-0145", text: "Hola", name: "Em" }));
    expect(await app.as(owner, (c) => c.listContacts())).toMatchObject([{ phone: "+12125550145" }]);
  });
  it("9 previews mixed rows before saving valid ones", async () => {
    const file = new File(["Name,Email\nTest,bad\nEm,em@demo.test"], "contact.csv");
    let preview = "";
    await panel.change(
      {
        ...view(owner),
        file,
        notify: (t) => {
          preview = t;
        },
      },
      action("preview"),
    );
    expect(preview).toContain("2");
    expect(await app.as(owner, (c) => c.listContacts())).toHaveLength(0);
    await panel.change({ ...view(owner), file }, action("import"));
    expect(await app.as(owner, (c) => c.listContacts())).toHaveLength(1);
  });
  it("10 has a compact menu and no raw configuration or pricing", async () => {
    const html = await panel.render(view(owner, "/settings"));
    expect(html).not.toMatch(/JSON|US\$349/);
    expect(html).toContain("mobile-menu");
  });
});

import { createHmac, randomBytes } from "node:crypto";
import { Webhook } from "svix";
import { liveService } from "../src/business/live.ts";
import { DatabaseSync } from "node:sqlite";
import { Ledger, reservation, MAX_INPUT_BYTES, MAX_OUTPUT_TOKENS, NANOS_PER_CENT } from "../src/business/ledger.ts";
const environment = () => ({
  PANEL_MODE: "live",
  OPENAI_API_KEY: randomUUID(),
  RESEND_API_KEY: randomUUID(),
  RESEND_FROM: "team@olivo.test",
  RESEND_WEBHOOK_SECRET: "whsec_" + randomBytes(32).toString("base64"),
  WA_PHONE_ID: "12345",
  WA_ACCESS_TOKEN: randomUUID(),
  WA_APP_SECRET: randomUUID(),
  WA_VERIFY_TOKEN: randomUUID(),
});
describe("signed providers with recorded responses", () => {
  const url = new URL("https://olivo.test/hooks/resend");
  const env = environment();
  const emailId = randomUUID();
  const event = JSON.stringify({
    type: "email.received",
    data: { email_id: emailId, from: "Ana <visitor@olivo.test>", to: [env.RESEND_FROM] },
  });
  const sign = (body: string) => {
    const now = new Date(),
      id = randomUUID();
    return {
      "svix-id": id,
      "svix-timestamp": String(Math.floor(now.getTime() / 1000)),
      "svix-signature": new Webhook(env.RESEND_WEBHOOK_SECRET).sign(id, now, body),
    };
  };
  const ledger = new Ledger(":memory:");
  const requests: string[] = [];
  const models: string[] = [];
  const recorded: typeof fetch = async (input, init) => {
    const path = new URL(typeof input === "string" || input instanceof URL ? input : input.url).pathname;
    requests.push(path);
    if (path.startsWith("/emails/receiving/")) return Response.json({ text: "I would like to book a visit" });
    if (path === "/v1/responses") {
      if (typeof init?.body !== "string") throw new Error();
      const body = JSON.parse(init.body) as {
        prompt_cache_key: string;
        store: boolean;
        max_output_tokens: number;
        model: string;
        text?: { format: { name: string } };
      };
      expect(body.prompt_cache_key).toBeTruthy();
      expect(body.store).toBe(false);
      expect(body.max_output_tokens).toBeLessThanOrEqual(800);
      models.push(body.model);
      const answer =
        body.text?.format.name === "classify"
          ? { label: "warm", confidence: 0.9, reason: "Interested" }
          : body.text?.format.name === "draft"
            ? { subject: "Visit", body: "Thank you. When can we talk?" }
            : { summary: "Visit requested." };
      return Response.json({
        status: "completed",
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(answer) }] }],
        usage: { input_tokens: 155, output_tokens: 20, input_tokens_details: { cached_tokens: 100, cache_write_tokens: 20 } },
      });
    }
    if (path === "/emails") return Response.json({ id: randomUUID() });
    if (path.endsWith("/messages")) return Response.json({ messages: [{ id: "wamid.test" }] });
    throw new Error("Unrecorded");
  };
  beforeEach(async () => {
    requests.length = 0;
    models.length = 0;
    await db.exec("UPDATE business SET settings='{}'");
    app.live = liveService(env, ledger, "Olivo", recorded);
  });
  afterEach(() => {
    app.live = undefined;
  });
  it("requires all keys, signatures and the intended mailbox, refuses the simulator in live mode", async () => {
    expect(liveService({ ...env, WA_APP_SECRET: "" }, ledger, "Olivo", recorded)).toBeUndefined();
    expect(liveService({ ...env, PANEL_MODE: "test" }, ledger, "Olivo", recorded)).toBeUndefined();
    await expect(panel.webhook(url, sign(event), event + " ")).rejects.toThrow();
    const other = event.replace(env.RESEND_FROM, "else@olivo.test");
    await expect(panel.webhook(url, sign(other), other)).rejects.toThrow();
    await expect(panel.change(view(owner), action("incoming", { email: "visitor@olivo.test", text: "Hello" }))).rejects.toThrow();
    expect(requests).toEqual([]);
  });
  it("delivers after approval only once despite two signed notices and repeated clicks", async () => {
    await Promise.all([panel.webhook(url, sign(event), event), panel.webhook(url, sign(event), event)]);
    expect(models).toEqual(["gpt-6-luna", "gpt-6.2-sol"]);
    expect(requests).not.toContain("/emails");
    const [c] = await app.as(owner, (crm) => crm.listContacts());
    expect(c?.customFields.draft).toBe("Thank you. When can we talk?");
    const version = (await db.query<{ seq: string }>("select seq::text from messages")).rows[0]!.seq;
    const f = action("reply", { id: c!.id, version, mode: "approve", text: "Thank you." });
    await Promise.all([panel.change(view(owner), f), panel.change(view(owner), f)]);
    expect(requests.filter((p) => p === "/emails")).toHaveLength(1);
    expect(String(await panel.render(view(owner, "/reports")))).toContain("gpt-6.2-sol");
    expect(String(await panel.render(view(a, "/reports")))).not.toContain("gpt-6.2-sol");
  });

  const target = new URL("https://olivo.test/hooks/whatsapp");
  const deliver = (text: string, id: string, age = 0, number = env.WA_PHONE_ID) => {
    const raw = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: number },
                messages: [
                  {
                    id,
                    from: "15125550107",
                    timestamp: String(Math.floor(Date.now() / 1000) - age),
                    type: "text",
                    text: { body: text },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    return panel.webhook(
      target,
      { "x-hub-signature-256": "sha256=" + createHmac("sha256", env.WA_APP_SECRET).update(raw).digest("hex") },
      raw,
    );
  };

  it.each([
    ["email", true],
    ["whatsapp", true],
    ["email", false],
    ["whatsapp", false],
  ] as const)("1 restores archived %s for manual review, opt-out=%s", async (channel, blocked) => {
    await db.exec(
      `update business set settings='{"autoReply":true,"enabled":["lead-capture","instant-reply","appointments","whatsapp-ai-bot"]}'`,
    );
    const c = await app.as(a, (crm) =>
      crm.createContact({
        firstName: "Ana",
        email: "visitor@olivo.test",
        phone: "+15125550107",
        ownerId: a,
        doNotContact: blocked,
      }),
    );
    await panel.change(view(a), action("archive", { kind: "Contacts", id: c.id }));
    const key = randomUUID();
    const body = event.replace(emailId, key);
    const incoming = () =>
      channel === "email" ? panel.webhook(url, sign(body), body) : deliver("I would like to book a visit", key);
    await incoming();
    await incoming();
    const contacts = await app.as(a, (crm) => crm.listContacts());
    expect(contacts).toMatchObject([
      { id: c.id, ownerId: a, doNotContact: blocked, customFields: { human: true, pending: true } },
    ]);
    expect(await app.as(b, (crm) => crm.listContacts())).toEqual([]);
    expect(await panel.render(view(a, "/inbox"))).toContain("Revisión pendiente");
    expect(await panel.render(view(a, "/inbox?id=" + c.id))).toContain("I would like to book a visit");
    expect((await db.query("select contact,direction,channel from messages")).rows).toEqual([
      { contact: c.id, direction: "in", channel },
    ]);
    expect(requests.filter((path) => !path.startsWith("/emails/receiving/"))).toEqual([]);
    if (blocked) {
      const version = (await db.query<{ seq: string }>("select seq::text from messages")).rows[0]!.seq;
      await expect(panel.change(view(a), action("reply", { id: c.id, mode: "human", version, text: "Hola" }))).rejects.toThrow();
      await panel.change(view(a), action("reviewed", { id: c.id, version }));
      expect(await app.as(a, (crm) => crm.getContact(c.id))).toMatchObject({
        doNotContact: true,
        customFields: { pending: false },
      });
    }
  });
  it("5 treats a list removal request as an immediate stop, even with automatic replies", async () => {
    await db.exec(
      `update business set settings='{"autoReply":true,"enabled":["lead-capture","appointments","whatsapp-ai-bot"]}'`,
    );
    await deliver("quiero que me quiten de su lista", randomUUID());
    expect(await app.as(owner, (crm) => crm.listContacts())).toMatchObject([{ doNotContact: true }]);
    expect(requests).toEqual([]);
  });
  it("2 charges standard Sol rates for normal, cached, cache write and output tokens", async () => {
    const book = new Ledger(":memory:");
    const ai = book.ai(env.OPENAI_API_KEY, randomUUID(), optionsSchema.parse({}), recorded, () => {});
    await ai.draft({ purpose: "lead_reply", language: "en", context: { name: "Ana" } });
    expect(models).toEqual(["gpt-6.2-sol"]);
    expect(book.report()).toMatchObject([{ operation: "draft", nanodollars: 35 * 2000 + 100 * 100 + 20 * 2500 + 20 * 10000 }]);
    book.db.close();
  });
  it("3 funds 500 classifications and replies and keeps fractions of a cent", async () => {
    const book = new Ledger(":memory:");
    const defaults = optionsSchema.parse({});
    for (let i = 0; i < 500; i++) {
      const ai = book.ai(env.OPENAI_API_KEY, "hook:" + i, defaults, recorded, () => {});
      await ai.classify({ text: "Visit", labels: ["warm", "cold"] });
      await ai.draft({ purpose: "lead_reply", language: "en", context: { name: "Ana" } });
    }
    expect(models).toHaveLength(1000);
    const worst =
      reservation("gpt-6-luna", MAX_INPUT_BYTES, MAX_OUTPUT_TOKENS) +
      reservation("gpt-6.2-sol", MAX_INPUT_BYTES, MAX_OUTPUT_TOKENS);
    expect(defaults.monthly * NANOS_PER_CENT).toBeGreaterThanOrEqual(worst * 500);
    expect(defaults.daily * NANOS_PER_CENT).toBeGreaterThanOrEqual(worst * 50);
    expect(book.totals().monthly).toBe((330000 + 17000) * 500);
    expect(book.totals().daily).toBe(book.totals().monthly);
    book.db.close();
  }, 30000);
  it("checks Meta signatures and number, deduplicates, blocks old windows and opt-outs", async () => {
    await expect(panel.webhook(target, {}, "{}")).rejects.toThrow();
    await expect(deliver("Hola", "one", 0, "987")).rejects.toThrow();
    const reply = async () => {
      const [m] = (
        await db.query<{ contact: string; seq: string }>(
          "select contact,seq::text from messages order by messages.seq desc limit 1",
        )
      ).rows;
      return panel.change(view(owner), action("reply", { id: m!.contact, version: m!.seq, mode: "human", text: "Hola" }));
    };
    await deliver("Hola", "one", 90000);
    await reply();
    expect(requests).toEqual([]);
    await deliver("Hola", "two");
    await deliver("Hola", "two");
    await reply();
    expect(requests.filter((x) => x.endsWith("/messages"))).toHaveLength(1);
    await deliver("STOP", "three");
    await expect(reply()).rejects.toThrow();
    expect(requests.filter((x) => x.endsWith("/messages"))).toHaveLength(1);
    expect((await db.query("select 1 from messages where direction='in'")).rows).toHaveLength(3);
  });
  it("holds the budget before fetch and never spends twice even on rollback, loop, concurrent requests or lost response", async () => {
    const book = new Ledger(":memory:");
    let calls = 0,
      blocked = 0;
    const model = (event: string, daily = 100, monthly = 100) =>
      book.ai(
        env.OPENAI_API_KEY,
        event,
        { daily, monthly },
        async (url, init) => {
          calls++;
          expect(book.totals().daily).toBeGreaterThan(0);
          if (event === "lost") throw new Error();
          return recorded(url, init);
        },
        () => blocked++,
      );
    const input = { text: "Visit requested today." };
    const work = () => model("repeat").summarize(input);
    expect((await Promise.allSettled([work(), work()])).filter((x) => x.status === "fulfilled")).toHaveLength(1);
    await expect(work()).rejects.toThrow();
    // A short summary now fits within a cent. A draft reservation still exceeds it.
    const draft = { purpose: "lead_reply", language: "en" as const, context: { name: "Ana" } };
    await expect(model("cap", 1).draft(draft)).rejects.toThrow();
    await expect(model("cap", 100, 1).draft(draft)).rejects.toThrow();
    expect(calls).toBe(1);
    for (let n = 0; n < 2; n++) await expect(model("lost").summarize(input)).rejects.toThrow();
    expect(calls).toBe(2);
    for (let n = 0; n < 6; n++)
      await model("loop")
        .summarize({ text: "Visit " + n })
        .catch(() => {});
    expect(calls).toBe(6);
    expect(blocked).toBeGreaterThanOrEqual(6);
    expect(book.report()[0]?.model).toBe("gpt-6-luna");
    book.db.close();
  });
  it("allows opt-in automation and hands off on a zero budget", async () => {
    await db.exec(`update business set settings='{"autoReply":true}'`);
    const send = async () => {
      const data = event.replace(emailId, randomUUID());
      await panel.webhook(url, sign(data), data);
    };
    await send();
    expect(requests.filter((p) => p === "/emails")).toHaveLength(1);
    await db.exec(`update business set settings='{"autoReply":true,"daily":0}'`);
    await send();
    expect(models).toEqual(["gpt-6-luna", "gpt-6.2-sol"]);
    expect(requests.filter((p) => p === "/emails")).toHaveLength(1);
    expect((await app.as(owner, (crm) => crm.listContacts()))[0]?.customFields.human).toBe(true);
    expect(String(await panel.render(view(owner)))).toContain("80 %");
  });
});
import { saveExternal, loadExternal } from "../src/business/backup.ts";
import { existsSync, readFileSync } from "node:fs";

it("rotates authenticated external copies and restores data, identity, counters and RLS without replay", async () => {
  const dir = mkdtempSync(join(tmpdir(), "offsite-"));
  const key = randomBytes(32).toString("base64");
  const book = new Ledger(":memory:");
  const contact = await app.as(a, (crm) => crm.createContact({ firstName: "Rescue", ownerId: a, email: "copy@olivo.test" }));
  await app.as(a, (_, tx) => message(tx, contact, "out", "Example", randomUUID()));
  await db.query("update messages set state='queued'");
  await db.query("insert into documents values($1,$2) on conflict do nothing", ["sample-copy", Buffer.from("pdf")]);
  await book
    .ai(
      secret,
      "lost",
      { daily: 100, monthly: 100 },
      async () => {
        throw new Error();
      },
      () => {},
    )
    .summarize({ text: "Visit" })
    .catch(() => {});
  const backup = (d: number) => saveExternal(app, book, "olivo", dir, key, new Date(Date.UTC(2026, 4, d)), false, 2);
  const first = await backup(1);
  expect(await backup(1)).toEqual(first);
  const second = await backup(2);
  const third = await backup(3);
  expect(existsSync(first)).toBe(false);
  expect(existsSync(second)).toBe(true);
  expect(readFileSync(third).includes("copy@olivo.test")).toBe(false);
  const target = new Business(
    port
      ? await hosted(
          "postgresql://operator@127.0.0.1:" + Number(process.env.TEST_EPHEMERAL_RESTORE_PORT) + "/" + database,
          "olivo",
        )
      : new PGlite(),
  );
  const restored = new Ledger(":memory:");
  try {
    await expect(loadExternal(target, restored, "other", third, key)).rejects.toThrow();
    await expect(loadExternal(target, restored, "olivo", third, randomBytes(32).toString("base64"))).rejects.toThrow();
    await loadExternal(target, restored, "olivo", third, key);
    await expect(loadExternal(target, restored, "olivo", third, key)).rejects.toThrow();
    expect(restored.totals()).toEqual(book.totals());
    expect(restored.id).toBe(book.id);
    expect((await target.login("Ana@olivo.test", secret, ""))?.id).toBe(a);
    expect(await target.as(b, (crm) => crm.listContacts())).toEqual([]);
    expect(await target.as(a, (crm) => crm.listContacts())).toHaveLength(1);
    expect((await target.db.query("select state from messages")).rows).toEqual([{ state: "uncertain" }]);
    expect(await target.as(a, (_, tx) => usage(tx))).toBe(1);
    expect((await target.db.query("select encode(pdf,'hex') as data from documents where number='sample-copy'")).rows).toEqual([
      { data: "706466" },
    ]);
    await target.as(a, (_, tx) => message(tx, contact, "out", "After", randomUUID()));
    expect(await target.as(a, (_, tx) => usage(tx))).toBe(2);
  } finally {
    await target.db.close();
    restored.db.close();
    book.db.close();
  }
}, 60000);
it.runIf(!!port)("rejects a second session on the same cluster", async () => {
  await expect(hosted(address, "other")).rejects.toThrow("Already in use");
});
it("keeps opted-out addresses reserved and stops child automation after archiving a contact", async () => {
  const c = await app.as(a, (crm) =>
    crm.createContact({ ownerId: a, firstName: "Ana", email: "old@demo.test", doNotContact: true }),
  );
  await expect(
    panel.change(view(a), action("edit", { kind: "Contacts", id: c.id, email: "other@demo.test", text: "Ana" })),
  ).rejects.toThrow();
  await app.as(a, (crm) => crm.createLead({ contactId: c.id, ownerId: a }));
  await panel.change(view(a), action("archive", { kind: "Contacts", id: c.id }));
  expect(await app.as(owner, (crm) => crm.listLeads())).toHaveLength(0);
});
it("rechecks queued deliveries, isolates ambiguous sends and refuses to replay after timeout", async () => {
  const env = environment();
  const ledger = new Ledger(":memory:");
  let calls = 0;
  app.live = liveService(env, ledger, "Olivo", async () => {
    calls++;
    throw new Error("timeout");
  });
  try {
    const c = await app.as(a, (crm) => crm.createContact({ firstName: "Ana", email: "delivery@demo.test", ownerId: a }));
    await app.as(a, (_, tx) => message(tx, c, "out", "One", "manual-timeout"));
    await app.write(async () => {});
    await app.write(async () => {});
    expect(calls).toBe(1);
    expect((await db.query("select state from messages")).rows).toEqual([{ state: "uncertain" }]);
    await app.as(a, (_, tx) => message(tx, c, "out", "Two", "manual-suppressed"));
    await app.as(a, (crm) => crm.updateContact(c.id, { doNotContact: true }));
    await app.write(async () => {});
    expect(calls).toBe(1);
    expect((await db.query("select state from messages where delivery='manual-suppressed'")).rows).toEqual([
      { state: "blocked" },
    ]);
  } finally {
    app.live = undefined;
    ledger.db.close();
  }
});
it("skips an archived address without losing valid imports or undoing the opt-out", async () => {
  const c = await app.as(owner, (crm) =>
    crm.createContact({ firstName: "Olivo", email: "archived@demo.test", doNotContact: true }),
  );
  await panel.change(view(owner), action("archive", { kind: "Contacts", id: c.id }));
  const file = new File(["Name,Email\nOlivo,archived@demo.test\nAna,new@demo.test"], "contacts.csv");
  let preview = "";
  await panel.change(
    {
      ...view(owner),
      file,
      notify: (text) => {
        preview = text;
      },
    },
    action("preview"),
  );
  expect(preview).toContain("Duplicado");
  await panel.change({ ...view(owner), file }, action("import"));
  expect(await app.as(owner, (crm) => crm.listContacts())).toMatchObject([{ firstName: "Ana" }]);
});

it("3 migrates old ledger files and backups once without dropping pending charges", () => {
  const file = join(mkdtempSync(join(tmpdir(), "old-spend-")), "usage.sqlite");
  const old = new DatabaseSync(file);
  old.exec(
    "create table charges(id text primary key,event text,day text,operation text,model text,cents integer,input integer,output integer,pending integer)",
  );
  old.exec("insert into charges values('old','e',date('now'),'draft','legacy',3,0,0,1)");
  const rows = old.prepare("select * from charges").all();
  old.close();
  for (let pass = 0; pass < 3; pass++) {
    const book = new Ledger(pass === 2 ? ":memory:" : file);
    if (pass === 2) book.restore({ id: randomUUID(), rows });
    expect(book.report()).toMatchObject([{ nanodollars: 30000000, pending: 1 }]);
    expect(book.totals().monthly).toBe(30000000);
    book.db.close();
  }
});
