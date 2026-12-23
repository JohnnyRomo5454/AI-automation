# AI Automation for CRM & Business Processes — by Johnny Romo

[![CI](https://github.com/JohnnyRomo5454/AI-automation/actions/workflows/ci.yml/badge.svg)](https://github.com/JohnnyRomo5454/AI-automation/actions/workflows/ci.yml)

Automation modules that capture leads, answer them, follow up, collect payments and keep the CRM clean. Each one works with any supported CRM and AI model, and ships with tests and a demo you can run in one command.

> 🇪🇸 Automatizaciones con IA para CRM y procesos de empresas. Todo se puede probar sin cuentas ni llaves.

## Try it (no accounts, no keys)

You need Node.js 20.19 or newer.

```bash
git clone https://github.com/JohnnyRomo5454/AI-automation.git
cd AI-automation
npm ci
npm run demo
```

Three invented leads come in. The demo saves them, scores them with AI, assigns them round-robin, adds a note and drafts a reply in the lead's language. It uses an in-memory CRM and a rule-based AI, so nothing leaves your computer.

Each finished module has its own demo:

```bash
npm run demo:lead-capture
npm run demo:instant-reply
npm run demo:follow-up
npm run demo:appointments
npm run demo:weekly-report
npm run demo:payment-verification
npm run demo:deal-to-invoice
npm run demo:collections
npm run demo:staff-hours
npm run demo:ai-lead-agent
npm run demo:whatsapp-ai-bot
npm run demo:crm-cleanup
npm run demo:cold-reactivation
npm run demo:google-reviews
npm run demo:conversation-summaries
```

## Modules

| # | Module | What it does | Status |
|---|---|---|---|
| 1 | [Lead capture](modulos/lead-capture/README.md) | Web forms and Facebook Lead Ads into the CRM, no duplicates, AI scoring | ✅ Ready |
| 2 | [Instant reply](modulos/instant-reply/README.md) | Email or WhatsApp answer in under a minute, drafted by AI | ✅ Ready |
| 3 | [Follow-up](modulos/follow-up/README.md) | Automatic sequences and alerts for forgotten leads | ✅ Ready |
| 4 | [Appointments](modulos/appointments/README.md) | Cal.com and Calendly bookings, reminders and no-shows | ✅ Ready |
| 5 | [Weekly report](modulos/weekly-report/README.md) | Sales numbers for the owner, summarized by AI | ✅ Ready |
| 6 | [Payment verification](modulos/payment-verification/README.md) | AI reads transfer receipts, fixed rules decide | ✅ Ready |
| 7 | [Deal to invoice](modulos/deal-to-invoice/README.md) | Won deal becomes a PDF invoice or contract | ✅ Ready |
| 8 | [Collections](modulos/collections/README.md) | Reminders for overdue invoices | ✅ Ready |
| 9 | [Staff hours](modulos/staff-hours/README.md) | Time tracking and pay calculation from plain messages | ✅ Ready |
| 10 | [AI lead agent](modulos/ai-lead-agent/README.md) | Agent that qualifies leads and writes notes in the CRM, within limits | ✅ Ready |
| 11 | [WhatsApp AI bot](modulos/whatsapp-ai-bot/README.md) | Answers from your FAQ, qualifies, books, and knows when to call a person | ✅ Ready |
| 12 | [CRM cleanup](modulos/crm-cleanup/README.md) | Duplicates, phones and missing fields, with a dry run | ✅ Ready |
| 13 | [Cold reactivation](modulos/cold-reactivation/README.md) | Personal messages to bring old leads back, with a daily limit | ✅ Ready |
| 14 | [Google reviews](modulos/google-reviews/README.md) | Review requests after the job, AI-drafted answers for approval | ✅ Ready |
| 15 | [Conversation summaries](modulos/conversation-summaries/README.md) | Calls and emails summarized into notes and tasks, with alerts | ✅ Ready |

✅ Ready: tests, demo and docs

The core that all modules share (CRM model, AI and messaging interfaces, retries, queue, alerts and logs) is ready and is what `npm run demo` shows.

## Architecture

```mermaid
flowchart LR
  Sources["Forms · Ads · Calendars · WhatsApp"] --> Modules["Modules<br/>(business rules)"]
  Modules --> Crm["CrmAdapter"]
  Modules --> Ai["AiAdapter"]
  Modules --> Utils["Retry · Queue · Alerts · Logs"]
  Modules --> Msg["MessageChannel<br/>Email · WhatsApp"]
  Crm --> MockCrm["Mock CRM ✅"]
  Crm --> RealCrm["HubSpot · GoHighLevel · Pipedrive<br/>Zoho · Salesforce · Airtable · Sheets ✅"]
  Ai --> MockAi["Mock AI ✅"]
  Ai --> RealAi["Claude · OpenAI · Gemini"]
```

- **Any CRM, any AI.** Modules only know the two interfaces. Changing provider is one line in `.env`.
- **AI suggests, rules decide.** Every AI step can be turned off. AI never decides about money, or messages a customer, without a written rule.
- **Built for bad days.** Retries with backoff, isolated failures, and logs that hide secrets.

| Path | Content |
|---|---|
| `src/core/crm` | Common CRM model, `CrmAdapter`, mock CRM and the seven real adapters |
| `src/core/ai` | `AiAdapter`: mock, [Claude, OpenAI and Gemini](docs/adapters/ai.md), usage and cost limit |
| `src/core/agent` | Agent loop with tools, limits and audit log |
| `src/core/messaging` | `MessageChannel`, mock channel, replies, opt-out and draft guards |
| `src/core/utils` | Logger, retry, queue, alerts, business hours |
| `modulos/` | The modules, one folder each, added as they are finished |

## Supported CRMs

| CRM | Status |
|---|---|
| Mock (in memory) | ✅ |
| [HubSpot](docs/adapters/hubspot.md) | ✅ Built, tested with simulated responses |
| [GoHighLevel](docs/adapters/gohighlevel.md) | ✅ Built, tested with simulated responses |
| [Pipedrive](docs/adapters/pipedrive.md) | ✅ Built, tested with simulated responses |
| [Zoho CRM](docs/adapters/zoho.md) | ✅ Built, tested with simulated responses |
| [Salesforce](docs/adapters/salesforce.md) | ✅ Built, tested with simulated responses |
| [Airtable](docs/adapters/airtable.md) or [Google Sheets](docs/adapters/sheets.md) as a light CRM | ✅ Built, tested with simulated responses |

The seven adapters pass the same contract tests as the mock CRM. The test suite also runs lead capture, call summaries and CRM cleanup on each of them, with no module changes. None has been run against a real account yet: each guide lists what to check first.

## Development

```bash
npm run check
```

It runs the type check, the linter and all the tests. For a real client, copy `.env.example` to `.env` and fill in the keys of the provider you use.

## Hire me

I adapt these modules to your CRM and your process, and build new ones.

**Contact me on Upwork:** [UPWORK_LINK]
