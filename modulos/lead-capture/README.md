# Lead Capture

Every lead from your website and Facebook lands in your CRM in seconds: no duplicates, with an owner and an AI score.

## Problem

- Leads sit in an inbox or a Facebook export until someone copies them by hand.
- The same person fills in two forms and becomes two contacts, called by two salespeople.
- Urgent customers wait in the same line as people who are only looking.

## Solution

```mermaid
flowchart LR
  Web["Web form"] --> N["Clean up<br/>email and phone"]
  Fb["Facebook Lead Ads"] --> N
  N --> D{"Already in<br/>the CRM?"}
  D -- no --> C["New contact and lead<br/>next salesperson"]
  D -- yes --> U["Fill empty fields<br/>same salesperson"]
  C --> A["AI score<br/>hot · warm · cold"]
  U --> A
  A --> Note["Note in the CRM"]
  A -- hot --> T["Urgent task"]
```

- **No duplicates.** Matches by email, then by phone, whatever the format: `(512) 555-0101` and `+1 512.555.0101` are the same person.
- **Nothing gets overwritten.** Empty fields are filled. If a value is different, the note shows both and a person decides.
- **Fair turns.** Round-robin among active users, and the turn survives a restart. Returning customers keep their salesperson.
- **Writing again counts.** A new request on an open lead is marked as a reply, so [follow-ups](../follow-up/README.md) stop and the team is told someone is waiting.
- **Safe to repeat.** A Facebook lead sent twice is written once. Web forms get the same protection if they send a `submission_id`.
- **AI never costs you a lead.** The lead is saved before the AI runs. If the AI is down, it stays in the CRM with a note asking for a review.
- **Unreachable entries are refused.** With no usable email or phone, `capture()` returns `rejected`: answer the form with an error so the person can fix it.

## AI features

| What | How |
|---|---|
| Scores the message as hot, warm or cold | In any language your AI model reads. The demo's mock AI knows English and Spanish |
| Explains the score | The reason is saved in the note |
| Flags doubtful scores | Under `minConfidence`, the note asks a person to check |

**Limits.** The AI only scores. It does not write to customers, change contact data or discard leads. A new message can raise a score, never lower it. Turn it off with `ai.enabled: false`; without a score, no urgent task is created.

## How it adapts to your process

Everything is in [`config.example.json`](config.example.json). Every option has a default.

| Option | What it changes |
|---|---|
| `phone.countryCode`, `phone.nationalLength` | Country of phones written without a code |
| `assignment.roles`, `assignment.userIds` | Who takes turns |
| `ai.instructions` | What hot, warm and cold mean for your business |
| `ai.minConfidence`, `ai.timeoutMs` | When to ask a person, and how long to wait for the AI |
| `hotLead.createTask`, `hotLead.dueInMinutes` | The urgent task and its deadline |
| `form.fieldNames` | The names your forms use for each field |
| `form.honeypot` | Hidden field that catches bots |

Fields it does not recognize are kept in the note. Another source (chat, landing page, CSV) only needs to be converted to `IncomingLead` and passed to `capture()`.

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

The module only uses the common `CrmAdapter` interface, so it does not change when an adapter is added.

## Demo

```bash
npm run demo:lead-capture
```

No accounts or keys. Six entries arrive: a hot lead, a Facebook lead in Spanish, a repeated webhook, a cold lead, a returning customer and a bot.

**n8n version:** import [`n8n/lead-capture.json`](n8n/lead-capture.json). Tested on n8n 2.50. It runs without credentials, with a demo CRM and a demo AI in Code nodes. It covers the main path; the config file, the warnings and the AI timeout are only in the TypeScript module. Real AI is built in, switched off: turn on the two AI nodes and add your Anthropic credential ([docs/n8n.md](../../docs/n8n.md)). Also as build guides for [Make](make/lead-capture.md) and [GoHighLevel](gohighlevel/lead-capture.md).

## Setup

1. Copy `config.example.json` to `config.json` and adjust it.
2. Copy `.env.example` to `.env`, choose `CRM_PROVIDER` and `AI_PROVIDER`, and load it (`node --env-file=.env ...`). AI keys and cost limit: [docs/adapters/ai.md](../../docs/adapters/ai.md).
3. Connect it to your web server or serverless function:

```ts
import { createAi, createCrm } from "../../src/core/index.ts";
import { FileAssignmentStore, LeadCapture } from "./src/index.ts";

const capture = new LeadCapture({
  crm: createCrm(),
  ai: createAi(),
  config, // the content of config.json
  store: new FileAssignmentStore("./assignment.json"),
  fetchFacebookLead, // GET /{leadgen_id} with your Page token
});

await capture.captureWebForm(request.body);
await capture.captureFacebook(request.body);
```

**One process at a time.** Entries are queued in memory, which is what prevents duplicates when two arrive together. To run several copies, put a shared queue in front.

**Facebook Lead Ads**

- The webhook only brings ids. The answers come from the Graph API, with the `leads_retrieval` permission ([Meta docs](https://developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving)).
- Your endpoint must answer Meta's verification request (`hub.challenge`) and check the `X-Hub-Signature-256` header before calling the module ([Meta docs](https://developers.facebook.com/docs/graph-api/webhooks/getting-started)). [VERIFICAR: exact signature calculation]
- If a result has an `error`, answer with a 5xx so Meta sends it again. Leads already saved are skipped.
- `phone_number` as the name of the phone question: [VERIFICAR]. Any other name can be added in `form.fieldNames`.

## Video script (1 minute)

| Time | Screen | Voice |
|---|---|---|
| 0:00 | An inbox full of form notifications | "If your leads arrive by email, someone is copying them by hand. And the urgent ones are waiting." |
| 0:08 | `npm run demo:lead-capture`, entry 1 | "Here, Laura fills in the form. In seconds she is in the CRM, with a clean phone and a salesperson." |
| 0:20 | The HOT score and the urgent task | "AI reads her message, sees it is urgent, and her salesperson gets a task due in 15 minutes." |
| 0:30 | Entries 2 and 3 | "Facebook leads work the same way, in Spanish too. And if Facebook sends one twice, it is saved once." |
| 0:40 | Entry 5 | "Carlos comes back with another email. The system knows it is him, and keeps his salesperson." |
| 0:50 | Summary, then the config file | "Six entries, three clean contacts, zero duplicates. It adapts to your CRM and your rules. Let's talk." |
