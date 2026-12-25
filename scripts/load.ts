/**
 * npm run load -- 100: how long the last customer waits when many write at once, for example after an advert.
 * The CRM, the AI and the email are as slow as the real ones, and the CRM refuses to go faster than its limit.
 */
import { assembleClient } from "../src/client/index.ts";
import { createLogger, MockAi, MockAlertChannel, MockChannel, MockCrm } from "../src/core/index.ts";
import { RateLimiter } from "../src/core/crm/adapters/http.ts";

const PEOPLE = Number(process.argv[2] ?? 100);
/** The clock runs faster so nobody waits: every pause is divided by this, and every result multiplied. */
const SPEED = 20;
const CRM_MS = 200;
const AI_MS = 2500;
const SEND_MS = 500;
/** The one of HubSpot for private apps. */
const LIMIT = { max: 100, windowMs: 10_000 };

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms / SPEED));
const limiter = new RateLimiter(LIMIT.max, LIMIT.windowMs / SPEED);
let requests = 0;

/** The same object, with every call as slow as a real service. */
const asSlow = <T extends object>(target: T, before: () => Promise<void>, instant: readonly string[] = []): T =>
  new Proxy(target, {
    get(object, key) {
      const value = Reflect.get(object, key, object) as unknown;
      if (typeof value !== "function") return value;
      const call = (value as (...args: unknown[]) => unknown).bind(object);
      return instant.includes(String(key)) ? call : async (...args: unknown[]) => before().then(() => call(...args));
    },
  });

const logger = createLogger({ sink: () => undefined });
const token = "a-long-random-token-for-load";
const crm = new MockCrm({ logger });
const email = new MockChannel("email");
const started = performance.now();
const seconds = (from = started): number => ((performance.now() - from) * SPEED) / 1000;

const saved: number[] = [];
const answered: number[] = [];
let failed = 0;

const app = assembleClient({
  config: {
    company: "Acme Roofing",
    businessHours: { timezone: "UTC", days: [0, 1, 2, 3, 4, 5, 6], start: "00:00", end: "23:59" },
    channels: ["email"],
    modules: { "lead-capture": {}, "instant-reply": {} },
  },
  env: { HOOK_TOKEN: token },
  logger,
  extensions: {
    adapters: () => ({
      crm: asSlow(
        crm,
        async () => {
          requests++;
          await limiter.acquire();
          await pause(CRM_MS);
        },
        ["on"],
      ),
      ai: asSlow(new MockAi(), () => pause(AI_MS), ["usage"]),
      email: {
        name: "email",
        send: async (message) => {
          await pause(SEND_MS);
          answered.push(seconds());
          return email.send(message);
        },
      },
      alerts: [new MockAlertChannel()],
    }),
  },
});

const { port } = await app.start(0);
await Promise.all(
  Array.from({ length: PEOPLE }, async (_, index) => {
    const from = performance.now();
    const answer = await fetch(`http://127.0.0.1:${port}/hooks/forms`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-hook-token": token },
      body: JSON.stringify({ name: `Person ${index}`, email: `person${index}@example.test`, message: "My roof is leaking, how much is it?", submission_id: `form-${index}` }),
    });
    if (answer.ok) saved.push(seconds(from));
    else failed++;
  }),
);
await app.modules.instantReply?.onIdle();
await app.stop();

const after = (list: readonly number[], share: number): string => {
  const sorted = [...list].sort((a, b) => a - b);
  return `${Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0)} s`;
};
const line = (name: string, list: readonly number[]): void => console.log(`${name.padEnd(9)} half in ${after(list, 0.5)}, 95% in ${after(list, 0.95)}, the last in ${after(list, 1)}`);
const { contacts, leads } = crm.snapshot();
console.log(`${PEOPLE} people write at once. A call takes: CRM ${CRM_MS} ms, AI ${AI_MS} ms, email ${SEND_MS} ms. The CRM takes ${LIMIT.max} calls in ${LIMIT.windowMs / 1000} s.\n`);
line("Saved", saved);
line("Answered", answered);
console.log(`\n${contacts.length} contacts, ${leads.length} leads and ${email.sent.length} emails, to ${new Set(email.sent.map(({ to }) => to)).size} people. ${requests} calls to the CRM. ${failed} failed.`);
