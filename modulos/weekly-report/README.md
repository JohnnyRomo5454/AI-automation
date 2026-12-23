# Weekly Sales Report, Summarized by AI

Every Monday the owner gets one email: what came in, how fast it was answered, what was sold, who sold it and which leads nobody is looking after, with three things to do about it.

## Problem

- The numbers live in the CRM and nobody has time to dig them out.
- Reports made by hand arrive late, or only when something already went wrong.
- A dashboard shows everything and says nothing about what to do on Monday.

## Solution

```mermaid
flowchart LR
  C["CRM<br/>leads, deals, notes"] --> M["Numbers<br/>counted in code"]
  M --> S["5-line summary<br/>3 recommendations"]
  S --> A["AI rewords them"]
  A --> G{"Same numbers?<br/>No links?"}
  G -- yes --> R["HTML email +<br/>short text for Slack"]
  G -- no --> R
```

| In the report | |
|---|---|
| New leads by source | Against the week before |
| Response time | Median of the first answer, and of the first action by a person |
| Conversion by stage | New → contacted → qualified → deal → won, on the leads of the last 30 days |
| Deals won and lost | Count and amount, plus the open pipeline by stage |
| Salespeople | Leads, sales, open deals, neglected leads and answer time of each one |
| Forgotten leads | No activity for 3 days, or they wrote back and got nothing |

Amounts in different currencies are listed side by side, never added together.

## AI features

| What | How |
|---|---|
| Executive summary | Five lines on leads, speed, sales, team and risks |
| Recommendations | Three actions, most urgent first |
| Fallback | If AI is off, fails or breaks a rule, the rule-written lines go out |

**Limits.** Every number is counted in code. Rules write the lines and choose the recommendations; AI only rewords them. Its text is thrown away if a line does not keep exactly the numbers of the line it rewords, if it changes the number of lines or if it adds a link. The words themselves are not checked: turn AI off if every word must be fixed. No customer names are sent to it. Turn it off with `ai.enabled: false`.

## How it adapts to your process

Start from [`config.example.json`](config.example.json). Every option has a default.

| Option | What it changes |
|---|---|
| `language` | `en` or `es` |
| `timezone`, `periodDays` | Which days are reported |
| `funnelDays` | How far back conversion looks |
| `forgotten.idleDays`, `replyHours`, `max` | What "forgotten" means and how many are listed |
| `responseTargetMinutes` | Your answer-time goal |
| `emailTo` | Who receives the email |
| `chat` | Whether the short text goes to Slack or Teams |

The short text also reads well in WhatsApp. Sending it there automatically needs a message template approved by Meta ([Meta docs](https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages)), so it is not done by default.

The CRM model keeps no history of stage changes: conversion shows how far recent leads got, not how long they spent in each stage.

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
npm run demo:weekly-report
```

No accounts or keys. An invented fortnight of a roofing company. It prints the summary and saves the email to `modulos/weekly-report/output/weekly-report.html`: open it in your browser.

**n8n version:** import [`n8n/weekly-report.json`](n8n/weekly-report.json). Tested on n8n 2.50. It runs without credentials, with invented data and demo CRM, AI, email and Slack in Code nodes. It is a shorter report: one currency format, conversion over all leads and no response time by person. Real AI is built in, switched off: turn on the two AI nodes and add your Anthropic credential ([docs/n8n.md](../../docs/n8n.md)). Also as build guides for [Make](make/weekly-report.md) and [GoHighLevel](gohighlevel/weekly-report.md).

## Setup

1. Copy `config.example.json` to `config.json` and set your company, time zone and `emailTo`.
2. Copy `.env.example` to `.env`, choose `CRM_PROVIDER` and `AI_PROVIDER`, and load it (`node --env-file=.env ...`). AI keys and cost limit: [docs/adapters/ai.md](../../docs/adapters/ai.md).
3. Run it from cron on Monday morning:

```ts
import { Alerts, createAi, createCrm } from "../../src/core/index.ts";
import { WeeklyReport } from "./src/index.ts";

const report = new WeeklyReport({
  crm: createCrm(),
  ai: createAi(),
  email, // your MessageChannel; send `html` as the body of the email
  alerts: new Alerts({ channels: [slack] }), // your AlertChannel
  config,
});

await report.send();
```

`build()` returns the report without sending it. `MessageChannel` is shown in [Instant reply](../instant-reply/README.md#setup).

## Video script (1 minute)

| Time | Screen | Voice |
|---|---|---|
| 0:00 | A CRM with endless tables | "How did last week go? Without opening 14 screens?" |
| 0:08 | `npm run demo:weekly-report` | "Every Monday this counts it for you." |
| 0:18 | The email, four numbers on top | "New leads, answer time, money won, leads nobody is looking after." |
| 0:30 | Summary and three actions | "Five lines, and three things to do today." |
| 0:42 | Salespeople and forgotten leads | "Who is selling, and exactly who is waiting for a call." |
| 0:52 | Slack message on a phone | "Short version on your phone. Let's set yours up." |
