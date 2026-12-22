import type { Logger } from "./logger.ts";

export type AlertLevel = "info" | "warning" | "critical";

export interface Alert {
  level: AlertLevel;
  title: string;
  message: string;
  /** User ids or addresses the alert is for. Empty or missing means the channel's default audience. */
  recipients?: string[];
  context?: Record<string, unknown>;
}

export interface SentAlert extends Alert {
  /** ISO 8601. */
  at: string;
}

/** Where alerts go: Slack, email, SMS... */
export interface AlertChannel {
  readonly name: string;
  send(alert: SentAlert): Promise<void>;
}

/** Keeps alerts in memory. Used by tests and demos. */
export class MockAlertChannel implements AlertChannel {
  readonly name: string;
  readonly sent: SentAlert[] = [];

  constructor(name = "mock") {
    this.name = name;
  }

  async send(alert: SentAlert): Promise<void> {
    this.sent.push(structuredClone(alert));
  }
}

export interface AlertResult {
  delivered: string[];
  failed: { channel: string; error: unknown }[];
}

/** Sends each alert to every channel. One broken channel never blocks the others or the caller. */
export class Alerts {
  readonly #channels: readonly AlertChannel[];
  readonly #now: () => Date;
  readonly #logger: Logger | undefined;

  constructor(options: { channels: readonly AlertChannel[]; now?: () => Date; logger?: Logger }) {
    this.#channels = options.channels;
    this.#now = options.now ?? (() => new Date());
    this.#logger = options.logger;
  }

  async send(alert: Alert): Promise<AlertResult> {
    const sent: SentAlert = { ...alert, at: this.#now().toISOString() };
    const result: AlertResult = { delivered: [], failed: [] };
    await Promise.all(
      this.#channels.map(async (channel) => {
        try {
          await channel.send(sent);
          result.delivered.push(channel.name);
        } catch (error) {
          result.failed.push({ channel: channel.name, error });
          this.#logger?.error("Alert channel failed", { channel: channel.name, title: alert.title, error });
        }
      }),
    );
    return result;
  }
}
