import { LocalCrm } from "../core/index.ts";
/** One client, ready to start: adapters, modules, webhooks and schedule, from its settings and its keys. */
import { join } from "node:path";
import type { ReviewSource } from "../../modulos/google-reviews/src/index.ts";
import { Alerts, createAi, createCrm, createLogger, type AiAdapter, type AlertChannel, type ChannelName, type CrmAdapter, type Logger, type MessageChannel, type RetryOptions } from "../core/index.ts";
import { ChatAlerts, EmailAlerts, ResendEmail, TestModeChannel, WhatsAppCloud, type Fetch } from "./channels.ts";
import { parseClient, type ClientConfig } from "./config.ts";
import { enabledModules, wireModules, type Env, type Modules, type Parts } from "./modules.ts";
import { FileJobStore, Scheduler, type Job, type JobStatus } from "./scheduler.ts";
import { createHookServer, type Hook } from "./server.ts";

/** What a client can bring instead of what is built in. */
export interface Adapters {
  crm?: CrmAdapter;
  ai?: AiAdapter;
  email?: MessageChannel;
  whatsapp?: MessageChannel;
  alerts?: AlertChannel[];
  reviews?: ReviewSource;
}

export interface ClientContext extends Parts {
  modules: Modules;
}

/** The code that only this client needs. See `clients/example/extensions.ts`. */
export interface ClientExtensions {
  adapters?: (options: { env: Env; client: ClientConfig; logger: Logger }) => Adapters;
  /** Its own webhooks and jobs, and what it does with the events of the CRM. */
  extend?: (context: ClientContext) => { hooks?: Hook[]; jobs?: Job[] } | undefined;
}
export const defineClient = (extensions: ClientExtensions): ClientExtensions => extensions;

export interface AssembleOptions {
  config: unknown;
  env: Env;
  extensions?: ClientExtensions;
  dataDir?: string;
  logger?: Logger;
  now?: () => Date;
  fetch?: Fetch;
  retry?: RetryOptions;
}

export interface ClientApp {
  client: ClientConfig;
  modules: Modules;
  crm: CrmAdapter;
  ai: AiAdapter;
  hooks: readonly Hook[];
  jobs: readonly Job[];
  scheduler: Scheduler;
  status: () => { jobs: JobStatus[]; ai: ReturnType<AiAdapter["usage"]> };
  /** Listens and starts the schedule. Port 0 takes any free one. */
  start: (port: number) => Promise<{ port: number }>;
  stop: () => Promise<void>;
}

const MIN_TOKEN = 24;

export function assembleClient(options: AssembleOptions): ClientApp {
  const client = parseClient(options.config);
  const { env, extensions = {}, dataDir } = options;
  const logger = options.logger ?? createLogger({ scope: "client" });
  const now = options.now ?? (() => new Date());
  const send = options.fetch;
  const value = (name: string): string | undefined => env[name]?.trim() || undefined;
  const own = extensions.adapters?.({ env, client, logger }) ?? {};
  const problems: string[] = [];
  const attempt = <T>(work: () => T): T | undefined => {
    try {
      return work();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      problems.push(message.startsWith("- ") ? message : `- ${message}`);
      return undefined;
    }
  };

  const crm = own.crm ?? attempt(() => createCrm({ env, mock: { now, logger }, hosted: { now, logger, phone: client.phone, roles: client.roles, ...(send && { fetch: send }) } }));
  const ai = own.ai ?? attempt(() => createAi({ env, hosted: { logger } }));

  const resend = value("RESEND_API_KEY");
  const from = value("EMAIL_FROM");
  const replyTo = value("EMAIL_REPLY_TO");
  /** Stands in for a channel without keys, so the settings of the modules are also checked. The client does not start. */
  const missing = (name: ChannelName): MessageChannel => ({ name, send: () => Promise.reject(new Error(`${name} has no keys`)) });
  let teamEmail =
    own.email ??
    (resend !== undefined && from !== undefined
      ? new ResendEmail({ apiKey: resend, from, company: client.company, ...(replyTo !== undefined && { replyTo }), ...(send && { fetch: send }) })
      : undefined);
  const accessToken = value("WHATSAPP_ACCESS_TOKEN");
  const phoneNumberId = value("WHATSAPP_PHONE_NUMBER_ID");
  const apiVersion = value("META_GRAPH_VERSION");
  let realWhatsApp =
    own.whatsapp ??
    (accessToken !== undefined && phoneNumberId !== undefined
      ? new WhatsAppCloud({ accessToken, phoneNumberId, ...(apiVersion !== undefined && { apiVersion }), ...(send && { fetch: send }) })
      : undefined);
  if (client.channels.includes("email") && !teamEmail) {
    problems.push('- "email" is in channels: set RESEND_API_KEY and EMAIL_FROM');
    teamEmail = missing("email");
  }
  if (client.channels.includes("whatsapp") && !realWhatsApp) {
    problems.push('- "whatsapp" is in channels: set WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID');
    realWhatsApp = missing("whatsapp");
  }
  const token = value("HOOK_TOKEN") ?? "";
  if (token.length < MIN_TOKEN) problems.push(`- Set HOOK_TOKEN to a random text of at least ${MIN_TOKEN} characters: it protects the webhooks`);

  const toCustomers = (channel: MessageChannel | undefined, name: "email" | "whatsapp"): MessageChannel | undefined => {
    if (!channel || !client.channels.includes(name)) return undefined;
    return client.testMode ? new TestModeChannel(channel, client.testMode[name]) : channel;
  };
  const email = toCustomers(teamEmail, "email");
  const whatsapp = toCustomers(realWhatsApp, "whatsapp");

  if (!crm || !ai) throw new Error(`This client cannot start yet:\n${problems.join("\n")}`);
  const chatUrl = value("ALERT_WEBHOOK_URL");
  const alertChannels: AlertChannel[] = own.alerts ?? [
    ...(chatUrl !== undefined ? [new ChatAlerts(chatUrl, send)] : []),
    ...(teamEmail ? [new EmailAlerts(teamEmail, crm, client.alertEmails)] : []),
  ];
  if (alertChannels.length === 0) problems.push("- Nobody would hear the alerts: set ALERT_WEBHOOK_URL, or email with RESEND_API_KEY and EMAIL_FROM");
  const alerts = new Alerts({ channels: alertChannels, now, logger });

  const background = new Set<Promise<unknown>>();
  const parts: Parts = {
    client, env, crm, ai, alerts, logger, now,
    ...(email && { email }),
    ...(whatsapp && { whatsapp }),
    ...(teamEmail && { teamEmail }),
    ...(own.reviews && { reviewSource: own.reviews }),
    ...(dataDir !== undefined && { dataDir }),
    ...(send && { fetch: send }),
    ...(options.retry && { retry: options.retry }),
    background: (work, what) => {
      const safe = work.catch((error: unknown) => logger.error("Work after a webhook failed", { what, error })).finally(() => background.delete(safe));
      background.add(safe);
    },
  };
  const wired = attempt(() => wireModules(parts));
  if (!wired || problems.length > 0) {
    wired?.stop();
    throw new Error(`This client cannot start yet:\n${problems.join("\n")}`);
  }

  const extra = extensions.extend?.({ ...parts, modules: wired.modules }) ?? {};
  const jobs: Job[] = [
    ...wired.jobs,
    ...(extra.jobs ?? []),
    // AI_MAX_COST_USD is the limit of one day.
    ...("resetCost" in ai && typeof ai.resetCost === "function" ? [{ name: "ai-budget", schedule: { at: "00:00" }, run: async () => (ai as { resetCost: () => void }).resetCost() }] : []),
  ];
  const repeated = jobs.map(({ name }) => name).find((name, index, all) => all.indexOf(name) !== index);
  if (repeated !== undefined) throw new Error(`Two jobs are called "${repeated}"`);

  const scheduler = new Scheduler({
    jobs,
    timezone: client.businessHours.timezone,
    logger: logger.child("scheduler"),
    now,
    ...(dataDir !== undefined && { store: new FileJobStore(join(dataDir, "jobs.json")) }),
    onFailure: async (name) => void (await alerts.send({ level: "critical", title: `"${name}" failed`, message: "It will be tried again at its next time. The log has the details." })),
  });
  const status = () => ({ jobs: scheduler.status(), ai: ai.usage() });
  const hooks: Hook[] = [
    ...wired.hooks,
    ...(extra.hooks ?? []),
    { method: "GET", path: "/status", about: "When each job ran, and what the AI cost", auth: "token", run: () => Promise.resolve({ status: 200, body: { company: client.company, modules: enabledModules(client), testMode: client.testMode !== undefined, ...status() } }) },
  ];
  const paths = hooks.map(({ method, path }) => `${method} ${path}`);
  const taken = paths.find((path, index) => paths.indexOf(path) !== index);
  if (taken !== undefined) throw new Error(`Two webhooks use "${taken}"`);

  const server = createHookServer({ hooks, token, logger: logger.child("server") });
  return {
    client, modules: wired.modules, crm, ai, hooks, jobs, scheduler, status,
    start: (port) =>
      new Promise((resolve, reject) => {
        if (crm instanceof LocalCrm) crm.daily();
        server.once("error", reject);
        server.listen(port, () => {
          scheduler.start();
          const address = server.address();
          resolve({ port: typeof address === "object" && address ? address.port : port });
        });
      }),
    stop: async () => {
      if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
      await scheduler.stop();
      await modulesIdle(wired.modules);
      await Promise.all(background);
      wired.stop();
      if (crm instanceof LocalCrm && !own.crm) crm.close();
    },
  };
}

const modulesIdle = async (modules: Modules): Promise<void> => void (await modules.instantReply?.onIdle());
