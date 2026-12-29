import { readFileSync, writeFileSync, unlinkSync, existsSync } from "node:fs";
const { DatabaseSync } = process.getBuiltinModule("node:sqlite") as {
  DatabaseSync: new (file: string) => { exec(sql: string): void; close(): void };
};

// An OS-owned lock is released even on SIGKILL. Respect a live pre-upgrade PID too.
export function acquire(file: string) {
  const guard = new DatabaseSync(file + ".sqlite");
  try {
    guard.exec("BEGIN EXCLUSIVE");
    if (existsSync(file)) {
      const old = readFileSync(file, "utf8").trim();
      if (/^\d+$/.test(old) && Number(old) > 0 && Number(old) !== process.pid) {
        try {
          process.kill(Number(old), 0);
          throw new Error("Running");
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e;
        }
      }
    }
    writeFileSync(file, "v2 " + process.pid, { mode: 0o600 });
  } catch (e) {
    guard.close();
    throw e;
  }
  return () => {
    try {
      if (existsSync(file)) unlinkSync(file);
    } finally {
      guard.close();
    }
  };
}
