import { afterEach, describe, expect, it, vi } from "vitest";
import { AI_PROVIDERS, createAi, createCrm, CRM_PROVIDERS } from "../../src/core/index.ts";

afterEach(() => vi.unstubAllEnvs());

describe.each([
  { name: "createCrm", create: createCrm, variable: "CRM_PROVIDER", providers: CRM_PROVIDERS },
  { name: "createAi", create: createAi, variable: "AI_PROVIDER", providers: AI_PROVIDERS },
])("$name", ({ create, variable, providers }) => {
  it.each([undefined, "", "mock", " MOCK "])("gives the mock for %j", (value) => {
    expect(create({ env: { [variable]: value } }).provider).toBe("mock");
  });

  it("says which adapters are not implemented yet", () => {
    for (const provider of providers.filter((item) => item !== "mock")) {
      expect(() => create({ env: { [variable]: provider } })).toThrow(`"${provider}" is not implemented yet`);
    }
  });

  it("lists the valid names when it gets an unknown one", () => {
    expect(() => create({ env: { [variable]: "hubspott" } })).toThrow(/Unknown .*hubspott.*mock/);
  });

  it("reads process.env by default", () => {
    vi.stubEnv(variable, providers[1]);
    expect(() => create()).toThrow("not implemented yet");
  });
});

it("passes the options to the mock", async () => {
  const crm = createCrm({ env: {}, mock: { seed: { users: [] } } });
  await expect(crm.listUsers()).resolves.toEqual([]);
});
