# Pipedrive adapter

`CRM_PROVIDER=pipedrive`. Code: [`src/core/crm/adapters/pipedrive.ts`](../../src/core/crm/adapters/pipedrive.ts).

**Status:** built from Pipedrive's public API reference and tested against a simulated Pipedrive. It has **not** run against a real account yet. Items marked `[VERIFICAR]` must be checked first.

## Setup

1. Copy your API token from **Settings → Personal preferences → API** `[VERIFICAR menu name]`. The adapter can do what that user can do: use an admin.
2. Create these custom fields, all of type **Large text** (**Settings → Data fields**). The adapter finds them by name:

   | On | Field names |
   |---|---|
   | Person | `aa_company`, `aa_language`, `aa_source`, `aa_do_not_contact`, `aa_tags`, `aa_custom_fields` |
   | Deal (leads use these too) | `aa_lead_id`, `aa_custom_fields`, `aa_lead_data` |

3. Fill `.env`:

   ```bash
   CRM_PROVIDER=pipedrive
   PIPEDRIVE_API_TOKEN=
   PIPEDRIVE_COMPANY_DOMAIN=   # the "acme" of acme.pipedrive.com
   PIPEDRIVE_PIPELINE_ID=      # empty = the first pipeline
   ```

## What is mapped

| Common model | Pipedrive | Notes |
|---|---|---|
| Contact | person | Main email and phone; the others are kept |
| `company`, `language`, `tags`... | `aa_*` person fields | Linked organizations are not read |
| Lead | lead (Leads Inbox) | Title "Name - service". Status, score and message in `aa_lead_data` |
| Stage | stages of one pipeline, plus `status:won` and `status:lost` | In Pipedrive won and lost are a status, not a stage |
| Deal | deal | Any currency. `closedAt` is `won_time` or `lost_time` |
| Note | note (HTML) | Of a person, lead or deal |
| Task | activity of type `task` `[VERIFICAR that the type is active]` | Priority is a last line `[aa:{...}]` in its note |
| Appointment | activity of type `meeting` | Status (confirmed, no show...) in the same last line. Done = completed |
| User | user | Admins are `admin`; `roles` in the code can say who is `manager` |

Leave the `[aa:{...}]` lines in place. Nothing in the common interface is unsupported.

## How it behaves

- **Leads added in Pipedrive are seen** as new leads, also when archived or converted.
- **A contact is found by its main email.** A match on a secondary email is not used.
- **Phones typed by hand** are read in international format. CRM cleanup sees what is really stored and can fix it.
- **Finding a phone reads every person** (Pipedrive search does not match numbers written another way).
- **Events are only for writes made through the adapter.** For changes made in Pipedrive, add a webhook that calls the module.
- **Unsubscribes in Pipedrive Campaigns are not read** `[VERIFICAR]`: mark those people with `aa_do_not_contact` = `true`.
- **Rate limit:** 20 requests per 2 seconds (Lite plan), held on this side; search 10 per 2 seconds. The daily token budget of the company also applies.
- **Retries:** reads and updates are repeated after network errors and 5xx. A create is repeated only after a 429, so nothing is duplicated.
- **Large accounts:** listing without a filter reads every record.
- Nothing is deleted: the common interface has no delete.

## To check with a real account `[VERIFICAR]`

The public reference does not describe these fully:

- **Updating one custom field must leave the others untouched.** Check this first.
- The time zone of `due_date` and `due_time` of activities (the adapter assumes UTC).
- The response of person search, and the fields of notes and users.
- Whether `GET /v1/leads?converted=true` is needed to see converted leads.
- Writing custom fields on a lead through API v1.
- Whether a deal can be created already won or lost.
