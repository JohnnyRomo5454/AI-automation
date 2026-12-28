import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { describe, it, expect, vi } from "vitest";
import { LocalCrm, MockAi, restore } from "../src/core/index.ts";
import { parseClient } from "../src/client/index.ts";
import { Dashboard } from "../src/panel/views.ts";
import { panelServer, type View } from "../src/panel/server.ts";

const view = (path = "/", staff = false): View => ({
  url: new URL(path, "http://127.0.0.1"),
  role: staff ? "staff" : "owner",
  en: false,
});
const mail = { id: "one", email: "sara@olivo.test", name: "Sara", text: "Hola" };
const form = (op: string, fields: Record<string, string> = {}) => new URLSearchParams({ op, key: randomUUID(), ...fields });
const file = () => join(mkdtempSync(join(tmpdir(), "panel-")), "crm.sqlite");
function setup(path = ":memory:", demo = true) {
  const send = vi.fn(async () => ({ id: "one" }));
  const crm = new LocalCrm(path);
  const ai = new MockAi();
  const client = parseClient({
    company: "Olivo",
    businessHours: { timezone: "UTC" },
    modules: {
      "lead-capture": {},
      "instant-reply": {},
      "follow-up": {},
      "deal-to-invoice": {},
      appointments: {},
      "weekly-report": {},
    },
  });
  const desk = new Dashboard({ crm, ai, client, demo, env: {}, email: { name: "email", send } });
  return { crm, ai, desk, send };
}

describe.runIf(process.getBuiltinModule("node:sqlite"))("panel", () => {
  it("rejects anonymous requests, cross-origin writes, expired sessions and password guessing", async () => {
    const { desk } = setup(":memory:", false);
    const owner = randomUUID(),
      staff = randomUUID();
    const origin = "https://panel.example.test";
    const server = panelServer(desk, origin, { owner, staff });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error();
    const { request } = await import("node:http");
    const call = (path: string, body?: URLSearchParams, cookie = "", source = origin) =>
      new Promise<{ code: number; cookie: string }>((resolve) => {
        const req = request(
          {
            hostname: "127.0.0.1",
            port: address.port,
            path,
            method: body ? "POST" : "GET",
            headers: { host: "panel.example.test", origin: source, cookie, "content-type": "application/x-www-form-urlencoded" },
          },
          (res) => {
            res.resume();
            resolve({ code: res.statusCode!, cookie: res.headers["set-cookie"]?.[0] ?? "" });
          },
        );
        req.end(body?.toString());
      });
    try {
      expect((await call("/billing")).code).toBe(401);
      const login = new URLSearchParams({ password: staff, role: "staff" });
      expect((await call("/login", login, "", "https://other.test")).code).toBe(403);
      const { cookie } = await call("/login", login);
      expect(cookie).toMatch(/HttpOnly.*SameSite=Strict.*Secure/);
      const sid = cookie.split(";")[0]!;
      expect((await call("/clients", undefined, sid)).code).toBe(200);
      expect((await call("/settings", undefined, sid)).code).toBe(403);
      expect((await call("/logout", form("logout"), sid)).code).toBe(303);
      expect((await call("/clients", undefined, sid)).code).toBe(401);
      const second = await call("/login", login);
      vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3601000);
      expect((await call("/clients", undefined, second.cookie.split(";")[0])).code).toBe(401);
      vi.restoreAllMocks();
      for (let i = 0; i < 5; i++) expect((await call("/login", new URLSearchParams())).code).toBe(401);
      expect((await call("/login", login)).code).toBe(429);
    } finally {
      vi.restoreAllMocks();
      server.close();
    }
  });
  it("rejects direct staff writes and reads", async () => {
    const { desk } = setup();
    for (const op of ["settings", "invoice", "paid", "simulate", "advance"])
      await expect(desk.change(view("/", true), form(op))).rejects.toThrow();
    for (const path of ["/pdf", "/billing", "/week", "/settings", "/test"])
      await expect(desk.render(view(path, true))).rejects.toThrow();
  });
  it("persists webhook and reply keys across a restart even after an uncertain delivery", async () => {
    const path = file();
    const { desk, crm, send } = setup(path, false);
    send.mockRejectedValueOnce(new Error());
    await Promise.all([desk.receive(mail), desk.receive(mail)]);
    const [l] = await crm.listLeads();
    const reply = form("approve", { id: l!.id, text: "Hola", version: "1" });
    await Promise.all([desk.change(view(), reply), desk.change(view(), reply)]);
    expect(send).toHaveBeenCalledTimes(1);
    crm.close();
    const after = setup(path, false);
    await after.desk.receive(mail);
    await after.desk.change(view(), reply);
    expect(after.send).not.toHaveBeenCalled();
    expect(after.desk.messages(l!.contactId)).toMatchObject([{ kind: "in" }, { kind: "out", state: "uncertain" }]);
    after.crm.close();
  });
  it("blocks stale drafts after takeover and all messages after opt-out", async () => {
    const { desk, crm, send } = setup(":memory:", false);
    await desk.receive(mail);
    const { id, contactId } = (await crm.listLeads())[0]!;
    await desk.change(view(), form("take", { id }));
    await expect(desk.change(view(), form("approve", { id, version: "1", text: "Hi" }))).rejects.toThrow();
    await desk.receive({ ...mail, id: "two", text: "Hola otra vez" });
    expect((await crm.getLead(id)).customFields.panel_draft).toBe("");
    await desk.receive({ ...mail, id: "three", text: "BAJA" });
    await expect(desk.change(view(), form("manual", { id, version: "3", text: "Hi" }))).rejects.toThrow();
    expect((await crm.getContact(contactId)).doNotContact).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });
  it("does not send demo messages or trust invented amounts or HTML", async () => {
    const { desk, crm, ai, send } = setup();
    vi.spyOn(ai, "draft").mockResolvedValue({ body: "$100 USD" });
    await desk.receive({ ...mail, text: "<script>alert(1)</script>" });
    const l = (await crm.listLeads())[0]!;
    expect(l.customFields.panel_draft).not.toContain("$100");
    expect(await desk.render(view("/inbox?id=" + l.id))).not.toContain("<script>");
    await desk.change(view(), form("manual", { id: l.id, version: "1", text: "Hi" }));
    expect(send).not.toHaveBeenCalled();
  });
  it("uses only the selected client, rolls back failures and restores the paid PDF with exact cents", async () => {
    const { desk, crm } = setup(file());
    await desk.receive(mail);
    await desk.receive({ ...mail, id: "two", email: "ana@example.test" });
    const id = (await crm.listLeads())[1]!.id;
    const html = String(await desk.render(view("/billing")));
    expect(html.match(/name="id"/g)).toHaveLength(1);
    const fields = { id, amount: "0.29", text: "Test", due: "2020-01-01" };
    await expect(desk.change(view(), form("invoice", { ...fields, amount: "0.291" }))).rejects.toThrow();
    const invoice = form("invoice", fields);
    await desk.change(view(), invoice);
    await desk.change(view(), invoice);
    const [d] = await crm.listDeals();
    expect(d).toMatchObject({ leadId: id, amount: 0.29 });
    const payment = form("paid", { deal: d!.id });
    await desk.change(view(), payment);
    await desk.change(view(), payment);
    const path = file();
    restore(crm.backup(), path);
    const after = setup(path);
    expect(await after.crm.listDeals()).toMatchObject([{ customFields: { paid_amount: 0.29, payment_status: "paid" } }]);
    expect(String(await after.desk.render(view("/pdf?id=" + d!.id))).slice(0, 4)).toBe("%PDF");
    crm.close();
    after.crm.close();
  });
  it("isolates daily copies of two databases in the same directory", () => {
    const path = file(),
      a = setup(path),
      b = setup(path + "2");
    expect(a.crm.backup()).not.toBe(b.crm.backup());
    a.crm.close();
    b.crm.close();
  });
  it("recovers committed rows and rejects a torn operation after abrupt process exit", async () => {
    const path = file();
    const run = spawnSync(process.execPath, [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      `
    import {LocalCrm} from "./src/core/index.ts";
    const crm=new LocalCrm(process.argv[1]);
    await crm.createContact({firstName:"Saved"});
    crm.db.exec("BEGIN IMMEDIATE");
    await crm.createContact({firstName:"Incomplete"});
    process.exit(23);`,
      path,
    ]);
    expect(run.status).toBe(23);
    const crm = new LocalCrm(path);
    expect(await crm.listContacts()).toMatchObject([{ firstName: "Saved" }]);
    crm.close();
  });
});

describe.runIf(process.getBuiltinModule("node:sqlite"))("panel module integration", () => {
  it("keeps WhatsApp proposals local until approved, deduplicates the webhook and honors STOP", async () => {
    const send = vi.fn(async () => ({ id: "one" }));
    const crm = new LocalCrm(":memory:");
    const client = parseClient({
      company: "Olivo",
      channels: ["whatsapp"],
      businessHours: { timezone: "UTC" },
      modules: { "lead-capture": {}, appointments: {}, "whatsapp-ai-bot": {} },
    });
    const desk = new Dashboard({ crm, client, env: {}, ai: new MockAi(), demo: false, whatsapp: { name: "whatsapp", send } });
    const message = { from: "15125550100", id: "m1", name: "Laura", text: "Hello" };
    await desk.whatsApp(message);
    await desk.whatsApp(message);
    const lead = (await crm.listLeads())[0]!;
    expect(lead.customFields.panel_draft).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
    expect(desk.messages(lead.contactId)).toHaveLength(1);
    await desk.change(view(), form("approve", { id: lead.id, version: "1", text: "Welcome" }));
    expect(send).toHaveBeenCalledTimes(1);
    await desk.whatsApp({ ...message, id: "m2", text: "STOP" });
    expect((await crm.getContact(lead.contactId)).doNotContact).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("accepts a settings change once and restores it on restart", async () => {
    const path = file(),
      { desk, crm } = setup(path);
    const settings = form("settings", {
      weekdays: "1,2",
      days: "2,5",
      start: "08:30",
      end: "15:00",
      es: "Hola",
      en: "Hi",
      "lead-capture": "on",
      "follow-up": "on",
    });
    await desk.change(view(), settings);
    await expect(
      desk.change(view(), form("settings", { ...Object.fromEntries(settings), key: randomUUID(), days: "2,1" })),
    ).rejects.toThrow();
    crm.close();
    const after = setup(path);
    expect(after.desk.settings).toMatchObject({ weekdays: [1, 2], days: [2, 5], es: "Hola", start: "08:30" });
    expect(after.desk.wired.modules.instantReply).toBeUndefined();
    after.crm.close();
  });
  it("pause and cancel survive a follow-up tick, even on a new stage", async () => {
    const { desk, crm } = setup();
    await desk.receive(mail);
    const { id } = (await crm.listLeads())[0]!;
    await desk.change(view(), form("approve", { id, version: "1", text: "Hello" }));
    await desk.change(view(), form("pause", { id }));
    await expect(desk.change(view(), form("advance", { id }))).rejects.toThrow();
    await desk.change(view(), form("resume", { id }));
    await desk.change(view(), form("cancel", { id }));
    await desk.change(view(), form("stage", { id, stage: "new" }));
    await desk.wired.modules.followUp!.tick();
    expect((await crm.getLead(id)).customFields.follow_up_status).toBeUndefined();
    await expect(desk.change(view(), form("resume", { id }))).rejects.toThrow();
  });
});
