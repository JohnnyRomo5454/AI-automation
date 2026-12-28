import { readFileSync } from "node:fs";
import {
  ClaudeAi,
  GeminiAi,
  MockAi,
  OpenAiAi,
  type AiAdapter,
  type ClaudeOptions,
  type LlmOptions,
  type MockAiOptions,
} from "./ai/index.ts";
import {
  AirtableCrm,
  GoHighLevelCrm,
  GoogleSheetsCrm,
  HubSpotCrm,
  MockCrm,
  LocalCrm,
  PostgresCrm,
  PipedriveCrm,
  SalesforceCrm,
  ZohoCrm,
  type CrmAdapter,
  type HostedCrmOptions,
  type HttpOptions,
  type MockCrmOptions,
  type TablesConfig,
} from "./crm/index.ts";

export const CRM_PROVIDERS = [
  "mock",
  "local",
  "postgres",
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
  /** Caller supplies the transaction after selecting the authenticated database role. */
  postgres?: ConstructorParameters<typeof PostgresCrm>[0];
  /** Used only by real CRMs: phone country, roles of users, logger... Keys come from `env`. */
  hosted?: HostedCrmOptions & HttpOptions;
}

export interface AiFactoryOptions extends FactoryOptions<MockAiOptions> {
  /** Used only by real models: cost limit, logger, fetch... Keys and model names come from `env`. */
  hosted?: LlmOptions & Pick<ClaudeOptions, "fetch">;
}

/** A positive number from the environment, or nothing. */
function positive(env: Env, variable: string): number | undefined {
  const value = env[variable]?.trim();
  if (!value) return undefined;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error(`${variable} must be a number above 0, not "${value}"`);
  return number;
}

/** A key the adapter cannot work without. */
function required(env: Env, variable: string): string {
  const value = env[variable]?.trim();
  if (!value) throw new Error(`Set ${variable} in your .env file (see .env.example)`);
  return value;
}

/** Renamed tables and columns of Airtable or Sheets, from the JSON file in CRM_TABLES_FILE. */
function tables(env: Env): { tables?: TablesConfig } {
  const file = env.CRM_TABLES_FILE?.trim();
  if (!file) return {};
  try {
    return { tables: JSON.parse(readFileSync(file, "utf8")) as TablesConfig };
  } catch (error) {
    throw new Error(`Could not read CRM_TABLES_FILE "${file}": ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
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
  if (provider === "local") return new LocalCrm(required(env, "CRM_FILE"), options.hosted);
  if (provider === "postgres") {
    if (!options.postgres) throw new Error("PostgreSQL requires a scoped transaction");
    return new PostgresCrm(options.postgres, options.hosted);
  }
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
  if (provider === "salesforce") {
    return new SalesforceCrm({
      ...options.hosted,
      instanceUrl: required(env, "SALESFORCE_INSTANCE_URL"),
      clientId: required(env, "SALESFORCE_CLIENT_ID"),
      clientSecret: required(env, "SALESFORCE_CLIENT_SECRET"),
      ...optional("apiVersion", "SALESFORCE_API_VERSION"),
      ...optional("currency", "SALESFORCE_CURRENCY"),
      ...(env.SALESFORCE_MULTI_CURRENCY?.trim().toLowerCase() === "true" && { multiCurrency: true }),
    });
  }
  if (provider === "airtable") {
    return new AirtableCrm({
      ...options.hosted,
      accessToken: required(env, "AIRTABLE_ACCESS_TOKEN"),
      baseId: required(env, "AIRTABLE_BASE_ID"),
      ...tables(env),
      ...optional("currency", "CRM_CURRENCY"),
    });
  }
  return new GoogleSheetsCrm({
    ...options.hosted,
    clientEmail: required(env, "GOOGLE_SERVICE_ACCOUNT_EMAIL"),
    privateKey: required(env, "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY"),
    spreadsheetId: required(env, "GOOGLE_SHEET_ID"),
    ...tables(env),
    ...optional("currency", "CRM_CURRENCY"),
  });
}

/** Builds the adapter named in AI_PROVIDER. */
export function createAi(options: AiFactoryOptions = {}): AiAdapter {
  const env: Env = options.env ?? process.env;
  const provider = readProvider(env, "AI_PROVIDER", AI_PROVIDERS);
  if (provider === "mock") return new MockAi(options.mock);

  const maxCostUsd = positive(env, "AI_MAX_COST_USD");
  const inputPerMillion = positive(env, "AI_PRICE_INPUT_PER_M");
  const outputPerMillion = positive(env, "AI_PRICE_OUTPUT_PER_M");
  if ((inputPerMillion === undefined) !== (outputPerMillion === undefined)) {
    throw new Error("Set both AI_PRICE_INPUT_PER_M and AI_PRICE_OUTPUT_PER_M, or neither");
  }
  const shared = (modelVariable: string): LlmOptions => {
    const model = env[modelVariable]?.trim();
    return {
      ...options.hosted,
      ...(model && { model }),
      ...(maxCostUsd !== undefined && { maxCostUsd }),
      ...(inputPerMillion !== undefined && outputPerMillion !== undefined && { pricing: { inputPerMillion, outputPerMillion } }),
    };
  };
  if (provider === "claude") return new ClaudeAi({ ...shared("ANTHROPIC_MODEL"), apiKey: required(env, "ANTHROPIC_API_KEY") });
  if (provider === "openai") return new OpenAiAi({ ...shared("OPENAI_MODEL"), apiKey: required(env, "OPENAI_API_KEY") });
  return new GeminiAi({ ...shared("GEMINI_MODEL"), apiKey: required(env, "GEMINI_API_KEY") });
}
