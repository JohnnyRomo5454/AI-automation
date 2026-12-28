import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DEMO_STAGES } from "../mock-data.ts";
import { CrmValidationError } from "../types.ts";
import type { HostedCrmOptions } from "./hosted.ts";
import { TableCrm, type Row, type TableStore } from "./tables.ts";

// Lazy loading keeps Node 20 installations with other providers working.
type Arg = string | number | Uint8Array;
type Result = Record<string, Arg | null>;
interface Database {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...args: Arg[]): { changes: number };
    all(...args: Arg[]): Result[];
    get(...args: Arg[]): Result | undefined;
  };
  close(): void;
}
function open(path: string, readOnly = false) {
  const sqlite = process.getBuiltinModule("node:sqlite") as
    { DatabaseSync: new (file: string, opts: { readOnly: boolean }) => Database } | undefined;
  if (!sqlite) throw new Error("Local CRM requires Node 22.13+ or Node 24");
  return new sqlite.DatabaseSync(path, { readOnly });
}

const migrations = [
  "CREATE TABLE records(kind TEXT NOT NULL,id TEXT PRIMARY KEY,data TEXT NOT NULL CHECK(json_valid(data))); CREATE INDEX by_kind ON records(kind)",
  "CREATE TABLE operations(id TEXT PRIMARY KEY,created TEXT DEFAULT CURRENT_TIMESTAMP)",
  `CREATE TABLE messages(id INTEGER PRIMARY KEY,contact TEXT NOT NULL,kind TEXT NOT NULL,body TEXT NOT NULL,stamp TEXT DEFAULT CURRENT_TIMESTAMP,delivery TEXT UNIQUE,state TEXT NOT NULL DEFAULT 'ok');
   CREATE TABLE settings(name TEXT PRIMARY KEY,value TEXT NOT NULL);
   CREATE TABLE documents(id INTEGER PRIMARY KEY,deal TEXT UNIQUE,pdf BLOB);`,
];

function migrate(db: Database) {
  db.exec("PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; BEGIN IMMEDIATE");
  const version = Number(db.prepare("PRAGMA user_version").get()?.user_version);
  if (version > migrations.length) throw new Error("Newer database version");
  for (const sql of migrations.slice(version)) db.exec(sql);
  if (!version) {
    const add = db.prepare("INSERT INTO records VALUES(?,?,?)");
    for (const stage of DEMO_STAGES)
      add.run("Stages", stage.id, JSON.stringify({ Name: stage.name, Order: String(stage.order), Outcome: stage.outcome }));
    for (const [id, role] of [
      ["owner", "admin"],
      ["staff", "rep"],
    ] as const)
      add.run("Users", id, JSON.stringify({ Name: id, Role: role, Active: "true" }));
  }
  db.exec(`PRAGMA user_version=${migrations.length}; COMMIT`);
}

export function cents(amount: number) {
  const n = Math.round(amount * 100);
  if (!Number.isSafeInteger(n) || n / 100 !== amount) throw new CrmValidationError("Invalid cents");
  return n;
}

// The existing module contract uses major units. Only integers cross the disk boundary.
export function convert(kind: string, values: Row["values"], write: boolean) {
  const data = { ...values };
  if (kind === "Deals") {
    const unit = (n: number) => (write ? cents(n) : n / 100);
    if (data.Amount) data.Amount = String(unit(Number(data.Amount)));
    if (data["Custom Fields"]) {
      const fields = JSON.parse(data["Custom Fields"]) as Record<string, unknown>;
      for (const key of ["invoice_total", "paid_amount"]) {
        const n = fields[key];
        if (typeof n === "number") fields[key] = unit(n);
      }
      data["Custom Fields"] = JSON.stringify(fields);
    }
  }
  return data;
}

function store(db: Database): TableStore {
  const decode = (r: Result): Row => ({
    id: String(r.id),
    values: convert(String(r.kind), JSON.parse(String(r.data)) as Row["values"], false),
  });
  return {
    async list({ name }) {
      return db.prepare("SELECT * FROM records WHERE kind=? ORDER BY rowid").all(name).map(decode);
    },
    async get({ name }, id) {
      const r = db.prepare("SELECT * FROM records WHERE kind=? AND id=?").get(name, id);
      return r && decode(r);
    },
    async insert({ name }, values) {
      const id = randomUUID();
      db.prepare("INSERT INTO records VALUES(?,?,?)").run(name, id, JSON.stringify(convert(name, values, true)));
      return id;
    },
    async update({ name }, id, values) {
      db.prepare("UPDATE records SET data=json_patch(data,?) WHERE kind=? AND id=?").run(
        JSON.stringify(convert(name, values, true)),
        name,
        id,
      );
    },
  };
}

function verify(path: string) {
  const db = open(path, true);
  try {
    if (
      db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" ||
      !db.prepare("SELECT 1 FROM records WHERE kind='Stages'").get()
    )
      throw new Error("Invalid backup");
  } finally {
    db.close();
  }
}

export function restore(source: string, target: string) {
  if (["", "-wal", "-shm"].some((s) => existsSync(target + s))) throw new Error("Restore to a new path");
  verify(source);
  const db = open(source, true);
  try {
    db.prepare("VACUUM INTO ?").run(target);
    verify(target);
  } finally {
    db.close();
  }
}

export class LocalCrm extends TableCrm {
  readonly provider = "local";
  readonly db: Database;
  readonly file: string;
  #timer?: NodeJS.Timeout;
  constructor(file: string, options: HostedCrmOptions = {}) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const db = open(file);
    try {
      migrate(db);
    } catch (error) {
      db.close();
      throw error;
    }
    super("local", options, store(db));
    this.file = file;
    this.db = db;
  }
  backup(date = new Date()) {
    const folder = join(dirname(this.file), "backups", basename(this.file));
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const path = join(folder, `${date.toISOString().slice(0, 10)}.sqlite`);
    if (!existsSync(path)) {
      const temp = path + "." + randomUUID();
      this.db.prepare("VACUUM INTO ?").run(temp);
      verify(temp);
      renameSync(temp, path);
    }
    return path;
  }
  daily() {
    if (this.#timer || this.file === ":memory:") return;
    this.backup();
    this.#timer = setInterval(() => {
      try {
        this.backup();
      } catch {
        this.logger.error("Daily backup failed");
      }
    }, 3600000).unref();
  }
  close() {
    clearInterval(this.#timer);
    this.db.close();
  }
}
