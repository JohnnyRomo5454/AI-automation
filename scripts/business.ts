import { tick } from "../src/business/engine.ts";
import { PGlite } from "@electric-sql/pglite";
import { acquire } from "../src/business/lock.ts";
import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { Business, restoreBusiness, brandSchema } from "../src/business/database.ts";
import { CompanyPanel } from "../src/business/app.ts";
import { panelServer } from "../src/panel/server.ts";

async function run() {
  const [action, slug, name, email, accent = "#176155", logo] = process.argv.slice(2);
  if (!slug || !/^[a-z][a-z0-9-]{1,50}$/.test(slug)) throw new Error();
  const root = join(".panel", "companies", slug);
  const data = join(root, "postgres");
  if (action === "restore" && name) {
    if (existsSync(root)) throw new Error();
    mkdirSync(root, { recursive: true, mode: 0o700 });
    await restoreBusiness(name, data);
    return;
  }
  if (action === "install" && name && email) {
    if (existsSync(root)) throw new Error();
    const png = logo ? readFileSync(logo) : undefined;
    if (png && (png.length > 150000 || png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a")) throw new Error();
    const brand = brandSchema.parse({ name, accent, logo: png ? "data:image/png;base64," + png.toString("base64") : undefined });
    const temp = root + ".installing";
    if (existsSync(temp)) throw new Error();
    mkdirSync(temp, { recursive: true, mode: 0o700 });
    const app = new Business(new PGlite(join(temp, "postgres")));
    try {
      const code = await app.install(brand, email);
      writeFileSync(join(temp, "invitation.txt"), code, { mode: 0o600, flag: "wx" });
    } finally {
      await app.db.close();
    }
    renameSync(temp, root);
    console.log("Invitación privada · " + join(root, "invitation.txt"));
    return;
  }
  if (!existsSync(data) || !["start", "backup", "recover"].includes(action ?? "")) throw new Error();
  const lock = join(root, "running.lock");
  process.once("exit", acquire(lock));
  const app = new Business(new PGlite(data));
  await app.migrate();
  if (action === "recover") {
    try {
      const code = await app.resetOwner();
      writeFileSync(join(root, "invitation.txt"), code, { mode: 0o600 });
      console.log("Código renovado · invitation.txt");
    } finally {
      await app.db.close();
    }
    return;
  }
  const backup = () => app.backup(join(root, "backups"));
  if (action === "backup") {
    try {
      console.log(await app.backup(join(root, "backups"), new Date(), true));
    } finally {
      await app.db.close();
    }
    return;
  }
  const port = Number(process.env.PANEL_PORT ?? 4380);
  const origin = process.env.PANEL_ORIGIN ?? "http://127.0.0.1:" + port;
  const panel = new CompanyPanel(app, await app.brand());
  const server = panelServer(panel, origin);
  await backup();
  const jobs = setInterval(() => {
    void tick(app, panel.company).catch(() => console.error("Job failed"));
  }, 60000);
  const timer = setInterval(() => {
    void backup().catch(() => console.error("Copia fallida"));
  }, 3600000);
  server.listen(port, "127.0.0.1", () => console.log(origin));
  function stop() {
    clearInterval(timer);
    clearInterval(jobs);
    server.close(() => {
      void app.db.close();
    });
  }
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
await run().catch(() => {
  console.error("Comprueba el comando y la carpeta privada del negocio. Consulta docs/business.es.md.");
  process.exitCode = 1;
});
