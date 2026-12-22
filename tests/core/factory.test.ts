import { afterEach, describe, expect, it, vi } from "vitest";
import { AI_PROVIDERS, createAi, createCrm, CRM_PROVIDERS } from "../../src/core/index.ts";

afterEach(() => vi.unstubAllEnvs());

/** Built adapters, with the keys each one needs. */
const CRM_KEYS: Record<string, Record<string, string>> = {
  hubspot: { HUBSPOT_ACCESS_TOKEN: "test-token" },
  gohighlevel: { GOHIGHLEVEL_ACCESS_TOKEN: "test-token", GOHIGHLEVEL_LOCATION_ID: "loc1" },
  salesforce: { SALESFORCE_INSTANCE_URL: "https://acme.my.salesforce.com", SALESFORCE_CLIENT_ID: "test-id", SALESFORCE_CLIENT_SECRET: "test-secret" },
  airtable: { AIRTABLE_ACCESS_TOKEN: "test-token", AIRTABLE_BASE_ID: "appTest1" },
  sheets: { GOOGLE_SERVICE_ACCOUNT_EMAIL: "bot@test.iam.gserviceaccount.com", GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: "test-key", GOOGLE_SHEET_ID: "sheet1" },
  zoho: { ZOHO_CLIENT_ID: "test-id", ZOHO_CLIENT_SECRET: "test-secret", ZOHO_REFRESH_TOKEN: "test-token" },
  pipedrive: { PIPEDRIVE_API_TOKEN: "test-token", PIPEDRIVE_COMPANY_DOMAIN: "acme" },
};

describe.each([
  { name: "createCrm", create: createCrm, variable: "CRM_PROVIDER", providers: CRM_PROVIDERS, built: Object.keys(CRM_KEYS), missing: undefined },
  { name: "createAi", create: createAi, variable: "AI_PROVIDER", providers: AI_PROVIDERS, built: [] as string[], missing: "claude" },
])("$name", ({ create, variable, providers, built, missing }) => {
  it.each([undefined, "", "mock", " MOCK "])("gives the mock for %j", (value) => {
    expect(create({ env: { [variable]: value } }).provider).toBe("mock");
  });

  it("says which adapters are not implemented yet", () => {
    for (const provider of providers.filter((item) => item !== "mock" && !built.includes(item))) {
      expect(() => create({ env: { [variable]: provider } })).toThrow(`"${provider}" is not implemented yet`);
    }
  });

  it("lists the valid names when it gets an unknown one", () => {
    expect(() => create({ env: { [variable]: "hubspott" } })).toThrow(/Unknown .*hubspott.*mock/);
  });

  it("reads process.env by default", () => {
    vi.stubEnv(variable, missing ?? "nothing-like-this");
    expect(() => create()).toThrow(missing === undefined ? "Unknown" : "not implemented yet");
  });
});

describe("real CRMs", () => {
  it.each(Object.entries(CRM_KEYS))("builds %s from its keys, and names the one that is missing", (provider, keys) => {
    expect(createCrm({ env: { CRM_PROVIDER: provider, ...keys } }).provider).toBe(provider);
    for (const key of Object.keys(keys)) {
      expect(() => createCrm({ env: { CRM_PROVIDER: provider, ...keys, [key]: " " } })).toThrow(`Set ${key}`);
    }
  });
});

it("passes the options to the mock", async () => {
  const crm = createCrm({ env: {}, mock: { seed: { users: [] } } });
  await expect(crm.listUsers()).resolves.toEqual([]);
});
