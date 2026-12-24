# Staff Hours and Pay

Your crew texts "8h at Main St today". It is understood, confirmed by them, and turned into the week's pay, with overtime, a CSV and a PDF.

## Problem

- Hours arrive as paper sheets, texts and memory, and someone retypes them on Friday.
- Overtime is calculated by hand, and disputed.
- A missing day is noticed after payday.

## Solution

```mermaid
flowchart LR
  M["Message or form"] --> A["AI reads<br/>hours, day, job"]
  A --> C{"Worker says YES?"}
  C -- "yes" --> L["Time log<br/>on the job's deal"]
  C -- "no / nothing" --> N["Not paid"]
  L --> P["Weekly or pay-period<br/>pay + overtime"] --> E["CSV + PDF"]
  L --> K["Daily check:<br/>missing or unusual"] --> B["Alert to the manager"]
```

- English and Spanish: "today", "ayer", "Friday", "12/31", two jobs in one message. When a date like "3/2" can be two days, it asks.
- Jobs are your won deals. If it is not clear which one, it asks.
- Overtime per day, per week or both, without counting an hour twice.
- Weekly, biweekly (every 14 days) or twice a month (1–15, 16–end).
- The daily check reports missing days, very long days or weeks, work on days off and unconfirmed hours.

## AI features

| What | How |
|---|---|
| Understands free messages | Hours and day from the worker's own words |
| Fallback | If AI is off or fails, simple messages like "8h Main St" still work |

**Limits.** AI never counts hours by itself: nothing is paid until the person answers YES to what was understood (a manager's form entry counts directly). The job is matched by code, and pay is plain arithmetic. Turn AI off with `ai.enabled: false`.

**Pay is gross**, before taxes and deductions. Overtime law depends on the country and state (some add daily or double-time rules): check yours before paying from this.

## How it adapts to your process

Start from [`config.example.json`](config.example.json).

| Option | What it changes |
|---|---|
| `employees` | Name, hourly rate, phone and language of each person |
| `overtime` | Daily and weekly thresholds, multiplier |
| `weekStartsOn`, `biweeklyAnchor` | Where your weeks and pay periods start |
| `workDays`, `holidays`, `alerts` | What counts as missing or unusual |
| `maxBackdateDays` | How late a message can report a day |
| `currency`, `timezone` | Money and dates |

When someone leaves, set `active: false` instead of deleting them: without a rate their hours are listed but not paid. A new `rate` also applies to past periods, so export before changing it.

Every record is a note on the job's deal, so the team sees hours next to the job. Nothing is edited: a correction adds a note that says who did it.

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

The log is read from all deals each time. That is fine for small teams; with thousands of deals it needs a timesheet table instead.

## Demo

```bash
npm run demo:staff-hours
```

No accounts or keys. Three workers text their hours for a week, one day is missed and caught, and the pay comes out with overtime. Files are written to `modulos/staff-hours/output/`.

**n8n version:** import [`n8n/staff-hours.json`](n8n/staff-hours.json). Tested on n8n 2.50. It runs without credentials, with demo CRM, AI and messages in Code nodes: log by message, YES to confirm, and the Friday pay. The form, daily check, pay periods, daily overtime and CSV/PDF are only in the TypeScript module. Turn on authentication in its webhook before real use. Real AI is built in, switched off: turn on the two AI nodes and add your Anthropic credential ([docs/n8n.md](../../docs/n8n.md)). Also as build guides for [Make](make/staff-hours.md) and [GoHighLevel](gohighlevel/staff-hours.md).

## Setup

1. Copy `config.example.json` to `config.json` with your people, rates and rules.
2. Copy `.env.example` to `.env`, choose `CRM_PROVIDER` and `AI_PROVIDER`, and load it (`node --env-file=.env ...`). AI keys and cost limit: [docs/adapters/ai.md](../../docs/adapters/ai.md).
3. Connect your WhatsApp or SMS webhook, checking the provider's signature, and run the check from cron:

```ts
import { createAi, createCrm } from "../../src/core/index.ts";
import { StaffHours, summaryCsv, summaryPdf } from "./src/index.ts";

const staff = new StaffHours({ crm: createCrm(), ai: createAi(), alerts, config });

const { reply } = await staff.handleMessage({ from, text }); // send `reply` back
await staff.log({ employeeId: "diego", hours: 8, project: "Main St", date: "2026-01-09" }); // form
await staff.check(); // every morning, about yesterday

const summary = await staff.summary("biweekly"); // or "weekly", "semimonthly"
const csv = summaryCsv(summary);
const pdf = await summaryPdf(summary, "Acme Roofing LLC", new Date());
```

Run one process at a time.

## Video script (1 minute)

| Time | Screen | Voice |
|---|---|---|
| 0:00 | Paper timesheets and a chat full of hours | "Friday again: who worked how much?" |
| 0:08 | A worker texts "hoy 8h en Main St" | "Your crew just texts, in their language." |
| 0:16 | The confirmation and "sí" | "They confirm what was understood. No guessing." |
| 0:28 | Alert: a day missing | "A forgotten day is caught before payday." |
| 0:40 | Pay with overtime | "Pay and overtime, calculated the same way every week." |
| 0:52 | CSV and PDF | "Export and you're done. Let's set up your team." |
