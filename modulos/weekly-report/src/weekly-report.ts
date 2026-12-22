import {
  createLogger,
  retry,
  type AiAdapter,
  type Alerts,
  type CrmAdapter,
  type Logger,
  type MessageChannel,
  type RetryOptions,
} from "../../../src/core/index.ts";
import { parseConfig, type WeeklyReportConfig } from "./config.ts";
import { recommendationLines, summaryLines } from "./insights.ts";
import { computeMetrics, type Metrics } from "./metrics.ts";
import { renderHtml, renderText, subjectFor, type ReportContent } from "./render.ts";
import { rewrite, type Written } from "./summary.ts";

export interface Report {
  subject: string;
  metrics: Metrics;
  summary: Written;
  recommendations: Written;
  html: string;
  text: string;
}

export interface Delivery {
  emailed: string[];
  /** The short text reached at least one alert channel. */
  chat: boolean;
  failed: { to: string; error: unknown }[];
}

export interface WeeklyReportOptions {
  crm: CrmAdapter;
  ai: AiAdapter;
  /** Needed to email the report. */
  email?: MessageChannel;
  /** Slack, Teams... for the short text. */
  alerts?: Alerts;
  /** Raw or parsed config. Validated here. */
  config?: unknown;
  logger?: Logger;
  now?: () => Date;
  retry?: RetryOptions;
}

export class WeeklyReport {
  readonly #crm: CrmAdapter;
  readonly #ai: AiAdapter;
  readonly #email: MessageChannel | undefined;
  readonly #alerts: Alerts | undefined;
  readonly #config: WeeklyReportConfig;
  readonly #logger: Logger;
  readonly #now: () => Date;
  readonly #retry: RetryOptions;

  constructor(options: WeeklyReportOptions) {
    this.#crm = options.crm;
    this.#ai = options.ai;
    this.#email = options.email;
    this.#alerts = options.alerts;
    this.#config = parseConfig(options.config);
    this.#logger = options.logger ?? createLogger({ scope: "weekly-report" });
    this.#now = options.now ?? (() => new Date());
    this.#retry = options.retry ?? {};
    if (this.#config.emailTo.length > 0 && this.#email?.name !== "email") {
      throw new Error("emailTo is set, so an email channel is needed");
    }
  }

  /** Counts the numbers and writes the report. Sends nothing. */
  async build(): Promise<Report> {
    const config = this.#config;
    const metrics = await computeMetrics(this.#crm, config, this.#now());
    const rules = { summary: summaryLines(metrics, config), recommendations: recommendationLines(metrics, config) };
    const facts = [...rules.summary, ...rules.recommendations];
    const write = async (kind: "summary" | "recommendations"): Promise<Written> => {
      if (!config.ai.enabled) return { lines: rules[kind], writtenBy: "rules" };
      const written = await rewrite({
        ai: this.#ai,
        purpose: kind === "summary" ? "weekly_summary" : "weekly_recommendations",
        key: kind === "summary" ? "line" : "rec",
        lines: rules[kind],
        facts,
        language: config.language,
        timeoutMs: config.ai.timeoutMs,
      });
      if (written.reason) this.#logger.warn("AI text not used", { part: kind, reason: written.reason });
      return written;
    };
    const summary = await write("summary");
    const recommendations = await write("recommendations");
    const content: ReportContent = {
      company: config.company,
      language: config.language,
      timezone: config.timezone,
      metrics,
      summary: summary.lines,
      recommendations: recommendations.lines,
      aiWritten: summary.writtenBy === "ai" || recommendations.writtenBy === "ai",
    };
    return {
      subject: subjectFor(content),
      metrics,
      summary,
      recommendations,
      html: renderHtml(content),
      text: renderText(content),
    };
  }

  /** Emails the report and posts the short text. A failure with one recipient does not stop the others. */
  async send(report?: Report): Promise<Delivery> {
    const built = report ?? (await this.build());
    const delivery: Delivery = { emailed: [], chat: false, failed: [] };
    for (const to of this.#config.emailTo) {
      try {
        await retry(
          () =>
            (this.#email as MessageChannel).send({
              to,
              subject: built.subject,
              body: built.text.replaceAll("*", ""),
              html: built.html,
              idempotencyKey: `weekly-report:${built.metrics.period.to}:${to}`,
            }),
          this.#retry,
        );
        delivery.emailed.push(to);
      } catch (error) {
        this.#logger.error("Report not emailed", { error });
        delivery.failed.push({ to, error });
      }
    }
    if (this.#config.chat && this.#alerts) {
      const result = await this.#alerts.send({ level: "info", title: built.subject, message: built.text });
      delivery.chat = result.delivered.length > 0;
      delivery.failed.push(...result.failed.map(({ channel, error }) => ({ to: channel, error })));
    }
    return delivery;
  }
}
