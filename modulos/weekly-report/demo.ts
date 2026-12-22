import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { color, print, quote, row, section, title } from "../../scripts/lib/terminal.ts";
import {
  Alerts,
  createAi,
  createCrm,
  createLogger,
  INSTANT_REPLY_AT_FIELD,
  MockAlertChannel,
  MockChannel,
  REPLIED_AT_FIELD,
} from "../../src/core/index.ts";
import { seedWeek } from "./demo-data.ts";
import { duration, money, WeeklyReport } from "./src/index.ts";

const readJson = async (path: string): Promise<unknown> =>
  JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));

// A demo never touches a real account, whatever the environment says.
const env = { CRM_PROVIDER: "mock", AI_PROVIDER: "mock" };

// The demo writes an invented fortnight by moving this clock, then reports on Monday morning.
let time = Date.parse("2026-01-12T14:00:00Z");
const now = () => new Date(time);

const quiet = createLogger({ level: "error", sink: () => undefined });
const crm = createCrm({ env, mock: { now, logger: quiet } });
const ai = createAi({ env });
const email = new MockChannel("email");
const slack = new MockAlertChannel("slack");

const reportTime = time;
await seedWeek(crm, { setTime: (value) => (time = value), instantReplyField: INSTANT_REPLY_AT_FIELD, repliedField: REPLIED_AT_FIELD });
time = reportTime;

const weekly = new WeeklyReport({
  crm,
  ai,
  email,
  alerts: new Alerts({ channels: [slack], now }),
  config: await readJson("./config.example.json"),
  logger: quiet,
  now,
});

title("Weekly report demo", "Invented week · mock CRM · mock AI · no accounts, no keys");

const report = await weekly.build();
const { leads, response, won, lost, forgotten } = report.metrics;

section("Monday 8:00 · the numbers of last week, counted from the CRM");
row("New leads", `${color.bold(String(leads.total))} ${color.dim(`(week before: ${leads.previous})`)}`);
row("By source", leads.bySource.map((item) => `${item.source} ${item.count}`).join(" · "));
row("First answer", `${duration(response.medianMinutes, "en")} · by a person ${duration(response.personMedianMinutes, "en")}`);
row("Won", color.green(`${won.count} · ${money(won.amounts, "en")}`));
row("Lost", color.red(`${lost.count} · ${money(lost.amounts, "en")}`));
row("Forgotten", color.yellow(`${forgotten.total} leads, ${forgotten.waiting} waiting for a reply`));

section("Summary");
row("Written by", report.summary.writtenBy === "ai" ? color.magenta("✦ AI, figures checked line by line") : "fixed rules");
for (const line of report.summary.lines) print(`  ${line}`);

section("3 things to do this week");
for (const [index, line] of report.recommendations.lines.entries()) print(`  ${color.bold(`${index + 1}.`)} ${line}`);

const delivery = await weekly.send(report);
const output = new URL("./output/", import.meta.url);
await mkdir(output, { recursive: true });
const file = new URL("weekly-report.html", output);
await writeFile(file, report.html);

section("Sent");
row("Email", `${color.green("✔")} ${delivery.emailed.join(", ")} · "${email.sent[0]?.subject ?? ""}"`);
row("Slack", delivery.chat ? `${color.green("✔")} short version` : color.red("✖ not delivered"));
quote(report.text);
row("Web page", `${color.cyan(fileURLToPath(file))} ${color.dim("← open it in your browser")}`);
const usage = ai.usage();
row("AI usage", `${usage.calls} calls · ${usage.inputTokens + usage.outputTokens} tokens (estimated) · $0.00 (mock)`);
print();
