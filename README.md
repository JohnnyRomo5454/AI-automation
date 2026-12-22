# AI Automation for CRM & Business Processes — by Johnny Romo

[![CI](https://github.com/JohnnyRomo5454/AI-automation/actions/workflows/ci.yml/badge.svg)](https://github.com/JohnnyRomo5454/AI-automation/actions/workflows/ci.yml)

Ready-to-adapt automations that capture leads, answer them fast, follow up, book, bill and report, with AI where it actually helps. Tested TypeScript, plus an n8n workflow for each module.

*Automatizaciones con IA para tu CRM y tus procesos: probadas, documentadas y listas para adaptar a tu negocio.*

## Try it (no accounts, no keys)

```bash
git clone https://github.com/JohnnyRomo5454/AI-automation.git
cd AI-automation
npm install
npm run demo
```

You will see three invented leads come in, get scored by AI, assigned to a salesperson and answered with a draft, in English or Spanish. Needs Node.js 20 or newer.

## Modules

| # | Module | What it does | AI step | Status |
|---|---|---|---|---|
| 1 | [Lead capture](modulos/captura-leads/) | Web forms and Facebook Lead Ads into the CRM, without duplicates, assigned in turns | Scores each lead | ✅ Ready · `npm run demo:captura-leads` |
| 2 | Speed to lead | First reply in under a minute by email or WhatsApp | Writes the reply | 🔜 Planned |
| 3 | Follow-up | Sequences that stop when the lead answers, and an alert for forgotten leads | Personalizes each message | 🔜 Planned |
| 4 | Appointments | Cal.com / Calendly bookings, reminders and no-shows | Reads replies to reminders | 🔜 Planned |
| 5 | Weekly report | The owner's numbers, every Monday | Explains the numbers | 🔜 Planned |
| 6 | Transfer payments | Matches bank transfers with what is owed | Reads receipts | 🔜 Planned |
| 7 | Deal won to paperwork | Invoice or contract in PDF when a deal is won | Writes the scope summary | 🔜 Planned |
| 8 | Collections | Reminders for overdue invoices | Adjusts the tone | 🔜 Planned |
| 9 | Hours and payroll | Staff hours into payment totals | Reads timesheets in plain text | 🔜 Planned |
| 10 | Lead qualification agent | Qualifies leads and writes the notes | Full agent | 🔜 Planned |
| 11 | WhatsApp bot | Answers, qualifies and books | Full conversation | 🔜 Planned |
| 12 | CRM cleanup | Duplicates, phones and missing fields | Decides unclear matches | 🔜 Planned |
| 13 | Lead reactivation | Wakes up cold leads | Personalized messages | 🔜 Planned |
| 14 | Google reviews | Asks for reviews and answers them | Writes the answers | 🔜 Planned |
| 15 | Call and email summaries | Puts what was said in the CRM | Summaries and next steps | 🔜 Planned |

## How it is built

```mermaid
flowchart LR
  S[Forms · Ads · Calendars · WhatsApp] --> M[Modules]
  M --> C[CrmAdapter]
  M --> A[AiAdapter]
  M --> U[retry · queue · logs · alerts]
  C --> C1[Mock ✅]
  C -.planned.-> C2[HubSpot · GoHighLevel · Pipedrive<br/>Zoho · Salesforce · Airtable/Sheets]
  A --> A1[Mock ✅]
  A -.planned.-> A2[Claude · OpenAI · Gemini]
```

- **Your CRM, not mine.** Modules only talk to one interface, so changing CRM means changing the adapter, not the automation.
- **AI is optional and has limits.** Every AI step can be turned off. It never decides about money, and never writes to a customer without a rule you approved.
- **Built for bad days.** Retries with backoff, alerts, and logs that hide secrets.
- **Tested.** `npm run check` runs type checks, lint and tests. The n8n workflows are executed in the tests too, not just exported.

Everything here runs on a mock CRM and a mock AI with invented data. The mock AI reads keywords; it shows the flow, not the quality of a real model.

## Hire me

Do you want one of these working with your CRM? Let's talk: [UPWORK_LINK]
