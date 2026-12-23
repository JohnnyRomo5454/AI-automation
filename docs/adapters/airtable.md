# Airtable adapter

`CRM_PROVIDER=airtable`: an Airtable base as a light CRM. Code: [`airtable.ts`](../../src/core/crm/adapters/airtable.ts) and the shared mapping [`tables.ts`](../../src/core/crm/adapters/tables.ts).

**Status:** built from Airtable's public Web API documentation and tested against a simulated base. It has **not** run against a real base yet. Items marked `[VERIFICAR]` must be checked first.

## Setup

1. Create a base with these tables and columns. Make every column **Single line text** (**Long text** for notes, messages and custom fields); dates, numbers and selects also work.

   | Table | Columns |
   |---|---|
   | Contacts | First Name, Last Name, Email, Phone, Company, Language, Source, Owner, Do Not Contact, Tags, Custom Fields, Created, Updated |
   | Leads | Contact, Status, Score, Message, Service, Source, Owner, Custom Fields, Created, Updated |
   | Deals | Title, Contact, Lead, Stage, Amount, Currency, Owner, Closed At, Custom Fields, Created, Updated |
   | Stages | Name, Order, Outcome (`open`, `won` or `lost`) |
   | Notes | About, Record, Note, Author, Created, Updated |
   | Tasks | Title, Description, About, Record, Assignee, Priority, Status, Due, Completed, Created, Updated |
   | Appointments | Contact, Owner, Title, Starts, Ends, Status, Location, Custom Fields, Created, Updated |
   | Users | Name, Email, Role (`rep`, `manager`, `admin`), Active (`no` to stop assigning) |

2. Fill **Stages** and **Users**.
3. At [airtable.com/create/tokens](https://airtable.com/create/tokens) create a token with `data.records:read` and `data.records:write`, limited to that base.
4. Fill `.env`:

   ```bash
   CRM_PROVIDER=airtable
   AIRTABLE_ACCESS_TOKEN=
   AIRTABLE_BASE_ID=    # starts with "app"
   CRM_TABLES_FILE=     # only with your own names
   CRM_CURRENCY=        # currency of empty cells, default USD
   ```

## Your own names

If the client already has a base, rename tables and columns in a JSON file and point `CRM_TABLES_FILE` at it. See [`crm-tables.example.json`](crm-tables.example.json). Tables: `contacts`, `leads`, `deals`, `stages`, `notes`, `tasks`, `appointments`, `users`. Column keys are in [`tables.ts`](../../src/core/crm/adapters/tables.ts). An unknown key is an error.

## How it behaves

- **Every operation of the common interface works.** Ids are Airtable record ids.
- **Rows typed by hand count.** `Owner` and `Assignee` accept a user's email or name. Anything in `Do Not Contact` except `no`, `false` or `0` means do not contact.
- **Stages and amounts** are read like in [Sheets](sheets.md#how-it-behaves): an unknown stage counts as open; `1.200,50` and `$1,200.50` both work.
- **Only changed columns are written.** Your other columns and formulas are never touched.
- **Events are only for writes made through the adapter.** For changes made by people, use an Airtable automation that calls the module.
- **Limits:** 5 requests per second per base, held on this side; after a 429 it waits 30 seconds. Free and Team plans also have a monthly cap on calls `[VERIFICAR your plan]`.
- **Size:** every list reads the whole table: fine for thousands of rows, not for hundreds of thousands.
- Nothing is deleted: the common interface has no delete.

## To check with a real base `[VERIFICAR]`

- Updating with `null` clears a cell of each column type you use.
- The answer for a record id that does not exist (the adapter expects 404).
- Date columns read back in ISO format (the default of the API).
