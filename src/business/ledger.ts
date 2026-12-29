import { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { OpenAiAi, UsageMeter, type AiAdapter, type AiOperation } from "../core/index.ts";

export type Limits = { daily: number; monthly: number };
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const day = () => new Date().toISOString().slice(0, 10);
const usage = z.object({
  input_tokens: z.int().nonnegative(),
  output_tokens: z.int().nonnegative(),
  input_tokens_details: z.object({ cached_tokens: z.int().nonnegative(), cache_write_tokens: z.int().nonnegative() }).nullish(),
});
const chargeColumns = ["id", "event", "day", "operation", "model", "cents", "input", "output", "pending"];
// Independent of the CRM transaction: a rollback cannot refund a provider request.
export class Ledger {
  readonly db: DatabaseSync;
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS identity(id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS charges(id TEXT PRIMARY KEY,event TEXT,day TEXT,operation TEXT,model TEXT,cents INTEGER,input INTEGER DEFAULT 0,output INTEGER DEFAULT 0,pending INTEGER DEFAULT 1);
 CREATE INDEX IF NOT EXISTS charges_day ON charges(day);
 CREATE INDEX IF NOT EXISTS charges_event ON charges(event)`);
    if (!this.db.prepare("select id from identity").get()) this.db.prepare("insert into identity values(?)").run(randomUUID());
  }
  get id() {
    return String(this.db.prepare("select id from identity").get()!.id);
  }
  snapshot() {
    return { id: this.id, rows: this.db.prepare("select * from charges").all() };
  }
  restore(data: ReturnType<Ledger["snapshot"]>) {
    if (this.snapshot().rows.length) throw new Error("Ledger not empty");
    this.db.exec("begin immediate");
    try {
      this.db.prepare("update identity set id=?").run(data.id);
      const write = this.db.prepare("insert into charges values(?,?,?,?,?,?,?,?,?)");
      for (const row of data.rows) write.run(...chargeColumns.map((c) => row[c]!));
      this.db.exec("commit");
    } catch (e) {
      this.db.exec("rollback");
      throw e;
    }
  }
  totals() {
    const sum = (prefix: string) =>
      Number(this.db.prepare("select coalesce(sum(cents),0) total from charges where day like ?").get(prefix + "%")!.total);
    return { daily: sum(day()), monthly: sum(day().slice(0, 7)) };
  }
  report() {
    return this.db
      .prepare(
        "select day,operation,model,sum(input) incoming,sum(output) outgoing,sum(cents) cents,sum(pending) pending from charges group by day,operation,model order by day desc",
      )
      .all();
  }
  private reserve(event: string, id: string, operation: string, model: string, cents: number, limits: Limits) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const used = this.totals();
      const calls = Number(this.db.prepare("select count(*) n from charges where event=?").get(event)!.n);
      if (calls >= 4 || used.daily + cents > limits.daily || used.monthly + cents > limits.monthly) throw new Error("Review");
      this.db
        .prepare("insert into charges(id,event,day,operation,model,cents) values(?,?,?,?,?,?)")
        .run(id, event, day(), operation, model, cents);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  ai(apiKey: string, event: string, limits: Limits, send: typeof fetch, review: () => void): AiAdapter {
    const meter = new UsageMeter();
    const adapter = (operation: AiOperation) => {
      const reply = operation === "draft";
      const model = reply ? "gpt-6.3-astra" : "gpt-6-luna";
      const pricing = reply ? { inputPerMillion: 8, outputPerMillion: 40 } : { inputPerMillion: 0.1, outputPerMillion: 0.5 };
      return new OpenAiAi({
        apiKey,
        model,
        pricing,
        attempts: 1,
        retry: { attempts: 1 },
        timeoutMs: 12000,
        maxOutputTokens: 800,
        fetch: async (url, init) => {
          try {
            if (typeof init?.body !== "string") throw new Error("Body");
            const body = z
              .looseObject({
                instructions: z.string(),
                max_output_tokens: z.int().positive().max(800),
                prompt_cache_key: z.string().optional(),
                prompt_cache_options: z.object({ mode: z.literal("implicit"), ttl: z.literal("30m") }).optional(),
              })
              .parse(JSON.parse(init.body));
            body.prompt_cache_key = digest(this.id + "|" + model + "|" + String(body.instructions));
            body.prompt_cache_options = { mode: "implicit", ttl: "30m" };
            const payload = JSON.stringify(body);
            const bytes = Buffer.byteLength(payload);
            if (bytes > 32000 || /input_(?:image|file)/.test(payload)) throw new Error("Text only");
            // A replay after rollback can reconstruct a different timestamp or greeting.
            const id = digest(
              JSON.stringify([event, operation, event.startsWith("hook:") && operation !== "step" ? "" : payload]),
            );
            // Reserve using bytes plus framing and the 30 minute short-context cache-write rate.
            const estimate = (input: number, output: number) =>
              Math.ceil((input * (reply ? 10000 : 125) + output * (reply ? 40000 : 500)) / 10_000_000);
            this.reserve(event, id, operation, model, estimate(bytes + 2048, body.max_output_tokens), limits);
            const response = await send(url, { ...init, body: payload, redirect: "error" });
            if (!response.ok) throw new Error("Review");
            const result = await response.clone().json();
            const { input_tokens: i, output_tokens: o, input_tokens_details: details } = z.object({ usage }).parse(result).usage;
            const cached = details?.cached_tokens ?? 0,
              written = details?.cache_write_tokens ?? i;
            if (cached + written > i) throw new Error("Invalid token counts");
            // USD per million, in thousandths of a dollar. Round once per request, upwards to cents.
            const cost = Math.ceil(
              ((i - cached - written) * (reply ? 8000 : 100) +
                cached * (reply ? 400 : 10) +
                written * (reply ? 10000 : 125) +
                o * (reply ? 40000 : 500)) /
                10_000_000,
            );
            this.db.prepare("update charges set cents=?,input=?,output=?,pending=0 where id=?").run(cost, i, o, id);
            meter.record(operation, i, o);
            return response;
          } catch (e) {
            review();
            throw e;
          }
        },
      });
    };
    const steps = adapter("step");
    return {
      provider: "openai",
      usage: () => meter.totals(),
      classify: (r) => adapter("classify").classify(r),
      summarize: (r) => adapter("summarize").summarize({ ...r, text: r.text.slice(-6000) }),
      extract: (r) => adapter("extract").extract(r),
      draft: (r) => adapter("draft").draft(r),
      step: (r) => {
        let messages = r.messages.slice(-10);
        while (messages.length && messages[0]?.role === "tool") messages = messages.slice(1);
        if (r.messages.length > 10 && r.messages[0]?.role === "user") messages.unshift(r.messages[0]);
        return steps.step({ ...r, messages, maxOutputTokens: Math.min(800, r.maxOutputTokens) });
      },
    };
  }
}
