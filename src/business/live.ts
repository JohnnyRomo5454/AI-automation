import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { Webhook } from "svix";
import { z } from "zod";
import { verifyWhatsAppSignature, readWhatsAppWebhook, whatsAppPhone } from "../../modulos/whatsapp-ai-bot/src/index.ts";
import { ResendEmail, WhatsAppCloud } from "../client/channels.ts";
import type { Ledger } from "./ledger.ts";
import type { Business } from "./database.ts";
import type { Transaction } from "@electric-sql/pglite";

const key = z.string().trim().min(1);
const settings = z.object({
  PANEL_MODE: z.literal("live"),
  RESEND_FROM: z.email(),
  RESEND_API_KEY: key,
  RESEND_WEBHOOK_SECRET: key,
  WA_PHONE_ID: z.string().regex(/^\d+$/),
  WA_ACCESS_TOKEN: key,
  WA_APP_SECRET: key,
  WA_VERIFY_TOKEN: key,
  OPENAI_API_KEY: key,
});
export type Live = NonNullable<ReturnType<typeof liveService>>;
export type Context = { live: Live; event: string; review: boolean };
export const contexts = new WeakMap<Transaction, Context>();
function eventKey(id: string) {
  const h = createHash("sha256").update(id).digest("hex");
  return [h.slice(0, 8), h.slice(8, 12), "4" + h.slice(13, 16), "8" + h.slice(17, 20), h.slice(20, 32)].join("-");
}
export function liveService(
  env: Record<string, string | undefined>,
  ledger: Ledger,
  company: string,
  send: typeof fetch = fetch,
) {
  const result = settings.safeParse(env);
  if (!result.success) return;
  const cfg = result.data;
  const safe: typeof fetch = (url, init) => send(url, { ...init, redirect: "error" });
  const verify = new Webhook(cfg.RESEND_WEBHOOK_SECRET);
  return {
    ledger,
    channelsId: hash(cfg.RESEND_FROM.toLowerCase() + "|" + cfg.WA_PHONE_ID).toString("hex"),
    apiKey: cfg.OPENAI_API_KEY,
    fetch: safe,
    email: new ResendEmail({ apiKey: cfg.RESEND_API_KEY, from: cfg.RESEND_FROM, company, fetch: safe }),
    whatsapp: new WhatsAppCloud({ accessToken: cfg.WA_ACCESS_TOKEN, phoneNumberId: cfg.WA_PHONE_ID, fetch: safe }),
    async receive(url: URL, headers: IncomingHttpHeaders, raw: string, accept: (fields: URLSearchParams) => Promise<unknown>) {
      if (url.pathname === "/hooks/whatsapp") {
        const q = url.searchParams;
        if (
          !raw &&
          q.get("hub.mode") === "subscribe" &&
          timingSafeEqual(hash(q.get("hub.verify_token") ?? ""), hash(cfg.WA_VERIFY_TOKEN))
        )
          return z.string().regex(/^\d+$/).parse(q.get("hub.challenge"));
        if (!verifyWhatsAppSignature(raw, String(headers["x-hub-signature-256"]), cfg.WA_APP_SECRET))
          throw new Error("Signature");
        const payload: unknown = JSON.parse(raw);
        const envelope = z
          .object({
            entry: z.array(
              z.object({ changes: z.array(z.object({ value: z.object({ metadata: z.object({ phone_number_id: key }) }) })) }),
            ),
          })
          .parse(payload);
        for (const entry of envelope.entry)
          for (const change of entry.changes)
            if (change.value.metadata?.phone_number_id !== cfg.WA_PHONE_ID) throw new Error("Wrong number");
        for (const item of readWhatsAppWebhook(payload)) {
          const phone = whatsAppPhone(item.from);
          if (!phone || !item.at || item.at.getTime() > Date.now() + 60000) throw new Error("Invalid sender");
          await accept(
            new URLSearchParams({
              op: "whatsapp",
              key: eventKey("wa:" + item.id),
              name: item.name || "WhatsApp",
              phone,
              text: item.text?.trim() || "[Media]",
              received: item.at.toISOString(),
              media: item.text ? "" : "1",
            }),
          );
        }
      } else if (url.pathname === "/hooks/resend") {
        verify.verify(raw, {
          "svix-id": String(headers["svix-id"]),
          "svix-signature": String(headers["svix-signature"]),
          "svix-timestamp": String(headers["svix-timestamp"]),
        });
        const event = z.object({ type: key, data: z.unknown() }).parse(JSON.parse(raw));
        if (event.type !== "email.received") return "ok";
        const data = z.object({ email_id: z.uuid(), from: key, to: z.array(z.string()) }).parse(event.data);
        const mailbox = (v: string) => z.email().parse((/<([^<>]+)>$/.exec(v)?.[1] ?? v).trim().toLowerCase());
        if (!data.to.some((addr) => mailbox(addr) === cfg.RESEND_FROM.toLowerCase())) throw new Error("Wrong mailbox");
        const email = mailbox(data.from);
        if (email === cfg.RESEND_FROM.toLowerCase()) return "ok";
        const response = await safe("https://api.resend.com/emails/receiving/" + data.email_id, {
          headers: { authorization: "Bearer " + cfg.RESEND_API_KEY },
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw new Error("Email unavailable");
        const { text } = z.object({ text: z.string().nullish() }).parse(await response.json());
        await accept(
          new URLSearchParams({
            op: "incoming",
            key: eventKey("email:" + data.email_id),
            email,
            name: email.split("@")[0]!,
            text: text?.trim() || "[HTML]",
            media: text?.trim() ? "" : "1",
          }),
        );
      } else throw new Error();
      return "ok";
    },
  };
}
const hash = (value: string) => createHash("sha256").update(value).digest();

// The claim is committed before the network call. Ambiguous outcomes require manual reconciliation.
export async function dispatch(app: Business) {
  const live = app.live;
  if (!live) return;
  for (let i = 0; i < 100; i++) {
    const row = await app.as("crm_owner", async (crm, tx) => {
      const [m] = (
        await tx.query<{
          delivery: string;
          contact: string;
          channel: "email" | "whatsapp";
          destination: string;
          body: string;
          recent: boolean;
        }>(`
 select delivery,contact,channel,destination,body,exists(select 1 from messages i where i.contact=o.contact and i.direction='in' and i.channel='whatsapp' and i.received_at>now()-interval '24 hours' and i.destination=o.destination) recent
 from messages o where state='queued' order by seq limit 1`)
      ).rows;
      if (!m) return;
      const contact = (await crm.listContacts()).find((c) => c.id === m.contact);
      const auto = m.delivery.startsWith("auto:");
      const allowed =
        contact &&
        !contact.doNotContact &&
        m.destination &&
        (m.channel === "email" ? contact.email === m.destination : contact.phone === m.destination && m.recent) &&
        (!auto ||
          (!contact.customFields.human &&
            !contact.customFields.pending &&
            (await tx.query("select 1 from business where settings->>'autoReply'='true'")).rows.length));
      await tx.query("update messages set state=$2 where delivery=$1", [m.delivery, allowed ? "sending" : "blocked"]);
      if (!allowed && contact && !contact.doNotContact)
        await crm.updateContact(contact.id, { customFields: { pending: true, human: true } });
      return allowed ? m : null;
    });
    if (row === undefined) return;
    if (!row) continue;
    let state = "uncertain";
    try {
      await live[row.channel].send({ to: row.destination, body: row.body, idempotencyKey: row.delivery });
      state = "accepted";
    } catch {
      /* Delivery may already have occurred. */
    }
    await app.as("crm_owner", async (crm, tx) => {
      await tx.query("update messages set state=$2 where delivery=$1", [row.delivery, state]);
      if (state === "uncertain") await crm.updateContact(row.contact, { customFields: { pending: true, human: true } });
    });
  }
}
