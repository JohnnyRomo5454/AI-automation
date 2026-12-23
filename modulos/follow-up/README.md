# Follow-up and Forgotten-Lead Alerts

Every lead gets followed up on day 1, 3 and 7 until they answer, and the team hears about the ones nobody is looking after.

## Problem

- Most sales need more than one message, and the second one never goes out.
- Follow-ups depend on someone remembering, so they stop on busy weeks.
- A lead answers, the salesperson does not see it, and the manager finds out a month later.

## Solution

```mermaid
flowchart LR
  T["Scheduled run"] --> L["Each open lead"]
  L --> S{"Replied, changed status<br/>or opted out?"}
  S -- yes --> X["Sequence stops"]
  S -- no --> D{"A step<br/>is due?"}
  D -- yes --> M["AI personalizes<br/>email or WhatsApp"]
  L --> F{"Nobody did anything<br/>for X hours?"}
  F -- yes --> A["Alert salesperson<br/>and manager"]
```

- **A sequence per status.** For example `new: day 1, 3, 7` and `contacted: day 2, 5`.
- **Knows when to stop.** A reply, a status change, an opt-out or a booked appointment stop or pause it.
- **Forgotten leads surface.** After X hours with nothing done by a person, the salesperson and the manager are told. A lead who answered and got nothing back is marked urgent.
- **Behaves like a person would.** Only in business hours, at most one message a day, and no flood of old messages the day you install it.

## AI features

| What | How |
|---|---|
| Personalizes each follow-up | Uses the last thing the person said, read from the CRM notes |
| Changes with the step | First check-in, a question, a polite last message |
| Fallback | If AI is off, fails, is slow or breaks a rule, a fixed template goes out instead |

**Limits.** Your team's internal notes are never given to the AI that writes to customers. A draft that mentions an amount, a discount, a promise or a link is not sent. What to send and when is decided by fixed rules, never by AI. Turn it off with `ai.enabled: false`.

**Opt-out.** Every message says how to stop. `STOP`, `unsubscribe`, `no me escriban` and similar mark the contact as do-not-contact.

## How it adapts to your process

Start from [`config.example.json`](config.example.json). Every option has a default.

| Option | What it changes |
|---|---|
| `sequences` | Days of the messages, per lead status |
| `sending.onlyInBusinessHours`, `businessHours` | When messages may go out |
| `sending.maxDelayHours` | Overdue messages are skipped, not piled up |
| `sending.minHoursBetween`, `sending.maxAttempts` | Pace, and when to give up on a bad address |
| `forgotten.idleHours`, `forgotten.statuses` | What "forgotten" means |
| `forgotten.escalateToRoles` | Who else is told |
| `templates.en`, `templates.es` | Fixed texts, opt-out line and WhatsApp template names |
| `whatsapp.optInSources` | Who agreed to WhatsApp |

**WhatsApp.** Outside the 24-hour window after the customer's last WhatsApp message, only templates approved by Meta are sent ([Meta docs](https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages)), and only with opt-in ([Meta docs](https://developers.facebook.com/documentation/business-messaging/whatsapp/getting-opt-in)).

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

The progress of each sequence is kept in custom fields of the lead (`follow_up_*`), so it survives restarts and the team can see it.

## Demo

```bash
npm run demo:follow-up
```

No accounts or keys. Ten days in one second: three leads, a reply nobody sees, a qualified lead, a change of status and every alert.

**n8n version:** import [`n8n/follow-up.json`](n8n/follow-up.json). Tested on n8n 2.50. It runs without credentials, with demo CRM, AI, sending and alerts in Code nodes. It covers the main path; appointments, human notes as activity, retries and draft guards are only in the TypeScript module. Real AI is built in, switched off: turn on the two AI nodes and add your Anthropic credential ([docs/n8n.md](../../docs/n8n.md)). Also as build guides for [Make](make/follow-up.md) and [GoHighLevel](gohighlevel/follow-up.md).

## Setup

1. Copy `config.example.json` to `config.json` and adjust it.
2. Copy `.env.example` to `.env`, choose `CRM_PROVIDER` and `AI_PROVIDER`, and load it (`node --env-file=.env ...`). AI keys and cost limit: [docs/adapters/ai.md](../../docs/adapters/ai.md).
3. Run `tick()` from cron every 15 to 60 minutes, and report replies from your inbound webhook:

```ts
import { Alerts, createAi, createCrm } from "../../src/core/index.ts";
import { FollowUp } from "./src/index.ts";

const followUp = new FollowUp({
  crm: createCrm(),
  ai: createAi(),
  channels: [email, whatsapp], // your MessageChannel implementations
  alerts: new Alerts({ channels: [slack] }), // your AlertChannel
  config,
});

await followUp.tick(); // from cron
await followUp.recordReply(leadId, { channel: "email", text }); // from the inbound webhook
```

`MessageChannel` is shown in [Instant reply](../instant-reply/README.md#setup). **Replies must be reported** with `recordReply`, or the module cannot know the person answered. Run one process at a time.

## Video script (1 minute)

| Time | Screen | Voice |
|---|---|---|
| 0:00 | A CRM full of leads with no activity | "How many of these did anyone write to twice?" |
| 0:08 | `npm run demo:follow-up`, the 4-hour alert | "If a lead sits for four hours, the salesperson and the manager know." |
| 0:18 | Day 1 message | "Day one, a message that remembers what they asked for." |
| 0:28 | Laura answers, urgent alert | "Laura replies. The messages stop, and because nobody answered her, it turns urgent." |
| 0:40 | Day 3 and day 7 | "The quiet ones get day three and day seven, then a polite goodbye." |
| 0:50 | Summary | "Six follow-ups, nobody had to remember. Let's set yours up." |
