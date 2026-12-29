# AI Automation for CRM & Business Processes — by Johnny Romo

[![CI](https://github.com/JohnnyRomo5454/AI-automation/actions/workflows/ci.yml/badge.svg)](https://github.com/JohnnyRomo5454/AI-automation/actions/workflows/ci.yml)

Automation modules that capture leads, answer them, follow up, collect payments and keep the CRM clean. Each one works with any supported CRM and AI model, and ships with tests and a demo you can run in one command.

> 🇪🇸 Automatizaciones con IA para CRM y procesos de empresas. Todo se puede probar sin cuentas ni llaves.

**[Try the live demo](https://johnnyromo5454.github.io/AI-automation/)** ([en español](https://johnnyromo5454.github.io/AI-automation/#es)) · [All 15 modules](https://johnnyromo5454.github.io/AI-automation/modules/)

[![The live demo: every message of the day in one line, and the two customers who wait for a person in pink](docs/site/app/preview.jpg)](https://johnnyromo5454.github.io/AI-automation/)

Write like a customer and watch every step: the first answer, the visit in the calendar, and what is passed to a person. The data is invented and the AI is simulated: a small set of rules written for the browser. It does not run the modules below, except for the rule that respects "don't text me again", which is the same file.

## CRM para empresas · PostgreSQL local o alojado

El paquete incluye los 15 módulos, con US$349 de instalación y US$69 al mes por empresa para hasta 500 mensajes salientes. La instalación usa invitaciones y permisos por registro. Sin credenciales se inicia en simulación con PostgreSQL integrado (PGlite). El [informe de operación](docs/panel-real-report.md) explica la instalación alojada, HTTPS y los requisitos de OpenAI, Resend y WhatsApp. El panel registra pagos y no procesa cargos bancarios.

Con Node 24, desde la rama `panel-real`, ejecuta `npm ci` una vez. Al instalar, indica la zona horaria del negocio cuando se solicite o añade `--zone America/Chicago` con la zona IANA correspondiente. Después arranca el servicio local.

```sh
npm run business -- install olivo "Taller Olivo" owner@olivo.test "#175249"
npm run business -- start olivo
```

Abre http://127.0.0.1:4380 y activa la invitación privada de `.panel/companies/olivo/invitation.txt`. Para personalizar el logo, configurar accesos o restaurar una copia consulta la [guía de instalación](docs/business.es.md), el [manual imprimible en PDF](docs/manual-cliente.pdf) y el [informe de alcance y costes](docs/panel-report.md).

## Try it (no accounts, no keys)

You need Node.js 20.19 or newer.

```bash
git clone https://github.com/JohnnyRomo5454/AI-automation.git
cd AI-automation
npm ci
npm run demo
```

Three invented leads come in. The demo saves them, scores them with AI, assigns them round-robin, adds a note and drafts a reply in the lead's language. It uses an in-memory CRM and a rule-based AI, so nothing leaves your computer.

Each module has its own demo:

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

## Set it up for a client

**Local CRM and bilingual panel (Node 24)** · Run `npm run panel` for an offline demo, or `demo-panel.cmd` on Windows. [Instalación en español](docs/panel.es.md).

Each client is a folder with its settings, its keys and the code that only it needs. One command starts its webhooks, its schedule and the modules it uses.

```bash
npm run client -- new blue-sky --modules lead-capture,follow-up   # from the examples
npm run client -- check blue-sky --connect                        # says what is missing, writes nothing
npm run client -- start blue-sky
```

- **Its requirements are settings first.** Texts, days, limits, languages and who is told are in one `client.json`.
- **What is special goes apart.** A rule, a webhook or a provider of their own lives in `extensions.ts`, and the modules stay the same for everybody.
- **A test mode** sends every message to you, until you decide to go live.
- **One process per client**, with Docker or without it. They share no keys, data or problems.
- **Its limits are measured.** `npm run load` plays an advert that brings 100 people in the same second ([how far it grows](docs/client-guide.md#8-how-far-it-grows)).

See it with the invented client: `npm run client -- start example --demo`. The [client guide](docs/client-guide.md) ([español](docs/client-guide.es.md)) goes from the questions of the first call to going live, and says how far it grows.

## Modules

| # | Module | What it does | Code | n8n | Make | GHL |
|---|---|---|---|---|---|---|
| 1 | [Lead capture](modulos/lead-capture/README.md) | Web forms and Facebook Lead Ads into the CRM, no duplicates, AI scoring | [code](modulos/lead-capture/src) | [flow](modulos/lead-capture/n8n/lead-capture.json) | [guide](modulos/lead-capture/make/lead-capture.md) | [guide](modulos/lead-capture/gohighlevel/lead-capture.md) |
| 2 | [Instant reply](modulos/instant-reply/README.md) | Email or WhatsApp answer in under a minute, drafted by AI | [code](modulos/instant-reply/src) | [flow](modulos/instant-reply/n8n/instant-reply.json) | [guide](modulos/instant-reply/make/instant-reply.md) | [guide](modulos/instant-reply/gohighlevel/instant-reply.md) |
| 3 | [Follow-up](modulos/follow-up/README.md) | Automatic sequences and alerts for forgotten leads | [code](modulos/follow-up/src) | [flow](modulos/follow-up/n8n/follow-up.json) | [guide](modulos/follow-up/make/follow-up.md) | [guide](modulos/follow-up/gohighlevel/follow-up.md) |
| 4 | [Appointments](modulos/appointments/README.md) | Cal.com and Calendly bookings, reminders and no-shows | [code](modulos/appointments/src) | [flow](modulos/appointments/n8n/appointments.json) | [guide](modulos/appointments/make/appointments.md) | [guide](modulos/appointments/gohighlevel/appointments.md) |
| 5 | [Weekly report](modulos/weekly-report/README.md) | Sales numbers for the owner, summarized by AI | [code](modulos/weekly-report/src) | [flow](modulos/weekly-report/n8n/weekly-report.json) | [guide](modulos/weekly-report/make/weekly-report.md) | [guide](modulos/weekly-report/gohighlevel/weekly-report.md) |
| 6 | [Payment verification](modulos/payment-verification/README.md) | AI reads transfer receipts, fixed rules decide | [code](modulos/payment-verification/src) | [flow](modulos/payment-verification/n8n/payment-verification.json) | [guide](modulos/payment-verification/make/payment-verification.md) | [guide](modulos/payment-verification/gohighlevel/payment-verification.md) |
| 7 | [Deal to invoice](modulos/deal-to-invoice/README.md) | Won deal becomes a PDF invoice or contract | [code](modulos/deal-to-invoice/src) | [flow](modulos/deal-to-invoice/n8n/deal-to-invoice.json) | [guide](modulos/deal-to-invoice/make/deal-to-invoice.md) | [guide](modulos/deal-to-invoice/gohighlevel/deal-to-invoice.md) |
| 8 | [Collections](modulos/collections/README.md) | Reminders for overdue invoices | [code](modulos/collections/src) | [flow](modulos/collections/n8n/collections.json) | [guide](modulos/collections/make/collections.md) | [guide](modulos/collections/gohighlevel/collections.md) |
| 9 | [Staff hours](modulos/staff-hours/README.md) | Time tracking and pay calculation from plain messages | [code](modulos/staff-hours/src) | [flow](modulos/staff-hours/n8n/staff-hours.json) | [guide](modulos/staff-hours/make/staff-hours.md) | [guide](modulos/staff-hours/gohighlevel/staff-hours.md) |
| 10 | [AI lead agent](modulos/ai-lead-agent/README.md) | Agent that qualifies leads and writes notes in the CRM, within limits | [code](modulos/ai-lead-agent/src) | [flow](modulos/ai-lead-agent/n8n/ai-lead-agent.json) | [guide](modulos/ai-lead-agent/make/ai-lead-agent.md) | [guide](modulos/ai-lead-agent/gohighlevel/ai-lead-agent.md) |
| 11 | [WhatsApp AI bot](modulos/whatsapp-ai-bot/README.md) | Answers from your FAQ, qualifies, books, and knows when to call a person | [code](modulos/whatsapp-ai-bot/src) | [flow](modulos/whatsapp-ai-bot/n8n/whatsapp-ai-bot.json) | [guide](modulos/whatsapp-ai-bot/make/whatsapp-ai-bot.md) | [guide](modulos/whatsapp-ai-bot/gohighlevel/whatsapp-ai-bot.md) |
| 12 | [CRM cleanup](modulos/crm-cleanup/README.md) | Duplicates, phones and missing fields, with a dry run | [code](modulos/crm-cleanup/src) | [flow](modulos/crm-cleanup/n8n/crm-cleanup.json) | [guide](modulos/crm-cleanup/make/crm-cleanup.md) | [guide](modulos/crm-cleanup/gohighlevel/crm-cleanup.md) |
| 13 | [Cold reactivation](modulos/cold-reactivation/README.md) | Personal messages to bring old leads back, with a daily limit | [code](modulos/cold-reactivation/src) | [flow](modulos/cold-reactivation/n8n/cold-reactivation.json) | [guide](modulos/cold-reactivation/make/cold-reactivation.md) | [guide](modulos/cold-reactivation/gohighlevel/cold-reactivation.md) |
| 14 | [Google reviews](modulos/google-reviews/README.md) | Review requests after the job, AI-drafted answers for approval | [code](modulos/google-reviews/src) | [flow](modulos/google-reviews/n8n/google-reviews.json) | [guide](modulos/google-reviews/make/google-reviews.md) | [guide](modulos/google-reviews/gohighlevel/google-reviews.md) |
| 15 | [Conversation summaries](modulos/conversation-summaries/README.md) | Calls and emails summarized into notes and tasks, with alerts | [code](modulos/conversation-summaries/src) | [flow](modulos/conversation-summaries/n8n/conversation-summaries.json) | [guide](modulos/conversation-summaries/make/conversation-summaries.md) | [guide](modulos/conversation-summaries/gohighlevel/conversation-summaries.md) |

**Code** is the full module, with tests. **n8n** is a reduced flow, run on n8n 2.50 with sample data ([how to import](docs/n8n.md)). **Make** and **GoHighLevel** are step-by-step guides to build the same process in your account.

Every module has its tests, its demo and its guide. The core they share (CRM model, AI and messaging interfaces, retries, queue, alerts and logs) is what `npm run demo` shows.

## Architecture

```mermaid
flowchart LR
  Sources["Forms · Ads · Calendars · WhatsApp"] --> Modules["Modules<br/>(business rules)"]
  Modules --> Crm["CrmAdapter"]
  Modules --> Ai["AiAdapter"]
  Modules --> Utils["Retry · Queue · Alerts · Logs"]
  Client["Client<br/>settings · schedule · webhooks"] --> Modules
  Modules --> Msg["MessageChannel<br/>Resend · WhatsApp Cloud"]
  Crm --> MockCrm["Mock CRM ✅"]
  Crm --> RealCrm["HubSpot · GoHighLevel · Pipedrive<br/>Zoho · Salesforce · Airtable · Sheets ✅"]
  Ai --> MockAi["Mock AI ✅"]
  Ai --> RealAi["Claude · OpenAI · Gemini ✅"]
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
| `src/client` | Starts a client: settings, webhooks, schedule, real email and WhatsApp |
| `clients/example` | A complete invented client, with code of its own |
| `src/core/utils` | Logger, retry, queue, alerts, business hours |
| `modulos/` | The 15 modules, one folder each |
| `docs/site` | The live demo (`app/`) and the page of the modules, built with `npm run site` |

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

The seven adapters pass the same contract tests as the mock CRM. The test suite also runs lead capture, call summaries and CRM cleanup on each of them, with no module changes. Each guide ends with a checklist for connecting your own account.

## Development

```bash
npm run check
```

It runs the type check, the linter and all the tests. For a real client, follow the [client guide](docs/client-guide.md).

## Hire me

I adapt these modules to your CRM and your process, and build new ones.

**[Contact me](https://johnnyromo5454.github.io/#hire)**

---

© 2026 Johnny Romo. All rights reserved. You can read and run this repository to evaluate my work; any other use needs permission.
