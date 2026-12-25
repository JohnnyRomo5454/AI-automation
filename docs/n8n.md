# n8n workflows

Every module has one in `modulos/<name>/n8n/<name>.json`. All 15 were imported and executed on **n8n 2.50** (it needs Node.js 24) with no accounts, by hand and through their webhooks, and again with the real-AI nodes switched on against a stand-in of the Anthropic API. No real service has been called.

Each one is a reduced version of the TypeScript module: its README says what is left out.

## Import and try

1. In n8n: **Workflows → Add workflow → ⋯ → Import from file**, and pick the JSON.
2. **Execute workflow** runs the sample data. Two flows start only from their webhook (instant reply, lead capture): switch them on or use **Listen for test event**, then send a POST.
3. To keep memory between runs (nothing sent twice), switch the workflow on.
4. The follow-up writes only in business hours: Monday to Friday, 9 to 18 in Chicago. At another time the sample run says that it waits. `ONLY_IN_BUSINESS_HOURS`, in **What is due?**, changes it.

```bash
curl -X POST "$N8N_URL/webhook/lead-capture/web-form" -H 'content-type: application/json' \
  -d '{"name":"Laura Smith","email":"laura@example.test","message":"How much is a repair?"}'
```

## Before real use

- **Turn on authentication** in every Webhook node.
- **Two messages at the same moment do not see each other.** The memory of these flows is for one execution at a time: in our test, the same lead sent five times at once was answered five times. After the webhook, add n8n's **Remove Duplicates** node ("Remove items processed in previous executions", with the id as its value) and start n8n with `N8N_CONCURRENCY_PRODUCTION_LIMIT=1`. Tested together, only the first one goes on; either of them alone is not enough. The TypeScript modules already take care of this.
- **How much it takes.** With the demo steps, 100 different leads at once are answered in 3 to 4 seconds on two processors. With your CRM and your AI, their limits decide.

## Real AI

Each flow carries two switched-off nodes, `AI model: …` and `Claude: …`, in front of its demo AI step.

1. Select both and switch them on (**D**).
2. In the `Claude:` node, create an **Anthropic** credential with your API key.

Nothing has to be rewired. If the model answers badly, the step falls back to safe text or rules at once. If it is down, the same happens after about 100 seconds for each item: the `Claude:` node tries seven times first.

- The model set is `claude-opus-5-6`; a cheaper one can be picked in the node. Check the current price before quoting.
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
| staff-hours | `POST /staff-hours`, Mondays 08:00 | reads the message | save hours, reply, summary | CRM or sheet, WhatsApp |
| ai-lead-agent | `POST /ai-lead-agent` | chooses the next step | leads, tools, log | CRM |
| whatsapp-ai-bot | `POST /whatsapp-ai-bot` | labels the message | conversation, reply, task | CRM, WhatsApp Business Cloud |
| crm-cleanup | Mondays 8:00 | suggests fields | read and save contacts | CRM |
| cold-reactivation | weekdays 10:30 | writes the message | leads, send, task | CRM, email |
| google-reviews | weekdays 11:00 | drafts review replies | jobs, reviews, send, task | CRM, email, Google Business Profile |
| conversation-summaries | hourly (or a webhook) | reads the conversation | calls and emails, note, tasks, alert | CRM, phone or email system |

CRM credentials by name in n8n: HubSpot, Pipedrive, Zoho, Salesforce, Airtable, Google Sheets; GoHighLevel through **HTTP Request**. Each node covers its own set of operations: see its page in the n8n docs.

## Check before committing

```bash
npm run validate:n8n
```

It fails on broken JSON or connections, a node that would never run, code that does not parse, node versions nobody checked, a real-AI node left switched on, saved credentials, keys or tokens, and sample emails outside `.test`. It runs in CI.

These flows are for n8n 2.x.
