import { LocalCrm } from "../../../src/core/index.ts";
/** Real modules, unchanged, on the real adapters: what they write is what they read back. */
import { describe, expect, it } from "vitest";
import { CrmCleanup } from "../../../modulos/crm-cleanup/src/index.ts";
import { ConversationSummaries } from "../../../modulos/conversation-summaries/src/index.ts";
import { LeadCapture } from "../../../modulos/lead-capture/src/index.ts";
import {
  AirtableCrm,
  createLogger,
  GoHighLevelCrm,
  GoogleSheetsCrm,
  HubSpotCrm,
  MockAi,
  MockCrm,
  PipedriveCrm,
  SalesforceCrm,
  ZohoCrm,
  type CrmAdapter,
} from "../../../src/core/index.ts";
import { FakeGoHighLevel } from "./fake-gohighlevel.ts";
import { FakeHubSpot } from "./fake-hubspot.ts";
import { FakePipedrive } from "./fake-pipedrive.ts";
import { FakeSalesforce } from "./fake-salesforce.ts";
import { fakeClock } from "./fake-server.ts";
import { FakeAirtable, FakeSheets, TEST_PRIVATE_KEY } from "./fake-tables.ts";
import { FakeZoho } from "./fake-zoho.ts";

const logger = createLogger({ sink: () => undefined });
const now = () => new Date("2026-01-12T16:00:00Z");

describe.each<[string, () => CrmAdapter]>([
  ["mock", () => new MockCrm({ now, logger })],
  ...(process.getBuiltinModule("node:sqlite") ? [["local", () => new LocalCrm(":memory:", { now, logger })] as [string, () => CrmAdapter]] : []),
  ["hubspot", () => new HubSpotCrm({ accessToken: "test-token", fetch: new FakeHubSpot(now).fetch, clock: fakeClock(), now, logger })],
  ["gohighlevel", () => new GoHighLevelCrm({ accessToken: "test-token", locationId: "loc1", fetch: new FakeGoHighLevel(now).fetch, clock: fakeClock(), now, logger })],
  ["pipedrive", () => new PipedriveCrm({ apiToken: "test-token", companyDomain: "acme", fetch: new FakePipedrive(now).fetch, clock: fakeClock(), now, logger })],
  ["zoho", () => new ZohoCrm({ clientId: "test-id", clientSecret: "test-secret", refreshToken: "test-refresh", fetch: new FakeZoho(now).fetch, clock: fakeClock(), now, logger })],
  [
    "salesforce",
    () => new SalesforceCrm({ instanceUrl: "https://acme.my.salesforce.com", clientId: "test-id", clientSecret: "test-secret", fetch: new FakeSalesforce(now).fetch, clock: fakeClock(), now, logger }),
  ],
  ["airtable", () => new AirtableCrm({ accessToken: "test-token", baseId: "appTest1", fetch: new FakeAirtable(now).fetch, clock: fakeClock(), now, logger })],
  [
    "sheets",
    () => new GoogleSheetsCrm({ clientEmail: "bot@test.iam.gserviceaccount.com", privateKey: TEST_PRIVATE_KEY, spreadsheetId: "sheet1", fetch: new FakeSheets().fetch, clock: fakeClock(), now, logger }),
  ],
])("modules on %s", (_name, make) => {
  it("captures a hot lead once and summarizes a call about it", async () => {
    const crm = make();
    const capture = new LeadCapture({ crm, ai: new MockAi(), now, logger });
    const laura = { name: "Laura Smith", email: "laura@example.test", phone: "(512) 555-0101", message: "Urgent, the roof is leaking" };
    const first = await capture.captureWebForm(laura);
    const again = await capture.captureWebForm(laura);
    if (first.status === "rejected" || again.status === "rejected") throw new Error("rejected");
    expect(first.status).toBe("created");
    expect(again.leadId).toBe(first.leadId);
    expect(await crm.listContacts()).toHaveLength(1);
    expect(await crm.listLeads()).toMatchObject([{ id: first.leadId, score: "hot" }]);
    const target = { type: "lead" as const, id: first.leadId };
    expect(await crm.listTasks({ target })).toMatchObject([{ priority: "urgent" }]);
    expect((await crm.listNotes(target)).length).toBeGreaterThan(0);

    const summaries = new ConversationSummaries({ crm, ai: new MockAi(), now, logger });
    const call = { id: "call_1", type: "call" as const, target, text: "Laura: The price is too expensive.\nAna: I will send you a new quote by Friday." };
    expect(await summaries.process(call)).toMatchObject({ status: "saved", committedDate: "2026-01-16" });
    expect((await summaries.process(call)).status).toBe("repeated");
  });
});

describe.each<[string, () => { crm: CrmAdapter; typed: () => Promise<string>; held: (id: string) => unknown }]>([
  [
    "hubspot",
    () => {
      const server = new FakeHubSpot(now);
      const crm = new HubSpotCrm({ accessToken: "test-token", fetch: server.fetch, clock: fakeClock(), now, logger });
      const typed = async () => server.add("contacts", { firstname: "Emma", phone: "(512) 555-0177" }, "77").id;
      return { crm, typed, held: (id) => server.records.contacts?.get(id)?.properties.phone };
    },
  ],
  [
    "pipedrive",
    () => {
      const server = new FakePipedrive(now);
      const crm = new PipedriveCrm({ apiToken: "test-token", companyDomain: "acme", fetch: server.fetch, clock: fakeClock(), now, logger });
      const typed = async () => String(server.addPerson({ first_name: "Emma", phones: [{ value: "(512) 555-0177", primary: true }] }).id);
      return { crm, typed, held: (id) => (server.persons.get(id)?.phones as { value: string }[] | undefined)?.[0]?.value };
    },
  ],
  [
    "zoho",
    () => {
      const server = new FakeZoho(now);
      const crm = new ZohoCrm({ clientId: "test-id", clientSecret: "test-secret", refreshToken: "test-refresh", fetch: server.fetch, clock: fakeClock(), now, logger });
      const typed = async () => server.add("Contacts", { Last_Name: "Emma", Phone: "(512) 555-0177" }).id;
      return { crm, typed, held: (id) => server.records.Contacts.get(id)?.Phone };
    },
  ],
  [
    "salesforce",
    () => {
      const server = new FakeSalesforce(now);
      const crm = new SalesforceCrm({ instanceUrl: "https://acme.my.salesforce.com", clientId: "test-id", clientSecret: "test-secret", fetch: server.fetch, clock: fakeClock(), now, logger });
      const typed = async () => server.add("Contact", { LastName: "Emma", Phone: "(512) 555-0177" }).Id;
      return { crm, typed, held: (id) => server.objects.get("Contact")?.get(id)?.Phone };
    },
  ],
  [
    "airtable",
    () => {
      const server = new FakeAirtable(now);
      const crm = new AirtableCrm({ accessToken: "test-token", baseId: "appTest1", fetch: server.fetch, clock: fakeClock(), now, logger });
      const typed = async () => server.add("Contacts", { "First Name": "Emma", Phone: "(512) 555-0177" }).id;
      return { crm, typed, held: (id) => server.tables.get("Contacts")?.get(id)?.fields.Phone };
    },
  ],
  [
    "sheets",
    () => {
      const server = new FakeSheets();
      const crm = new GoogleSheetsCrm({ clientEmail: "bot@test.iam.gserviceaccount.com", privateKey: TEST_PRIVATE_KEY, spreadsheetId: "sheet1", fetch: server.fetch, clock: fakeClock(), now, logger });
      const grid = () => server.tabs.get("Contacts")!;
      const typed = async () => {
        grid().push(grid()[0]!.map((column) => ({ ID: "c1", "First Name": "Emma", Phone: "(512) 555-0177" })[column] ?? ""));
        return "c1";
      };
      return { crm, typed, held: (id) => grid().find((row) => row[0] === id)?.[grid()[0]!.indexOf("Phone")] };
    },
  ],
  [
    "gohighlevel",
    () => {
      const server = new FakeGoHighLevel(now);
      const crm = new GoHighLevelCrm({ accessToken: "test-token", locationId: "loc1", fetch: server.fetch, clock: fakeClock(), now, logger });
      const typed = async () => server.addContact({ firstName: "Emma", phone: "(512) 555-0177" }).id;
      return { crm, typed, held: (id) => server.contacts.get(id)?.phone };
    },
  ],
])("cleanup on %s", (_name, make) => {
  it("sees a phone typed by hand and fixes it in the CRM, once", async () => {
    const { crm, typed, held } = make();
    const id = await typed();
    expect(await crm.getContact(id)).toMatchObject({ phone: "+15125550177", asStored: { phone: "(512) 555-0177" } });
    await crm.updateContact(id, { company: "Jones" });
    expect(held(id)).toBe("(512) 555-0177");

    const cleanup = new CrmCleanup({ crm, ai: new MockAi(), logger });
    const plan = await cleanup.plan();
    expect(plan.changes).toMatchObject([{ field: "phone", from: "(512) 555-0177", to: "+15125550177" }]);
    expect((await cleanup.apply(plan, { confirm: true })).applied).toHaveLength(1);
    expect(held(id)).toBe("+15125550177");
    expect(await crm.getContact(id)).not.toHaveProperty("asStored");
    expect((await cleanup.plan()).changes).toEqual([]);
  });
});
