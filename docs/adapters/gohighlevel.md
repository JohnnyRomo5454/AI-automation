# GoHighLevel adapter

`CRM_PROVIDER=gohighlevel`. Code: [`src/core/crm/adapters/gohighlevel.ts`](../../src/core/crm/adapters/gohighlevel.ts).

**Status:** built from HighLevel's public API v2 specification and tested against a simulated HighLevel. It has **not** run against a real account yet. Items marked `[VERIFICAR]` must be checked in a test sub-account first.

## Setup

1. In the sub-account open **Settings → Private Integrations** and create one `[VERIFICAR menu name]`.
2. Scopes: `contacts.readonly`, `contacts.write`, `opportunities.readonly`, `opportunities.write`, `calendars/events.readonly`, `calendars/events.write`, `locations/customFields.readonly`, `locations/tasks.readonly`, `users.readonly`.
3. Create these custom fields (**Settings → Custom Fields**). The adapter finds them by their field key:

   | Field key | Type |
   |---|---|
   | `contact.aa_language` | Single line |
   | `contact.aa_custom_fields`, `contact.aa_leads`, `contact.aa_appointments` | Multi line |
   | `opportunity.aa_lead_id` | Single line |
   | `opportunity.aa_custom_fields` | Multi line |

4. Fill `.env`:

   ```bash
   CRM_PROVIDER=gohighlevel
   GOHIGHLEVEL_ACCESS_TOKEN=
   GOHIGHLEVEL_LOCATION_ID=
   GOHIGHLEVEL_PIPELINE_ID=       # needed with more than one pipeline
   GOHIGHLEVEL_CALENDAR_ID=       # needed for appointments
   GOHIGHLEVEL_INBOX_CONTACT_ID=  # needed for tasks about nobody (Google reviews module)
   GOHIGHLEVEL_CURRENCY=          # empty = USD
   ```

## What is mapped

| Common model | GoHighLevel | Notes |
|---|---|---|
| Contact | contact | `assignedTo`, `tags`, `source`; language and custom fields in `aa_*` |
| `doNotContact` | `dnd` | Do-not-disturb on any single channel also counts `[VERIFICAR dndSettings values]` |
| Lead | JSON in `aa_leads` of its contact | Id: `lead_<contact>_<n>` |
| Stage | pipeline stages, plus `status:won` and `status:lost` | In GoHighLevel won and lost are a status, not a stage |
| Deal | opportunity | `monetaryValue`, `status`, `pipelineStageId`; `closedAt` is `lastStatusChangeAt` `[VERIFICAR]` |
| Note | contact note | Notes of leads and deals are contact notes with a last line `[aa:{...}]` |
| Task | contact task | Id: `<contact>.<task>`. Priority, creation and completion time are in that last line |
| Appointment | calendar appointment | Created with `toNotify: false`; custom fields in `aa_appointments` of the contact |
| User | user | Admins are `admin`; `roles` in the code can say who is `manager` |

Leave the `[aa:{...}]` lines in place.

## Not supported (`NotSupportedError`)

| What | Why | What to do |
|---|---|---|
| A currency other than the account's | Opportunities have no currency field | Set `GOHIGHLEVEL_CURRENCY` |
| Appointments without a calendar | The API needs one | Set `GOHIGHLEVEL_CALENDAR_ID` |
| Tasks about nobody | Tasks belong to a contact | Set `GOHIGHLEVEL_INBOX_CONTACT_ID` |

## How it behaves

- **Leads come in through the automation.** A contact created in GoHighLevel has no lead until lead capture receives one.
- **Events are only for writes made through the adapter.** For changes made in the app, add a GoHighLevel workflow with a webhook that calls the module.
- **Automations of the account still run.** Creating contacts, opportunities or appointments can trigger the client's workflows: review them before connecting `[VERIFICAR]`.
- **Duplicates:** if the location does not allow a second opportunity per contact, creating one fails with GoHighLevel's message.
- **Rate limit:** 100 requests per 10 seconds, held on this side. A 429 is retried with backoff.
- **Retries:** reads and updates are repeated after network errors and 5xx. A create is repeated only after a 429, so nothing is duplicated.
- **The inbox contact is a real contact:** it shows up in contact lists, counts and cleanup reports. Give it a clear name, such as "Automation Inbox".
- **Phones typed by hand** are read in international format. CRM cleanup sees what is really stored and can fix it.
- **Run one process**, or two writes to the same contact field can overwrite each other.
- **Large accounts:** listing without a filter reads every contact; appointments without a date range cover one year back and one ahead.

## To check with a real account `[VERIFICAR]`

The public specification does not describe these fully:

- **Updating one custom field must leave the others untouched.** Check this first.
- The size limit of a multi-line custom field (the adapter stops at 65,000 characters).
- Pagination of `GET /contacts/` (marked deprecated in favor of search) and of opportunity search.
- The response of duplicate search, of location task search, and whether an appointment comes wrapped.
- Fields of pipeline stages (`id`, `name`, `position`).
- Whether tags are lowercased and whether notes come back as HTML.
- Task completion time when a person completes it in the app (the API has no such field).
- `GET /users/` is marked deprecated in favor of `/users/search`.
