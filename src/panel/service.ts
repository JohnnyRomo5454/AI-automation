import { whatsAppPhone, type IncomingMessage } from "../../modulos/whatsapp-ai-bot/src/index.ts";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  Alerts,
  type LocalCrm,
  createLogger,
  draftProblem,
  isOptOut,
  whatsAppWindowOpen,
  recordReply,
  type AiAdapter,
  type Contact,
  type MessageChannel,
  type OutgoingMessage,
  type Lead,
} from "../core/index.ts";
import { MODULE_NAMES, isDue, type ClientConfig, type Env, type ModuleName } from "../client/index.ts";
import { wireModules, type Wired } from "../client/modules.ts";
import { moduleConfig } from "../client/config.ts";
import { parseConfig as followConfig, stateFields } from "../../modulos/follow-up/src/index.ts";
import {
  buildDocument,
  computeTotals,
  parseConfig as invoiceConfig,
  renderPdf,
} from "../../modulos/deal-to-invoice/src/index.ts";
import { businessHoursSchema } from "../core/index.ts";
import type { View } from "./server.ts";

export const stages = ["new", "contacted", "qualified", "converted", "unqualified"] as const;
export const quiet = createLogger({ sink: () => undefined });
const line = z.string().trim().min(1).max(2000);
export const incoming = z.object({
  id: z.string().min(1).max(200),
  email: z.email(),
  name: line.default("Cliente"),
  text: z.string().trim().min(1).max(20000),
});
type Settings = { weekdays: number[]; start: string; end: string; days: number[]; es: string; en: string; enabled: ModuleName[] };
type Options = {
  crm: LocalCrm;
  client: ClientConfig;
  ai: AiAdapter;
  demo: boolean;
  env: Env;
  email?: MessageChannel;
  whatsapp?: MessageChannel;
};
export class Desk {
  readonly crm: LocalCrm;
  readonly db: LocalCrm["db"];
  readonly demo: boolean;
  readonly company: string;
  readonly options: Options;
  settings: Settings;
  wired: Wired;
  #tail = Promise.resolve();
  #commit?: () => void;
  #rollback?: () => void;
  #outgoing: { id: string; channel: MessageChannel; message: OutgoingMessage }[] = [];
  #background: Promise<unknown>[] = [];
  constructor(options: Options) {
    this.options = options;
    const { crm, client, demo } = options;
    this.crm = crm;
    this.db = crm.db;
    this.demo = demo;
    this.company = client.company;
    const follow = followConfig(moduleConfig(client, "follow-up"));
    const stored = this.get("config");
    this.settings = stored
      ? (JSON.parse(stored) as Settings)
      : {
          weekdays: client.businessHours.days,
          start: client.businessHours.start,
          end: client.businessHours.end,
          days: follow.sequences.new ?? [1, 3, 7],
          es: follow.templates.es.followUp.body,
          en: follow.templates.en.followUp.body,
          enabled: MODULE_NAMES.filter((n) => client.modules[n]?.enabled),
        };
    this.settings.weekdays ??= client.businessHours.days;
    this.wired = this.build(this.settings);
  }
  get(key: string) {
    return this.db.prepare("SELECT value FROM settings WHERE name=?").get(key)?.value as string | undefined;
  }
  set(key: string, value: string) {
    this.db.prepare("INSERT OR REPLACE INTO settings VALUES(?,?)").run(key, value);
  }
  on(name: ModuleName) {
    return this.settings.enabled.includes(name);
  }
  build(s: Settings) {
    const { client: base, ai, env } = this.options;
    const client = structuredClone(base);
    client.businessHours = businessHoursSchema.parse({ ...base.businessHours, days: s.weekdays, start: s.start, end: s.end });
    client.startDate ??= new Date().toISOString().slice(0, 10);
    for (const name of MODULE_NAMES) {
      const item = (client.modules[name] ??= { enabled: false, config: {} });
      item.enabled = s.enabled.includes(name);
    }
    // A report is read in the panel. Never route an internal report to a customer.
    const weekly = client.modules["weekly-report"]!;
    weekly.config = { ...weekly.config, emailTo: [], chat: false, ai: { enabled: false } };
    if (s.enabled.includes("whatsapp-ai-bot")) {
      const instant = client.modules["instant-reply"]!;
      instant.config = { ...instant.config, rules: { sources: ["email", "web_form"] } };
    }
    const follow = client.modules["follow-up"]!;
    const cfg = followConfig({ ...moduleConfig(client, "follow-up"), sequences: { new: s.days, contacted: s.days } });
    for (const lang of ["es", "en"] as const) cfg.templates[lang].followUp.body = s[lang];
    cfg.ai.enabled = false;
    if (this.demo) cfg.sending.onlyInBusinessHours = false;
    follow.config = cfg;
    client.modules["deal-to-invoice"]!.config = { ...client.modules["deal-to-invoice"]!.config, send: "review" };
    const channel = (name: "email" | "whatsapp"): MessageChannel => ({
      name,
      send: async (message) => {
        const contacts = await this.crm.listContacts(name === "email" ? { email: message.to } : { phone: message.to });
        const c = contacts[0];
        if (!c || contacts.length !== 1 || c.customFields.panel_human || c.customFields.panel_waiting) throw new Error("Review");
        return this.send(c, message, name);
      },
    });
    return wireModules({
      client,
      crm: this.crm,
      ai,
      env,
      logger: quiet,
      now: () => new Date(),
      reviewReplies: true,
      email: channel("email"),
      whatsapp: this.demo || this.options.whatsapp ? channel("whatsapp") : undefined,
      alerts: new Alerts({
        channels: [
          {
            name: "desk",
            send: async (a) => {
              await this.crm.createTask({ title: a.title, description: a.message, priority: "high" });
            },
          },
        ],
      }),
      background: (work) => {
        this.#background.push(work.catch(() => undefined));
      },
    });
  }
  serial<T>(work: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(work);
    this.#tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
  // Commit the deduplication key and CRM changes together before crossing a network boundary.
  write(key: string, work: () => Promise<string>) {
    return this.serial(async () => {
      this.db.exec("BEGIN IMMEDIATE");
      let path = "/";
      this.#commit = undefined;
      this.#rollback = undefined;
      this.#outgoing = [];
      this.#background = [];
      try {
        if (this.db.prepare("INSERT OR IGNORE INTO operations(id) VALUES(?)").run(key).changes) path = await work();
        await Promise.all(this.#background);
        this.db.exec("COMMIT");
      } catch (e) {
        await Promise.all(this.#background);
        this.db.exec("ROLLBACK");
        this.finish(false);
        throw e;
      }
      this.finish(true);
      for (const { id, channel, message } of this.#outgoing) {
        try {
          await channel.send(message);
          this.db.prepare("UPDATE messages SET state='ok' WHERE delivery=?").run(id);
        } catch {
          /* Uncertain delivery remains visible. Never retry blindly. */
        }
      }
      return path;
    });
  }
  private finish(ok: boolean) {
    if (ok) this.#commit?.();
    else this.#rollback?.();
  }
  async send(c: Contact, message: OutgoingMessage, name: "email" | "whatsapp" = "email") {
    const id = message.idempotencyKey;
    if (!id || c.doNotContact) throw new Error("Blocked");
    const channel = this.options[name];
    const offline = this.demo || !!this.options.client.testMode;
    if (!offline && !channel) throw new Error("Channel unavailable");
    const result = this.db
      .prepare("INSERT OR IGNORE INTO messages(contact,kind,body,delivery,state) VALUES(?,'out',?,?,?)")
      .run(c.id, message.body, id, offline ? "ok" : "uncertain");
    if (result.changes && !offline && channel) this.#outgoing.push({ id, channel, message });
    return { id };
  }
  messages(id: string) {
    return this.db.prepare("SELECT * FROM messages WHERE contact=? ORDER BY id").all(id) as unknown as {
      id: number;
      kind: string;
      body: string;
      stamp: string;
      state: string;
    }[];
  }
  whatsApp(message: IncomingMessage) {
    return this.write("wa:" + message.id, async () => {
      const phone = whatsAppPhone(message.from);
      if (!phone) throw new Error();
      const [known] = await this.crm.listContacts({ phone });
      const text = message.text ?? "(media)";
      let leadId: string | undefined;
      const bot = this.wired.modules.whatsAppBot;
      let draft = "";
      if (bot && !known?.customFields.panel_human && !known?.doNotContact) {
        const result = await bot.handleMessage(message);
        leadId = result.leadId;
        draft = result.reply ?? "";
      }
      if (!leadId) {
        leadId = known ? (await this.crm.listLeads({ contactId: known.id })).at(-1)?.id : undefined;
        if (!leadId) {
          const result = await this.wired.modules.leadCapture?.capture({
            source: "whatsapp",
            externalId: message.id,
            phone,
            firstName: message.name ?? "Cliente",
            message: text,
            extra: {},
          });
          if (!result || result.status === "rejected") throw new Error();
          leadId = result.leadId;
        }
        await recordReply(this.crm, leadId, { channel: "whatsapp", text }, message.at ?? new Date());
      }
      const l = await this.crm.getLead(leadId),
        c = await this.crm.getContact(l.contactId);
      const waiting = !c.doNotContact && !isOptOut(text);
      await this.crm.updateContact(c.id, { doNotContact: !waiting, customFields: { panel_waiting: waiting } });
      this.db.prepare("INSERT INTO messages(contact,kind,body) VALUES(?,'in',?)").run(c.id, text);
      await this.crm.updateLead(l.id, {
        customFields: {
          panel_channel: "whatsapp",
          panel_waiting: waiting,
          panel_draft: waiting && !draftProblem(draft) ? draft : "",
        },
      });
      return "/";
    });
  }

  receive(input: unknown) {
    const { id, email, name, text } = incoming.parse(input);
    return this.write("mail:" + id, async () => {
      const [found] = await this.crm.listContacts({ email });
      let lead = found ? (await this.crm.listLeads({ contactId: found.id })).at(-1) : undefined;
      if (lead) await recordReply(this.crm, lead.id, { channel: "email", text }, new Date());
      else {
        const capture = await this.wired.modules.leadCapture?.capture({
          source: "email",
          externalId: id,
          email,
          firstName: name,
          message: text,
          extra: {},
        });
        if (!capture || capture.status === "rejected") throw new Error("Cannot capture");
        lead = await this.crm.getLead(capture.leadId);
      }
      const c = await this.crm.getContact(lead.contactId);
      const blocked = c.doNotContact || isOptOut(text);
      const waiting = !blocked;
      await this.crm.updateContact(c.id, { doNotContact: blocked, customFields: { panel_waiting: waiting } });
      this.db.prepare("INSERT INTO messages(contact,kind,body) VALUES(?,'in',?)").run(c.id, text);
      const proposal =
        waiting && !c.customFields.panel_human
          ? await this.wired.modules.instantReply?.proposeEmail(lead, c, text.slice(0, 2000)).catch(() => undefined)
          : undefined;
      await this.crm.updateLead(lead.id, {
        customFields: {
          panel_channel: "email",
          panel_waiting: waiting,
          panel_draft: proposal?.message.body ?? "",
          panel_writer: proposal?.writtenBy ?? null,
        },
      });
      return "/inbox?id=" + lead.id;
    });
  }
  async tick() {
    for (const job of this.wired.jobs) {
      const key = "job:" + job.name;
      const last = this.get(key);
      const now = new Date();
      if (isDue(job.schedule, last ? new Date(last) : undefined, now, this.options.client.businessHours.timezone)) {
        await this.write(key + now.toISOString(), async () => {
          if (this.wired.jobs.includes(job) && this.get(key) === last) {
            await job.run();
            this.set(key, now.toISOString());
          }
          return "/";
        });
      }
    }
  }
  async invoice(c: Contact, lead: Lead, title: string, amount: string, date: string, en: boolean) {
    if (!this.on("deal-to-invoice") || !/^\d{1,9}([.,]\d{1,2})?$/.test(amount)) throw new Error();
    const [whole, part = ""] = amount.split(/[.,]/);
    const cents = Number(whole) * 100 + Number(part.padEnd(2, "0"));
    if (!cents) throw new Error();
    const config = invoiceConfig(moduleConfig(this.options.client, "deal-to-invoice"));
    const issuedAt = new Date(),
      dueAt = new Date(z.iso.date().parse(date) + "T23:59:59Z");
    const currency = "USD";
    const totals = computeTotals(cents / 100, currency, config);
    const seq = this.db.prepare("INSERT INTO documents DEFAULT VALUES RETURNING id").get();
    const number = config.numbering.invoicePrefix + String(Number(seq?.id) + config.numbering.start - 1);
    const pdf = await renderPdf(
      buildDocument(
        {
          type: "invoice",
          title,
          number,
          issuedAt,
          dueAt,
          currency,
          totals,
          language: en ? "en" : "es",
          customer: { name: c.firstName, email: c.email },
        },
        config,
      ),
      issuedAt,
    );
    const deal = await this.crm.createDeal({
      contactId: c.id,
      leadId: lead.id,
      stageId: "Won",
      title,
      currency,
      amount: cents / 100,
      customFields: {
        invoice_number: number,
        invoice_issued_at: issuedAt.toISOString(),
        invoice_due_at: dueAt.toISOString(),
        invoice_total: totals.total,
      },
    });
    this.db.prepare("UPDATE documents SET deal=?,pdf=? WHERE id=?").run(deal.id, pdf, Number(seq?.id));
    await this.crm.updateLead(lead.id, { status: "converted" });
  }
  async change({ role, en }: View, f: URLSearchParams) {
    const get = (k: string) => f.get(k) ?? "";
    const op = get("op"),
      key = z.uuid().parse(get("key"));
    if (["settings", "invoice", "paid", "simulate", "advance"].includes(op) && role !== "owner") throw new Error();
    if (op === "simulate" && this.demo)
      return this.receive({ id: key, email: get("email"), name: get("name"), text: get("text") });
    return this.write("form:" + key, async () => {
      if (op === "create") {
        const email = z.email().parse(get("email"));
        const [found] = await this.crm.listContacts({ email });
        const c = found ?? (await this.crm.createContact({ firstName: line.parse(get("name")), email }));
        const [current] = await this.crm.listLeads({ contactId: c.id });
        const l =
          current ?? (await this.crm.createLead({ contactId: c.id, source: "panel", customFields: { panel_follow: "pause" } }));
        return "/clients?id=" + l.id;
      }
      if (op === "settings") {
        if (!/^\d+(, *\d+)*$/.test(get("days")) || !/^\d(, *\d)*$/.test(get("weekdays"))) throw new Error();
        const s = {
          enabled: MODULE_NAMES.filter((n) => f.has(n)),
          weekdays: get("weekdays").split(",").map(Number),
          start: get("start"),
          end: get("end"),
          days: get("days").split(",").map(Number),
          es: line.parse(get("es")),
          en: line.parse(get("en")),
        };
        const next = this.build(s);
        try {
          this.set("config", JSON.stringify(s));
        } catch (e) {
          next.stop();
          throw e;
        }
        this.#commit = () => {
          this.wired.stop();
          this.wired = next;
          this.settings = s;
        };
        this.#rollback = () => next.stop();
        return "/settings";
      }
      if (op === "done") {
        const task = await this.crm.getTask(get("task"));
        if (role !== "owner" && (!task.target || task.target.type === "deal")) throw new Error();
        await this.crm.updateTask(get("task"), { status: "done" });
        return "/";
      }
      if (op === "paid") {
        const deal = await this.crm.getDeal(get("deal"));
        if (!deal.customFields.invoice_number) throw new Error();
        if (deal.customFields.payment_status !== "paid")
          await this.crm.updateDeal(deal.id, {
            customFields: {
              payment_status: "paid",
              paid_amount: deal.customFields.invoice_total ?? deal.amount,
              paid_at: new Date().toISOString(),
            },
          });
        return "/billing";
      }
      const lead = await this.crm.getLead(get("id")),
        c = await this.crm.getContact(lead.contactId);
      const target = { type: "lead" as const, id: lead.id };
      const text = () => line.parse(get("text"));
      const card = "/clients?id=" + lead.id;
      if (op === "note") await this.crm.createNote({ target, authorId: role, body: text() });
      else if (op === "task") await this.crm.createTask({ target, title: text() });
      else if (op === "stage") await this.crm.updateLead(lead.id, { status: z.enum(stages).parse(get("stage")) });
      else if (op === "appointment" && this.on("appointments")) {
        const start = new Date(get("date") + "Z");
        const startsAt = start.toISOString();
        if (!(await this.crm.listAppointments({ contactId: c.id })).some((a) => a.startsAt === startsAt))
          await this.crm.createAppointment({
            contactId: c.id,
            title: text(),
            startsAt,
            endsAt: new Date(+start + 3600000).toISOString(),
          });
      } else if (op === "invoice") {
        await this.invoice(c, lead, text(), get("amount"), get("due"), en);
        return "/billing";
      } else if (["pause", "resume", "cancel"].includes(op)) {
        if (lead.customFields.panel_follow === "cancel") throw new Error();
        await this.crm.updateLead(lead.id, { customFields: { panel_follow: op === "resume" ? null : op } });
        return "/follow";
      } else if (op === "advance" && this.demo && this.wired.modules.followUp) {
        const since = new Date(Date.now() - 86400000 * this.settings.days[0]! - 1000).toISOString();
        if (
          lead.customFields.panel_advanced ||
          lead.customFields.panel_waiting ||
          lead.customFields.panel_human ||
          lead.customFields.panel_follow ||
          c.doNotContact
        )
          throw new Error();
        await this.crm.updateLead(lead.id, {
          customFields: { ...stateFields({ status: lead.status, since, step: 0 }), panel_advanced: true },
        });
        await this.wired.modules.followUp.tick();
      } else if (["take", "release", "manual", "approve"].includes(op)) {
        const human = op === "take" || op === "manual";
        const reply = op === "manual" || op === "approve";
        if (reply) {
          const wa = lead.customFields.panel_channel === "whatsapp";
          const to = wa ? c.phone : c.email;
          if (wa && !whatsAppWindowOpen(lead, new Date())) throw new Error();
          if (!to || c.doNotContact || String(this.messages(c.id).at(-1)?.id) !== get("version")) throw new Error();
          if (
            op === "approve" &&
            (!this.on(wa ? "whatsapp-ai-bot" : "instant-reply") || c.customFields.panel_human || !lead.customFields.panel_draft)
          )
            throw new Error();
          await this.send(
            c,
            { body: text(), subject: this.company, to, idempotencyKey: "reply:" + key },
            wa ? "whatsapp" : "email",
          );
        }
        const fields = { panel_human: human, ...(reply && { panel_waiting: false }), panel_draft: null };
        await this.crm.updateContact(c.id, { customFields: fields });
        await this.crm.updateLead(lead.id, {
          customFields: fields,
          ...(reply && lead.status === "new" && { status: "contacted" }),
        });
        return "/inbox?id=" + lead.id;
      } else throw new Error();
      return card;
    });
  }
}
export const requestKey = () => randomUUID();
