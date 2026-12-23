/**
 * The n8n AI steps with the real AI switched on: each item is the model's answer in "text",
 * and the originals come from the node before. A missing or bad answer must never go through.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { before } from "../helpers/n8n.ts";

interface Node {
  name: string;
  type: string;
  disabled?: boolean;
  parameters: { jsCode?: string; text?: string };
}

type Json = Record<string, unknown>;

const load = (slug: string): { nodes: Node[] } => JSON.parse(readFileSync(new URL(`../../modulos/${slug}/n8n/${slug}.json`, import.meta.url), "utf8")) as { nodes: Node[] };

/** Runs the AI step of a flow as n8n would with the model node on. `answer` is what the model said. */
function step(slug: string, original: Json, answer: unknown): Json {
  const code = load(slug).nodes.find((node) => node.parameters.jsCode?.includes("const readAi"))?.parameters.jsCode;
  if (code === undefined) throw new Error(`No AI step in ${slug}`);
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const execute = new Function("$", "$input", "$getWorkflowStaticData", code) as (...args: unknown[]) => { json: Json }[];
  const reply = answer === undefined ? { error: "Connection error." } : { text: typeof answer === "string" ? answer : "```json\n" + JSON.stringify(answer) + "\n```" };
  const [out] = execute(before([{ json: original }]), { all: () => [{ json: reply }] }, () => ({}));
  return out!.json;
}

const lead = { firstName: "Laura", company: "Acme Roofing", service: "roof repair", language: "en", channel: "email", afterHours: false };
const invoice = { number: "INV-1001", total: "9,309.50 USD", dueDate: "2027-01-07", firstName: "Laura" };
const metrics = { newLeads: 7, previousLeads: 3, bySource: [["Facebook Ads", 5]], answerMinutes: 2, unanswered: 1, won: 3, wonAmount: "$29,600", lost: 1, lostAmount: "$2,900", team: [{ name: "Ana", won: 2, amount: "$20,000" }], forgotten: [], facts: ["7 new leads (3 the week before).", "Unanswered: 1.", "Won: 3 for $29,600; lost: 1 for $2,900.", "Ana closed the most: 2 for $20,000.", "No lead is being neglected."] };
const chat = { text: "Ana: hi\nLaura: this wait is unacceptable" };

describe("n8n AI steps with the model switched on", () => {
  it.each([
    "ai-lead-agent", "appointments", "cold-reactivation", "collections", "conversation-summaries", "crm-cleanup", "deal-to-invoice", "follow-up",
    "google-reviews", "instant-reply", "lead-capture", "payment-verification", "staff-hours", "weekly-report", "whatsapp-ai-bot",
  ])("%s has its model nodes, switched off and fed only through <data>", (slug) => {
    const ai = load(slug).nodes.filter((node) => node.type.startsWith("@n8n/n8n-nodes-langchain."));
    expect(ai.map((node) => node.disabled)).toEqual([true, true]);
    const prompt = ai.find((node) => node.type.endsWith("chainLlm"))?.parameters.text;
    expect(prompt).toContain("<data>");
    // No contact details go to the model.
    expect(prompt).not.toMatch(/\$json\.(?:email|phone|from|to)\b(?!\s*\|\|)/);
  });

  it("instant reply takes a clean draft and drops one with a promise", () => {
    expect(step("instant-reply", lead, { subject: "Hello", body: "Thanks, Laura." })).toMatchObject({ writtenBy: "ai", body: "Thanks, Laura." });
    for (const bad of [{ subject: "Hello", body: "Get a free roof!" }, "not json", undefined]) {
      const out = step("instant-reply", lead, bad);
      expect(out).toMatchObject({ writtenBy: "template" });
      expect(out.body).toContain("We got your request about roof repair");
    }
  });

  it("lead capture accepts only the three scores", () => {
    const entry = { status: "created", message: "how much is it", source: "web_form", contact: { id: "c1" } };
    expect(step("lead-capture", entry, { score: "hot", reason: "Ready now" })).toMatchObject({ score: "hot", reason: "Ready now" });
    expect(step("lead-capture", entry, { score: "burning", reason: "x" })).toMatchObject({ score: "warm" });
  });

  it("follow-up keeps the way out, whatever the model writes", () => {
    const due = { ...lead, step: 1, steps: 3 };
    const out = step("follow-up", due, { subject: "Hi", body: "Any news?" });
    expect(out.body).toContain("Any news?");
    expect(out.body).toContain("Reply STOP");
    expect(step("follow-up", due, { subject: "Hi", body: "20% off today" })).toMatchObject({ writtenBy: "template" });
  });

  it("appointments uses the summary, or the first sentences of the notes", () => {
    const visit = { name: "Laura", when: "Monday", title: "Inspection", notes: "Leak. Wants a price. Has a dog." };
    expect(step("appointments", visit, { summary: "Leak, wants a price." }).brief).toContain("Leak, wants a price.");
    expect(step("appointments", visit, "??").brief).toContain("Leak. Wants a price.");
  });

  it("payment verification keeps only well formed fields, and guesses nothing", () => {
    const receipt = { invoice: "INV-1001", text: "blurry" };
    expect(step("payment-verification", receipt, { amount: 100, date: "2026-12-01", reference: "R1", sender: "A", beneficiary: "B" })).toMatchObject({ invoice: "INV-1001", amount: 100, reference: "R1" });
    expect(step("payment-verification", receipt, { amount: "1,000", date: "yesterday", reference: 5 })).toMatchObject({ invoice: "INV-1001", amount: null, date: null, reference: null });
    expect(step("payment-verification", receipt, undefined)).toMatchObject({ amount: null });
  });

  it("deal to invoice needs the number, the total and the due date in the email", () => {
    const good = { subject: "Invoice", body: "INV-1001, 9,309.50 USD, 2027-01-07." };
    expect(step("deal-to-invoice", invoice, good)).toMatchObject(good);
    expect(step("deal-to-invoice", invoice, { subject: "Invoice", body: "Please pay." }).body).toContain("INV-1001");
  });

  it("collections and cold reactivation hand the draft to the node that checks it", () => {
    const open = { number: "INV-1001", name: "Laura", language: "en", balance: 100, currency: "USD", dueDate: "2026-12-26", reminder: "before" };
    const draft = { subject: "S", body: "B" };
    expect(step("collections", open, draft)).toMatchObject(draft);
    expect(step("collections", open, undefined).body).toContain("INV-1001");
    const cold = { firstName: "Laura", service: "a roof", language: "en", note: "too expensive" };
    expect(step("cold-reactivation", cold, draft)).toMatchObject(draft);
    expect(step("cold-reactivation", cold, undefined).subject).toBe("Still thinking about a roof?");
  });

  it("staff hours never lets the model say yes, invent a project or an impossible day", () => {
    const message = { from: "+15125550141", text: "9h at the new site" };
    expect(step("staff-hours", message, { hours: 9, date: "2026-12-01", project: "Main St", answer: "yes" })).toMatchObject({ hours: 9, project: "Main St", answer: "" });
    expect(step("staff-hours", message, { hours: 90, project: "Elsewhere" })).toMatchObject({ hours: null, project: null });
    expect(step("staff-hours", { from: "x", text: "yes" }, {})).toMatchObject({ answer: "yes" });
  });

  it("weekly report rejects a line whose numbers changed", () => {
    const original = step("weekly-report", metrics, "no answer").summary as string[];
    const reworded = original.map((line) => `In short: ${line}`);
    expect(step("weekly-report", metrics, { summary: reworded })).toMatchObject({ writtenBy: "ai", summary: reworded });
    const wrong = [reworded[0]!.replace("7", "70"), ...reworded.slice(1)];
    expect(step("weekly-report", metrics, { summary: wrong })).toMatchObject({ writtenBy: "rules", summary: original });
  });

  it("WhatsApp bot accepts only known labels, and keeps its rules when the model fails", () => {
    const text = { text: "I want to talk to a person" };
    // The words that call a person stay, and "give_discount" is not a label.
    expect(step("whatsapp-ai-bot", text, { labels: ["upset", "give_discount"], language: "en" })).toMatchObject({ labels: ["human", "upset"] });
    expect(step("whatsapp-ai-bot", text, undefined)).toMatchObject({ labels: ["human"] });
  });

  it("CRM clean-up only suggests, and only what is missing", () => {
    expect(step("crm-cleanup", { email: "a@acme.test", company: "" }, { company: "Acme" }).suggestions).toEqual(["company: Acme (suggested by AI, check it)"]);
    expect(step("crm-cleanup", { email: "a@example.test", company: "Kept" }, { company: "Other" }).suggestions).toEqual([]);
  });

  it("conversation summaries cannot silence an upset customer", () => {
    const out = step("conversation-summaries", chat, { summary: "All good.", nextSteps: "call", objections: [], upset: "no" });
    expect(out).toMatchObject({ summary: "All good.", upset: "yes", nextSteps: [] });
  });

  it("lead agent passes the model's choice on to the node that checks it, or stops", () => {
    const run = { lead: { id: "l1", message: "hi", notes: [] }, messages: [] };
    expect(step("ai-lead-agent", run, { tool: "delete_lead", input: { leadId: "l1" } })).toMatchObject({ call: { tool: "delete_lead" } });
    for (const bad of [{ tool: null }, { tool: "add_note" }, undefined]) expect(step("ai-lead-agent", run, bad)).toMatchObject({ call: null });
  });

  it("review replies are drafted for approval, and never with an offer", () => {
    const review = { id: "r2", rating: 2, text: "Late.", language: "en" };
    expect(step("google-reviews", review, { reply: "Sorry about the delay. Please contact us." })).toMatchObject({ reply: "Sorry about the delay. Please contact us." });
    expect(step("google-reviews", review, { reply: "Sorry, here is a free inspection." }).reply).toContain("We are sorry about this");
  });
});
