import { createLogger, HubSpotCrm, MockCrm } from "../../../src/core/index.ts";
import { crmContract } from "./contract.ts";
import { FakeHubSpot } from "./fake-hubspot.ts";
import { fakeClock } from "./fake-server.ts";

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
