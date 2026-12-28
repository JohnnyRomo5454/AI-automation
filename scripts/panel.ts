import { panelHooks } from "../src/panel/hooks.ts";
import { createHookServer } from "../src/client/server.ts";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { LocalCrm, MockAi, createAi, restore } from "../src/core/index.ts";
import { parseClient, readClientFolder, ResendEmail, WhatsAppCloud, type Env } from "../src/client/index.ts";
import { Dashboard } from "../src/panel/views.ts";
import { quiet } from "../src/panel/service.ts";
import { panelServer } from "../src/panel/server.ts";

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { "no-open": { type: "boolean" } } });
  const [name, source, target] = positionals;
  if (name === "restore") {
    if (!source || !target) throw new Error();
    restore(source, target);
    console.log("Copia restaurada");
    return;
  }
  const demo = !name;
  const folder = name ? await readClientFolder(name) : undefined;
  const env: Env = folder?.env ?? {};
  const client = parseClient(
    folder?.config ?? {
      company: "Taller Olivo",
      language: "es",
      businessHours: { timezone: "UTC" },
      modules: Object.fromEntries(
        ["lead-capture", "instant-reply", "appointments", "follow-up", "deal-to-invoice", "weekly-report", "collections"].map(
          (n) => [n, {}],
        ),
      ),
    },
  );
  const file = demo ? ".panel/demo.sqlite" : join(folder!.dataDir, "crm.sqlite");
  const crm = new LocalCrm(file, { logger: quiet, phone: client.phone, roles: client.roles });
  const email =
    env.RESEND_API_KEY && env.EMAIL_FROM
      ? new ResendEmail({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM, company: client.company })
      : undefined;
  const whatsapp =
    client.channels.includes("whatsapp") && env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID
      ? new WhatsAppCloud({
          accessToken: env.WHATSAPP_ACCESS_TOKEN,
          phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
          apiVersion: env.META_GRAPH_VERSION || undefined,
        })
      : undefined;
  if (!demo && !client.testMode && client.channels.includes("email") && !email) throw new Error();
  if (!demo && client.channels.includes("whatsapp") && (!whatsapp || !env.WHATSAPP_APP_SECRET || !env.WHATSAPP_VERIFY_TOKEN))
    throw new Error();
  const desk = new Dashboard({
    crm,
    client,
    env,
    demo,
    email: client.channels.includes("email") ? email : undefined,
    whatsapp,
    ai: demo || client.testMode ? new MockAi() : createAi({ env, hosted: { logger: quiet } }),
  });
  const port = Number(env.PANEL_PORT ?? 4310);
  const origin = env.PANEL_ORIGIN ?? "http://127.0.0.1:" + port;
  const server = panelServer(desk, origin, { owner: env.PANEL_OWNER, ...(env.PANEL_STAFF && { staff: env.PANEL_STAFF }) });
  if (demo && !(await crm.listContacts()).length) {
    await desk.receive({
      id: "sample",
      name: "Luis Vega",
      email: "luis@olivo.test",
      text: "¿Tienen espacio esta semana para una revisión?",
    });
  }
  if (!demo) {
    const token = env.HOOK_TOKEN;
    if (!token || token.length < 24) throw new Error();
    createHookServer({
      token,
      logger: quiet,
      hooks: panelHooks(desk),
    }).listen(port + 1, "127.0.0.1");
    setInterval(() => {
      void desk.tick().catch(() => console.error("Error de programación"));
    }, 60000);
  }
  crm.daily();
  server.listen(port, "127.0.0.1", () => {
    console.log("Panel · " + origin);
    if (demo && !values["no-open"]) {
      const [command, ...args] =
        process.platform === "win32"
          ? ["rundll32.exe", "url.dll,FileProtocolHandler"]
          : process.platform === "darwin"
            ? ["open"]
            : ["xdg-open"];
      spawn(command, [...args, origin], { detached: true, stdio: "ignore" })
        .on("error", () => console.log("Abre " + origin))
        .unref();
    }
  });
}
await main().catch(() => {
  console.error("No se pudo iniciar. Revisa la configuración y la ruta de datos.");
  process.exitCode = 1;
});
