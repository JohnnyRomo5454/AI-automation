# Lead capture

*[Versión en español](README.es.md)*

## Problem
Leads come in through the website and Facebook, and someone copies them into the CRM by hand. Some get lost, some are entered twice, two salespeople call the same person, and the urgent ones wait in line with everyone else.

## Solution
Every lead goes into your CRM within seconds, clean and assigned.

- **Web form and Facebook Lead Ads** through one path, with the same rules.
- **No duplicates.** It handles double clicks, repeated Facebook notices and people you already know, whether they come back by email or by phone.
- **Your data is respected.** If the contact exists, only the empty fields are filled in. New details go in a note.
- **Fair turns.** Leads rotate through the team. A known contact stays with their salesperson.
- **No spam.** A hidden field catches simple bots.
- **Nothing gets lost.** The lead is saved first. If the AI or the alerts are down, the lead is already in the CRM.

## AI features
The AI reads the message and scores the lead **hot, warm or cold**, with the reason in a note. Hot leads alert their salesperson right away.

Limits:
- It only scores. It does not write to the customer or discard anyone.
- When it is not sure (below `ai.minConfidence`), it saves "warm" and asks a person to check.
- A later message can raise a score, never lower it.
- Turn it off with `"ai": { "enabled": false }`. Everything else keeps working.

## How it adapts to your process
Everything is in [`config.example.json`](config.example.json):

| Setting | What it changes |
|---|---|
| `team` | Who takes turns. Empty means every active user |
| `webForm.fields`, `facebook.fields` | The names of your form fields. Any other answer is saved with the lead |
| `defaultCountryCode`, `nationalPhoneLength` | How to read phones without a country code |
| `reuseOpenLead` | Add to the open lead, or open a new one each time |
| `resendWindowMinutes` | How long an identical submission counts as a repeat |
| `ai.instructions`, `ai.minConfidence` | What "hot" means for your business, and how sure the AI must be |
| `alertOnScores` | Which scores send an alert |

## Supported CRMs
Today it runs on the mock CRM. The module only uses the common `CrmAdapter` interface, so it will work with the HubSpot, GoHighLevel, Pipedrive, Zoho, Salesforce and Airtable/Sheets adapters once they are added.

## Demo
```bash
npm install
npm run demo:captura-leads
```
Eight submissions come in, including a double click, a repeated Facebook notice, a bot and a typo. Three clean leads come out. No accounts or keys.

**n8n:** import [`n8n/workflow.json`](n8n/workflow.json) and press *Execute workflow*. It is a compact version of the same flow, with mock CRM and AI nodes ready to be replaced.

## Setup
1. Copy `config.example.json` and set your team and form fields.
2. Connect `createHandler` to your server or serverless function. It has three routes: `POST /leads/web`, and `GET` and `POST /webhooks/facebook`.
3. Give it a persistent `StateStore` (Redis or a database table), so it remembers handled leads after a restart. If you run several copies at once, the store also needs a lock.
4. Add the hidden field (`website_url`) to your form, and rate limiting on your server.
5. For Facebook you need a page access token, the app secret and a verify token. `[VERIFICAR]` Check the webhook format, permissions and API version in Meta's official docs before going live. They could not be checked while building this module.

## 1-minute video script
| Time | On screen | Voice |
|---|---|---|
| 0:00 | A form and an inbox full of leads | "If you copy leads into your CRM by hand, you are losing some of them." |
| 0:10 | Run `npm run demo:captura-leads` | "Watch eight submissions come in, from the website and Facebook." |
| 0:20 | Double click and repeated notice | "Laura clicked twice, and Facebook sent the same lead again. No duplicates." |
| 0:32 | The hot lead alert | "The AI reads each message. Laura wants it this week, so Ana gets an alert now." |
| 0:44 | Final table | "Eight submissions, three clean leads, each with an owner." |
| 0:52 | `config.example.json` | "It adapts to your form, your team and your CRM. Let's talk." |
