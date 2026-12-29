import { zoneSchema } from "./fields.ts";
import { contexts } from "./live.ts";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type { Transaction } from "@electric-sql/pglite";
import { MODULE_NAMES, parseClient, isDue, type ModuleName } from "../client/index.ts";
import { wireModules, type Wired } from "../client/modules.ts";
import { Alerts, MockAi, createLogger, type PostgresCrm, type MessageChannel, type Contact } from "../core/index.ts";
import type { Business } from "./database.ts";

export const optionsSchema = z.object({
  autoReply: z.boolean().default(false),
  daily: z.int().min(0).max(10000000).default(500),
  monthly: z.int().min(0).max(10000000).default(5000),
  enabled: z
    .array(z.enum(MODULE_NAMES))
    .default(["lead-capture", "instant-reply", "follow-up", "appointments", "weekly-report", "deal-to-invoice", "collections"]),
  language: z.enum(["es", "en"]).default("es"),
  start: z.string().default("09:00"),
  end: z.string().default("18:00"),
  zone: zoneSchema.default("UTC"),
  days: z.array(z.int().min(1).max(365)).min(1).max(10).default([1, 3, 7]),
  config: z.partialRecord(z.enum(MODULE_NAMES), z.record(z.string(), z.unknown())).default({}),
});
export type Options = z.output<typeof optionsSchema>;
export async function options(tx: Transaction) {
  const [row] = (await tx.query<{ settings: unknown }>("select settings from business")).rows;
  return optionsSchema.parse(row?.settings);
}
export async function usage(tx: Transaction) {
  const [row] = (
    await tx.query<{ used: number }>("select used from monthly where period=to_char(now() at time zone 'UTC','YYYY-MM')")
  ).rows;
  return row?.used ?? 0;
}
export async function log(tx: Transaction, module: ModuleName, outcome: string) {
  await tx.query("insert into history(module,outcome) values($1,$2)", [module, outcome]);
}
export async function message(
  tx: Transaction,
  c: Contact,
  direction: "in" | "out",
  body: string,
  key: string,
  channel: "whatsapp" | "email" = c.customFields.draft_channel === "whatsapp" ||
  (!c.customFields.draft_channel && c.customFields.draft_source === "whatsapp-ai-bot") ||
  !c.email
    ? "whatsapp"
    : "email",
  received?: string,
) {
  if (!key || !body.trim() || (direction === "out" && c.doNotContact)) throw new Error("Unavailable");
  const live = contexts.has(tx);
  const destination = channel === "whatsapp" ? c.phone : c.email;
  if (live && !destination) throw new Error("Missing address");
  const r = await tx.query(
    "INSERT INTO messages(delivery,contact,direction,body,channel,state,destination,received_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING seq",
    [
      key,
      c.id,
      direction,
      body,
      channel,
      live ? (direction === "in" ? "received" : "queued") : "simulated",
      destination ?? null,
      received ?? null,
    ],
  );
  return !!r.rows.length;
}
const logger = createLogger({ sink: () => undefined });
export async function engine<T>(
  crm: PostgresCrm,
  tx: Transaction,
  company: string,
  s: Options,
  work: (wired: Wired) => Promise<T>,
) {
  const ctx = contexts.get(tx);
  const client = parseClient({
    company,
    language: s.language,
    channels: ["email", "whatsapp"],
    businessHours: { start: s.start, end: s.end, timezone: s.zone },
    startDate: "2000-01-01",
    modules: { "lead-capture": {} },
  });
  for (const n of MODULE_NAMES) client.modules[n] = { enabled: s.enabled.includes(n), config: { ...s.config[n] } };
  if (!ctx) client.modules["google-reviews"]!.config.reviewLink ??= "https://reviews.example.test/olivo";
  const follow = client.modules["follow-up"]!.config;
  follow.sequences = { new: s.days, contacted: s.days };
  const instant = client.modules["instant-reply"]!.config;
  if (s.enabled.includes("whatsapp-ai-bot")) instant.rules = { sources: ["email", "web_form"] };
  const report = client.modules["weekly-report"]!.config;
  report.emailTo = [];
  report.chat = false;
  const pending: Promise<unknown>[] = [];
  const channel = (name: "email" | "whatsapp"): MessageChannel => ({
    name,
    send: async (m) => {
      const [c] = await crm.listContacts(name === "email" ? { email: m.to } : { phone: m.to });
      if ((await usage(tx)) >= 500 || !c || c.customFields.human || c.customFields.pending || !m.idempotencyKey)
        throw new Error("Review");
      if (
        ctx &&
        (
          await tx.query("select 1 from messages where delivery in ($1,$2)", [
            "approved:" + m.idempotencyKey,
            "auto:" + m.idempotencyKey,
          ])
        ).rows.length
      )
        return { id: m.idempotencyKey };
      if (ctx && (!s.autoReply || ctx.review || m.attachments?.length || m.template)) {
        await crm.updateContact(c.id, {
          customFields: {
            pending: true,
            draft_delivery: m.idempotencyKey,
            draft_channel: name,
            draft: ctx.review ? "" : m.body,
            draft_source: name === "whatsapp" ? "whatsapp-ai-bot" : "instant-reply",
            human: ctx.review,
          },
        });
        throw new Error("Review");
      }
      await message(tx, c, "out", m.body, "auto:" + m.idempotencyKey, name);
      return { id: m.idempotencyKey };
    },
  });
  const dir = mkdtempSync(join(tmpdir(), "crm-doc-"));
  const invoices = client.modules["deal-to-invoice"]!.config;
  invoices.outputDir = dir;
  invoices.send = "review";
  let wired: Wired | undefined;
  try {
    wired = wireModules({
      client,
      crm,
      ai: ctx
        ? ctx.live.ledger.ai(ctx.live.apiKey, ctx.event, ctx.event ? s : { daily: 0, monthly: 0 }, ctx.live.fetch, () => {
            ctx.review = true;
          })
        : new MockAi(),
      retry: { attempts: 1 },
      env: {},
      logger,
      now: () => new Date(),
      reviewReplies: true,
      email: channel("email"),
      whatsapp: channel("whatsapp"),
      alerts: new Alerts({
        channels: [
          {
            name: "internal",
            send: async (alert) => {
              await crm.createTask({ title: alert.title, description: alert.message });
            },
          },
        ],
      }),
      background: (job) => {
        pending.push(
          job.then(
            () => log(tx, "ai-lead-agent", "ok"),
            () => log(tx, "ai-lead-agent", "error"),
          ),
        );
      },
    });
    const result = await work(wired);
    await Promise.all(pending);
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".pdf"))) {
      // The module writes local paths into its review task and note. Only the
      // document name remains meaningful after the temporary directory is gone.
      await tx.query(
        `UPDATE records SET data=jsonb_set(data,ARRAY[CASE kind WHEN 'Tasks' THEN 'Description' ELSE 'Note' END],
        to_jsonb(replace(data->>(CASE kind WHEN 'Tasks' THEN 'Description' ELSE 'Note' END),$1,$2)))
        WHERE (kind='Tasks' AND strpos(data->>'Description',$1)>0) OR (kind='Notes' AND strpos(data->>'Note',$1)>0)`,
        [join(dir, file), file],
      );
      await tx.query("insert into documents values($1,$2) on conflict do nothing", [
        file.slice(0, -4),
        readFileSync(join(dir, file)),
      ]);
    }
    return result;
  } finally {
    await Promise.allSettled(pending);
    wired?.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function runJobs(crm: PostgresCrm, tx: Transaction, wired: Wired, zone: string, manual?: string) {
  for (const job of wired.jobs) {
    if (manual && job.name !== manual) continue;
    const [row] = (await tx.query<{ stamp: Date }>("select stamp from schedule where name=$1", [job.name])).rows;
    if (!manual && !isDue(job.schedule, row?.stamp, new Date(), zone)) continue;
    const module = z.enum(MODULE_NAMES).parse(job.name);
    if (
      (await usage(tx)) >= 500 &&
      ["follow-up", "appointments", "collections", "google-reviews", "cold-reactivation"].includes(job.name)
    )
      continue;
    const before = await usage(tx);
    let changes = 0;
    const off = crm.on("*", () => {
      changes++;
    });
    const report = await job.run().finally(off);
    const failed =
      typeof report === "object" && report && "failed" in report && Array.isArray(report.failed) && report.failed.length;
    await log(tx, module, (failed ? "error" : "ok") + " · Δ " + String(changes) + " · ✉ " + String((await usage(tx)) - before));
    await tx.query("insert into schedule values($1,now()) on conflict(name) do update set stamp=now()", [job.name]);
  }
}
export async function tick(app: Business, company: string) {
  if (!(await app.person(app.db, "crm_owner"))) return;
  await app.write(() =>
    app.as("crm_owner", async (crm, tx) => {
      const ctx = contexts.get(tx);
      if (ctx) ctx.event = "jobs:" + new Date().toISOString().slice(0, 16);
      const s = await options(tx);

      await engine(crm, tx, company, s, (w) => runJobs(crm, tx, w, s.zone));
    }),
  );
}

export const settingsFields: { module: ModuleName; name: string; es: string; en: string; numeric?: boolean }[] = [
  { module: "appointments", name: "bookingUrl", es: "Enlace de reservas", en: "Booking URL" },
  { module: "weekly-report", name: "periodDays", es: "Días del informe", en: "Report days", numeric: true },
  {
    module: "payment-verification",
    name: "maxAgeDays",
    es: "Antigüedad máxima en días",
    en: "Maximum age in days",
    numeric: true,
  },
  {
    module: "deal-to-invoice",
    name: "paymentTermsDays",
    es: "Plazo de pago en días",
    en: "Payment terms in days",
    numeric: true,
  },
  {
    module: "collections",
    name: "minHoursBetween",
    es: "Horas entre recordatorios",
    en: "Hours between reminders",
    numeric: true,
  },
  { module: "ai-lead-agent", name: "scoring", es: "Criterios de calificación", en: "Scoring criteria" },
  { module: "whatsapp-ai-bot", name: "maxRepliesPerDay", es: "Respuestas diarias", en: "Daily replies", numeric: true },
  { module: "google-reviews", name: "reviewLink", es: "Enlace de reseñas", en: "Review link" },
];
