import { readFile } from "node:fs/promises";
import { color, print, quote, row, section, title } from "../../scripts/lib/terminal.ts";
import { Alerts, createAi, createCrm, createLogger, MockAlertChannel, MockChannel } from "../../src/core/index.ts";
import { GoogleReviews, MockReviewSource } from "./src/index.ts";

// A demo never touches a real account, whatever the environment says.
const env = { CRM_PROVIDER: "mock", AI_PROVIDER: "mock" };
const DAY = 86_400_000;
const TODAY = Date.parse("2026-01-12T16:00:00Z"); // A Monday, 10:00 in Austin.
let time = TODAY;
const now = () => new Date(time);

const quiet = createLogger({ level: "error", sink: () => undefined });
const crm = createCrm({ env, mock: { now, logger: quiet } });
const ai = createAi({ env });
const email = new MockChannel("email");
const whatsapp = new MockChannel("whatsapp");
const alerts = new MockAlertChannel();
const reviews = new MockReviewSource([
  { id: "g1", author: "Sam Porter", stars: 5, text: "Very friendly and professional crew!", createdAt: "2026-01-10T18:00:00Z" },
  { id: "g2", author: "Nora Diaz", stars: 2, text: "They were two weeks late and nobody answered the phone.", createdAt: "2026-01-11T09:00:00Z" },
]);
const config = JSON.parse(await readFile(new URL("./config.example.json", import.meta.url), "utf8")) as unknown;
const service = new GoogleReviews({ crm, ai, channels: [email, whatsapp], reviews, alerts: new Alerts({ channels: [alerts] }), config, logger: quiet, now });

async function job(firstName: string, language: "en" | "es") {
  const contact = await crm.createContact({ firstName, language, email: `${firstName.toLowerCase()}@example.test`, ownerId: "user_ana" });
  time = TODAY - 2 * DAY;
  await crm.createDeal({ title: "Roof work", contactId: contact.id, amount: 1200, currency: "USD", stageId: "stage_won" });
  time = TODAY;
  return contact;
}
const laura = await job("Laura", "en");
const carlos = await job("Carlos", "es");
await job("Emma", "en");
const name = async (id: string) => (await crm.getContact(id)).firstName;
const answer = async (id: string, text: string) => {
  print(`  ${color.cyan("▌")} ${await name(id)}: ${text}`);
  return service.recordAnswer(id, { channel: "email", text });
};

title("Google reviews demo", "Ask after the job, answer reviews · mock CRM · mock AI · mock reviews · no keys");

section("1 · A day after a job is won: how did it go?");
const first = await service.tick();
for (const sent of first.sent) row(await name(sent.contactId), `${color.green("✔ asked")} by ${sent.channel}`);
quote(first.sent[0]?.message.body ?? "");

section("2 · Happy customers get the link, unhappy ones get a person first");
await answer(laura.id, "5");
row("→", color.green("link sent"));
quote(email.sent.at(-1)?.body ?? "");
const bad = await answer(carlos.id, "Hay una gotera otra vez, estoy decepcionado.");
row("→", `${color.red("▲ urgent task for Ana")} and an alert; Carlos is told somebody will call`);

section("3 · The team solves it and closes the task: the link goes out");
await crm.updateTask(bad.taskId ?? "", { status: "done" });
time = TODAY + DAY;
const later = await service.tick();
for (const sent of later.sent) row(await name(sent.contactId), `${color.green("✔ link sent")} · everybody gets the chance to review`);
time = TODAY + 3 * DAY;
for (const sent of (await service.tick()).sent) row(await name(sent.contactId), `${color.green("✔ link sent")} · never answered, asked once more with the link`);

section("4 · New reviews: AI drafts, a person approves");
const drafts = await service.draftReplies();
for (const item of drafts) {
  const review = reviews.reviews.find((entry) => entry.id === item.reviewId);
  const stars = `${"★".repeat(review?.stars ?? 0)}${"☆".repeat(5 - (review?.stars ?? 0))}`;
  row(review?.author ?? "", `${item.draft.positive ? color.green(stars) : color.red(stars)} ${color.dim(review?.text ?? "")}`);
  quote(item.draft.text);
}
row("Published", color.dim("nothing yet: the drafts wait in tasks"));
const negative = drafts.find((item) => !item.draft.positive);
if (negative) {
  await service.approveReply(negative.taskId, "user_maria");
  row("Maria", `${color.green("✔ approved")} the reply to the ${color.red("2★")} review: published`);
}

section("Summary");
row("Messages", `${email.sent.length} emails · ${alerts.sent.length} alerts to the team`);
const usage = ai.usage();
row("AI usage", `${usage.calls} calls · ${usage.inputTokens + usage.outputTokens} tokens (estimated) · $0.00 (mock)`);
print();
