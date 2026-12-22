import { createLogger, GoHighLevelCrm, HubSpotCrm, MockCrm, PipedriveCrm, ZohoCrm } from "../../../src/core/index.ts";
import { crmContract } from "./contract.ts";
import { FakeGoHighLevel } from "./fake-gohighlevel.ts";
import { FakeHubSpot } from "./fake-hubspot.ts";
import { FakePipedrive } from "./fake-pipedrive.ts";
import { fakeClock } from "./fake-server.ts";
import { FakeZoho } from "./fake-zoho.ts";

const logger = createLogger({ sink: () => undefined });

function clock() {
  let time = Date.parse("2026-01-05T10:00:00Z");
  return { now: () => new Date(time), advance: (ms: number) => void (time += ms) };
}

crmContract("mock", () => {
  const { now, advance } = clock();
  return { crm: new MockCrm({ now, logger }), advance, missing: "nope" };
});

crmContract("hubspot", () => {
  const { now, advance } = clock();
  const server = new FakeHubSpot(now);
  return { crm: new HubSpotCrm({ accessToken: "test-token", fetch: server.fetch, clock: fakeClock(), now, logger }), advance, missing: "999999" };
});

crmContract("gohighlevel", () => {
  const { now, advance } = clock();
  const server = new FakeGoHighLevel(now);
  const crm = new GoHighLevelCrm({ accessToken: "test-token", locationId: "loc1", calendarId: "cal1", fetch: server.fetch, clock: fakeClock(), now, logger });
  return { crm, advance, missing: "999999" };
});

crmContract("pipedrive", () => {
  const { now, advance } = clock();
  const server = new FakePipedrive(now);
  const crm = new PipedriveCrm({ apiToken: "test-token", companyDomain: "acme", fetch: server.fetch, clock: fakeClock(), now, logger });
  return { crm, advance, missing: "999999" };
});

crmContract("zoho", () => {
  const { now, advance } = clock();
  const server = new FakeZoho(now);
  const crm = new ZohoCrm({ clientId: "test-id", clientSecret: "test-secret", refreshToken: "test-refresh", fetch: server.fetch, clock: fakeClock(), now, logger });
  return { crm, advance, missing: "999999" };
});
