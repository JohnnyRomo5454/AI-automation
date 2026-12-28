/** What turns each module on: its webhooks, its jobs and what it listens to in the CRM. */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { AiLeadAgent } from "../../modulos/ai-lead-agent/src/index.ts";
import { Appointments, verifyCalcomSignature, verifyCalendlySignature } from "../../modulos/appointments/src/index.ts";
import { ColdReactivation } from "../../modulos/cold-reactivation/src/index.ts";
import { Collections } from "../../modulos/collections/src/index.ts";
import { ConversationSummaries } from "../../modulos/conversation-summaries/src/index.ts";
import { CrmCleanup } from "../../modulos/crm-cleanup/src/index.ts";
import { DealToInvoice } from "../../modulos/deal-to-invoice/src/index.ts";
import { FollowUp } from "../../modulos/follow-up/src/index.ts";
import { GoogleReviews, type ReviewSource } from "../../modulos/google-reviews/src/index.ts";
import { InstantReply } from "../../modulos/instant-reply/src/index.ts";
import { FileAssignmentStore, LeadCapture, MemoryAssignmentStore } from "../../modulos/lead-capture/src/index.ts";
import { PaymentVerification } from "../../modulos/payment-verification/src/index.ts";
import { StaffHours } from "../../modulos/staff-hours/src/index.ts";
import { WeeklyReport } from "../../modulos/weekly-report/src/index.ts";
import { verifyWhatsAppSignature, WhatsAppBot } from "../../modulos/whatsapp-ai-bot/src/index.ts";
import { HttpError, type AiAdapter, type Alerts, type CrmAdapter, type Logger, type MessageChannel, type RetryOptions } from "../core/index.ts";
import { GRAPH_VERSION, type Fetch } from "./channels.ts";
import { moduleConfig, type ClientConfig, type Schedule } from "./config.ts";
import { Inbox } from "./inbox.ts";
import { MODULE_NAMES, type ModuleName } from "./names.ts";
import type { Job } from "./scheduler.ts";
import { BadRequest, ok, sameSecret, type Hook, type HookRequest } from "./server.ts";

export type Env = Readonly<Record<string, string | undefined>>;

/** The modules that are on, for the client's own code. */
export interface Modules {
  leadCapture?: LeadCapture;
  instantReply?: InstantReply;
  followUp?: FollowUp;
  appointments?: Appointments;
  weeklyReport?: WeeklyReport;
  payments?: PaymentVerification;
  invoices?: DealToInvoice;
  collections?: Collections;
  staffHours?: StaffHours;
  leadAgent?: AiLeadAgent;
  whatsAppBot?: WhatsAppBot;
  crmCleanup?: CrmCleanup;
  coldReactivation?: ColdReactivation;
  reviews?: GoogleReviews;
  summaries?: ConversationSummaries;
}

export interface Parts {
  client: ClientConfig;
  env: Env;
  crm: CrmAdapter;
  ai: AiAdapter;
  /** To customers. They go to the test addresses while `testMode` is on. */
  email?: MessageChannel;
  whatsapp?: MessageChannel;
  /** To the team, also in `testMode`. */
  teamEmail?: MessageChannel;
  alerts: Alerts;
  reviewSource?: ReviewSource;
  logger: Logger;
  now: () => Date;
  /** Where counters and documents are kept. Without it, only in memory. */
  dataDir?: string;
  fetch?: Fetch;
  retry?: RetryOptions;
  /** Work that continues after a webhook is answered. */
  reviewReplies?: boolean;
  background: (work: Promise<unknown>, what: string) => void;
}

export interface Wired {
  modules: Modules;
  hooks: Hook[];
  jobs: Job[];
  /** Stops listening to the CRM. */
  stop: () => void;
}

const id = z.string().min(1).max(200);
const DAILY = (at: string): Schedule => ({ at });
const MONDAY = (at: string): Schedule => ({ at, days: [1] });
const EVERY = (everyMinutes: number): Schedule => ({ everyMinutes });

/** Meta asks once, when the webhook is added. */
const metaCheck = (path: string, verifyToken: string): Hook => ({
  method: "GET",
  path,
  about: "Meta checks this address when the webhook is added",
  auth: ({ query }) => query.get("hub.mode") === "subscribe" && sameSecret(query.get("hub.verify_token") ?? undefined, verifyToken),
  run: ({ query }) => Promise.resolve({ status: 200, body: query.get("hub.challenge") ?? "" }),
});

/** Builds every module that is on. All the problems of the configuration are told at once. */
export function wireModules(parts: Parts): Wired {
  const { client, env, crm, ai, email, whatsapp, alerts, logger, now, retry } = parts;
  const secret = (name: string): string => env[name]?.trim() ?? "";
  const on = (name: ModuleName): boolean => client.modules[name]?.enabled ?? false;
  const channels = [email, whatsapp].filter((channel) => channel !== undefined);
  const modules: Modules = {};
  const hooks: Hook[] = [];
  const jobs: Job[] = [];
  const stops: (() => void)[] = [];
  const problems: string[] = [];

  const base = (name: ModuleName) => ({ crm, ai, alerts, logger: logger.child(name), now, config: moduleConfig(client, name), ...(retry && { retry }) });
  const post = (path: string, about: string, run: (request: HookRequest) => Promise<unknown>, auth: Hook["auth"] = "token"): void =>
    void hooks.push({ method: "POST", path, about, auth, run: async (request) => ok(await run(request)) });
  const job = (name: ModuleName, schedule: Schedule, run: () => Promise<unknown>, label: string = name): void =>
    void jobs.push({ name: label, schedule: client.modules[name]?.schedule ?? schedule, run });
  const build = (name: ModuleName, work: () => void): void => {
    if (!on(name)) return;
    try {
      work();
    } catch (error) {
      problems.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  build("lead-capture", () => {
    const pageToken = secret("FACEBOOK_PAGE_TOKEN");
    const version = secret("META_GRAPH_VERSION") || GRAPH_VERSION;
    const store = parts.dataDir === undefined ? new MemoryAssignmentStore() : new FileAssignmentStore(join(parts.dataDir, "assignment.json"));
    const capture = new LeadCapture({
      ...base("lead-capture"),
      store,
      // https://developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving
      ...(pageToken !== "" && {
        fetchFacebookLead: async (leadgenId: string) => {
          const response = await (parts.fetch ?? fetch)(`https://graph.facebook.com/${version}/${encodeURIComponent(leadgenId)}`, {
            headers: { authorization: `Bearer ${pageToken}` },
            signal: AbortSignal.timeout(15_000),
          });
          if (!response.ok) throw new HttpError(response.status, `Facebook did not give the lead (HTTP ${response.status})`);
          return (await response.json());
        },
      }),
    });
    modules.leadCapture = capture;
    post("/hooks/forms", "A web form was sent. `?source=` names the form", async ({ json, query }) => {
      const result = await capture.captureWebForm(json(), query.get("source") ?? undefined);
      return { status: result.status, ...("leadId" in result && { leadId: result.leadId }) };
    });
    if (pageToken !== "") {
      const appSecret = secret("FACEBOOK_APP_SECRET");
      const verifyToken = secret("FACEBOOK_VERIFY_TOKEN");
      if (appSecret === "" || verifyToken === "") throw new Error("Facebook leads also need FACEBOOK_APP_SECRET and FACEBOOK_VERIFY_TOKEN");
      hooks.push(metaCheck("/hooks/facebook", verifyToken));
      post(
        "/hooks/facebook",
        "Facebook Lead Ads",
        async ({ json }) => {
          const failed = (await capture.captureFacebook(json())).filter((result) => result.error !== undefined);
          if (failed.length > 0) throw new Error(`${failed.length} Facebook leads failed`);
          return { ok: true };
        },
        // The signature is the same one of WhatsApp: HMAC of the body with the App Secret.
        (request) => verifyWhatsAppSignature(request.rawBody, request.header("x-hub-signature-256"), appSecret),
      );
    }
  });

  build("instant-reply", () => {
    const rules = client.modules["instant-reply"]?.config.rules as { sources?: string[] } | undefined;
    if (on("whatsapp-ai-bot") && ((rules?.sources ?? []).length === 0 || rules?.sources?.includes("whatsapp"))) {
      throw new Error('with the WhatsApp bot on, list the other sources in rules.sources (for example ["web_form"]): the bot already answers the ones of WhatsApp');
    }
    const module = new InstantReply({ ...base("instant-reply"), channels });
    modules.instantReply = module;
    if (!parts.reviewReplies) stops.push(module.start());
  });

  build("ai-lead-agent", () => {
    const agent = new AiLeadAgent(base("ai-lead-agent"));
    modules.leadAgent = agent;
    stops.push(crm.on("lead.created", ({ record }) => parts.background(agent.qualifyLead(record.id), "ai-lead-agent")));
    post("/hooks/agent/ask", "A question of the team about a person: `{ question, by }`", ({ json }) => {
      const { question, by } = z.object({ question: z.string().min(1), by: id }).parse(json());
      return agent.ask(question, by).then(({ status, answer, warning }) => ({ status, answer, ...(warning !== undefined && { warning }) }));
    });
  });

  build("follow-up", () => {
    const module = new FollowUp({
      ...base("follow-up"), channels,
      ...(parts.reviewReplies && { hold: ({ customFields: f }) => Boolean(f.panel_follow || f.panel_human || f.panel_waiting) }),
    });
    modules.followUp = module;
    job("follow-up", EVERY(30), () => module.tick());
  });

  build("appointments", () => {
    const module = new Appointments({ ...base("appointments"), channels });
    modules.appointments = module;
    job("appointments", EVERY(10), () => module.tick());
    const calcom = secret("CALCOM_WEBHOOK_SECRET");
    const calendly = secret("CALENDLY_WEBHOOK_SIGNING_KEY");
    if (calcom !== "") {
      post("/hooks/calcom", "Bookings of Cal.com", ({ json }) => module.handleCalcom(json()).then((results) => ({ results: results.map(({ status }) => status) })), (request) =>
        verifyCalcomSignature(request.rawBody, request.header("x-cal-signature-256"), calcom),
      );
    }
    if (calendly !== "") {
      post("/hooks/calendly", "Bookings of Calendly", ({ json }) => module.handleCalendly(json()).then((results) => ({ results: results.map(({ status }) => status) })), (request) =>
        verifyCalendlySignature(request.rawBody, request.header("calendly-webhook-signature"), calendly, now()),
      );
    }
  });

  build("weekly-report", () => {
    const module = new WeeklyReport({ ...base("weekly-report"), ...(parts.teamEmail && { email: parts.teamEmail }) });
    modules.weeklyReport = module;
    job("weekly-report", MONDAY("08:00"), async () => {
      const { failed } = await module.send();
      if (failed.length > 0) throw new Error(`The report did not reach ${failed.length} people`);
    });
  });

  build("payment-verification", () => {
    const module = new PaymentVerification(base("payment-verification"));
    modules.payments = module;
    const receipt = z.object({
      text: z.string().max(20_000).optional(),
      image: z.object({ mediaType: z.enum(["image/png", "image/jpeg", "image/webp", "application/pdf"]), base64: z.string().min(1) }).optional(),
      dealId: id.optional(),
      contactId: id.optional(),
    });
    post("/hooks/payments", "A transfer receipt: `{ text?, image?, dealId?, contactId? }`", async ({ json }) => {
      const { text, image, dealId, contactId } = receipt.parse(json());
      if (text === undefined && image === undefined) throw new BadRequest("Send the text or the image of the receipt");
      const result = await module.verify({
        receipt: { ...(text !== undefined && { text }), ...(image && { image }) },
        ...(dealId !== undefined && { dealId }),
        ...(contactId !== undefined && { contactId }),
      });
      return { decision: result.decision, reasons: result.reasons.map(({ message }) => message), ...(result.dealId !== undefined && { dealId: result.dealId }) };
    });
    const decision = z.object({ dealId: id, by: id, approved: z.boolean(), reference: z.string().optional(), amountReceived: z.number().positive().optional(), why: z.string().optional() });
    post("/hooks/payments/decision", "A person decides: `{ dealId, by, approved, reference?, amountReceived?, why? }`", async ({ json }) => {
      const { dealId, by, approved, reference, amountReceived, why } = decision.parse(json());
      if (approved) await module.approve(dealId, by, reference, amountReceived === undefined ? {} : { amountReceived });
      else await module.reject(dealId, by, why, reference);
      return { ok: true };
    });
  });

  build("deal-to-invoice", () => {
    if (client.startDate === undefined) throw new Error("client.json needs startDate: sales closed before that day are not invoiced");
    const since = new Date(`${client.startDate}T00:00:00Z`);
    const own = base("deal-to-invoice");
    const outputDir = parts.dataDir === undefined ? undefined : join(parts.dataDir, "documents");
    if (outputDir !== undefined) mkdirSync(outputDir, { recursive: true });
    const module = new DealToInvoice({ ...own, config: { ...(outputDir !== undefined && { outputDir }), ...own.config }, ...(email && { email }) });
    modules.invoices = module;
    stops.push(module.start());
    // Finds what was won by hand in the CRM, where no event reaches us.
    job("deal-to-invoice", EVERY(15), () => module.runPending(since));
    post("/hooks/documents/send", "A person checked the document and sends it: `{ dealId, by }`", async ({ json }) => {
      const { dealId, by } = z.object({ dealId: id, by: id }).parse(json());
      await module.send(dealId, by);
      return { ok: true };
    });
  });

  build("collections", () => {
    const module = new Collections({ ...base("collections"), channels });
    modules.collections = module;
    job("collections", EVERY(60), () => module.tick());
  });

  build("staff-hours", () => {
    const module = new StaffHours(base("staff-hours"));
    modules.staffHours = module;
    job("staff-hours", DAILY("08:00"), () => module.check());
    post("/hooks/hours", "Hours sent by SMS or another app: `{ from, text }`. Answers with the reply for the worker", async ({ json }) => {
      const { status, reply } = await module.handleMessage(z.object({ from: z.string().min(5), text: z.string().max(2000) }).parse(json()));
      return { status, ...(reply !== undefined && { reply }) };
    });
    post("/hooks/hours/summary", "The pay of a period: `{ kind?, date? }`", ({ json }) => {
      const { kind, date } = z.object({ kind: z.enum(["weekly", "biweekly", "semimonthly"]).optional(), date: z.iso.date().optional() }).parse(json());
      return module.summary(kind, date);
    });
  });

  build("crm-cleanup", () => {
    const module = new CrmCleanup(base("crm-cleanup"));
    modules.crmCleanup = module;
    // It only looks. Changing the CRM is always a decision of a person.
    job("crm-cleanup", MONDAY("07:00"), async () => {
      const { changes, duplicates, issues } = await module.plan();
      if (changes.length + duplicates.length + issues.length === 0) return;
      await alerts.send({
        level: "info",
        title: "The CRM can be cleaned",
        message: `${duplicates.length} groups of duplicates, ${changes.length} fields to fix and ${issues.length} contacts to look at. Nothing was changed.`,
      });
    });
  });

  build("cold-reactivation", () => {
    const module = new ColdReactivation({ ...base("cold-reactivation"), channels });
    modules.coldReactivation = module;
    job("cold-reactivation", EVERY(30), () => module.tick());
  });

  build("google-reviews", () => {
    const source = parts.reviewSource;
    const none: ReviewSource = { list: () => Promise.resolve([]), reply: () => Promise.reject(new Error("There is no review source")) };
    const module = new GoogleReviews({ ...base("google-reviews"), channels, reviews: source ?? none });
    modules.reviews = module;
    job("google-reviews", EVERY(60), () => module.tick());
    if (source) {
      job("google-reviews", EVERY(60), () => module.draftReplies(), "google-reviews:answers");
      post("/hooks/reviews/approve", "A person approves the answer to a review: `{ taskId, by, text? }`", async ({ json }) => {
        const { taskId, by, text } = z.object({ taskId: id, by: id, text: z.string().max(4000).optional() }).parse(json());
        return { published: await module.approveReply(taskId, by, text) };
      });
    }
  });

  build("conversation-summaries", () => {
    const module = new ConversationSummaries(base("conversation-summaries"));
    modules.summaries = module;
    const conversation = z.object({
      id,
      type: z.enum(["call", "email"]),
      target: z.object({ type: z.enum(["lead", "contact", "deal"]), id }),
      text: z.string().max(400_000).optional(),
      messages: z.array(z.object({ from: z.string(), text: z.string() })).max(500).optional(),
      occurredAt: z.iso.datetime({ offset: true }).optional(),
    });
    post("/hooks/conversations", "A call transcript or an email thread: `{ id, type, target, text | messages }`", async ({ json }) => {
      const { text, messages, occurredAt, ...rest } = conversation.parse(json());
      const { status, summary, sentiment } = await module.process({ ...rest, ...(text !== undefined && { text }), ...(messages && { messages }), ...(occurredAt !== undefined && { occurredAt }) });
      return { status, summary, sentiment };
    });
  });

  build("whatsapp-ai-bot", () => {
    const { leadCapture: leads, appointments } = modules;
    if (!leads || !appointments) throw new Error("it needs lead-capture and appointments turned on");
    if (!whatsapp) throw new Error('it needs "whatsapp" in channels');
    const module = new WhatsAppBot({ ...base("whatsapp-ai-bot"), leads, appointments, whatsapp, reviewReplies: parts.reviewReplies });
    modules.whatsAppBot = module;
    job("whatsapp-ai-bot", EVERY(20), () => module.tick());
  });

  // What customers and workers write back. One door, so a message is handled once.
  const inbox = new Inbox({ crm, alerts, logger: logger.child("inbox"), now, modules, ...(whatsapp && { whatsapp }) });
  const reply = z.object({ channel: z.enum(["email", "whatsapp"]), text: z.string().max(20_000), id: id.optional(), leadId: id.optional(), email: z.string().optional(), phone: z.string().optional() });
  post("/hooks/replies", "A customer answered: `{ channel, text, leadId | email | phone, id? }`", ({ json }) => {
    const { leadId, email: from, phone, id: messageId, ...rest } = reply.parse(json());
    if (leadId === undefined && from === undefined && phone === undefined) throw new BadRequest("Say who wrote: leadId, email or phone");
    return inbox.reply({ ...rest, ...(messageId !== undefined && { id: messageId }), ...(leadId !== undefined && { leadId }), ...(from !== undefined && { email: from }), ...(phone !== undefined && { phone }) });
  });
  const appSecret = secret("WHATSAPP_APP_SECRET");
  if (whatsapp && appSecret !== "") {
    const verifyToken = secret("WHATSAPP_VERIFY_TOKEN");
    if (verifyToken === "") problems.push("WHATSAPP_VERIFY_TOKEN is missing: choose a long word and write the same one in Meta");
    hooks.push(metaCheck("/hooks/whatsapp", verifyToken));
    post("/hooks/whatsapp", "WhatsApp messages", ({ json }) => inbox.whatsApp(json()), (request) => verifyWhatsAppSignature(request.rawBody, request.header("x-hub-signature-256"), appSecret));
  }

  // For what people do inside the CRM, connected with its own webhooks or automations.
  post("/hooks/crm", "Something changed inside the CRM: `{ event: \"lead.created\" | \"deal.won\", id }`", async ({ json }) => {
    const { event, id: record } = z.object({ event: z.enum(["lead.created", "deal.won"]), id }).parse(json());
    if (event === "deal.won") return { document: modules.invoices ? (await modules.invoices.handleDeal(record)).status : "off" };
    if (modules.leadAgent) parts.background(modules.leadAgent.qualifyLead(record), "ai-lead-agent");
    return { reply: modules.instantReply ? (await modules.instantReply.reply(record)).status : "off" };
  });

  if (problems.length > 0) {
    for (const stop of stops) stop();
    throw new Error(problems.map((problem) => `- ${problem}`).join("\n"));
  }
  return { modules, hooks, jobs, stop: () => stops.forEach((stop) => stop()) };
}

export const enabledModules = (client: ClientConfig): ModuleName[] => MODULE_NAMES.filter((name) => client.modules[name]?.enabled);
