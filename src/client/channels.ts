/** Real email, WhatsApp and team alerts. A client with another provider brings its own in `extensions.ts`. */
import { z } from "zod";
import {
  HttpError,
  parseRetryAfter,
  type AlertChannel,
  type ChannelName,
  type CrmAdapter,
  type MessageChannel,
  type OutgoingMessage,
  type SendReceipt,
  type SentAlert,
} from "../core/index.ts";

export type Fetch = typeof fetch;
const TIMEOUT_MS = 15_000;

async function postJson(send: Fetch, url: string, body: unknown, headers: Record<string, string> = {}): Promise<{ response: Response; answer: unknown }> {
  const response = await send(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return { response, answer: await response.json().catch(() => null) };
}

/** The provider's own text is left out: it can repeat an address or the message. */
function refusal(provider: string, response: Response, detail = "", status = response.status): HttpError {
  const retryAfterMs = parseRetryAfter(response.headers.get("retry-after"));
  return new HttpError(status, `${provider} refused the message (HTTP ${response.status}${detail})`, retryAfterMs === undefined ? {} : { retryAfterMs });
}

/** Without the characters that would break a `From` header. */
const displayName = (name: string): string => name.replace(/[\p{Cc}"<>()[\]\\,;:@]+/gu, " ").replace(/\s+/gu, " ").trim();

export interface ResendOptions {
  apiKey: string;
  /** An address of a domain verified in Resend. */
  from: string;
  /** Shown as the sender. */
  company: string;
  /** Where the answers of the customers arrive. */
  replyTo?: string;
  fetch?: Fetch;
}

/** Email through Resend. https://resend.com/docs/api-reference/emails/send-email */
export class ResendEmail implements MessageChannel {
  readonly name = "email";
  readonly #options: ResendOptions;

  constructor(options: ResendOptions) {
    this.#options = options;
  }

  async send(message: OutgoingMessage): Promise<SendReceipt> {
    const { apiKey, from, company, replyTo, fetch: send = fetch } = this.#options;
    const sender = displayName(company);
    const { response, answer } = await postJson(
      send,
      "https://api.resend.com/emails",
      {
        from: sender === "" ? from : `${sender} <${from}>`,
        to: [message.to],
        subject: message.subject ?? company,
        text: message.body,
        ...(message.html !== undefined && { html: message.html }),
        ...(replyTo !== undefined && { reply_to: replyTo }),
        ...(message.attachments && {
          attachments: message.attachments.map(({ filename, content }) => ({ filename, content: Buffer.from(content).toString("base64") })),
        }),
      },
      {
        authorization: `Bearer ${apiKey}`,
        // Resend remembers it for 24 hours, up to 256 characters.
        ...(message.idempotencyKey !== undefined && { "idempotency-key": message.idempotencyKey.slice(0, 256) }),
      },
    );
    const accepted = z.object({ id: z.string().min(1) }).safeParse(answer);
    if (response.ok && accepted.success) return { id: accepted.data.id };
    const reason = z.object({ name: z.string().regex(/^[a-z_]{1,60}$/) }).safeParse(answer);
    throw refusal("Resend", response, reason.success ? `, ${reason.data.name}` : "");
  }
}

/** The app, the account, the number, and the number to one person: all of them pass by waiting. */
const TOO_FAST = new Set([4, 80007, 130429, 131056]);
export const GRAPH_VERSION = "v27.0";

export interface WhatsAppOptions {
  accessToken: string;
  phoneNumberId: string;
  /** Default `GRAPH_VERSION`. */
  apiVersion?: string;
  fetch?: Fetch;
}

/** WhatsApp Business Cloud API. https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview */
export class WhatsAppCloud implements MessageChannel {
  readonly name = "whatsapp";
  readonly #options: WhatsAppOptions;

  constructor(options: WhatsAppOptions) {
    this.#options = options;
  }

  async send(message: OutgoingMessage): Promise<SendReceipt> {
    const { accessToken, phoneNumberId, apiVersion = GRAPH_VERSION, fetch: send = fetch } = this.#options;
    const { template } = message;
    const content = template
      ? {
          type: "template",
          template: {
            name: template.name,
            language: { code: template.language },
            ...(template.variables.length > 0 && {
              components: [{ type: "body", parameters: template.variables.map((text) => ({ type: "text", text })) }],
            }),
          },
        }
      : { type: "text", text: { preview_url: false, body: message.body } };
    const { response, answer } = await postJson(
      send,
      `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(phoneNumberId)}/messages`,
      { messaging_product: "whatsapp", recipient_type: "individual", to: message.to, ...content },
      { authorization: `Bearer ${accessToken}` },
    );
    const accepted = z.object({ messages: z.array(z.object({ id: z.string() })).min(1) }).safeParse(answer);
    if (response.ok && accepted.success) return { id: accepted.data.messages[0]!.id };
    const failed = z.object({ error: z.object({ code: z.number() }) }).safeParse(answer);
    const code = failed.success ? failed.data.error.code : undefined;
    throw refusal("WhatsApp", response, code === undefined ? "" : `, code ${code}`, code !== undefined && TOO_FAST.has(code) ? 429 : response.status);
  }
}

/** While a client is being tested: customers get nothing, and the team sees what they would have received. */
export class TestModeChannel implements MessageChannel {
  readonly name: ChannelName;
  readonly #inner: MessageChannel;
  readonly #to: string | undefined;

  constructor(inner: MessageChannel, to: string | undefined) {
    this.name = inner.name;
    this.#inner = inner;
    this.#to = to;
  }

  async send(message: OutgoingMessage): Promise<SendReceipt> {
    if (this.#to === undefined) throw new Error(`testMode has no ${this.name} address, so nothing is sent by ${this.name}`);
    // A template cannot be changed: Meta compares it with the approved one.
    if (message.template) return this.#inner.send({ ...message, to: this.#to });
    return this.#inner.send({
      ...message,
      to: this.#to,
      body: `[TEST, for ${message.to}]\n\n${message.body}`,
      ...(message.subject !== undefined && { subject: `[TEST] ${message.subject}` }),
    });
  }
}

/** An incoming webhook that takes `{ "text": ... }`, as Slack does. https://api.slack.com/messaging/webhooks */
export class ChatAlerts implements AlertChannel {
  readonly name = "chat";
  readonly #url: string;
  readonly #fetch: Fetch;

  constructor(url: string, send: Fetch = fetch) {
    this.#url = url;
    this.#fetch = send;
  }

  async send(alert: SentAlert): Promise<void> {
    const mark = { info: "ℹ️", warning: "⚠️", critical: "🚨" }[alert.level];
    const response = await this.#fetch(this.#url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: `${mark} ${alert.title}\n${alert.message}` }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new HttpError(response.status, `The chat refused the alert (HTTP ${response.status})`);
  }
}

/** To the people of the alert, by the email that the CRM has. To `fallback` when it is for nobody in particular. */
export class EmailAlerts implements AlertChannel {
  readonly name = "email";
  readonly #email: MessageChannel;
  readonly #crm: CrmAdapter;
  readonly #fallback: readonly string[];

  constructor(email: MessageChannel, crm: CrmAdapter, fallback: readonly string[]) {
    this.#email = email;
    this.#crm = crm;
    this.#fallback = fallback;
  }

  async send(alert: SentAlert): Promise<void> {
    const users = (alert.recipients ?? []).length > 0 ? await this.#crm.listUsers() : [];
    const known = (alert.recipients ?? []).flatMap((id) => {
      const address = id.includes("@") ? id : users.find((user) => user.id === id)?.email;
      return address === undefined ? [] : [address];
    });
    const to = [...new Set(known.length > 0 ? known : this.#fallback)];
    if (to.length === 0) throw new Error("Nobody to tell: add alertEmails to client.json");
    for (const address of to) await this.#email.send({ to: address, subject: `[${alert.level}] ${alert.title}`, body: alert.message });
  }
}
