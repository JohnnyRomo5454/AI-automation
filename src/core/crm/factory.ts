import type { CrmAdapter } from "./adapter.js";
import { MockCrm } from "./mock.js";

/** Picks the CRM from `CRM_PROVIDER`. Real adapters are added here in Phase 4. */
export function createCrm(env: Record<string, string | undefined> = process.env): CrmAdapter {
  const provider = env.CRM_PROVIDER?.trim() || "mock";
  if (provider === "mock") return new MockCrm();
  throw new Error(`CRM_PROVIDER "${provider}" is not available yet. Use "mock".`);
}
