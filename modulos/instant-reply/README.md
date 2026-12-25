# Instant Reply

Every new lead gets an answer by email or WhatsApp in seconds, in their language, any day of the week.

## Problem

- Leads wait hours for a first answer, and by then they have called someone else.
- Nights and weekends get no answer at all.
- Quick replies written by hand forget the name or the service, or never reach the CRM.

## Solution

```mermaid
flowchart LR
  L["New lead<br/>lead.created"] --> R{"Allowed to<br/>reply?"}
  R -- no --> S["Note in the CRM<br/>alert if nobody can reach them"]
  R -- yes --> H{"Business<br/>open?"}
  H --> A["AI draft<br/>or fixed template"]
  A --> C["Email or WhatsApp"]
  C --> N["Note + response time"]
```

- **Seconds, not hours.** It reacts to `lead.created`, and records how long each reply took.
- **English or Spanish.** It uses the contact's language, or the one they wrote in.
- **Out of hours, a different message.** With your time zone, days and holidays, it says when you open.
- **Email or WhatsApp.** In the order you choose. If one fails, it tries the other.
- **Never silent.** If nothing could be sent, the salesperson gets an alert and the reason is in the CRM.

## AI features

| What | How |
|---|---|
| Writes the reply | With the person's first name, the service they asked for, your company and their language |
| Out-of-hours wording | A separate draft that says when you open |
| Fallback | If AI is off, fails, is slow or breaks a rule, a fixed template goes out instead |

**Limits, by rule and not by AI.** A draft is not sent if it mentions an amount, offers money or a discount, makes a promise, has a link or an unfilled placeholder. The AI receives only facts (first name, service, your company, the salesperson and the opening time), never the free text of the form. Turn it off with `ai.enabled: false`.

**Protection against form abuse.** Public forms can be used to send adverts in your name. Links, amounts and odd characters typed in the name or service are never repeated.

## WhatsApp rules

- **The first message must be an approved template.** Outside the 24-hour window after the customer's last WhatsApp message, Meta only accepts templates ([Meta docs](https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages)). The module does this by itself; AI text is used only inside the window.
- **Opt-in is required** ([Meta docs](https://developers.facebook.com/documentation/business-messaging/whatsapp/getting-opt-in)). List in `whatsapp.optInSources` only the forms that ask for that consent, or tag the contact `whatsapp_opt_in`.
- Submit the templates to Meta with the same text as in the config, replacing each placeholder with `{{1}}`, `{{2}}`, `{{3}}` in order.

## How it adapts to your process

Start from [`config.example.json`](config.example.json). Every option has a default.

| Option | What it changes |
|---|---|
| `company`, `channels`, `defaultLanguage` | Your name, which channel goes first |
| `businessHours` | Time zone, days, hours and holidays |
| `ai.tone`, `ai.timeoutMs` | How the draft sounds and how long to wait |
| `templates.en`, `templates.es` | The fixed texts and the WhatsApp template names |
| `whatsapp.optInSources`, `whatsapp.optInTag` | Who agreed to WhatsApp |
| `rules.sources` | Which lead sources get a reply |
| `rules.maxLeadAgeMinutes` | Imports and old leads get nothing |
| `rules.cooldownHours` | One automatic reply per person in this time |
| `rules.targetSeconds` | Slower replies are flagged in the note |
| `concurrency` | People answered at the same time. After an advert, more is faster, up to the limit of your CRM |

A person is never answered twice for the same lead, and `doNotContact` is always respected.

## Supported CRMs

| CRM | Status |
|---|---|
| Mock (in memory) | ✅ |
| [HubSpot](../../docs/adapters/hubspot.md) | ✅ Built, tested with simulated responses |
| [GoHighLevel](../../docs/adapters/gohighlevel.md) | ✅ Built, tested with simulated responses |
| [Pipedrive](../../docs/adapters/pipedrive.md) | ✅ Built, tested with simulated responses |
| [Zoho CRM](../../docs/adapters/zoho.md) | ✅ Built, tested with simulated responses |
| [Salesforce](../../docs/adapters/salesforce.md) | ✅ Built, tested with simulated responses |
| [Airtable](../../docs/adapters/airtable.md) or [Google Sheets](../../docs/adapters/sheets.md) as a light CRM | ✅ Built, tested with simulated responses |

Events fire only for leads saved through the adapter, for example by lead capture.

| Channel | Status |
|---|---|
| Mock email and WhatsApp | ✅ |
| Your email or WhatsApp provider | Implement `MessageChannel` (one method) |

## Demo

```bash
npm run demo:instant-reply
```

No accounts or keys. Five leads arrive: English by email, Spanish by WhatsApp, a Saturday, a spammer and a person who asked not to be contacted.

**n8n version:** import [`n8n/instant-reply.json`](n8n/instant-reply.json). Tested on n8n 2.50. It runs without credentials, with demo AI, sending and CRM in Code nodes. It covers the main path; guards on AI drafts, cooldown, retries and alerts are only in the TypeScript module. Real AI is built in, switched off: turn on the two AI nodes and add your Anthropic credential ([docs/n8n.md](../../docs/n8n.md)). Also as build guides for [Make](make/instant-reply.md) and [GoHighLevel](gohighlevel/instant-reply.md).

## Setup

**For a client**, turn it on in its `client.json`: channels, webhooks and schedule are already connected ([guide](../../docs/client-guide.md)). These steps are for using the module alone.

1. Copy `config.example.json` to `config.json` and adjust it.
2. Copy `.env.example` to `.env`, choose `CRM_PROVIDER` and `AI_PROVIDER`, and load it (`node --env-file=.env ...`). AI keys and cost limit: [docs/adapters/ai.md](../../docs/adapters/ai.md).
3. Connect your sending provider:

```ts
import { createAi, createCrm, type MessageChannel } from "../../src/core/index.ts";
import { InstantReply } from "./src/index.ts";

const email: MessageChannel = {
  name: "email",
  async send({ to, subject, body }) {
    const id = await myMailer.send(to, subject, body); // your SMTP or email API
    return { id };
  },
};

const replies = new InstantReply({ crm: createCrm(), ai: createAi(), channels: [email], config });
replies.start(); // when your CRM adapter emits lead.created
// or, from your own webhook:
await replies.reply(leadId);
```

A WhatsApp channel is the same with `name: "whatsapp"`: send `message.template` when present, `message.body` otherwise.

**One process at a time.** The leads of one person wait for each other in memory, which is what stops a repeated event from sending twice. How long people wait when many write at once is measured in the [client guide](../../docs/client-guide.md#8-how-far-it-grows).
