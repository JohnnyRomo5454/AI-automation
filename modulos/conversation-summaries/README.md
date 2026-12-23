# Conversation Summaries: Calls and Emails into the CRM

A call transcript or an email thread becomes a note, a task for each next step, and an alert if the customer is upset.

## Problem

- Nobody writes the note after the call.
- "I will send it Friday" is forgotten.
- An angry customer is noticed when they are already gone.

## Solution

```mermaid
flowchart LR
  I["Call transcript<br/>or email thread"] --> A["AI reads it"]
  A --> N["Note: summary, next steps,<br/>objections, date, feeling"]
  A --> T["One task per step,<br/>with owner and date"]
  A -- "upset" --> X["Alert + urgent task"]
```

- The task goes to whoever said they would do it; otherwise to the lead's salesperson.
- "Friday", "tomorrow", "el jueves" become a date, counted from the day of the call. What is not clear gives no date.
- The same call or thread delivered twice is saved once.
- Email replies keep only the new text, not the quoted history.

## AI features

| What | How |
|---|---|
| Summary | A few sentences, in your language |
| Next steps and objections | Listed, keeping who said them |
| Feeling | Upset, negative, neutral or positive, from what the customer said |

**Limits.** AI sends nothing to the customer and changes no lead or deal: it only writes notes and tasks. Dates and owners are set by fixed rules. A list of upset words raises the alert even if the model says otherwise. Emails and phones are removed before the text goes to the model. If AI is off or fails, the note keeps the start of the conversation and simple phrase rules still find steps and anger.

**Before real use:** recording or transcribing calls usually needs the other person's consent. Check the law where you work.

## How it adapts to your process

Start from [`config.example.json`](config.example.json).

| Option | What it changes |
|---|---|
| `teamSpeakers` | Names in the transcript that are your side, besides CRM users |
| `phrases` | Words for next steps, objections and anger |
| `tasks` | On or off, how many, default due date |
| `alerts.roles` | Who else hears about an upset customer |
| `ai.summarySentences`, `defaultLanguage` | The note |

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

## Demo

```bash
npm run demo:conversation-summaries
```

No accounts or keys. A sales call, an email thread from an upset customer in Spanish, and a repeated delivery.

**n8n version:** import [`n8n/conversation-summaries.json`](n8n/conversation-summaries.json). Tested on n8n 2.50. It runs without credentials, with demo AI and CRM in Code nodes. It is a reduced version: owners, dates and email history are only in the TypeScript module. Real AI is built in, switched off: turn on the two AI nodes and add your Anthropic credential ([docs/n8n.md](../../docs/n8n.md)). Also as build guides for [Make](make/conversation-summaries.md) and [GoHighLevel](gohighlevel/conversation-summaries.md).

## Setup

1. Copy `config.example.json` to `config.json` and set your time zone.
2. Copy `.env.example` to `.env`, choose `CRM_PROVIDER` and `AI_PROVIDER`, and load it (`node --env-file=.env ...`). AI keys and cost limit: [docs/adapters/ai.md](../../docs/adapters/ai.md).
3. Call it from your phone or mail system's webhook. The module takes text: it does not transcribe audio.

```ts
import { createAi, createCrm } from "../../src/core/index.ts";
import { ConversationSummaries } from "./src/index.ts";

const service = new ConversationSummaries({ crm: createCrm(), ai: createAi(), alerts, config });

await service.process({ id: callId, type: "call", target: { type: "lead", id: leadId }, text: transcript });
await service.process({ id: threadId, type: "email", target: { type: "lead", id: leadId }, messages: [{ from: "Laura", text }] });
```

Run one process at a time.

## Video script (1 minute)

| Time | Screen | Voice |
|---|---|---|
| 0:00 | An empty CRM record | "What did they say on that call?" |
| 0:08 | `npm run demo:conversation-summaries` | "The transcript goes in." |
| 0:18 | The note | "Summary, objections and the date they promised." |
| 0:30 | Tasks | "Each next step has an owner and a day." |
| 0:40 | The upset thread | "An unhappy customer raises the alarm the same minute." |
| 0:52 | CRM | "No typing. Let's connect your calls." |
