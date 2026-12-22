/** Append-only record of everything an agent did, tried to do, or was not allowed to do. */
import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { redact } from "../utils/logger.ts";
import { MemoryQueue } from "../utils/queue.ts";

export type AuditEvent = "run_started" | "ai_step" | "tool_requested" | "tool_result" | "run_finished";

export interface AuditEntry {
  /** 1, 2, 3... A gap means a line was removed. */
  seq: number;
  /** ISO 8601. */
  at: string;
  runId: string;
  event: AuditEvent;
  data: Record<string, unknown>;
  /** Hash of the entry before this one. */
  previous: string;
  hash: string;
}

/** Where the log is kept. Entries are only ever added. */
export interface AuditStore {
  append(entry: AuditEntry): Promise<void>;
  /** Oldest first. */
  list(): Promise<AuditEntry[]>;
}

export class MemoryAuditStore implements AuditStore {
  readonly #entries: AuditEntry[] = [];

  async append(entry: AuditEntry): Promise<void> {
    this.#entries.push(structuredClone(entry));
  }

  async list(): Promise<AuditEntry[]> {
    return structuredClone(this.#entries);
  }
}

const BROKEN: AuditEntry = { seq: -1, at: "", runId: "", event: "run_finished", data: {}, previous: "", hash: "" };

/** One JSON object per line. */
export class FileAuditStore implements AuditStore {
  readonly #path: string;
  /** The file is known to end in a whole line, so it is not read again on every entry. */
  #whole = false;

  constructor(path: string) {
    this.#path = path;
  }

  async #read(): Promise<string> {
    try {
      return await readFile(this.#path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
      throw error;
    }
  }

  async append(entry: AuditEntry): Promise<void> {
    let separator = "";
    if (!this.#whole) {
      await mkdir(dirname(this.#path), { recursive: true });
      const text = await this.#read();
      // A crash can leave half a line: it stays as it is, and the next entry starts on its own.
      separator = text === "" || text.endsWith("\n") ? "" : "\n";
    }
    this.#whole = false;
    await appendFile(this.#path, `${separator}${JSON.stringify(entry)}\n`, "utf8");
    this.#whole = true;
  }

  /** A line that cannot be read comes back as an entry that never verifies. */
  async list(): Promise<AuditEntry[]> {
    return (await this.#read())
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => {
        try {
          return JSON.parse(line) as AuditEntry;
        } catch {
          return BROKEN;
        }
      });
  }
}

const FIRST = "0".repeat(64);

function hashOf({ seq, at, runId, event, data, previous }: Omit<AuditEntry, "hash">): string {
  return createHash("sha256").update(JSON.stringify([seq, at, runId, event, data, previous])).digest("hex");
}

/**
 * Checks that no entry was changed, removed or put in between. It cannot see that the last lines were cut,
 * or the whole file written again: keep a copy somewhere the agent cannot write.
 */
export function verifyAudit(entries: readonly AuditEntry[]): { ok: true } | { ok: false; brokenAt: number } {
  let previous = FIRST;
  for (const [index, entry] of entries.entries()) {
    if (entry.seq !== index + 1 || entry.previous !== previous || entry.hash !== hashOf(entry)) return { ok: false, brokenAt: index + 1 };
    previous = entry.hash;
  }
  return { ok: true };
}

export class AuditLog {
  readonly #store: AuditStore;
  readonly #now: () => Date;
  readonly #queue = new MemoryQueue({ concurrency: 1 });
  #last: { seq: number; hash: string } | undefined;

  constructor(options: { store: AuditStore; now?: () => Date }) {
    this.#store = options.store;
    this.#now = options.now ?? (() => new Date());
  }

  /** Rejects when it cannot be written: the caller must not act without a record. Secrets are hidden. */
  record(runId: string, event: AuditEvent, data: Record<string, unknown>): Promise<AuditEntry> {
    return this.#queue.add(async () => {
      if (!this.#last) {
        const entries = await this.#store.list();
        this.#last = { seq: entries.length, hash: entries.at(-1)?.hash ?? FIRST };
      }
      const { seq, hash: previous } = this.#last;
      // Through JSON first, so the hash is the same after reading it back.
      const clean = JSON.parse(JSON.stringify(redact(data))) as Record<string, unknown>;
      const body = { seq: seq + 1, at: this.#now().toISOString(), runId, event, data: clean, previous };
      const entry: AuditEntry = { ...body, hash: hashOf(body) };
      try {
        await this.#store.append(entry);
      } catch (error) {
        // It may or may not be there: look again next time.
        this.#last = undefined;
        throw error;
      }
      this.#last = { seq: entry.seq, hash: entry.hash };
      return entry;
    });
  }

  async entries(runId?: string): Promise<AuditEntry[]> {
    return (await this.#store.list()).filter((entry) => runId === undefined || entry.runId === runId);
  }

  async verify(): Promise<ReturnType<typeof verifyAudit>> {
    return verifyAudit(await this.#store.list());
  }
}
