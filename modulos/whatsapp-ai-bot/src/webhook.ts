/** WhatsApp Business Cloud API webhooks (Meta). */
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { normalizePhone } from "../../../src/core/index.ts";

export interface IncomingMessage {
  /** Id given by WhatsApp. The same id twice is the same delivery. */
  id: string;
  /** Phone with country code. */
  from: string;
  /** WhatsApp profile name. */
  name?: string;
  /** Missing for audios, pictures... */
  text?: string;
  /** When it was written. Defaults to now. */
  at?: Date;
}

const messageSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  timestamp: z.string().regex(/^\d+$/).optional(),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
  // [VERIFICAR] Shapes of button answers and captions: this bot does not send buttons.
  button: z.object({ text: z.string() }).optional(),
  interactive: z
    .object({
      button_reply: z.object({ title: z.string() }).optional(),
      list_reply: z.object({ title: z.string() }).optional(),
    })
    .optional(),
  image: z.object({ caption: z.string().optional() }).optional(),
});

const payloadSchema = z.object({
  entry: z.array(
    z.object({
      changes: z.array(
        z.object({
          value: z.object({
            contacts: z.array(z.object({ wa_id: z.string().optional(), profile: z.object({ name: z.string().optional() }).optional() })).optional(),
            messages: z.array(z.unknown()).optional(),
          }),
        }),
      ),
    }),
  ),
});

/** Nothing to answer. */
const IGNORED_TYPES = new Set(["reaction", "system", "unsupported"]);

/**
 * The messages of a webhook body. Delivery statuses and anything it cannot read are left out.
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/text
 */
export function readWhatsAppWebhook(payload: unknown): IncomingMessage[] {
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success) return [];
  const values = parsed.data.entry.flatMap((entry) => entry.changes.map((change) => change.value));
  return values.flatMap(({ contacts = [], messages = [] }) =>
    messages.flatMap((raw): IncomingMessage[] => {
      const { data } = messageSchema.safeParse(raw);
      if (!data || IGNORED_TYPES.has(data.type)) return [];
      const name = (contacts.find((contact) => contact.wa_id === data.from) ?? contacts[0])?.profile?.name;
      const text = data.text?.body ?? data.button?.text ?? data.interactive?.button_reply?.title ?? data.interactive?.list_reply?.title ?? data.image?.caption;
      return [
        {
          id: data.id,
          from: data.from,
          ...(name !== undefined && { name }),
          ...(text !== undefined && { text }),
          ...(data.timestamp !== undefined && { at: new Date(Number(data.timestamp) * 1000) }),
        },
      ];
    }),
  );
}

/**
 * Header `X-Hub-Signature-256`: "sha256=" and the HMAC of the body with the App Secret. Needs the body exactly as it
 * arrived, before parsing the JSON. https://developers.facebook.com/docs/graph-api/webhooks/getting-started
 */
export function verifyWhatsAppSignature(rawBody: string, header: string | undefined, appSecret: string): boolean {
  if (!appSecret || !header) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", appSecret).update(rawBody).digest("hex")}`);
  const received = Buffer.from(header);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

/** WhatsApp gives the digits without "+". */
export function whatsAppPhone(from: string): string | undefined {
  const digits = from.replace(/\D/g, "");
  // [VERIFICAR] WhatsApp may write Mexican mobiles as 52 1 + 10 digits; forms and CRMs do not.
  return normalizePhone(`+${/^521\d{10}$/.test(digits) ? `52${digits.slice(3)}` : digits}`);
}
