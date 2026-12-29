import { createInterface } from "node:readline";
import { zoneSchema } from "../src/business/fields.ts";
import { tick } from "../src/business/engine.ts";
import { PGlite } from "@electric-sql/pglite";
import { acquire } from "../src/business/lock.ts";
import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { Business, restoreBusiness, brandSchema } from "../src/business/database.ts";
import { CompanyPanel } from "../src/business/app.ts";
import { panelServer } from "../src/panel/server.ts";
import { hosted } from "../src/business/hosted.ts";
import { saveExternal, loadExternal } from "../src/business/backup.ts";
import { Ledger } from "../src/business/ledger.ts";
import { liveService } from "../src/business/live.ts";

async function installationZone(value?: string) {
  if (value === undefined) {
    const reader = createInterface({ input: process.stdin, output: process.stdout });
    try {
      process.stdout.write("Zona horaria del negocio (IANA, por ejemplo America/Chicago o UTC) / Business time zone: ");
      for await (const line of reader) {
        value = line;
        break;
      }
    } finally {
      reader.close();
    }
  }
  const zone = zoneSchema.safeParse(value);
  if (!zone.success) {
    console.error("Zona horaria inválida. Usa --zone America/Chicago u otra zona IANA. / Enter a valid IANA time zone.");
    throw new Error("Time zone required");
  }
  return zone.data;
}
async function run() {
  const args = process.argv.slice(2);
  const flag = args[0] === "install" ? args.indexOf("--zone") : -1;
  const selected = flag === -1 ? undefined : (args.splice(flag, 2)[1] ?? "");
  const [action, slug, name, email, accent = "#176155", logo] = args;
  if (!slug || !/^[a-z][a-z0-9-]{1,50}$/.test(slug)) throw new Error();
  const root = join(".panel", "companies", slug);
  const env = process.env,
    address = env.PANEL_DATABASE_URL,
    external = env.PANEL_BACKUP_DIR,
    secret = env.PANEL_BACKUP_KEY;
  const open = (dir: string) => (address ? hosted(address, slug, env.PANEL_DATABASE_CA) : new PGlite(join(dir, "postgres")));
  const journal = (dir: string) => new Ledger(join(dir, "usage.sqlite"));
  if ((action === "restore" || action === "install") && name) {
    const temp = root + ".installing";
    if (existsSync(root) || existsSync(temp)) throw new Error();
    const zone = action === "install" ? await installationZone(selected) : undefined;
    mkdirSync(temp, { recursive: true, mode: 0o700 });
    if (action === "restore" && !name.endsWith(".crm")) {
      if (address) throw new Error();
      await restoreBusiness(name, join(temp, "postgres"));
    } else {
      const app = new Business(await open(temp));
      const ledger = journal(temp);
      try {
        if (action === "restore") {
          if (!secret) throw new Error();
          await loadExternal(app, ledger, slug, name, secret);
          writeFileSync(join(temp, "review-restore"), "Revisar bajas, cobros, entregas y gasto antes de arrancar.");
        } else {
          const png = logo ? readFileSync(logo) : undefined;
          if (!zone || !email || (png && (png.length > 150000 || png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a")))
            throw new Error();
          const brand = brandSchema.parse({
            name,
            accent,
            logo: png ? "data:image/png;base64," + png.toString("base64") : undefined,
          });
          const live = liveService(env, ledger, name);
          if ((address || live) && (!external || !secret || !existsSync(external) || Buffer.from(secret, "base64").length !== 32))
            throw new Error("Backup required");
          const code = await app.install(brand, email, zone);
          await app.db.query("update business set mode=$1,ledger_id=$2,tenant_slug=$3,channels_id=$4", [
            live ? "live" : "test",
            ledger.id,
            slug,
            live?.channelsId ?? null,
          ]);
          writeFileSync(join(temp, "invitation.txt"), code, { mode: 0o600, flag: "wx" });
        }
      } finally {
        ledger.db.close();
        await app.db.close();
      }
    }
    renameSync(temp, root);
    if (action === "install") console.log("Invitación privada · " + join(root, "invitation.txt"));
    return;
  }
  if (
    !existsSync(root) ||
    (!address && !existsSync(join(root, "postgres"))) ||
    !["start", "backup", "recover"].includes(action ?? "")
  )
    throw new Error();
  process.once("exit", acquire(join(root, "running.lock")));
  const app = new Business(await open(root));
  const ledger = journal(root);
  const close = async () => {
    await app.db.close();
    ledger.db.close();
  };
  let serving = false;
  try {
    await app.migrate();
    const panel = new CompanyPanel(app, await app.brand());
    const [binding] = (
      await app.db.query<{ mode: string; ledger_id: string; tenant_slug: string; channels_id: string | null }>(
        "select mode,ledger_id,tenant_slug,channels_id from business",
      )
    ).rows;
    if (
      !binding ||
      (binding.tenant_slug && binding.tenant_slug !== slug) ||
      (binding.ledger_id && binding.ledger_id !== ledger.id)
    )
      throw new Error("Tenant mismatch");
    if (!binding.mode) await app.db.query("update business set mode='test',ledger_id=$1,tenant_slug=$2", [ledger.id, slug]);
    if (action === "recover") {
      writeFileSync(join(root, "invitation.txt"), await app.resetOwner(), { mode: 0o600 });
      console.log("Código renovado · invitation.txt");
      return;
    }
    const backup = (manual = false) =>
      app.exclusive(() =>
        external && secret
          ? saveExternal(app, ledger, slug, external, secret, new Date(), manual)
          : app.backup(join(root, "backups"), new Date(), manual),
      );
    if ((address || binding.mode === "live" || external || secret) && (!external || !secret)) throw new Error("Backup required");
    if (action === "backup") {
      console.log(await backup(true));
      return;
    }
    const port = Number(env.PANEL_PORT ?? 4380);
    const origin = env.PANEL_ORIGIN ?? "http://127.0.0.1:" + port;
    app.live = liveService(env, ledger, panel.company);
    if (
      !!app.live !== (binding.mode === "live") ||
      (app.live && app.live.channelsId !== binding.channels_id) ||
      (app.live && (!origin.startsWith("https://") || existsSync(join(root, "review-restore"))))
    )
      throw new Error("Unsafe activation");
    const server = panelServer(panel, origin);
    await backup();
    if (app.live && (await app.person(app.db, "crm_owner")))
      await app.as("crm_owner", async (crm, tx) => {
        const unknown = await tx.query<{ contact: string }>(
          "update messages set state='uncertain' where state='sending' returning contact",
        );
        for (const row of unknown.rows) await crm.updateContact(row.contact, { customFields: { pending: true, human: true } });
      });
    let busy = false;
    const jobs = setInterval(() => {
      if (busy) return;
      busy = true;
      void tick(app, panel.company)
        .catch(() => console.error("Job failed"))
        .finally(() => {
          busy = false;
        });
    }, 60000);
    const timer = setInterval(() => {
      void backup().catch(() => console.error("Copia fallida"));
    }, 3600000);
    server.listen(port, "127.0.0.1", () => console.log(origin));
    serving = true;
    function stop() {
      clearInterval(timer);
      clearInterval(jobs);
      server.close(() => {
        void app.exclusive(close);
      });
    }
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  } finally {
    if (!serving) await close();
  }
}
await run().catch(() => {
  console.error("Comprueba el comando, la carpeta privada, el modo y las copias. Consulta docs/panel-real-report.md.");
  process.exitCode = 1;
});
