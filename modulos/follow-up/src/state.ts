/** Where each lead stands, kept in custom fields of the lead: it survives restarts and the team can see it. */
import type { CustomFieldValue, Lead, LeadStatus } from "../../../src/core/index.ts";

export interface SequenceState {
  /** Status the sequence belongs to. Undefined before the first run. */
  status?: LeadStatus;
  /** When the lead entered that status. */
  since?: string;
  /** Steps already sent or skipped. */
  step: number;
  lastSentAt?: string;
  failures: number;
  stopped?: StopReason;
  /** Start of the idle period already alerted. */
  alerted?: string;
}

export type StopReason = "replied" | "do_not_contact" | "finished";

const FIELDS = {
  status: "follow_up_status",
  since: "follow_up_since",
  step: "follow_up_step",
  lastSentAt: "follow_up_last_sent",
  failures: "follow_up_failures",
  stopped: "follow_up_stopped",
  alerted: "follow_up_alerted",
} as const;

export function readState(lead: Lead): SequenceState {
  const text = (name: string): string | undefined => {
    const value = lead.customFields[name];
    return typeof value === "string" ? value : undefined;
  };
  const count = (name: string): number => {
    const value = lead.customFields[name];
    return typeof value === "number" ? value : 0;
  };
  return {
    status: text(FIELDS.status) as LeadStatus | undefined,
    since: text(FIELDS.since),
    step: count(FIELDS.step),
    lastSentAt: text(FIELDS.lastSentAt),
    failures: count(FIELDS.failures),
    stopped: text(FIELDS.stopped) as StopReason | undefined,
    alerted: text(FIELDS.alerted),
  };
}

/** Custom fields for the given changes. A key set to undefined is cleared. */
export function stateFields(changes: Partial<SequenceState>): Record<string, CustomFieldValue> {
  return Object.fromEntries(
    Object.entries(changes).map(([key, value]) => [FIELDS[key as keyof SequenceState], value ?? null]),
  );
}
