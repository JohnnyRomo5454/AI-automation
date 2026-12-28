import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { LocalCrm, restore } from "../src/core/index.ts";

it.runIf(process.getBuiltinModule("node:sqlite"))(
  "reopens, backs up once per UTC day and restores without overwriting",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "crm-"));
    const path = join(dir, "crm.sqlite");
    const a = new LocalCrm(path);
    const { id } = await a.createContact({ firstName: "Ana" });
    await a.createDeal({ contactId: id, amount: 19.99, currency: "USD", title: "Visit" });
    const first = a.backup(new Date(0));
    await a.updateContact(id, { firstName: "Emma" });
    expect(a.backup(new Date(1))).toBe(first);
    expect(a.backup(new Date(86400000))).not.toBe(first);
    a.close();
    const b = new LocalCrm(path);
    expect((await b.getContact(id)).firstName).toBe("Emma");
    b.close();
    expect(() => restore(first, path)).toThrow();
    restore(first, path + ".copy");
    const c = new LocalCrm(path + ".copy");
    expect((await c.getContact(id)).firstName).toBe("Ana");
    expect((await c.listDeals())[0]?.amount).toBe(19.99);
    c.close();
  },
);

it.runIf(process.getBuiltinModule("node:sqlite"))("creates the next UTC backup without a restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "daily-"));
  const crm = new LocalCrm(join(dir, "crm.sqlite"));
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-07-01T23:45:00Z"));
    crm.daily();
    crm.daily();
    vi.advanceTimersByTime(7200000);
    expect(
      readdirSync(join(dir, "backups", "crm.sqlite"))
        .filter((x) => x.endsWith(".sqlite"))
        .sort(),
    ).toEqual(["2026-07-01.sqlite", "2026-07-02.sqlite"]);
  } finally {
    crm.close();
    vi.useRealTimers();
  }
});
