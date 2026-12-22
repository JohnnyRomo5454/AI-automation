import type { Language } from "../ai/types.ts";

export type ChannelName = "email" | "whatsapp";

/** A message approved in advance by the provider. WhatsApp requires one to start a conversation. */
export interface MessageTemplate {
  name: string;
  language: Language;
  /** Values of the template placeholders, in order. */
  variables: string[];
}

export interface Attachment {
  filename: string;
  contentType: string;
  content: Uint8Array;
}

export interface OutgoingMessage {
  /** Email address or E.164 phone, depending on the channel. */
  to: string;
  /** Only for email. */
  subject?: string;
  /** Full text. With a template, this is how the message reads once filled. */
  body: string;
  /** Only for email: the same message as a web page. `body` is the plain-text version. */
  html?: string;
  /** Files that go with the message: an invoice, a contract. */
  attachments?: Attachment[];
  /** When present, the channel must send the approved template instead of free text. */
  template?: MessageTemplate;
  /** Same key, same message: providers that support it use it to avoid sending twice. */
  idempotencyKey?: string;
}

export interface SendReceipt {
  /** Id given by the provider. */
  id: string;
}

/** The only door between modules and an email or WhatsApp provider. */
export interface MessageChannel {
  readonly name: ChannelName;
  /** Throws when the provider does not accept the message. Throw `HttpError` so temporary failures are retried. */
  send(message: OutgoingMessage): Promise<SendReceipt>;
}
