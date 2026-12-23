# Deal Won to Invoice or Contract (PDF)

A deal is marked **Won** in your CRM and the paperwork is ready: a numbered PDF invoice or contract with your taxes, and the email that goes with it.

## Problem

- Invoices are typed by hand after the sale, days later, with copy and paste mistakes.
- Numbers get repeated or skipped.
- The customer waits for the paperwork, and the payment waits with it.

## Solution

```mermaid
flowchart LR
  W["Deal moves<br/>to Won"] --> D["PDF invoice<br/>or contract"]
  N["Deal notes"] --> S["AI: scope<br/>summary"] --> D
  D --> E["AI: email<br/>draft"]
  E --> C{"Safe to send?"}
  C -- "yes" --> M["Emailed with the PDF"]
  C -- "no" --> T["Task for the salesperson"]
  D --> R["Number and total<br/>saved on the deal"]
```

- Taxes computed to the cent, any currency, added on top or already included.
- One series for invoices and one for contracts, never repeated, also when two deals close at once.
- The deal keeps `invoice_number`, `invoice_total`, `invoice_issued_at` and `invoice_due_at`, so [payment verification](../payment-verification/README.md) can match the transfer.
- A deal that stops being Won after its document exists creates a task to cancel or correct it.
- English and Spanish, chosen by the contact's language.

## AI features

| What | How |
|---|---|
| Scope of work | Short summary of the notes you wrote for the customer |
| Email | Short message with the number and total |
| Fallback | If AI is off, fails or writes something wrong: your notes as written, and a fixed template |

**Limits.**

- AI never touches amounts, taxes or numbers. The PDF is built by code.
- Only notes starting with `Scope:` (or `Alcance:`) are printed. With internal notes only, the AI suggestion goes to the salesperson's task, never to the customer.
- An email that lacks the number or total, or has any other number, a promise, a discount or a link, is replaced by the template.
- A scope with an amount, a discount or a promise waits for a person.

Turn AI off with `ai.enabled: false`.

## How it adapts to your process

Start from [`config.example.json`](config.example.json).

| Option | What it changes |
|---|---|
| `company` | Name, address, email, phone and tax ID on the document |
| `documentType` | `invoice` or `contract`. A deal can choose with the field `document_type` |
| `numbering` | Prefixes and first number |
| `taxes`, `amountsIncludeTax` | One line per tax |
| `paymentTermsDays`, `paymentInstructions` | Due date and how to pay |
| `contractTerms` | Your clauses, per language |
| `send` | `review` (default): a person sends. `auto`: sent when nothing needs a look |
| `defaultLanguage`, `timezone`, `outputDir` | Language, dates and where PDFs go |

**Before real use:** ask your accountant which taxes and fields your invoices need (in Mexico, a legal invoice is a CFDI, which this does not issue), and replace the sample contract clauses with text from a lawyer.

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

A deal won by a person inside the CRM does not emit an event: have a webhook call `handleDeal(dealId)`.

## Demo

```bash
npm run demo:deal-to-invoice
```

No accounts or keys. Three deals are won: an invoice sent by itself, one held because it has only internal notes and then corrected, and a contract in Spanish with IVA. The PDFs are in `modulos/deal-to-invoice/output/demo/`.

**n8n version:** import [`n8n/deal-to-invoice.json`](n8n/deal-to-invoice.json). Tested on n8n 2.50. Turn on authentication in its webhook before real use. It runs without credentials, with demo CRM, AI and email in Code nodes and a plain one-page PDF. It takes the scope from the event, invoices only, in English; contracts, two languages, the full design and the reopened deal check are only in the TypeScript module. Real AI is built in, switched off: turn on the two AI nodes and add your Anthropic credential ([docs/n8n.md](../../docs/n8n.md)). Also as build guides for [Make](make/deal-to-invoice.md) and [GoHighLevel](gohighlevel/deal-to-invoice.md).

## Setup

1. Copy `config.example.json` to `config.json` and fill in your company, taxes and payment instructions.
2. Copy `.env.example` to `.env`, choose `CRM_PROVIDER` and `AI_PROVIDER`, and load it (`node --env-file=.env ...`). AI keys and cost limit: [docs/adapters/ai.md](../../docs/adapters/ai.md).
3. Start it where your CRM events arrive:

```ts
import { createAi, createCrm } from "../../src/core/index.ts";
import { DealToInvoice } from "./src/index.ts";

const invoices = new DealToInvoice({
  crm: createCrm(),
  ai: createAi(),
  email, // your MessageChannel; it must send attachments
  config,
});

invoices.start(); // reacts to deal.stage_changed
await invoices.runPending(installedAt); // from cron: deals won since then that were missed

await invoices.rebuild(dealId); // after fixing the notes: same number, not sent
await invoices.send(dealId, userId); // after a person checked it
```

The package ships no real email adapter yet: `send: "auto"` needs one. PDFs are drawn with [PDFKit](https://pdfkit.org) (MIT). Keep `outputDir` backed up: it holds the PDFs and the number counter. Run one process at a time, so numbers stay unique.

## Video script (1 minute)

| Time | Screen | Voice |
|---|---|---|
| 0:00 | A CRM deal dragged to Won | "You closed the sale. Who writes the invoice now?" |
| 0:08 | `npm run demo:deal-to-invoice`, first deal | "Nobody. It is already made, numbered, with your taxes." |
| 0:20 | The PDF | "Your company, your payment details, the scope you wrote." |
| 0:32 | The email | "Sent with it, in the customer's language." |
| 0:40 | Internal notes held | "Anything doubtful waits for you. Internal notes never reach the customer." |
| 0:52 | Contract in Spanish | "Invoices or contracts. Let's set up yours." |
