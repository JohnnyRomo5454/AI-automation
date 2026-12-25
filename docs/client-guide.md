# From the first call to a client that runs

**English** · [Español](client-guide.es.md)

Every client is a folder: its settings, its keys and, if it needs it, its own code. The modules are the same for everybody, so what a client asks for never has to touch them.

```mermaid
flowchart LR
  subgraph Folder["clients/blue-sky"]
    S["client.json<br/>company, hours, modules"]
    K[".env<br/>keys"]
    X["extensions.ts<br/>only what they asked for"]
  end
  Folder --> R["npm run client -- start blue-sky"]
  R --> M["The modules that are on"]
  R --> W["Webhooks"]
  R --> J["Schedule"]
```

Try it now, with no accounts:

```bash
npm run client -- start example --demo
```

## 1. What to ask

These answers decide everything else. Write them down before touching anything.

| Ask | It decides |
|---|---|
| Which CRM do you use? Who can create an API key? | `CRM_PROVIDER`, and the [guide of that CRM](../README.md#supported-crms) |
| Where do customers write to you: forms, Facebook, WhatsApp, phone? | Modules and webhooks |
| What happens by hand today, who does it and how often? | Which module goes first. **Start with one or two** |
| What must never go out without a person looking? | `send: "review"`, `reviewTones`, `mode` |
| Hours, time zone, holidays, languages | `businessHours`, `language` |
| Who has to know when something goes wrong? | `roles`, `alertEmails`, `ALERT_WEBHOOK_URL` |
| Did your customers agree to get WhatsApp messages? Where? | `whatsapp.optInSources` |
| Taxes, invoice numbers, payment terms | `deal-to-invoice` |
| How will you know that it worked? | The number to compare, written before starting |

## 2. From what they ask to where it goes

Go down the list and stop at the first one that fits.

| The client asks for | It is | Where |
|---|---|---|
| Something a module does | A setting | `client.json`. The README of each module has its options |
| Other texts, days, hours or limits | A setting | `templates`, `sequences`, `schedule`… |
| A rule of their own, a webhook of their system, a report at another time | Their own code | [`extensions.ts`](#5-code-for-one-client) |
| Another email, WhatsApp or alerts provider | An adapter | [`adapters`](#another-provider) in `extensions.ts` |
| Another CRM or AI model | An adapter for everybody | `src/core/crm/adapters`, with the [contract tests](../tests/core) that the others pass |
| A process that no module covers, and others will want | A new module | `modulos/<name>`, like the ones there are |

**Do not copy a module to change it.** If two clients need it different, it is a new option with today's behaviour as its default.

## 3. Create the client

```bash
npm run client -- new blue-sky --modules lead-capture,instant-reply,follow-up
```

It creates `clients/blue-sky` with the examples of those modules. Then:

1. **`client.json`**: the company, its hours and its modules. Shared values are written once and reach every module; an option inside a module wins.
2. **`.env`**: the CRM, the AI, and one block for each channel. Only what is used.
3. **Check it.** It tells every problem at once, and which values are still the ones of the example. With `--connect` it also reads the people and the stages of the CRM. It writes nothing.

```bash
npm run client -- check blue-sky --connect
```

```jsonc
{
  "company": "Blue Sky Windows",
  "language": "en",
  "businessHours": { "timezone": "America/Vancouver", "start": "08:00", "end": "17:00" },
  "channels": ["email", "whatsapp"],          // in order of preference
  "roles": { "kim@bluesky.test": "manager" }, // the CRM does not say who is a manager
  "alertEmails": ["owner@bluesky.test"],
  "startDate": "2027-01-15",                  // older sales are not invoiced
  "testMode": { "email": "you@example.test" }, // customers get nothing until you delete it
  "modules": {
    "lead-capture": {},
    "follow-up": { "config": { "sequences": { "new": [1, 4] } }, "schedule": { "everyMinutes": 60 } },
    "collections": { "enabled": false }
  }
}
```

**A client's folder is private.** Git ignores everything in `clients/` except the example. Keep each one in a private repository of its own, without its `.env`.

## 4. Connect the webhooks

`check` lists the exact addresses. All of them need HTTPS, so put the server behind the proxy of your hosting.

| Address | Who calls it | How it proves who it is |
|---|---|---|
| `/hooks/forms?source=contact_page` | The website | Token |
| `/hooks/whatsapp` | Meta | Signature |
| `/hooks/facebook` | Facebook Lead Ads | Signature |
| `/hooks/calcom`, `/hooks/calendly` | The calendar | Signature |
| `/hooks/replies` | Your inbox: `{ channel, text, email }` | Token |
| `/hooks/crm` | An automation of the CRM: `{ event: "lead.created" \| "deal.won", id }` | Token |
| `/hooks/payments`, `/hooks/hours`, `/hooks/conversations` | Any app | Token |
| `/status` | You: when each job ran, and what the AI cost | Token |
| `/health` | The monitor of your hosting | Open, says nothing else |

- **The token** is `HOOK_TOKEN`, in the header `x-hook-token`. It is a secret: a web page calls its own server, and that server calls this address.
- **`/hooks/crm` matters.** What people do by hand inside the CRM does not reach the automation by itself. Won deals are also looked for every 15 minutes.
- **`/hooks/replies` too.** Without it, nobody can know that a customer answered by email, and the follow-ups go on.
- **Repeated or failed deliveries are safe.** The same message is handled once, and an error answers 500 so the sender tries again.
- **Each WhatsApp message goes to one place**: a worker's hours, the answer to a review request, the bot, or the conversation of the lead.

## 5. Code for one client

`extensions.ts` adds webhooks, jobs and rules. It receives the CRM, the AI, the channels, the alerts and the modules that are on. The [example](../clients/example/extensions.ts) has three complete cases.

```ts
import { defineClient } from "../../src/client/index.ts";

export default defineClient({
  extend: ({ crm, alerts }) => {
    crm.on("lead.created", async ({ record }) => {
      if (record.source === "vip_form") await alerts.send({ level: "critical", title: "A VIP customer wrote", message: record.message ?? "" });
    });
    return undefined;
  },
});
```

`crm.on` hears what goes through the automation. For what a person does inside the CRM, make the CRM call a webhook of yours.

### Another provider

A channel is one method. Here, email through any other service:

```ts
import { defineClient } from "../../src/client/index.ts";
import { HttpError } from "../../src/core/index.ts";

export default defineClient({
  adapters: ({ env }) => ({
    email: {
      name: "email",
      send: async (message) => {
        const response = await fetch("https://mail.example.test/send", {
          method: "POST",
          headers: { authorization: `Bearer ${env.MAIL_KEY ?? ""}`, "content-type": "application/json" },
          body: JSON.stringify({ to: message.to, subject: message.subject, text: message.body }),
        });
        if (!response.ok) throw new HttpError(response.status); // 429 and 5xx are tried again
        return { id: response.headers.get("x-message-id") ?? "" };
      },
    },
  }),
});
```

`crm`, `ai`, `whatsapp`, `alerts` and `reviews` are replaced in the same way. **Google reviews** needs `reviews` to read and answer them: without it, the module only asks for reviews.

## 6. Go live

Keep `testMode` on for the first days. Customers get nothing, and you see at your address what each one would have received.

- [ ] `check --connect` says that it is ready, with no value of the example.
- [ ] A form of yours arrives in the CRM, with the right owner.
- [ ] You answer one of the messages, and the follow-ups stop.
- [ ] `STOP` marks the contact as do not contact.
- [ ] Somebody of the team got an alert.
- [ ] The WhatsApp templates are approved by Meta, with the names of the config.
- [ ] The client read the texts, and approved them in writing.
- [ ] The spending limit is set (`AI_MAX_COST_USD`, for one day), and also in the panel of the AI provider.

Then delete `testMode`. What the CRM marked as sent during the test is not sent again: start the test with contacts of your own.

## 7. Run it

```bash
npm run client -- start blue-sky --port 3000
```

With Docker, one image serves every client, and [`compose.example.yml`](../compose.example.yml) shows two on the same server:

```bash
cp compose.example.yml compose.yml   # change the names
docker compose up -d --build
```

- **Something fails**: the team gets one alert, not one per minute. `/status` says which job, and the log says why. Keys never appear in it.
- **Backup**: the CRM has almost everything. Save also the data folder: invoice numbers, PDF documents, whose turn it is, and when each job ran.
- **Update**: change the code, run `npm run check` and start again. A stop waits for what is running.
- **A daily or weekly job that was missed** runs when the server comes back, on the same day.

## 8. How far it grows

| | |
|---|---|
| More clients | One process each. They share nothing: not keys, not data, not problems |
| More leads | Each run reads the CRM in lists and not lead by lead. In the [tests](../tests/client.test.ts), a run of the follow-ups over 300 leads makes fewer than 15 calls. Looking for duplicates among 50,000 contacts takes 3 seconds |
| Many at once | Five people are attended at the same time, and the messages of one person go in order. `concurrency` changes it in lead capture and instant reply |
| More messages | They wait in line inside the process. An error answers 500, and the sender tries again |

**An advert that works**, measured with `npm run load`: everybody writes at the same second, a CRM takes 200 ms and no more than 100 calls in 10 seconds (the limit of HubSpot), the AI 2.5 seconds and the email half a second. Nobody was lost or answered twice.

| People at once | Half are answered in | The last one in |
|---|---|---|
| 20 | 25 s | 30 s |
| 100 | 1 min 40 s | 2 min 30 s |
| 300 | 5 min | 7 min 30 s |

From 100 on, what sets the pace is the limit of the CRM: each new customer takes 14 calls. Times change a little in each run.

**The limits, today:**

- **One process per client.** Two at once would send twice. That is thousands of leads, not millions.
- **The weekly look at the CRM reads 500 contacts in depth**, the ones that changed last (`suggestions.maxContacts` in `crm-cleanup`). Each one costs requests, and sometimes AI.
- A CRM that gives pages of 100 needs 100 requests to read 10,000 contacts, and each kind of record is read once per run. With more, run the jobs less often with `schedule`.
- A lead with nothing done in hours needs its notes, one request for each place. They are read once, and not in every run.
- What is waiting in memory is lost if the server is switched off. The sender's retry covers it: check that yours retries.

## 9. What to hand over

The address of the server, who owns each account, a page with what each module does and how to pause it (`"enabled": false`), and who to call. The accounts and their keys belong to the client from the first day.
