# Appointments, Reminders and No-Shows

Bookings from Cal.com or Calendly land in the CRM, the customer is reminded, a no-show gets a way back, and the salesperson reads a summary before the meeting.

## Problem

- People forget. An empty visit still costs the drive and the hour.
- A no-show is rarely called back, so the sale is simply lost.
- The salesperson walks in without reading what the customer already said.

## Solution

```mermaid
flowchart LR
  W["Cal.com / Calendly<br/>webhook"] --> C["Contact and appointment<br/>in the CRM"]
  C --> B["AI brief for<br/>the salesperson"]
  C --> R["Reminders<br/>24 h and 1 h before"]
  R --> N{"Came?"}
  N -- no --> T["Task for the salesperson<br/>+ message to book again"]
  N -- not marked --> Q["Ask the salesperson"]
```

- **One format for both tools.** New, rescheduled, cancelled and no-show events end up in the same CRM appointment. A repeated delivery writes nothing.
- **Reminders that make sense.** Only the closest one that is due, none for a booking made after its time, never two for the same time.
- **No-shows with a way back.** The appointment is marked, a high-priority task is created and the person gets a link to pick a new time, in business hours.
- **Never guessed.** A no-show comes from the provider or your team. An hour after an unmarked meeting, the salesperson is asked.

## AI features

| What | How |
|---|---|
| Pre-appointment brief | 24 h before, the salesperson gets the facts (time, place, phone, past no-shows) and a 3-sentence summary of the contact's notes |
| Fallback | If AI is off, fails or is slow, the latest notes go as they are |

**Limits.** The brief is internal and is never sent to the customer. Messages to customers are fixed templates, so AI cannot change a time or a link. Turn it off with `ai.enabled: false`, or the whole brief with `brief.enabled: false`.

## How it adapts to your process

Start from [`config.example.json`](config.example.json). Every option has a default.

| Option | What it changes |
|---|---|
| `reminders.hoursBefore` | When reminders go out, for example `[48, 3]` |
| `brief.hoursBefore` | When the salesperson gets the summary |
| `noShow.askAfterMinutes` | When to ask whether they came |
| `noShow.assumeAfterMinutes` | Mark unfinished meetings as no-show by themselves (off by default) |
| `noShow.sendMessage`, `maxDelayHours` | Whether to invite them back, and how late is too late |
| `bookingUrl`, `linkHosts` | Where to book again, and which links may be repeated |
| `templates.en`, `templates.es` | Fixed texts and WhatsApp template names |
| `whatsapp.optInSources` | Who agreed to WhatsApp (`calcom`, `calendly` or a lead source) |

**Safety.** Webhook URLs are public, so links that come in a booking are only repeated if they are `https` and on an allowed domain, and both signature checks are included.

**WhatsApp.** Outside the 24-hour window after the customer's last WhatsApp message, only templates approved by Meta are sent ([Meta docs](https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages)), and only with opt-in ([Meta docs](https://developers.facebook.com/documentation/business-messaging/whatsapp/getting-opt-in)). People marked do-not-contact get nothing; the salesperson is told to call.

Reminders go out at their time, any day. Messages after a no-show wait for business hours.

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

On GoHighLevel, set `GOHIGHLEVEL_CALENDAR_ID`.

Each appointment keeps its booking id and progress in custom fields (`booking_id`, `reminders_done`, …).

| Booking tool | Status |
|---|---|
| [Cal.com](https://cal.com/help/webhooks) | ✅ Tested with recorded payloads |
| [Calendly](https://developer.calendly.com/receive-data-from-scheduled-events-in-real-time-with-webhook-subscriptions) | ✅ Tested with recorded payloads |

## Demo

```bash
npm run demo:appointments
```

No accounts or keys. Two bookings (one in English, one in Spanish), two AI briefs, reminders, a no-show and an unmarked meeting.

**n8n version:** import [`n8n/appointments.json`](n8n/appointments.json). Tested on n8n 2.50. It runs without credentials, with demo CRM, AI, sending and alerts in Code nodes, and has both webhooks and the 15-minute run. It covers the main path; signature checks, WhatsApp, retries and business hours are only in the TypeScript module. Real AI is built in, switched off: turn on the two AI nodes and add your Anthropic credential ([docs/n8n.md](../../docs/n8n.md)). Also as build guides for [Make](make/appointments.md) and [GoHighLevel](gohighlevel/appointments.md).

## Setup

1. Copy `config.example.json` to `config.json` and adjust it.
2. Copy `.env.example` to `.env`, choose `CRM_PROVIDER` and `AI_PROVIDER`, and load it (`node --env-file=.env ...`). AI keys and cost limit: [docs/adapters/ai.md](../../docs/adapters/ai.md).
3. Create the webhook in Cal.com (booking created, rescheduled, cancelled, no-show updated) or Calendly (`invitee.created`, `invitee.canceled`, `invitee_no_show.created`, `invitee_no_show.deleted`), with a signing secret.
4. Check the signature on the raw body, pass the JSON on, and run `tick()` every 5 to 15 minutes:

```ts
import { Alerts, createAi, createCrm } from "../../src/core/index.ts";
import { Appointments, verifyCalcomSignature } from "./src/index.ts";

const appointments = new Appointments({
  crm: createCrm(),
  ai: createAi(),
  channels: [email, whatsapp], // your MessageChannel implementations
  alerts: new Alerts({ channels: [slack] }), // your AlertChannel: briefs go here
  config,
});

// In your webhook route (rawBody: the request body as text):
if (!verifyCalcomSignature(rawBody, headers["x-cal-signature-256"], process.env.CALCOM_WEBHOOK_SECRET ?? "")) return 401;
await appointments.handleCalcom(JSON.parse(rawBody));

await appointments.tick(); // from cron
```

For Calendly use `verifyCalendlySignature` with the `Calendly-Webhook-Signature` header and `handleCalendly`. `MessageChannel` is shown in [Instant reply](../instant-reply/README.md#setup). Run one process at a time.

**To confirm with a real account** ([VERIFICAR], not in the public docs): the name of Cal.com's field with the booking notes (`additionalNotes`), and the exact body of Calendly's `invitee_no_show` delivery.

## Video script (1 minute)

| Time | Screen | Voice |
|---|---|---|
| 0:00 | A calendar with an empty visit | "You drove 40 minutes and nobody opened the door." |
| 0:08 | `npm run demo:appointments`, two bookings | "A booking in Cal.com or Calendly lands in your CRM by itself." |
| 0:18 | The AI brief | "The day before, your salesperson reads what this customer needs." |
| 0:28 | Reminders | "The customer is reminded a day before and an hour before." |
| 0:40 | No-show, task and message | "If they don't show up, you get a task and they get a link to pick a new time." |
| 0:52 | Summary | "No visit forgotten. Let's set yours up." |
