# CRM Cleanup: Duplicates, Phones and Missing Fields

A report of everything that is wrong in your contacts, and one confirmation to fix it. Nothing changes until you say so.

## Problem

- The same customer appears three times, and gets the same message three times.
- Phones are written five ways, so WhatsApp and SMS fail.
- Half the contacts have no company or last name.

## Solution

```mermaid
flowchart LR
  C["CRM contacts"] --> F["Phones to E.164<br/>emails, capitals"]
  C --> D["Duplicates by email,<br/>phone, similar name"]
  C --> S["Empty fields<br/>suggested"]
  F --> R["Dry-run report<br/>text + CSV"]
  D --> R
  S --> R
  R -- "confirm" --> A["Apply and keep<br/>the old values in notes"]
```

- **Dry run by default.** `plan()` only reads. `apply()` writes nothing without `confirm: true`.
- Strong duplicates (same email or phone, compatible names) are merged on confirmation. Doubtful ones (shared phone, shared mailbox, only a similar name) are merged only if you name them.
- A value somebody changed after the report is left alone.
- Every change is written in a note on the contact, with the old value.

**What "merge" means.** CRM APIs differ too much to delete or move records safely, so the module completes the contact that is kept (the one with sales, then with more history), tags the others `duplicate` with `merged_into`, and leaves one task to delete them in your CRM. If any copy asked not to be contacted, all of them are marked. Until you delete them, [lead capture](../lead-capture/README.md) sends a new form with the old email of a duplicate to the contact that was kept.

## AI features

| What | How |
|---|---|
| Finds the company | Reads the customer's messages and your team's notes |

The other suggestions are fixed rules: company from the email domain or from colleagues, last name from `first.last@`, language from their messages, and typos such as `gmial.com` (`emailTypos` in the config).

**Limits.** AI does not decide who is a duplicate and never writes by itself. Its answer is used only if it appears word for word in the text. Suggestions are applied only with `suggestions: true`. Emails and phones are removed from the text before it goes to the model. Each run reads the messages of 500 contacts, starting with the ones that changed last, and the report says how many are left: a large CRM cannot spend your AI budget in one morning. Turn AI off with `ai.enabled: false`.

## How it adapts to your process

Start from [`config.example.json`](config.example.json).

| Option | What it changes |
|---|---|
| `phone` | Country code and length of your local numbers |
| `fixNameCase` | Fix all-lowercase and ALL-CAPS names |
| `duplicates` | Similar names, shared mailboxes, the tag, which permissions belong to one number |
| `suggestions` | On or off, which email domains say nothing, and how many contacts are read in depth in each run (`maxContacts`, 500) |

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

## Demo

```bash
npm run demo:crm-cleanup
```

No accounts or keys. Nine messy contacts: the dry run, the confirmation, and a second run with nothing left.

**n8n version:** import [`n8n/crm-cleanup.json`](n8n/crm-cleanup.json). Tested on n8n 2.50. It runs without credentials, with demo CRM and AI in Code nodes. It is a reduced version: exact duplicates and format fixes; merging and most suggestions are only in the TypeScript module. Real AI is built in, switched off: turn on the two AI nodes and add your Anthropic credential ([docs/n8n.md](../../docs/n8n.md)). Also as build guides for [Make](make/crm-cleanup.md) and [GoHighLevel](gohighlevel/crm-cleanup.md).

## Setup

**For a client**, turn it on in its `client.json`: channels, webhooks and schedule are already connected ([guide](../../docs/client-guide.md)). These steps are for using the module alone.

1. Copy `config.example.json` to `config.json` and set your country code.
2. Copy `.env.example` to `.env`, choose `CRM_PROVIDER` and `AI_PROVIDER`, and load it (`node --env-file=.env ...`). AI keys and cost limit: [docs/adapters/ai.md](../../docs/adapters/ai.md).
3. Export a backup of your contacts, then run the dry run:

```ts
import { createAi, createCrm } from "../../src/core/index.ts";
import { CrmCleanup, planCsv, renderPlan } from "./src/index.ts";

const cleanup = new CrmCleanup({ crm: createCrm(), ai: createAi(), config });

const plan = await cleanup.plan(); // writes nothing
console.log(renderPlan(plan)); // or save planCsv(plan)

// After reading it:
await cleanup.apply(plan, { confirm: true, suggestions: true, merge: ["dup-2"], skip: [] });
```
