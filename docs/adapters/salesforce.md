# Salesforce adapter

`CRM_PROVIDER=salesforce`. Code: [`src/core/crm/adapters/salesforce.ts`](../../src/core/crm/adapters/salesforce.ts).

**Status:** written for Salesforce's standard REST API and tested against a simulated org. Salesforce's reference pages could not be read while building it, so **every name and call here is `[VERIFICAR]`**. It has **not** run against a real org. Try it in a sandbox first.

## Setup

1. Create an **External Client App** (or Connected App) with OAuth enabled, the **Client Credentials Flow** turned on and a **Run As** integration user. Scope: `api`. Copy the consumer key and secret `[VERIFICAR menu names]`.
2. Create these custom fields and give the run-as user access to them:

   | Object | Text | Long Text Area (32,000) |
   |---|---|---|
   | Contact | `AA_Company__c`, `AA_Language__c`, `AA_Source__c`, `AA_Do_Not_Contact__c` | `AA_Tags__c`, `AA_Custom_Fields__c` |
   | Lead | `AA_Contact_Id__c` | `AA_Lead_Data__c` |
   | Opportunity | `AA_Contact_Id__c`, `AA_Lead_Id__c`, `AA_Closed_At__c` | `AA_Custom_Fields__c` |

3. Fill `.env`:

   ```bash
   CRM_PROVIDER=salesforce
   SALESFORCE_INSTANCE_URL=     # https://acme.my.salesforce.com
   SALESFORCE_CLIENT_ID=
   SALESFORCE_CLIENT_SECRET=
   SALESFORCE_API_VERSION=      # empty = 62.0
   SALESFORCE_CURRENCY=         # empty = USD
   SALESFORCE_MULTI_CURRENCY=   # true only if the org has multiple currencies
   ```

## What is mapped

| Common model | Salesforce | Notes |
|---|---|---|
| Contact | Contact | A single name goes in `LastName` (required). `company` also reads the account name |
| `doNotContact` | `AA_Do_Not_Contact__c` or `HasOptedOutOfEmail` | An opt-out in Salesforce always wins |
| Lead | Lead, linked by `AA_Contact_Id__c` | Name, email and phone are copied. When converting, choose the existing contact |
| Stage | `OpportunityStage` (active) | The label is the id. Won and lost from `IsWon` and `IsClosed` |
| Deal | Opportunity, plus a primary contact role | Takes the contact's account. An open one closes 30 days out |
| Note | classic `Note` | Enhanced Notes are not read |
| Task | Task | Only the due day is native; the exact time is in a last line `[aa:{...}]` |
| Appointment | Event | Status in the same last line of the description |
| User | User (standard) | Profile "System Administrator" is `admin`; `roles` in the code can say who is `manager` |

Leave the `[aa:{...}]` lines in place.

## Not supported (`NotSupportedError`)

| What | Why | What to do |
|---|---|---|
| A currency other than the org's, without multiple currencies | The org has no currency field | Turn on multiple currencies and set `SALESFORCE_MULTI_CURRENCY=true` |

## How it behaves

- **Leads typed into Salesforce are not seen:** a lead is a person who is not a contact yet. The automation's leads are the ones it created.
- **Phones typed by hand** are read in international format. CRM cleanup sees what is really stored and can fix it.
- **Finding a phone reads every contact.**
- **Events are only for writes made through the adapter.** For changes made in Salesforce, add a flow that calls the module.
- **Flows, validation rules and duplicate rules of the org apply.** A refusal shows Salesforce's message.
- **Limits:** the org counts API requests per day. Reads and updates are repeated after network errors, 429 and 5xx; a create only after a 429.
- **Large orgs:** listing without a filter reads every record.
- Nothing is deleted: the common interface has no delete.

## To check with a real org `[VERIFICAR]`

- The sign-in answer (the adapter takes the run-as user from its `id`).
- That `Note` is enabled, and that `OpportunityContactRole` can be created by the run-as user.
- The id prefixes `003`, `00Q` and `006` (they tell a task's target).
- Field-level security of every field above.
