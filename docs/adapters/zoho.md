# Zoho CRM adapter

`CRM_PROVIDER=zoho`. Code: [`src/core/crm/adapters/zoho.ts`](../../src/core/crm/adapters/zoho.ts).

**Status:** built from Zoho's public documentation (API v8) and tested against a simulated Zoho. It has **not** run against a real account yet. Items marked `[VERIFICAR]` must be checked in a sandbox first.

## Setup

1. Open [api-console.zoho.com](https://api-console.zoho.com) (your data center's domain) → **Self Client** → **Create**. Copy the client id and secret.
2. In **Generate Code** enter these scopes, comma-separated `[VERIFICAR the full list]`:

   ```
   ZohoCRM.modules.ALL,ZohoCRM.settings.pipeline.READ,ZohoCRM.settings.layouts.READ,ZohoCRM.users.READ,ZohoSearch.securesearch.READ
   ```

3. Within a few minutes, exchange that code for a refresh token (it works once):

   ```bash
   curl https://accounts.zoho.com/oauth/v2/token -d grant_type=authorization_code -d client_id=ID -d client_secret=SECRET -d code=CODE
   ```

4. Create these custom fields so their API names are exactly these (**Setup → Modules and Fields**). Multi-line fields: type **Large**.

   | Module | Single line | Multi-line |
   |---|---|---|
   | Contacts | `AA_Company`, `AA_Language`, `AA_Source`, `AA_Do_Not_Contact` | `AA_Tags`, `AA_Custom_Fields` |
   | Leads | `AA_Contact_Id` | `AA_Lead_Data` |
   | Deals | `AA_Lead_Id`, `AA_Closed_At` | `AA_Custom_Fields` |

5. Fill `.env`:

   ```bash
   CRM_PROVIDER=zoho
   ZOHO_CLIENT_ID=
   ZOHO_CLIENT_SECRET=
   ZOHO_REFRESH_TOKEN=
   ZOHO_ACCOUNTS_URL=   # empty = https://accounts.zoho.com; EU: https://accounts.zoho.eu
   ZOHO_LAYOUT_ID=      # empty = first deals layout
   ZOHO_PIPELINE=       # empty = default pipeline
   ZOHO_CURRENCY=       # empty = USD
   ```

## What is mapped

| Common model | Zoho | Notes |
|---|---|---|
| Contact | Contacts | A single name goes in `Last_Name` (Zoho requires it). `company` also reads `Account_Name` |
| `doNotContact` | `AA_Do_Not_Contact` or `Email_Opt_Out` | An opt-out in Zoho always wins |
| Lead | Leads, linked by `AA_Contact_Id` | Name, email and phone are copied so the team sees them. When converting, choose the existing contact |
| Stage | stages of one pipeline | The stage value is the id. Won and lost by forecast type |
| Deal | Deals | An open deal gets an expected closing date 30 days out. Exact closing time in `AA_Closed_At` |
| Note | Notes of the contact, lead or deal | |
| Task | Tasks | Zoho keeps only the due day; the exact time is in a last line `[aa:{...}]` |
| Appointment | Events (Meetings) | Status in the same last line of the description |
| User | users | Profile "Administrator" is `admin`; `roles` in the code can say who is `manager` |

Leave the `[aa:{...}]` lines in place. Nothing in the common interface is unsupported.

## How it behaves

- **Leads typed into Zoho are not seen:** a Zoho lead is a person who is not a contact yet. The automation's leads are the ones it created.
- **Phones typed by hand** are read in international format. CRM cleanup sees what is really stored and can fix it.
- **Finding a phone reads every contact.** Finding an email uses search plus the 200 newest contacts, because search takes a while to index.
- **Events are only for writes made through the adapter.** For changes made in Zoho, add a workflow with a webhook that calls the module.
- **Workflows of the account still run** when the automation creates records `[VERIFICAR]`.
- **Sign-in:** one access token is reused for its hour (Zoho allows 10 new ones per 10 minutes). Run one process.
- **Limits:** Zoho counts calls at the same time and daily credits. A 429 is retried with backoff `[VERIFICAR the status Zoho answers]`.
- **Retries:** reads and updates are repeated after network errors and 5xx. A create is repeated only after a 429, so nothing is duplicated.
- **Size:** `AA_Lead_Data` and `AA_Custom_Fields` hold 32,000 characters.
- **Large accounts:** listing reads every record of the module.
- Nothing is deleted: the common interface has no delete.

## To check with a real account `[VERIFICAR]`

The documentation page of each module was not read; these names follow Zoho's usual naming:

- Fields of Contacts, Deals (`Amount`, `Contact_Name`, `Closing_Date`, `Currency`), Tasks (`Status` and `Priority` values, `$se_module` for leads), Events (`Venue`) and Notes.
- API names given to the custom fields when they are created.
- The layouts endpoint, and the answer for a record that does not exist.
- Setting the owner of a note.
- Whether `Company` is required in your Leads layout.
