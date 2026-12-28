import { z } from "zod";
import { readWhatsAppWebhook, verifyWhatsAppSignature } from "../../modulos/whatsapp-ai-bot/src/index.ts";
import { sameSecret, ok, type Hook } from "../client/server.ts";
import type { Desk } from "./service.ts";

/** The hook server is separate. A browser session is never a webhook credential. */
export function panelHooks(desk: Desk): Hook[] {
  const { env } = desk.options;
  const hooks: Hook[] = ["/hooks/replies", "/hooks/forms"].map((path) => ({
    path,
    method: "POST",
    auth: "token",
    about: "Inbox",
    async run(req) {
      const payload = z
        .object({
          id: z.string(),
          email: z.string(),
          name: z.string().optional(),
          text: z.string().optional(),
          message: z.string().optional(),
        })
        .parse(req.json());
      await desk.receive({ ...payload, text: payload.text ?? payload.message });
      return ok();
    },
  }));
  for (const path of ["/hooks/conversations", "/hooks/payments", "/hooks/hours"]) {
    hooks.push({
      path,
      method: "POST",
      auth: "token",
      about: "Module",
      async run(req) {
        const id = z.string().min(1).max(200).parse(req.header("idempotency-key"));
        await desk.write(path + ":" + id, async () => {
          const hook = desk.wired.hooks.find((h) => h.path === path && h.auth === "token");
          if (!hook) throw new Error("Module off");
          const answer = await hook.run(req);
          if (answer.status >= 400) throw new Error("Module rejected request");
          return "/";
        });
        return ok();
      },
    });
  }
  const secret = env.WHATSAPP_APP_SECRET,
    token = env.WHATSAPP_VERIFY_TOKEN;
  if (secret && token && desk.options.whatsapp) {
    hooks.push({
      method: "GET",
      path: "/hooks/whatsapp",
      about: "WhatsApp",
      auth: ({ query }) => query.get("hub.mode") === "subscribe" && sameSecret(query.get("hub.verify_token") ?? undefined, token),
      run: async ({ query }) => ok(query.get("hub.challenge") ?? ""),
    });
    hooks.push({
      method: "POST",
      path: "/hooks/whatsapp",
      about: "WhatsApp",
      auth: (req) => verifyWhatsAppSignature(req.rawBody, req.header("x-hub-signature-256"), secret),
      async run(req) {
        for (const message of readWhatsAppWebhook(req.json())) await desk.whatsApp(message);
        return ok();
      },
    });
  }
  return hooks;
}
