# HubSpot adapter

`CRM_PROVIDER=hubspot`. Code: [`src/core/crm/adapters/hubspot.ts`](../../src/core/crm/adapters/hubspot.ts).

**Status:** built from HubSpot's public documentation and tested against a simulated HubSpot. It has **not** run against a real account yet. Items marked `[VERIFICAR]` must be checked in a test account first.

## Setup

1. In HubSpot open **Settings → Integrations → Private Apps** (it may be listed under "Legacy apps" `[VERIFICAR]`) and create an app.
2. Give it these scopes `[VERIFICAR names in the scope picker]`:
   - `crm.objects.contacts.read`, `crm.objects.contacts.write` (contacts, notes, tasks, meetings)
   - `crm.objects.deals.read`, `crm.objects.deals.write`
   - `crm.objects.owners.read`
3. Create these properties (**Settings → Properties**). The internal name must be exactly this:

   | Object | Internal name | Field type |
   |---|---|---|
   | Contact | `aa_source`, `aa_language`, `aa_do_not_contact` | Single-line text |
   | Contact | `aa_tags`, `aa_custom_fields`, `aa_leads` | Multi-line text |
   | Deal | `aa_lead_id` | Single-line text |
   | Deal | `aa_custom_fields` | Multi-line text |

4. Copy the access token into `.env`:

   ```bash
   CRM_PROVIDER=hubspot
   HUBSPOT_ACCESS_TOKEN=
   HUBSPOT_PIPELINE_ID=     # empty = "default"
   HUBSPOT_CURRENCY=        # empty = USD, the currency of the account
   ```

```ts
const crm = createCrm({ hosted: { roles: { "owner@client.test": "manager" } } });
```

HubSpot owners have no role for the automation, so everybody is a `rep` unless `roles` says otherwise. On Professional or Enterprise, `requestsPer10Seconds` can be raised to 190 by building `new HubSpotCrm(...)` directly.

## What is mapped

| Common model | HubSpot | Notes |
|---|---|---|
| Contact | contact | `firstname`, `lastname`, `email`, `phone`, `company`, `hubspot_owner_id` and the `aa_*` fields |
| `doNotContact` | `aa_do_not_contact` or `hs_email_optout` `[VERIFICAR]` | An unsubscribe in HubSpot always wins |
| `tags`, `customFields` | `aa_tags`, `aa_custom_fields` (JSON) | Not usable as columns in HubSpot reports |
| Lead | JSON in `aa_leads` of its contact | Works without the paid Leads object. Id: `lead_<contact>_<n>` |
| Stage | stages of one deal pipeline | Won or lost from `isClosed` `[VERIFICAR]` and `probability` |
| Deal | deal | `closedAt` is `closedate` once the stage is closed. Other currencies use `deal_currency_code` `[VERIFICAR]`, with multiple currencies turned on |
| Note | note | `hs_note_body` (HTML), `authorId` = note owner |
| Task | task | No "urgent" in HubSpot: saved as High plus a mark. A task without due date gets one (HubSpot requires it) plus a mark. Completed date: `hs_task_completion_date` `[VERIFICAR]` |
| Appointment | meeting | `confirmed` and custom fields are a last line in the internal notes |
| User | owner | Archived owners are inactive users |

Notes and tasks of a lead are linked to its contact and end with a line such as `[aa:{"lead":"lead_12_1"}]`. Leave that line in place.

## How it behaves

- **Leads come in through the automation.** A contact typed into HubSpot has no lead until lead capture receives one.
- **Events are only for writes made through the adapter.** A stage moved by a person in HubSpot does not trigger `deal.stage_changed`: connect a HubSpot webhook or workflow that calls the module `[VERIFICAR for the client's plan]`.
- **Rate limits:** 100 requests per 10 seconds (Free/Starter) and 5 searches per second, held on this side. A 429 is retried with backoff; the daily limit is not.
- **Retries:** reads and updates are repeated after network errors and 5xx. A create is repeated only after a 429, so nothing is duplicated.
- **Phones typed by hand** are read in international format. CRM cleanup sees what is really stored and can fix it.
- **HubSpot search lags a few seconds behind writes** `[VERIFICAR]`: a phone-only lead sent twice within that window can create two contacts. CRM cleanup finds them.
- **Run one process.** Two processes writing the leads of the same contact at once can lose one.
- **Size:** `aa_leads` and `aa_custom_fields` hold 65,000 characters each. Past that the write fails with a clear error.
- **Large accounts:** listing without a filter reads every record.
- Nothing is deleted: the common interface has no delete.

## To check with a real account `[VERIFICAR]`

- The `/crm/v3/` and `/crm/v4/` paths. HubSpot's newest docs also show dated paths (`/crm/objects/2026-09/...`).
- Creating a contact with an email that is another contact's secondary email (after a merge in HubSpot) may be rejected as a duplicate.
- `associations=` on the list endpoint of tasks and meetings.
- `hs_task_status` values (`NOT_STARTED`, `COMPLETED`).
- The `hs_searchable_calculated_phone_number` property, used to find a phone typed in another format.
