# Google Reviews: Ask After the Job, Answer Every Review

The review request goes out by itself after each job, unhappy customers reach your team first, and replies to reviews are drafted for you to approve.

## Problem

- Happy customers rarely leave a review unless somebody asks.
- An unhappy one writes it before you even knew there was a problem.
- Reviews stay unanswered for weeks.

## Solution

```mermaid
flowchart LR
  J["Deal won or<br/>visit completed"] --> Q["How did it go?"]
  Q -- "good" --> L["Review link"]
  Q -- "bad" --> T["Urgent task + alert"] -- "solved" --> L
  Q -- "no answer" --> L
  R["New review"] --> D["AI drafts a reply"] --> H["Task: a person approves"] --> P["Published"]
```

- One request per person every `cooldownDays`, in business hours, 1 to 14 days after the job.
- `STOP` or `BAJA` marks the contact as do-not-contact.
- Contacts tagged `bad_experience` go to your team without a message.

**About Google's rules.** Google does not allow asking only happy customers for reviews. That is why, by default, an unhappy customer also gets the link after your team has solved the problem. Delaying it can still be read as filtering `[VERIFICAR Google's current review policy]`; the safest choice is `mode: "link_to_everyone"`. Turning `linkAfterResolution` off is at your own risk.

## AI features

| What | How |
|---|---|
| Reads the answer | Good, bad or unclear, when a number or obvious words do not say it |
| Drafts the reply to a review | Positive or negative, in its language, about its topic |

**Limits.** AI never publishes: a reply goes out only with `approveReply`, by an active user. The review text is only read to pick a topic from a closed list; it is never copied into the reply. A draft with money, offers or promises is replaced by a fixed text. When in doubt about an answer, a person checks it. Turn AI off with `ai.enabled: false`.

## How it adapts to your process

Start from [`config.example.json`](config.example.json).

| Option | What it changes |
|---|---|
| `reviewLink`, `contact` | Your link, and how an unhappy reviewer reaches you |
| `mode`, `linkAfterResolution`, `noReplyDays` | The path to the link |
| `triggers`, `delayHours`, `maxAgeDays`, `cooldownDays` | When to ask |
| `channels`, `whatsapp` | Email, WhatsApp (only with opt-in) and the order |
| `templates` | Your texts, and the sentence for each topic |

On WhatsApp, messages the business starts use templates that Meta must approve first.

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

On GoHighLevel, set `GOHIGHLEVEL_INBOX_CONTACT_ID`: the tasks to approve a reply are about no contact.

Reviews come from a `ReviewSource`. Only a mock is included: reading and answering through the Google Business Profile API needs your own access `[VERIFICAR requirements and endpoints]`.

## Demo

```bash
npm run demo:google-reviews
```

No accounts or keys. Three finished jobs, a happy and an unhappy customer, and two reviews with drafts.

**n8n version:** import [`n8n/google-reviews.json`](n8n/google-reviews.json). Tested on n8n 2.50. It runs without credentials, with demo CRM, AI and email in Code nodes. It is a reduced version: the request with the link for everyone, and a drafted reply to each new review for a person to approve. The check-in, the team path and publishing are only in the TypeScript module. Real AI is built in, switched off: turn on the two AI nodes and add your Anthropic credential ([docs/n8n.md](../../docs/n8n.md)). Also as build guides for [Make](make/google-reviews.md) and [GoHighLevel](gohighlevel/google-reviews.md).

## Setup

1. Copy `config.example.json` to `config.json` and set your company, review link and contact.
2. Copy `.env.example` to `.env`, choose `CRM_PROVIDER` and `AI_PROVIDER`, and load it (`node --env-file=.env ...`). AI keys and cost limit: [docs/adapters/ai.md](../../docs/adapters/ai.md).
3. Run it from cron every hour:

```ts
import { createAi, createCrm } from "../../src/core/index.ts";
import { GoogleReviews } from "./src/index.ts";

const service = new GoogleReviews({
  crm: createCrm(),
  ai: createAi(),
  channels: [email, whatsapp], // your MessageChannel implementations
  reviews, // your ReviewSource
  alerts, // optional
  config,
});

await service.tick();
await service.draftReplies();
await service.recordAnswer(contactId, { channel: "email", text }); // from your inbound webhook
await service.approveReply(taskId, userId); // or pass your own text
```

The package ships no real email or WhatsApp channel yet. Run one process at a time.

## Video script (1 minute)

| Time | Screen | Voice |
|---|---|---|
| 0:00 | A profile with few, old reviews | "Your customers are happy. Your reviews don't show it." |
| 0:08 | `npm run demo:google-reviews` | "A day after each job, it asks how it went." |
| 0:20 | The link | "One tap to review." |
| 0:30 | Urgent task | "A problem reaches you first, so you can fix it." |
| 0:40 | The drafts | "Every review gets an answer, written by AI." |
| 0:50 | Approval | "Nothing is published without you. Let's set it up." |
