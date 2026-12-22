import { MockAi, type AiAdapter, type MockAiOptions } from "./ai/index.ts";
import { GoHighLevelCrm, HubSpotCrm, MockCrm, PipedriveCrm, ZohoCrm, type CrmAdapter, type HostedCrmOptions, type HttpOptions, type MockCrmOptions } from "./crm/index.ts";

export const CRM_PROVIDERS = [
  "mock",
  "hubspot",
  "gohighlevel",
  "pipedrive",
  "zoho",
  "salesforce",
  "airtable",
  "sheets",
] as const;
export const AI_PROVIDERS = ["mock", "claude", "openai", "gemini"] as const;

type Env = Readonly<Record<string, string | undefined>>;

export interface FactoryOptions<M> {
  /** Defaults to process.env. */
  env?: Env;
  /** Used only by the mock adapter. */
  mock?: M;
}

export interface CrmFactoryOptions extends FactoryOptions<MockCrmOptions> {
  /** Used only by real CRMs: phone country, roles of users, logger... Keys come from `env`. */
  hosted?: HostedCrmOptions & HttpOptions;
}

/** A key the adapter cannot work without. */
function required(env: Env, variable: string): string {
  const value = env[variable]?.trim();
  if (!value) throw new Error(`Set ${variable} in your .env file (see .env.example)`);
  return value;
}

/** Empty or missing means mock: nothing connects to a real account by accident. */
function readProvider<P extends string>(env: Env, variable: string, known: readonly P[]): P | "mock" {
  const value = env[variable]?.trim().toLowerCase();
  if (!value) return "mock";
  const provider = known.find((item) => item === value);
  if (provider === undefined) throw new Error(`Unknown ${variable} "${value}". Use one of: ${known.join(", ")}`);
  return provider;
}

/** Builds the adapter named in CRM_PROVIDER. */
export function createCrm(options: CrmFactoryOptions = {}): CrmAdapter {
  const env: Env = options.env ?? process.env;
  const provider = readProvider(env, "CRM_PROVIDER", CRM_PROVIDERS);
  const optional = <K extends string>(key: K, variable: string): Partial<Record<K, string>> => {
    const value = env[variable]?.trim();
    return (value ? { [key]: value } : {}) as Partial<Record<K, string>>;
  };
  if (provider === "mock") return new MockCrm(options.mock);
  if (provider === "hubspot") {
    return new HubSpotCrm({
      ...options.hosted,
      accessToken: required(env, "HUBSPOT_ACCESS_TOKEN"),
      ...optional("pipelineId", "HUBSPOT_PIPELINE_ID"),
      ...optional("currency", "HUBSPOT_CURRENCY"),
    });
  }
  if (provider === "gohighlevel") {
    return new GoHighLevelCrm({
      ...options.hosted,
      accessToken: required(env, "GOHIGHLEVEL_ACCESS_TOKEN"),
      locationId: required(env, "GOHIGHLEVEL_LOCATION_ID"),
      ...optional("pipelineId", "GOHIGHLEVEL_PIPELINE_ID"),
      ...optional("calendarId", "GOHIGHLEVEL_CALENDAR_ID"),
      ...optional("inboxContactId", "GOHIGHLEVEL_INBOX_CONTACT_ID"),
      ...optional("currency", "GOHIGHLEVEL_CURRENCY"),
    });
  }
  if (provider === "pipedrive") {
    return new PipedriveCrm({
      ...options.hosted,
      apiToken: required(env, "PIPEDRIVE_API_TOKEN"),
      companyDomain: required(env, "PIPEDRIVE_COMPANY_DOMAIN"),
      ...optional("pipelineId", "PIPEDRIVE_PIPELINE_ID"),
    });
  }
  if (provider === "zoho") {
    return new ZohoCrm({
      ...options.hosted,
      clientId: required(env, "ZOHO_CLIENT_ID"),
      clientSecret: required(env, "ZOHO_CLIENT_SECRET"),
      refreshToken: required(env, "ZOHO_REFRESH_TOKEN"),
      ...optional("accountsUrl", "ZOHO_ACCOUNTS_URL"),
      ...optional("layoutId", "ZOHO_LAYOUT_ID"),
      ...optional("pipeline", "ZOHO_PIPELINE"),
      ...optional("currency", "ZOHO_CURRENCY"),
    });
  }
  throw new Error(`CRM adapter "${provider}" is not implemented yet`);
}

/** Builds the adapter named in AI_PROVIDER. */
export function createAi(options: FactoryOptions<MockAiOptions> = {}): AiAdapter {
  const provider = readProvider(options.env ?? process.env, "AI_PROVIDER", AI_PROVIDERS);
  if (provider === "mock") return new MockAi(options.mock);
  throw new Error(`AI adapter "${provider}" is not implemented yet`);
}
