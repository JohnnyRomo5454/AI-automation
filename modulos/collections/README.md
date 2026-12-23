# Collections: Overdue Invoice Follow-up

Polite reminders before and after each due date, in the customer's language, until the payment is recorded. Plus the report of who owes you what, by age.

## Problem

- Invoices get paid late because nobody remembers to ask.
- Asking is awkward, so it happens rarely, and in a different tone each time.
- Nobody can say how much is overdue, or since when.

## Solution

```mermaid
flowchart LR
  I["Invoices<br/>due date + balance"] --> T{"Which reminder<br/>is due today?"}
  T -- "-3, 0, +7 days" --> A["AI writes it"] --> S["Email or WhatsApp"]
  T -- "+15 days" --> A2["AI writes it"] --> H["Task: a person sends"]
  T -- "+22 days" --> C["Task: call the customer"]
  P["Payment recorded"] --> X["Reminders stop,<br/>tasks closed"]
  I --> R["Aging report<br/>text + CSV"]
```

- Tone goes up step by step: heads-up, reminder, past due, final.
- Stops by itself when the invoice is paid. After a partial payment, only the balance is asked.
- Holds back while a receipt is being checked, after the customer answers, or when you pause it.
- One message a day per customer, in business hours.
- Debts already old when you install it are not chased by surprise: they become a call task.

Invoices are the deals with `invoice_number` and `invoice_due_at`, as written by [deal to invoice](../deal-to-invoice/README.md); payments are recorded by [payment verification](../payment-verification/README.md) or by your own process.

## AI features

| What | How |
|---|---|
| Writes each reminder | Respectful, in the customer's language, with the tone of its step |
| Fallback | If AI is off, fails or writes something wrong: a fixed template per tone |

**Limits.** AI does not decide who is reminded, when, or how much is owed. A draft is discarded if it lacks the invoice number or amount, has any other figure, or mentions fees, interest, legal action, suspension or a discount. Payment instructions are added by code. Turn AI off with `ai.enabled: false`.

**Before real use:** collection messages are regulated in many places. Have the texts and schedule checked for your country, and keep payments up to date so nobody is asked twice.

## How it adapts to your process

Start from [`config.example.json`](config.example.json).

| Option | What it changes |
|---|---|
| `reminders` | How many, when and with what tone |
| `send`, `reviewTones` | What goes out by itself and what a person sends |
| `channels`, `whatsapp` | Email, WhatsApp (only with opt-in) and the order |
| `businessHours`, `minHoursBetween` | When customers hear from you |
| `maxDelayDays`, `escalateAfterDays` | Old debts, and when to call |
| `agingDays` | Columns of the report |
| `paymentInstructions`, `templates` | Your bank details and your own texts |

WhatsApp messages outside the 24-hour window use templates that Meta must approve first.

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
npm run demo:collections
```

No accounts or keys. Five invoices of different ages: reminders, one in Spanish, a payment that stops them, a week later, and the report.

**n8n version:** import [`n8n/collections.json`](n8n/collections.json). Tested on n8n 2.50. It runs without credentials, with demo CRM, AI and email in Code nodes. It has the schedule and the draft check; replies, pauses, partial payments, business hours, WhatsApp, escalation and the report are only in the TypeScript module. Real AI is built in, switched off: turn on the two AI nodes and add your Anthropic credential ([docs/n8n.md](../../docs/n8n.md)). Also as build guides for [Make](make/collections.md) and [GoHighLevel](gohighlevel/collections.md).

## Setup

1. Copy `config.example.json` to `config.json` and set your company, hours and payment instructions.
2. Copy `.env.example` to `.env`, choose `CRM_PROVIDER` and `AI_PROVIDER`, and load it (`node --env-file=.env ...`). AI keys and cost limit: [docs/adapters/ai.md](../../docs/adapters/ai.md).
3. Run it from cron every hour:

```ts
import { createAi, createCrm } from "../../src/core/index.ts";
import { agingCsv, Collections, renderAging } from "./src/index.ts";

const collections = new Collections({
  crm: createCrm(),
  ai: createAi(),
  channels: [email, whatsapp], // your MessageChannel implementations
  alerts, // optional
  config,
});

await collections.tick();
await collections.recordReply(dealId, { text }); // from your inbound email or WhatsApp webhook
await collections.pause(dealId, userId, "Payment plan agreed");

const report = await collections.aging();
console.log(renderAging(report, "en")); // or agingCsv(report)
```

The package ships no real email or WhatsApp channel yet. Run one process at a time.

## Video script (1 minute)

| Time | Screen | Voice |
|---|---|---|
| 0:00 | A spreadsheet of unpaid invoices | "Who is chasing these? Usually nobody." |
| 0:08 | `npm run demo:collections` | "Each invoice gets the right reminder on the right day." |
| 0:20 | The Spanish message | "In your customer's language, polite, with how to pay." |
| 0:30 | Laura pays | "The moment a payment is recorded, it stops." |
| 0:40 | Tasks | "The delicate ones wait for you." |
| 0:50 | Aging report | "And you see who owes what, by age. Let's set up yours." |
