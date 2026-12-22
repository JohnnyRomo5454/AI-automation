import { MockAi, type AiAdapter, type MockAiOptions } from "./ai/index.ts";
import { MockCrm, type CrmAdapter, type MockCrmOptions } from "./crm/index.ts";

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

/** Empty or missing means mock: nothing connects to a real account by accident. */
function readProvider<P extends string>(env: Env, variable: string, known: readonly P[]): P | "mock" {
  const value = env[variable]?.trim().toLowerCase();
  if (!value) return "mock";
  const provider = known.find((item) => item === value);
  if (provider === undefined) throw new Error(`Unknown ${variable} "${value}". Use one of: ${known.join(", ")}`);
  return provider;
}

/** Builds the adapter named in CRM_PROVIDER. */
export function createCrm(options: FactoryOptions<MockCrmOptions> = {}): CrmAdapter {
  const provider = readProvider(options.env ?? process.env, "CRM_PROVIDER", CRM_PROVIDERS);
  if (provider === "mock") return new MockCrm(options.mock);
  throw new Error(`CRM adapter "${provider}" is not implemented yet`);
}

/** Builds the adapter named in AI_PROVIDER. */
export function createAi(options: FactoryOptions<MockAiOptions> = {}): AiAdapter {
  const provider = readProvider(options.env ?? process.env, "AI_PROVIDER", AI_PROVIDERS);
  if (provider === "mock") return new MockAi(options.mock);
  throw new Error(`AI adapter "${provider}" is not implemented yet`);
}
