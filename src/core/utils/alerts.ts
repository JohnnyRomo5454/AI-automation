import { silentLogger, type Logger } from "./logger.js";

export interface Alert {
  level: "info" | "warning" | "critical";
  title: string;
  message: string;
  /** Who should act on it (user id). */
  recipientId?: string;
  context?: Record<string, string | number | boolean>;
}

/** Where people get notified: Slack, email, WhatsApp... */
export interface AlertChannel {
  readonly name: string;
  send(alert: Alert): Promise<void>;
}

/** Keeps alerts in memory, for tests and demos. */
export class MockAlertChannel implements AlertChannel {
  readonly sent: Alert[] = [];
  constructor(readonly name = "mock") {}
  async send(alert: Alert): Promise<void> {
    this.sent.push(structuredClone(alert));
  }
}

/** Sends to several channels. If one is down the others still get the alert; fails only if all do. */
export class AlertFanout implements AlertChannel {
  readonly name = "fanout";
  constructor(private readonly channels: readonly AlertChannel[], private readonly logger: Logger = silentLogger) {}

  async send(alert: Alert): Promise<void> {
    const results = await Promise.allSettled(this.channels.map(async (channel) => channel.send(alert)));
    const errors: unknown[] = [];
    results.forEach((result, index) => {
      if (result.status === "fulfilled") return;
      errors.push(result.reason);
      this.logger.error("Alert channel failed", { channel: this.channels[index]?.name, error: result.reason });
    });
    if (errors.length > 0 && errors.length === this.channels.length) {
      throw new AggregateError(errors, `No channel could deliver the alert "${alert.title}"`);
    }
  }
}
