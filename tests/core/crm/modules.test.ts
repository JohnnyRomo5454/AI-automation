/** Real modules, unchanged, on the real adapters: what they write is what they read back. */
import { describe, expect, it } from "vitest";
import { ConversationSummaries } from "../../../modulos/conversation-summaries/src/index.ts";
import { LeadCapture } from "../../../modulos/lead-capture/src/index.ts";
import { createLogger, GoHighLevelCrm, HubSpotCrm, MockAi, MockCrm, type CrmAdapter } from "../../../src/core/index.ts";
import { FakeGoHighLevel } from "./fake-gohighlevel.ts";
import { FakeHubSpot } from "./fake-hubspot.ts";
import { fakeClock } from "./fake-server.ts";

const logger = createLogger({ sink: () => undefined });
const now = () => new Date("2026-01-12T16:00:00Z");

describe.each<[string, () => CrmAdapter]>([
  ["mock", () => new MockCrm({ now, logger })],
  ["hubspot", () => new HubSpotCrm({ accessToken: "test-token", fetch: new FakeHubSpot(now).fetch, clock: fakeClock(), now, logger })],
  ["gohighlevel", () => new GoHighLevelCrm({ accessToken: "test-token", locationId: "loc1", fetch: new FakeGoHighLevel(now).fetch, clock: fakeClock(), now, logger })],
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
