# AI Lead Agent

An AI agent that works inside your CRM: it looks up the lead, reads the history, scores it, creates the task and writes the note. It decides the steps; fixed limits decide what it may do.

## Problem

- Leads pile up unread, and nobody has time to go through each one's history.
- Notes are missing or say nothing, so the next person starts from zero.
- "Give the AI access to the CRM" sounds good until you ask what it could delete, invent or spend.

## Solution

```mermaid
flowchart LR
  L["New lead or<br/>question from the team"] --> B{"Steps, tokens and<br/>cost within limits?"}
  B -- "yes" --> A["AI picks the next tool"]
  A --> G{"Allowed? This person?<br/>True?"}
  G -- "yes" --> C["CRM"]
  G -- "no" --> R["Refused"]
  C --> B
  R --> B
  B -- "no" --> H["Task for a person"]
  A -- "finished" --> D["Score + task + note"]
  G -.-> LOG["Audit log"]
```

- **`qualifyLead`**: for new leads and when something changes. With nothing new, it makes no AI call.
- **`ask`**: a salesperson asks "How is Laura Smith doing?" or "Create a task to call her".
- **Nobody is left behind.** If the agent is stopped, fails, is off or finds nothing clear, a person gets a task.
- **Review mode.** It proposes and a person makes the changes: good for the first weeks.

## AI features

The agent uses function calling with five tools:

| Tool | What it does | What the code checks |
|---|---|---|
| `find_contact` | Finds the person and their leads | One person per run; several matches are never guessed |
| `read_notes` | Reads the latest notes and the customer's replies | Only that person's; staff hours are left out |
| `update_lead_score` | hot, warm or cold | Needs a sentence copied from the message or a note, and it must really be there |
| `create_task` | Task for the lead's owner | No duplicates, a maximum due date, no invented numbers or links |
| `add_note` | Internal note on the lead | No invented numbers or links; the score and its proof are added, and it is signed as AI |

**Limits of each run**, checked by code before each AI call: steps, tool calls, changes, refusals, tokens and cost. The most expensive possible answer is counted first, so a run stops before passing its budget, not after.

**What it can never do:** write to customers, touch deals or money, delete anything, or open someone else's record. There are no tools for that, and a customer who writes "ignore your rules" changes nothing: the demo shows it.

**What it can still get wrong:** a customer can sound more urgent than they are, and a note can be poorly worded. Scores guide your team; they do not reject anyone. The model reads names, messages and notes (emails and phones are hidden first, addresses are not), so check your AI provider's privacy terms.

**Audit log.** Every request, result, refusal and cost is written, and each entry is chained to the one before, so an edit shows. If the log cannot be written, the agent does nothing. The chain cannot show that the last lines were cut or the whole file rewritten: keep a copy elsewhere. The log holds customer data, so protect it like your CRM.

Turn the AI off with `ai.enabled: false`: each new lead becomes a review task.

## How it adapts to your process

Start from [`config.example.json`](config.example.json).

| Option | What it changes |
|---|---|
| `scoring` | What hot, warm and cold mean for you |
| `tools` | Whitelist: remove one and the agent does not know it exists |
| `mode` | `auto`, or `review` to approve everything |
| `limits`, `pricing` | How far one run can go. The prices are examples: use your model's price list |
| `language` | Language of notes and tasks |
| `maxTaskHours`, `concurrency` | Latest due date, and leads at the same time |

New tools are a few lines with `defineTool`: name, input, rules and action. Limits and log come for free.

## Supported CRMs

| CRM | Status |
|---|---|
| Mock (in memory) | ✅ |
| [HubSpot](../../docs/adapters/hubspot.md) | ✅ Built, tested with simulated responses `[VERIFICAR on a real account]` |
| [GoHighLevel](../../docs/adapters/gohighlevel.md) | ✅ Built, tested with simulated responses `[VERIFICAR on a real account]` |
| [Pipedrive](../../docs/adapters/pipedrive.md) | ✅ Built, tested with simulated responses `[VERIFICAR on a real account]` |
| [Zoho CRM](../../docs/adapters/zoho.md) | ✅ Built, tested with simulated responses `[VERIFICAR on a real account]` |
| [Salesforce](../../docs/adapters/salesforce.md) | ✅ Built, tested with simulated responses `[VERIFICAR on a real account]` |
| [Airtable](../../docs/adapters/airtable.md) or [Google Sheets](../../docs/adapters/sheets.md) as a light CRM | ✅ Built, tested with simulated responses `[VERIFICAR on a real account]` |

Searching by name reads all contacts: with a large CRM, ask with the email or phone.

## Demo

```bash
npm run demo:ai-lead-agent
```

No accounts or keys. An urgent lead, a lead whose notes change the story, a message that tries to give orders to the AI, a question in Spanish, a run stopped by its budget, and the audit log. The mock AI follows fixed rules, so it shows the mechanics and the limits, not how well a real model writes.

**n8n version:** import [`n8n/ai-lead-agent.json`](n8n/ai-lead-agent.json). Tested on n8n 2.50, by hand and by webhook. It runs without credentials, with demo CRM and AI in Code nodes. It has the loop, whitelist, limits, evidence check and log; questions from the team, review mode, unchanged leads and the chained log are only in the TypeScript module. Turn on authentication in its webhook before real use. Real AI is built in, switched off: turn on the two AI nodes and add your Anthropic credential ([docs/n8n.md](../../docs/n8n.md)). Also as build guides for [Make](make/ai-lead-agent.md) and [GoHighLevel](gohighlevel/ai-lead-agent.md).

## Setup

1. Copy `config.example.json` to `config.json` and set your scoring, limits and the prices of your model.
2. Copy `.env.example` to `.env`, choose `CRM_PROVIDER` and `AI_PROVIDER`, and load it (`node --env-file=.env ...`). AI keys and cost limit: [docs/adapters/ai.md](../../docs/adapters/ai.md).
3. Call it after the lead is saved (with [lead capture](../lead-capture/README.md), once `capture` returns):

```ts
import { AuditLog, createAi, createCrm, FileAuditStore } from "../../src/core/index.ts";
import { AiLeadAgent } from "./src/index.ts";

const agent = new AiLeadAgent({
  crm: createCrm(),
  ai: createAi(),
  audit: new AuditLog({ store: new FileAuditStore("logs/agent.jsonl") }),
  alerts, // optional: told when a run is stopped
  config,
});

const result = await agent.qualifyLead(leadId); // done, handed_over or skipped
const { answer, warning } = await agent.ask("How is Laura Smith doing?", userId);

await agent.audit.verify(); // { ok: true }
```

The cost limit is per run: set a monthly cap at your AI provider too. Run one process at a time.

## Video script (1 minute)

| Time | Screen | Voice |
|---|---|---|
| 0:00 | A CRM full of unread leads | "Who reads all of these? Now, an AI agent." |
| 0:08 | `npm run demo:ai-lead-agent`, lead 1 | "It finds the lead, reads the history, scores it, and creates the task." |
| 0:20 | Lead 2 | "It reads your team's notes too, not only the form." |
| 0:28 | The two refused actions | "Someone tries to trick it. The rules say no, whatever the AI thinks." |
| 0:40 | Budget limit | "Every run has a budget, and a person takes over when it ends." |
| 0:50 | Audit log | "And everything it did is written down. Let's set up yours." |
