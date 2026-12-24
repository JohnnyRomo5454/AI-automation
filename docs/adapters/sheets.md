# Google Sheets adapter

`CRM_PROVIDER=sheets`: one spreadsheet as a light CRM. Code: [`sheets.ts`](../../src/core/crm/adapters/sheets.ts) and the shared mapping [`tables.ts`](../../src/core/crm/adapters/tables.ts).

**Status:** built from Google's public Sheets API documentation and tested against a simulated spreadsheet (the sign-in signature is really verified). Before going live, connect a test account and go through the [checklist](#connection-checklist).

## Setup

1. Create a spreadsheet with these tabs. The first row of each is the header, and every tab starts with an `ID` column:

   | Tab | Columns after `ID` |
   |---|---|
   | Contacts | First Name, Last Name, Email, Phone, Company, Language, Source, Owner, Do Not Contact, Tags, Custom Fields, Created, Updated |
   | Leads | Contact, Status, Score, Message, Service, Source, Owner, Custom Fields, Created, Updated |
   | Deals | Title, Contact, Lead, Stage, Amount, Currency, Owner, Closed At, Custom Fields, Created, Updated |
   | Stages | Name, Order, Outcome (`open`, `won` or `lost`) |
   | Notes | About, Record, Note, Author, Created, Updated |
   | Tasks | Title, Description, About, Record, Assignee, Priority, Status, Due, Completed, Created, Updated |
   | Appointments | Contact, Owner, Title, Starts, Ends, Status, Location, Custom Fields, Created, Updated |
   | Users | Name, Email, Role (`rep`, `manager`, `admin`), Active (`no` to stop assigning) |

2. Fill **Stages** and **Users**. Leave their `ID` empty: the adapter fills it.
3. In Google Cloud: turn on the **Google Sheets API**, create a **service account** and download a JSON key.
4. **Share the spreadsheet** with the service account's email as Editor.
5. Fill `.env` with the values of the key file:

   ```bash
   CRM_PROVIDER=sheets
   GOOGLE_SERVICE_ACCOUNT_EMAIL=
   GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY=   # one line, with \n for the line breaks
   GOOGLE_SHEET_ID=                      # the part between /d/ and /edit
   CRM_TABLES_FILE=                      # only with your own names
   CRM_CURRENCY=                         # currency of empty cells, default USD
   ```

For your own tab and column names, see [Airtable: your own names](airtable.md#your-own-names): it works the same.

## How it behaves

- **Every operation of the common interface works.**
- **Rows typed by hand count.** They get an `ID` the first time they are read; without `Created` they count as very old. `Owner` and `Assignee` accept a user's email or name. Amounts may be written `$1,200.50` or `1.200,50`; `1.200` alone is read as 1.2.
- **A copied row gets a new `ID`**; the first row keeps the old one.
- **Stages:** capitals do not matter. An empty cell is the first open stage; a stage that is not listed counts as open.
- **A message can never run as a formula:** everything is written as plain text (`RAW`).
- **Only changed cells are written**, so formulas in your own columns stay.
- **Do not sort or delete rows while the automation runs:** use filter views. A row moved between the read and the write would get the wrong values.
- **One process.** Two writing at once can collide.
- **Limits:** 60 reads and 60 writes a minute per user. The adapter holds itself to 60 requests a minute and reuses a read for 5 seconds, so a busy minute waits.
- **Size:** every list reads the whole tab: good for small businesses (a few thousand rows).
- **Events are only for writes made through the adapter.** For changes made by people, use an Apps Script trigger that calls the module.

## Connection checklist

- That the service account can edit the spreadsheet.
- The append and batch update calls with `valueInputOption=RAW`.
- Date cells: keep the columns as **Plain text** so dates read back as written.
