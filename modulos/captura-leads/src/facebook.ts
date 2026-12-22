import { createHmac, timingSafeEqual } from "node:crypto";
import { HttpError, retry, type RetryOptions } from "../../../src/core/utils/index.js";
import type { FacebookLead } from "./inbound.js";

/**
 * Facebook only sends the lead id in the webhook; the answers are read with a
 * second call. [VERIFICAR] The shapes here come from general knowledge of the
 * Graph API: check them against the official docs before connecting a real page.
 */
export interface FacebookLeadSource {
  getLead(leadgenId: string): Promise<FacebookLead>;
}

/** Lead ids inside a webhook call. One call can bring several. */
export function leadgenIds(payload: unknown): string[] {
  const { object, entry } = (payload ?? {}) as {
    object?: unknown;
    entry?: { changes?: { field?: unknown; value?: { leadgen_id?: string | number } }[] }[];
  };
  if (object !== "page" || !Array.isArray(entry)) return [];
  return entry
    .flatMap((item) => item.changes ?? [])
    .filter((change) => change.field === "leadgen" && change.value?.leadgen_id !== undefined)
    .map((change) => String(change.value!.leadgen_id));
}

/** Checks that the call really comes from Facebook. `rawBody` must be the exact bytes received. */
export function isValidSignature(rawBody: string, header: string | undefined, appSecret: string): boolean {
  const expected = Buffer.from(`sha256=${createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex")}`);
  const received = Buffer.from(header ?? "");
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export interface GraphLeadSourceOptions {
  accessToken: string;
  /** Example: "v21.0". [VERIFICAR] Use the version enabled in the client's app. */
  apiVersion: string;
  fetch?: typeof fetch;
  retry?: RetryOptions;
}

export class GraphLeadSource implements FacebookLeadSource {
  constructor(private readonly options: GraphLeadSourceOptions) {}

  getLead(leadgenId: string): Promise<FacebookLead> {
    const { accessToken, apiVersion, fetch: request = fetch } = this.options;
    return retry(async () => {
      const response = await request(`https://graph.facebook.com/${apiVersion}/${encodeURIComponent(leadgenId)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new HttpError(response.status, `Facebook answered ${response.status} for lead ${leadgenId}`);
      return (await response.json()) as FacebookLead;
    }, this.options.retry);
  }
}

/** Offline source for demos and tests. */
export class MockFacebookLeadSource implements FacebookLeadSource {
  constructor(private readonly leads: readonly FacebookLead[]) {}
  async getLead(leadgenId: string): Promise<FacebookLead> {
    const lead = this.leads.find((l) => l.id === leadgenId);
    if (!lead) throw new HttpError(404, `Unknown lead ${leadgenId}`);
    return structuredClone(lead);
  }
}
