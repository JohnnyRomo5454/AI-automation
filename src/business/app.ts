import { z } from "zod";
import { MODULE_NAMES } from "../client/index.ts";
import { invoiceTotal, normalizePhone, recordReply, isOptOut } from "../core/index.ts";
import { options, optionsSchema, engine, log, message, runJobs } from "./engine.ts";
import { importContacts, exportContacts } from "./import.ts";
import { page } from "./pages.ts";
import { type View, type Panel } from "../panel/server.ts";
import type { Business, Brand } from "./database.ts";

export class CompanyPanel implements Panel {
  readonly demo = false;
  get company() {
    return this.brand.name;
  }
  get logo() {
    return this.brand.logo;
  }
  get accent() {
    return this.brand.accent;
  }
  constructor(
    readonly app: Business,
    readonly brand: Brand,
  ) {}
  async authenticate(f: URLSearchParams) {
    return this.app.login(f.get("email") ?? "", f.get("password") ?? "", f.get("invite") ?? "");
  }
  async csv(user: string) {
    return this.app.as(user, (crm) => exportContacts(crm));
  }
  async render(v: View) {
    return this.app.as(v.user ?? "", (crm, tx, p) => page(crm, tx, p, v));
  }
  async change(v: View, f: URLSearchParams) {
    const get = (k: string) => f.get(k)?.trim() ?? "";
    const op = get("op"),
      id = get("id"),
      user = v.user ?? "";
    if (op === "deactivate") {
      await this.app.deactivate(user, id);
      return "/settings";
    }
    if (op === "invite") {
      const code = await this.app.invite(user, get("email"), get("name"));
      v.notify?.(code);
      return "/settings";
    }
    const key = z.uuid().parse(get("key"));
    return this.app.as(user, async (crm, tx, p) => {
      const boss = p.role === "owner";
      if (
        !boss &&
        !["create", "follow", "task", "done", "appointment", "status", "note", "deal", "stage", "reply", "control"].includes(op)
      )
        throw new Error();
      const once = await tx.query("insert into actions(key) values($1) on conflict do nothing", [key]);
      if (!once.affectedRows) return "/";
      const ownerId = boss && get("owner") ? get("owner") : p.id;
      if ((op === "import" || op === "create") && !(await crm.getUser(ownerId)).active) throw new Error();
      const text = () => z.string().trim().min(1).max(2000).parse(get("text"));
      const contactPath = "/clients?id=" + id;
      if (op === "import") {
        if (!v.file) throw new Error();
        const { added, skipped } = await importContacts(crm, v.file, ownerId);
        v.notify?.(v.en ? `Added ${added} · Skipped ${skipped}` : `Importados ${added} · Omitidos ${skipped}`);
        return "/clients";
      }
      if (op === "create") {
        const email = get("email") ? z.email().parse(get("email")) : undefined;
        const phone = normalizePhone(get("phone"));
        if ((!phone && !email) || (get("phone") && !phone)) throw new Error();
        const c = await crm.createContact({ firstName: text(), ownerId, email, phone, company: get("company") || undefined });
        return "/clients?id=" + c.id;
      }
      if (op === "assign") {
        const target = await crm.getUser(ownerId);
        if (!target.active) throw new Error();
        await crm.updateContact(id, { ownerId });
        const refs = [id];
        for (const lead of await crm.listLeads({ contactId: id })) {
          refs.push(lead.id);
          await crm.updateLead(lead.id, { ownerId });
        }
        for (const deal of await crm.listDeals({ contactId: id })) {
          refs.push(deal.id);
          await crm.updateDeal(deal.id, { ownerId });
        }
        for (const visit of await crm.listAppointments({ contactId: id })) await crm.updateAppointment(visit.id, { ownerId });
        for (const task of await crm.listTasks())
          if (task.target && refs.includes(task.target.id)) await crm.updateTask(task.id, { assigneeId: ownerId });
        await tx.query("update records set data=data where kind='Notes' and data->>'Record'=ANY($1::text[])", [refs]);
        return contactPath;
      }
      if (op === "follow") {
        const lead = await crm.getLead(id);
        if (lead.customFields.panel_follow === "cancel") throw new Error();
        const mode = z.enum(["pause", "resume", "cancel"]).parse(get("mode"));
        await crm.updateLead(id, { customFields: { panel_follow: mode === "resume" ? null : mode } });
        return "/clients?id=" + lead.contactId;
      }
      if (op === "done") {
        await crm.updateTask(id, { status: "done" });
        return "/tasks";
      }
      if (op === "status") {
        await crm.updateAppointment(id, {
          status: z.enum(["confirmed", "completed", "cancelled", "no_show"]).parse(get("status")),
        });
        return "/calendar";
      }
      if (op === "stage") {
        const stageId = get("stage");
        const d = await crm.updateDeal(id, { stageId });
        if (d.stageId === "Won" && boss) {
          const s = await options(tx);
          await engine(crm, tx, this.company, s, async (w) => {
            if (w.modules.invoices) await log(tx, "deal-to-invoice", (await w.modules.invoices.handleDeal(id)).status);
          });
        }
        return "/deals";
      }
      if (op === "paid") {
        const deal = await crm.getDeal(id);
        if (!deal.customFields.invoice_number) throw new Error();
        if (deal.customFields.payment_status !== "paid")
          await crm.updateDeal(id, {
            customFields: { payment_status: "paid", paid_amount: invoiceTotal(deal), paid_at: new Date().toISOString() },
          });
        return "/deals";
      }
      if (["settings", "job", "incoming", "whatsapp", "hours", "verify", "summary", "qualify"].includes(op)) {
        const s = await options(tx);
        if (op === "settings") {
          const config = Object.fromEntries(MODULE_NAMES.map((n) => [n, JSON.parse(get("config-" + n) || "{}") as unknown]));
          const next = optionsSchema.parse({
            enabled: MODULE_NAMES.filter((n) => f.has(n)),
            language: get("language"),
            start: get("start"),
            end: get("end"),
            zone: get("zone"),
            days: get("days").split(",").map(Number),
            config,
          });
          await engine(crm, tx, this.company, next, async () => {});
          await tx.query("update business set settings=$1", [JSON.stringify(next)]);
          // Revoke drafts even for employees whose inbox was open before the switch.
          if (s.enabled.some((n) => (n === "instant-reply" || n === "whatsapp-ai-bot") && !next.enabled.includes(n))) {
            for (const c of await crm.listContacts()) {
              const source = c.customFields.draft_source;
              if (c.customFields.draft && !next.enabled.some((n) => n === source))
                await crm.updateContact(c.id, { customFields: { draft: null } });
            }
          }
          for (const n of MODULE_NAMES) {
            if (
              next.enabled.includes(n) !== s.enabled.includes(n) ||
              JSON.stringify(next.config[n]) !== JSON.stringify(s.config[n] ?? {})
            )
              await log(tx, n, next.enabled.includes(n) ? "on" : "off");
          }
          return "/settings";
        }
        return engine(crm, tx, this.company, s, async (w) => {
          const m = w.modules;
          if (op === "job") {
            if (!w.jobs.some((j) => j.name === id)) throw new Error();
            await runJobs(crm, tx, w, s.zone, id);
            return "/modules";
          }
          if (op === "hours" && m.staffHours) {
            const result = await m.staffHours.handleMessage({ from: get("phone"), text: text() });
            v.notify?.(result.reply ?? result.status);
            await log(tx, "staff-hours", result.status);
            return "/modules";
          }
          if (op === "verify" && m.payments) {
            const result = await m.payments.verify({ dealId: id, receipt: { text: text() } });
            await log(tx, "payment-verification", result.decision);
            return "/deals";
          }
          if (op === "summary" && m.summaries) {
            const c = await crm.getContact(id);
            const result = await m.summaries.process({
              id: key,
              type: "email",
              target: { type: "contact", id: c.id },
              text: text(),
            });
            await log(tx, "conversation-summaries", result.status);
            return contactPath;
          }
          if (op === "qualify" && m.leadAgent) {
            const l = (await crm.listLeads({ contactId: id })).at(-1);
            if (!l) throw new Error();
            await log(tx, "ai-lead-agent", (await m.leadAgent.qualifyLead(l.id)).status);
            return contactPath;
          }
          let leadId: string | undefined;
          let draft = "";
          if (op === "whatsapp" && m.whatsAppBot) {
            const from = z
              .string()
              .regex(/^\+151255501\d\d$/)
              .parse(get("phone"));
            const [known] = await crm.listContacts({ phone: from });
            if (known?.customFields.human || known?.doNotContact) {
              leadId =
                (await crm.listLeads({ contactId: known.id })).at(-1)?.id ??
                (await crm.createLead({ contactId: known.id, ownerId: known.ownerId })).id;
              await recordReply(crm, leadId, { channel: "whatsapp", text: text() }, new Date());
            } else {
              const result = await m.whatsAppBot.handleMessage({ id: key, from, text: text(), name: get("name") });
              leadId = result.leadId;
              draft = result.reply ?? "";
              await log(tx, "whatsapp-ai-bot", result.status);
            }
          } else if (op === "incoming") {
            const email = z.email().parse(get("email"));
            const [known] = await crm.listContacts({ email });
            if (known) {
              leadId =
                (await crm.listLeads({ contactId: known.id })).at(-1)?.id ??
                (await crm.createLead({ contactId: known.id, ownerId: known.ownerId })).id;
              await recordReply(crm, leadId, { channel: "email", text: text() }, new Date());
            } else if (m.leadCapture) {
              const result = await m.leadCapture.capture({
                source: "email",
                externalId: key,
                email,
                firstName: get("name"),
                message: text(),
                extra: {},
              });
              if (result.status === "rejected") throw new Error();
              leadId = result.leadId;
              await log(tx, "lead-capture", result.status);
            }
          }
          if (!leadId) throw new Error();
          const l = await crm.getLead(leadId),
            c = await crm.getContact(l.contactId);
          const blocked = c.doNotContact || isOptOut(text());
          if (!blocked && !c.customFields.human && op === "incoming" && m.instantReply) {
            const proposed = await m.instantReply.proposeEmail(l, c, text());
            draft = proposed?.message.body ?? "";
            await log(tx, "instant-reply", proposed?.writtenBy ?? "review");
          }
          await message(tx, c, "in", text(), "in:" + key);
          await crm.updateContact(c.id, {
            doNotContact: blocked,
            customFields: {
              pending: !blocked,
              draft: blocked ? "" : draft,
              draft_source: op === "incoming" ? "instant-reply" : "whatsapp-ai-bot",
            },
          });
          await crm.updateLead(l.id, { customFields: { panel_waiting: !blocked } });
          return "/inbox?id=" + c.id;
        });
      }
      const c = await crm.getContact(id);
      if (op === "note") {
        await crm.createNote({ target: { type: "contact", id }, body: text(), authorId: p.id });
        return contactPath;
      }
      if (op === "task") {
        await crm.createTask({
          target: { type: "contact", id },
          title: text(),
          assigneeId: c.ownerId ?? p.id,
          dueAt: get("date") ? new Date(get("date") + "Z").toISOString() : undefined,
        });
        return "/tasks";
      }
      if (op === "appointment") {
        const start = new Date(get("date") + "Z");
        if (
          (await crm.listAppointments({ contactId: id })).some(
            (a) => a.startsAt === start.toISOString() && a.status !== "cancelled",
          )
        )
          throw new Error();
        await crm.createAppointment({
          contactId: id,
          title: text(),
          ownerId: c.ownerId,
          startsAt: start.toISOString(),
          endsAt: new Date(+start + 3600000).toISOString(),
        });
        return "/calendar";
      }
      if (op === "deal") {
        const [whole, part = ""] = z
          .string()
          .regex(/^\d{1,9}([.,]\d{1,2})?$/)
          .parse(get("amount"))
          .split(/[.,]/);
        const amount = Number(whole) * 100 + Number(part.padEnd(2, "0"));
        await crm.createDeal({ title: text(), contactId: id, ownerId: c.ownerId, amount: amount / 100, currency: "USD" });
        return "/deals";
      }
      if (op === "reply" || op === "control") {
        const human = get("mode") === "human";
        if (op === "reply") {
          const [latest] = (
            await tx.query<{ seq: string }>("select seq::text from messages where contact=$1 order by seq desc limit 1", [id])
          ).rows;
          if ((latest?.seq ?? "") !== get("version") || (!human && (!c.customFields.draft || c.customFields.human)))
            throw new Error();
          await message(tx, c, "out", text(), "reply:" + key);
        }
        await crm.updateContact(id, { customFields: { human, draft: null, ...(op === "reply" && { pending: false }) } });
        for (const lead of await crm.listLeads({ contactId: id }))
          await crm.updateLead(lead.id, {
            customFields: { panel_human: human, ...(op === "reply" && { panel_waiting: false }) },
          });
        return "/inbox?id=" + id;
      }
      throw new Error("Invalid operation");
    });
  }
}
