import { contexts } from "./live.ts";
import type { IncomingHttpHeaders } from "node:http";
import { businessZone, instant, dollars, FieldError } from "./fields.ts";
import { z } from "zod";
import { MODULE_NAMES } from "../client/index.ts";
import { PostgresCrm, invoiceTotal, normalizePhone, recordReply, isOptOut } from "../core/index.ts";
import { usage, settingsFields, options, optionsSchema, engine, log, message, runJobs } from "./engine.ts";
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
  async valid(id: string, epoch: number) {
    return (await this.app.person(this.app.db, id))?.epoch === epoch;
  }
  async csv(user: string) {
    return this.app.as(user, (crm) => exportContacts(crm));
  }
  async render(v: View) {
    return this.app.as(v.user ?? "", (crm, tx, p) => page(crm, tx, p, v));
  }
  async webhook(url: URL, headers: IncomingHttpHeaders, raw: string) {
    if (!this.app.live) throw new Error("Offline");
    return this.app.live.receive(url, headers, raw, (f) =>
      this.app.write(() => this.apply({ user: "crm_owner", role: "owner", en: false, url }, f, true)),
    );
  }
  async change(v: View, f: URLSearchParams) {
    return this.app.write(() => this.apply(v, f, false));
  }
  private async apply(v: View, f: URLSearchParams, signed: boolean) {
    const get = (k: string) => f.get(k)?.trim() ?? "";
    const op = get("op"),
      id = get("id"),
      user = v.user ?? "";
    if (this.app.live && !signed && ["incoming", "whatsapp"].includes(op)) throw new Error("Simulator disabled");
    if (op === "password") {
      await this.app.changePassword(user, f.get("current") ?? "", f.get("next") ?? "");
      return "/";
    }
    if (op === "recover") {
      const code = await this.app.recover(user, id);
      v.notify?.(code);
      return "/settings";
    }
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
      const ctx = contexts.get(tx);
      if (ctx) ctx.event = signed ? "hook:" + key : key;
      const boss = p.role === "owner";
      if (
        !boss &&
        ![
          "edit",
          "archive",
          "create",
          "follow",
          "task",
          "done",
          "appointment",
          "status",
          "note",
          "deal",
          "stage",
          "reply",
          "reviewed",
          "control",
        ].includes(op)
      )
        throw new Error();
      const once = await tx.query("insert into actions(key) values($1) on conflict do nothing", [key]);
      if (!once.affectedRows) return "/";
      const ownerId = boss && get("owner") ? get("owner") : p.id;
      if (["import", "preview", "create"].includes(op) && !(await crm.getUser(ownerId)).active) throw new Error();
      const text = () =>
        z
          .string()
          .trim()
          .min(1)
          .max(signed ? 100000 : 2000)
          .parse(get("text"));
      const contactPath = "/clients?id=" + id;
      if (op === "import" || op === "preview") {
        if (!v.file) throw new Error();
        const reserved = await tx.query<{ email: string | null; phone: string | null }>(
          "select lower(data->>'Email') email,data->>'Phone' phone from records where kind='Contacts'",
        );
        const { added, skipped, report } = await importContacts(crm, v.file, ownerId, reserved.rows, op === "preview", v.en);
        if (op === "preview") {
          v.notify?.((v.en ? "Valid rows" : "Filas válidas") + " · " + added + "\n" + report);
          return "/clients";
        }
        v.notify?.(v.en ? `Added ${added} · Skipped ${skipped}` : `Importados ${added} · Omitidos ${skipped}`);
        return "/clients";
      }
      const zone = await businessZone(tx);
      const appointment = async (contactId: string, except?: string) => {
        const startsAt = instant(get("date"), zone);
        const duration = Number(get("duration") || 60);
        if (!Number.isInteger(duration) || duration < 1 || duration > 1440)
          throw new FieldError("Duración · de 1 a 1440 minutos", "Duration · 1 to 1440 minutes");
        const endsAt = new Date(Date.parse(startsAt) + duration * 60000).toISOString();
        if (
          (await crm.listAppointments({ contactId })).some(
            (a) =>
              a.id !== except &&
              a.status !== "cancelled" &&
              Date.parse(a.startsAt) < Date.parse(endsAt) &&
              Date.parse(a.endsAt) > Date.parse(startsAt),
          )
        )
          throw new FieldError(
            "Ya hay una cita para el contacto a esa hora",
            "This contact already has an appointment at that time",
          );
        return { startsAt, endsAt, title: text() };
      };
      const kind = get("kind");
      if (op === "archive") {
        if (!["Contacts", "Tasks", "Deals", "Appointments"].includes(kind)) throw new Error();
        const row = await tx.query(
          `update records set data=jsonb_set(data,'{_archived}','true') where kind=$1 and id=$2 returning id`,
          [kind, id],
        );
        if (!row.rows.length) throw new Error();
        return { Contacts: "/clients", Tasks: "/tasks", Deals: "/deals", Appointments: "/calendar" }[kind]!;
      }
      if (op === "edit" && kind !== "Contacts") {
        if (kind === "Tasks") {
          await crm.updateTask(id, { title: text(), dueAt: get("date") ? instant(get("date"), zone) : null });
          return "/tasks";
        }
        if (kind === "Appointments") {
          const visit = await crm.getAppointment(id);
          await crm.updateAppointment(id, await appointment(visit.contactId, id));
          return "/calendar";
        }
        if (kind !== "Deals") throw new Error();
        const deal = await crm.getDeal(id);
        const amount = dollars(get("amount"));
        if (deal.customFields.invoice_number && deal.amount !== amount)
          throw new FieldError("La factura ya fija el importe", "The invoice amount is locked");
        await crm.updateDeal(id, { title: text(), amount });
        return "/deals";
      }
      if (op === "create" || op === "edit") {
        const email = get("email") ? z.email().parse(get("email")) : undefined;
        const phone = normalizePhone(get("phone"));
        if ((!phone && !email) || (get("phone") && !phone))
          throw new FieldError("Introduce un teléfono o correo válido", "Enter a valid phone or email");
        if (op === "edit") {
          const current = await crm.getContact(id);
          const changed = current.email !== email?.toLowerCase() || current.phone !== (phone ?? undefined);
          if (current.doNotContact && changed)
            throw new FieldError(
              "Baja registrada. Conserva el correo y teléfono originales",
              "Opted out. Keep the original email and phone",
            );
          await crm.updateContact(id, {
            ...(changed && { customFields: { draft: null, human: true, draft_delivery: null } }),
            firstName: text(),
            email: email ?? null,
            phone: phone ?? null,
            company: get("company") || null,
          });
          return contactPath;
        }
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
        if (d.stageId === "Won") {
          // The stage mutation already checked ownership under RLS. The invoice service
          // only receives the ID of that authorized deal, never arbitrary owner commands.
          if (!boss) await tx.exec("SET LOCAL ROLE crm_owner");
          const issuer = boss ? crm : new PostgresCrm(tx);
          const s = await options(tx);
          await engine(issuer, tx, this.company, s, async (w) => {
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
          const config = { ...s.config };
          for (const item of settingsFields) {
            if (!f.has(item.name)) continue;
            const value = get(item.name);
            const fields = { ...config[item.module] };
            if (!value) delete fields[item.name];
            else fields[item.name] = item.numeric ? Number(value) : value;
            config[item.module] = fields;
          }
          const next = optionsSchema.parse({
            autoReply: f.has("autoReply"),
            daily: f.has("daily") ? Math.round(dollars(get("daily")) * 100) : s.daily,
            monthly: f.has("monthly") ? Math.round(dollars(get("monthly")) * 100) : s.monthly,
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
          if (s.enabled.some((n) => !next.enabled.includes(n))) {
            for (const c of await crm.listContacts()) {
              const source = c.customFields.draft_source;
              if (c.customFields.draft && (c.customFields.draft_delivery || !next.enabled.some((n) => n === source)))
                await crm.updateContact(c.id, { customFields: { draft: null, draft_delivery: null } });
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
          if (op !== "incoming" && op !== "whatsapp") throw new Error("Module disabled");
          const whatsapp = op === "whatsapp";
          const address = whatsapp ? normalizePhone(get("phone")) : z.email().parse(get("email")).toLowerCase();
          if (!address) throw new FieldError("Teléfono · usa el prefijo internacional", "Phone · include country code");
          // Reopen the original record under the same RLS, consent and delivery transaction.
          const restored = await tx.query<{ id: string }>(
            `update records set data=data-'_archived' where kind='Contacts' and data ? '_archived'
              and ${whatsapp ? "data->>'Phone'" : "lower(data->>'Email')"}=$1 returning id`,
            [address],
          );
          const reopened = restored.rows[0]?.id;
          const manual = !!reopened || (signed && (get("media") === "1" || get("text").length > 2000));
          const lookup = whatsapp ? { phone: address } : { email: address };
          const [known] = await crm.listContacts(lookup);
          if (
            manual ||
            (signed && (isOptOut(text()) || (whatsapp ? !m.whatsAppBot : !m.leadCapture))) ||
            known?.customFields.human ||
            known?.doNotContact ||
            (!whatsapp && known)
          ) {
            const c = known ?? (await crm.createContact({ ...lookup, firstName: get("name"), ownerId: user }));
            leadId =
              (await crm.listLeads({ contactId: c.id })).at(-1)?.id ??
              (await crm.createLead({ contactId: c.id, ownerId: c.ownerId })).id;
            await recordReply(crm, leadId, { channel: op === "whatsapp" ? "whatsapp" : "email", text: text() }, new Date());
          } else if (whatsapp && m.whatsAppBot) {
            const result = await m.whatsAppBot.handleMessage({
              id: key,
              from: address,
              text: text(),
              name: get("name"),
              at: signed ? new Date(get("received")) : undefined,
            });
            leadId = result.leadId;
            draft = result.reply ?? "";
            await log(tx, "whatsapp-ai-bot", result.status);
          } else if (!whatsapp && m.leadCapture) {
            const result = await m.leadCapture.capture({
              source: "email",
              externalId: key,
              email: address,
              firstName: get("name"),
              message: text(),
              extra: {},
            });
            if (result.status === "rejected") throw new Error();
            leadId = result.leadId;
            await log(tx, "lead-capture", result.status);
          }
          if (!leadId) throw new Error();
          const l = await crm.getLead(leadId),
            c = await crm.getContact(l.contactId);
          const blocked = c.doNotContact || isOptOut(text());
          if (!manual && !blocked && !c.customFields.human && op === "incoming" && m.instantReply) {
            const proposed = await m.instantReply.proposeEmail(l, c, text());
            draft = proposed?.message.body ?? "";
            await log(tx, "instant-reply", proposed?.writtenBy ?? "review");
          }
          const channel = op === "incoming" ? "email" : "whatsapp";
          await message(
            tx,
            c,
            "in",
            text(),
            "in:" + key,
            channel,
            signed && channel === "whatsapp" ? get("received") : undefined,
          );
          const review = manual || ctx?.review;
          const send = !!(
            signed &&
            s.autoReply &&
            !review &&
            !blocked &&
            !c.customFields.human &&
            draft &&
            (await usage(tx)) < 500
          );
          const pending = !!reopened || (!blocked && !send) || (blocked && !!c.customFields.human && !!c.customFields.pending);
          if (send) await message(tx, c, "out", draft, "auto:" + key, channel);
          await crm.updateContact(c.id, {
            doNotContact: blocked,
            customFields: {
              pending,
              ...(review && { human: true }),
              draft: blocked || send || review ? "" : draft,
              draft_delivery: null,
              draft_channel: channel,
              draft_source: op === "incoming" ? "instant-reply" : "whatsapp-ai-bot",
            },
          });
          await crm.updateLead(l.id, {
            customFields: { panel_waiting: pending, ...(review && { panel_human: true }) },
          });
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
          dueAt: get("date") ? instant(get("date"), zone) : undefined,
        });
        return "/tasks";
      }
      if (op === "appointment") {
        await crm.createAppointment({ contactId: id, ownerId: c.ownerId, ...(await appointment(id)) });
        return "/calendar";
      }
      if (op === "deal") {
        await crm.createDeal({
          title: text(),
          contactId: id,
          ownerId: c.ownerId,
          amount: dollars(get("amount")),
          currency: "USD",
        });
        return "/deals";
      }
      if (op === "reviewed") {
        if (!c.doNotContact || !c.customFields.pending) throw new Error("No review pending");
        const [latest] = (
          await tx.query<{ seq: string }>("select seq::text from messages where contact=$1 order by messages.seq desc limit 1", [
            id,
          ])
        ).rows;
        if (!latest || latest.seq !== get("version")) throw new Error("Refresh");
        await crm.updateContact(id, { customFields: { pending: false } });
        for (const lead of await crm.listLeads({ contactId: id }))
          await crm.updateLead(lead.id, { customFields: { panel_waiting: false } });
        return "/inbox?id=" + id;
      }
      if (op === "reply" || op === "control") {
        const human = get("mode") === "human";
        if (op === "reply") {
          const [latest] = (
            await tx.query<{ seq: string }>(
              "select seq::text from messages where contact=$1 order by messages.seq desc limit 1",
              [id],
            )
          ).rows;
          if ((latest?.seq ?? "") !== get("version") || (!human && (!c.customFields.draft || c.customFields.human)))
            throw new Error();
          const scheduled = String(c.customFields.draft_delivery ?? "");
          await message(tx, c, "out", text(), scheduled ? "approved:" + scheduled : "reply:" + key);
        }
        await crm.updateContact(id, {
          customFields: { human, draft: null, draft_delivery: null, ...(op === "reply" && { pending: false }) },
        });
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
