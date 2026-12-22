/** Kept in custom fields of the lead: it survives restarts and the team can see it. */
import type { CustomFieldValue, Lead } from "../../../src/core/index.ts";
import { OBJECTIONS, type Objection } from "./config.ts";

export interface ReactivationState {
  sentAt?: string;
  channel?: string;
  objection?: Objection;
  repliedAt?: string;
  optedOutAt?: string;
  failures: number;
}

const FIELDS = {
  sentAt: "reactivation_sent_at",
  channel: "reactivation_channel",
  objection: "reactivation_objection",
  repliedAt: "reactivation_replied_at",
  optedOutAt: "reactivation_opted_out_at",
  failures: "reactivation_failures",
} as const;

export function readState(lead: Lead): ReactivationState {
  const text = (name: string): string | undefined => {
    const value = lead.customFields[name];
    return typeof value === "string" ? value : undefined;
  };
  const failures = lead.customFields[FIELDS.failures];
  return {
    sentAt: text(FIELDS.sentAt),
    channel: text(FIELDS.channel),
    objection: OBJECTIONS.find((item) => item === text(FIELDS.objection)),
    repliedAt: text(FIELDS.repliedAt),
    optedOutAt: text(FIELDS.optedOutAt),
    failures: typeof failures === "number" ? failures : 0,
  };
}

/** Custom fields for the given changes. A key set to undefined is cleared. */
export const stateFields = (changes: Partial<ReactivationState>): Record<string, CustomFieldValue> =>
  Object.fromEntries(Object.entries(changes).map(([key, value]) => [FIELDS[key as keyof ReactivationState], value ?? null]));
