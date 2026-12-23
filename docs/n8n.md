# n8n workflows

Every module has one in `modulos/<name>/n8n/<name>.json`. All 15 were imported and executed on **n8n 2.50** with no accounts, and again with the real-AI nodes switched on against a stand-in of the Anthropic API. No real service has been called.

Each one is a reduced version of the TypeScript module: its README says what is left out.

## Import and try

1. In n8n: **Workflows → Add workflow → ⋯ → Import from file**, and pick the JSON.
2. **Execute workflow** runs the sample data. Two flows start only from their webhook (instant reply, lead capture): switch them on or use **Listen for test event**, then send a POST.
3. To keep memory between runs (nothing sent twice), switch the workflow on.

```bash
curl -X POST "$N8N_URL/webhook/lead-capture/web-form" -H 'content-type: application/json' \
  -d '{"name":"Laura Smith","email":"laura@example.test","message":"How much is a repair?"}'
```

**Before real use**, turn on authentication in every Webhook node.

## Real AI

Each flow carries two switched-off nodes, `AI model: …` and `Claude: …`, in front of its demo AI step.

1. Select both and switch them on (**D**).
2. In the `Claude:` node, create an **Anthropic** credential with your API key.

Nothing has to be rewired. If the model fails or answers badly, the step falls back to safe text or rules.

- The model set is `claude-opus-5-6`; a cheaper one can be picked in the node. `[VERIFICAR]` price before quoting.
- Another provider: replace the `Claude:` node with its chat model node (OpenAI, Gemini).
- Only the fields the step needs are sent, without emails or phone numbers. Free text (messages, notes, receipts) goes as the customer wrote it.
- Cost limits per run exist in the TypeScript modules, not in these flows: set a spending limit in the provider's console.

## Credentials for a client

The flows ask for **none** as imported. To go live, replace the `(demo …)` Code nodes with the client's own:

| Flow | Starts with | AI step | Replace | Credentials |
|---|---|---|---|---|
| lead-capture | `POST /lead-capture/web-form`, `/facebook` | scores the lead | save contact, urgent task | CRM |
| instant-reply | `POST /instant-reply/lead-created` | writes the reply | rules, send, note | CRM, email, WhatsApp Business Cloud |
| follow-up | every 30 minutes | writes the message | leads, send, note, alert | CRM, email |
| appointments | `POST /calcom-appointments`, `/calendly-appointments`, every 15 minutes | summarizes notes | booking, send, note, task, alert | CRM, email, calendar webhook |
| weekly-report | Mondays 8:00 | words the summary | numbers source, send | CRM, email, Slack |
| payment-verification | `POST /payment-receipt` | reads the receipt | invoices, mark paid, task, alert | CRM or accounting, chat |
| deal-to-invoice | `POST /deal-to-invoice` | writes the email | deals, numbering, send, task | CRM, email |
| collections | weekdays 10:00 | writes the reminder | open invoices, send, task | CRM or accounting, email |
| staff-hours | `POST /staff-hours`, Fridays 17:00 | reads the message | save hours, reply, summary | CRM or sheet, WhatsApp |
| ai-lead-agent | `POST /ai-lead-agent` | chooses the next step | leads, tools, log | CRM |
| whatsapp-ai-bot | `POST /whatsapp-ai-bot` | labels the message | conversation, reply, task | CRM, WhatsApp Business Cloud |
| crm-cleanup | Mondays 8:00 | suggests fields | read and save contacts | CRM |
| cold-reactivation | weekdays 10:30 | writes the message | leads, send, task | CRM, email |
| google-reviews | weekdays 11:00 | drafts review replies | jobs, reviews, send, task | CRM, email, Google Business Profile |
| conversation-summaries | hourly (or a webhook) | reads the conversation | calls and emails, note, tasks, alert | CRM, phone or email system |

CRM credentials by name in n8n: HubSpot, Pipedrive, Zoho, Salesforce, Airtable, Google Sheets; GoHighLevel through **HTTP Request**. `[VERIFICAR]` which operations each node covers before promising them.

## Check before committing

```bash
npm run validate:n8n
```

It fails on broken JSON or connections, a node that would never run, code that does not parse, node versions nobody checked, a real-AI node left switched on, saved credentials, keys or tokens, and sample emails outside `.test`. It runs in CI.

`[VERIFICAR]` on n8n 3: it is distributed differently and these flows were not tried there.
