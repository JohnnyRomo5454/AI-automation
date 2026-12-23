# Cold Reactivation: Bring Old Leads Back

One personal message to each lead that went quiet, in daily batches. When they answer, the salesperson knows at once.

## Problem

- The CRM is full of people who asked once and were never written to again.
- A mass email sounds like a mass email, and burns your sender reputation.
- Nobody knows if reactivating is worth it.

## Solution

```mermaid
flowchart LR
  L["Leads without activity<br/>for X days"] --> F{"May we write<br/>to them?"}
  F -- "no" --> N["Left out,<br/>with the reason"]
  F -- "yes" --> A["AI reads the history<br/>and writes"] --> S["Batch, daily limit"]
  S --> R["They answer"] --> C["Back to 'contacted'<br/>+ task and alert"]
  S --> M["Response rate"]
```

**Never written to:** who asked not to be contacted (in any copy of their contact), customers and open deals, people with an appointment, tagged `duplicate`, recent activity, or older than `maxInactiveDays`. One message per person, ever.

A reply puts the lead back to `contacted`, creates an urgent task, alerts the salesperson and keeps the [follow-up](../follow-up/README.md) sequence quiet. `STOP` or `BAJA` marks the contact and nothing else happens.

## AI features

| What | How |
|---|---|
| Finds what stopped them | Reads messages and notes: price, timing, competitor, trust or nothing |
| Writes the message | With their name, service and an answer to that doubt, in their language |

**Limits.** AI does not choose who is written to, how many or when. The doubt is one of a closed list, and the sentence that answers it comes from your config. The team's notes are never sent to the drafting step or quoted. A draft with amounts, discounts, promises, links or made-up numbers is replaced by the template. Emails and phones are hidden from the history. Turn AI off with `ai.enabled: false`.

**Before real use:** writing to old leads is regulated in many places. Check your permission to contact them, add your postal address if your law asks for it, and start with `preview()`.

## How it adapts to your process

Start from [`config.example.json`](config.example.json).

| Option | What it changes |
|---|---|
| `inactiveDays`, `maxInactiveDays` | Who counts as cold, and who is too old |
| `statuses`, `excludeTags` | Which leads |
| `channels`, `whatsapp` | Email, WhatsApp (only with opt-in) and the order |
| `sending`, `businessHours` | Batch size, daily limit and when |
| `templates`, `templates.*.angles` | Your texts and your answer to each doubt |
| `replyWindowDays` | What counts in the response rate |

On WhatsApp a cold lead is always outside the 24-hour window, so only a template approved by Meta is sent (marketing category `[VERIFICAR]`).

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
npm run demo:cold-reactivation
```

No accounts or keys. Six old leads: who is left out, three personal messages (one in Spanish), a reply and the response rate.

**n8n version:** import [`n8n/cold-reactivation.json`](n8n/cold-reactivation.json). Tested on n8n 2.50. It runs without credentials, with demo CRM, AI and email in Code nodes. It is a reduced version: selection, message, draft check and daily limit; replies, WhatsApp, business hours and metrics are only in the TypeScript module. Real AI is built in, switched off: turn on the two AI nodes and add your Anthropic credential ([docs/n8n.md](../../docs/n8n.md)). Also as build guides for [Make](make/cold-reactivation.md) and [GoHighLevel](gohighlevel/cold-reactivation.md).

## Setup

1. Copy `config.example.json` to `config.json` and set your company, hours and limits.
2. Copy `.env.example` to `.env`, choose `CRM_PROVIDER` and `AI_PROVIDER`, and load it (`node --env-file=.env ...`). AI keys and cost limit: [docs/adapters/ai.md](../../docs/adapters/ai.md).
3. Read the first batch, then run it from cron a few times a day:

```ts
import { createAi, createCrm } from "../../src/core/index.ts";
import { ColdReactivation } from "./src/index.ts";

const reactivation = new ColdReactivation({
  crm: createCrm(),
  ai: createAi(),
  channels: [email, whatsapp], // your MessageChannel implementations
  alerts, // optional
  config,
});

console.log(await reactivation.preview()); // sends nothing
await reactivation.tick();
await reactivation.recordReply(leadId, { channel: "email", text }); // from your inbound webhook
console.log(await reactivation.metrics());
```

The package ships no real email or WhatsApp channel yet. Run one process at a time.

## Video script (1 minute)

| Time | Screen | Voice |
|---|---|---|
| 0:00 | A CRM full of old leads | "These people asked you for a price. Then silence." |
| 0:08 | `npm run demo:cold-reactivation` | "Every day, the right ones are picked. Opt-outs never." |
| 0:20 | Laura's message | "Each message answers what stopped them." |
| 0:30 | The Spanish one | "In their language." |
| 0:40 | Task and alert | "When they answer, your salesperson knows." |
| 0:50 | Response rate | "And you see what it brings back. Let's try it on your list." |
