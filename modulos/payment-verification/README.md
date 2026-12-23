# Transfer Payment Verification

A customer sends a picture or the text of a bank transfer. AI reads it, fixed rules compare it with the invoice and with every earlier payment, and it comes out **approved**, **rejected** or **waiting for a person**.

## Problem

- Someone checks each receipt by eye, at night and on weekends too.
- The same receipt gets used twice, or for two different orders.
- A wrong amount or a transfer to the wrong account is noticed weeks later.

## Solution

```mermaid
flowchart LR
  R["Receipt<br/>picture or text"] --> A["AI reads<br/>amount, date, bank,<br/>reference, names"]
  A --> C{"Rules in code"}
  I["Pending invoice<br/>+ used references"] --> C
  C -- "everything matches" --> P["Approved<br/>invoice marked paid"]
  C -- "something is off" --> H["Person<br/>task with the reasons"]
  C -- "duplicate, future date,<br/>wrong account" --> X["Rejected<br/>team alerted"]
```

| Rule | If it fails |
|---|---|
| Amount equals the invoice (or within your tolerance), same currency | Person (or reject short payments) |
| Date not in the future, not too old, not before the invoice | Reject or person |
| Reference and file never used before | Reject and alert |
| Money went to your account name | Reject and alert |
| Sender is the customer or their company | Person |
| Amount under your limit for automatic approval | Person |
| For text receipts, what the AI read is really in the text | Person and alert |

Every check leaves a note in the CRM with what was read and why it was decided. A person closes a review with `approve()` or `reject()`, and the note says who did it.

**Partial payments add up.** Approving a short payment records what came in; the invoice stays pending for the rest and is marked paid only when the total is reached. Several receipts can wait on one invoice, and a resend by the same customer is not treated as fraud.

## AI features

| What | How |
|---|---|
| Reads the receipt | Amount, date, bank, reference, sender and recipient, from a picture or pasted text |
| Fallback | If AI is off, fails or is slow, the receipt goes to a person |

**Limits.** AI never approves anything. It only returns fields, so instructions written inside a receipt do nothing, and one field that does not check out is enough to stop. Turn it off with `ai.enabled: false`; the same rules then run on data typed by a person.

**A receipt is not proof that the money arrived.** Pictures can be edited. Keep `autoApproveUpTo` low, and check the bank statement before anything that cannot be undone.

## How it adapts to your process

Start from [`config.example.json`](config.example.json). With an empty config nothing is approved automatically.

| Option | What it changes |
|---|---|
| `beneficiaryNames` | Names your account appears under |
| `autoApproveUpTo` | Highest amount approved alone, per currency |
| `autoApprove` | `false`: every receipt goes to a person, already checked |
| `amountTolerance`, `onUnderpayment` | Accepted difference, and what to do with short payments |
| `maxAgeDays`, `allowDaysBeforeInvoice` | Which dates are accepted |
| `holderMustMatch` | Whether someone else may pay |

The invoice is a deal with `invoice_number`, `invoice_total` and `invoice_issued_at` (the [deal to invoice](../deal-to-invoice/README.md) module writes them). Without them, the deal amount is used. The receipt is matched by the deal you pass, by the invoice number written in the message or by the contact's pending invoices; with any doubt, a person says which one.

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

## Demo

```bash
npm run demo:payment-verification
```

No accounts or keys. Five receipts: one approved, one short, the first one reused, one sent to the wrong account and one above the limit.

The mock AI cannot see pictures: the [demo receipts](fixtures) carry their own text inside the file, and that is what it reads. A real AI adapter reads the pixels.

**n8n version:** import [`n8n/payment-verification.json`](n8n/payment-verification.json). Tested on n8n 2.50. Turn on authentication in its webhook before real use. It runs without credentials, with demo CRM, AI and alerts in Code nodes. It reads pasted text only and applies the main rules; matching without an invoice number, pictures, tolerance, currencies and file fingerprints are only in the TypeScript module. Real AI is built in, switched off: turn on the two AI nodes and add your Anthropic credential ([docs/n8n.md](../../docs/n8n.md)). Also as build guides for [Make](make/payment-verification.md) and [GoHighLevel](gohighlevel/payment-verification.md).

## Setup

1. Copy `config.example.json` to `config.json`, set your account names and limits.
2. Copy `.env.example` to `.env`, choose `CRM_PROVIDER` and `AI_PROVIDER`, and load it (`node --env-file=.env ...`). AI keys and cost limit: [docs/adapters/ai.md](../../docs/adapters/ai.md).
3. Call it from where receipts arrive (email, WhatsApp, an upload form):

```ts
import { Alerts, createAi, createCrm } from "../../src/core/index.ts";
import { PaymentVerification } from "./src/index.ts";

const payments = new PaymentVerification({
  crm: createCrm(),
  ai: createAi(), // needs a model that reads images for pictures
  alerts: new Alerts({ channels: [slack] }), // your AlertChannel
  config,
});

const result = await payments.verify({
  receipt: { image: { mediaType: "image/png", base64 } }, // or { text }
  contactId, // or dealId
});

await payments.approve(dealId, userId); // after a person checked it
await payments.approve(dealId, userId, "DNB-558201"); // when several receipts wait
```

Run one process at a time, so two copies of a receipt cannot both pass.

## Video script (1 minute)

| Time | Screen | Voice |
|---|---|---|
| 0:00 | A chat full of transfer screenshots | "Who checks all these, and who notices the repeated one?" |
| 0:08 | `npm run demo:payment-verification`, the picture | "AI reads the receipt. Fixed rules decide." |
| 0:18 | Approved | "Everything matches: paid, and noted in your CRM." |
| 0:28 | The same picture again, rejected | "Send it twice and it is caught, and you get an alert." |
| 0:40 | Wrong account, large amount | "Wrong account, rejected. Big amount, a person looks first." |
| 0:52 | Summary | "Your money rules, applied every time. Let's set yours up." |
