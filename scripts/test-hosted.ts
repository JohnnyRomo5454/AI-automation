import { Client } from "pg";
import { randomBytes, randomInt } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const database = "test_" + randomBytes(10).toString("hex");
async function disposable(port: string, run: () => Promise<void>) {
  const root = mkdtempSync(join(tmpdir(), "company-pg-"));
  const ctl = (...args: string[]) => execFileSync("pg_ctl", ["-D", root, "-w", ...args], { stdio: "inherit" });
  try {
    execFileSync("initdb", ["-D", root, "-U", "postgres", "-A", "trust", "--locale=C", "-E", "UTF8"]);
    ctl("-l", join(root, "log"), "-o", "-p " + port + " -c listen_addresses=127.0.0.1 -c unix_socket_directories=", "start");
    try {
      const client = new Client({ host: "127.0.0.1", port: Number(port), user: "postgres", database: "postgres", ssl: false });
      await client.connect();
      try {
        await client.query("CREATE ROLE operator LOGIN CREATEROLE NOSUPERUSER NOBYPASSRLS");
        await client.query("CREATE DATABASE " + database + " OWNER operator");
      } finally {
        await client.end();
      }
      await run();
    } finally {
      ctl("-m", "fast", "stop");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
const source = String(randomInt(49000, 55000)),
  target = String(randomInt(55000, 61000));
await disposable(source, () =>
  disposable(target, async () => {
    execFileSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "tests/business.test.ts"], {
      stdio: "inherit",
      env: {
        ...process.env,
        TEST_EPHEMERAL_PG_PORT: source,
        TEST_EPHEMERAL_PG_DB: database,
        TEST_EPHEMERAL_RESTORE_PORT: target,
      },
    });
  }),
);
