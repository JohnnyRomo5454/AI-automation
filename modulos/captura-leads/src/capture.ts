import { createHash } from "node:crypto";
import type { AiAdapter } from "../../../src/core/ai/index.js";
import {
  fullName, type Contact, type ContactPatch, type CrmAdapter, type Lead, type LeadScore, type User,
} from "../../../src/core/crm/index.js";
import {
  MemoryStore, RoundRobin, silentLogger, TaskQueue, type AlertChannel, type Logger, type StateStore,
} from "../../../src/core/utils/index.js";
import type { CaptureConfig } from "./config.js";
import type { InboundLead } from "./inbound.js";

export interface CaptureDeps {
  crm: CrmAdapter;
  config: CaptureConfig;
  ai?: AiAdapter;
  alerts?: AlertChannel;
  /** Remembers handled submissions and turns. Use a persistent one in production. */
  store?: StateStore;
  logger?: Logger;
  now?: () => Date;
}

export interface Score {
  value: LeadScore;
  confidence: number;
  reason: string;
  needsReview: boolean;
}

export type CaptureResult =
  | { outcome: "duplicate"; leadId: string }
  | {
      /** `added_to_open_lead`: the person already had an open lead. */
      outcome: "created" | "added_to_open_lead";
      leadId: string;
      contactId: string;
      contactIsNew: boolean;
      owner: User | null;
      score: Score | null;
    };

interface Saved { contact: Contact; contactIsNew: boolean; lead: Lead; leadIsNew: boolean; owner: User | null }

export class LeadCapture {
  private readonly crm: CrmAdapter;
  private readonly config: CaptureConfig;
  private readonly store: StateStore;
  private readonly log: Logger;
  private readonly now: () => Date;
  private readonly turns: RoundRobin;
  /** Saving goes one by one, so two copies arriving together cannot both be "new". */
  private readonly saving = new TaskQueue(1);

  constructor(private readonly deps: CaptureDeps) {
    this.crm = deps.crm;
    this.config = deps.config;
    this.store = deps.store ?? new MemoryStore();
    this.log = (deps.logger ?? silentLogger).child("lead-capture");
    this.now = deps.now ?? (() => new Date());
    this.turns = new RoundRobin(this.store, "lead-capture:turns");
  }

  async capture(inbound: InboundLead): Promise<CaptureResult> {
    const saved = await this.saving.add(() => this.save(inbound));
    if (typeof saved === "string") {
      this.log.info("Duplicate ignored", { leadId: saved, source: inbound.source });
      return { outcome: "duplicate", leadId: saved };
    }

    // From here on the lead is safe in the CRM. Nothing below may lose it.
    const { contact, contactIsNew, lead, leadIsNew, owner } = saved;
    const score = await this.score(inbound);
    // A vague second message must not cool down someone who already asked for a quote.
    if (score && RANK[score.value] > (lead.score ? RANK[lead.score] : -1)) await this.attempt("save the score", () => this.crm.updateLead(lead.id, { score: score.value }));
    await this.attempt("add the note", () =>
      this.crm.addNote({ about: { type: "lead", id: lead.id }, body: describe(inbound, contact, score) }),
    );
    if (score && this.config.alertOnScores.includes(score.value)) await this.alert(contact, lead, owner, score);

    this.log.info("Lead captured", { leadId: lead.id, contactIsNew, leadIsNew, ownerId: owner?.id, score: score?.value });
    return {
      outcome: leadIsNew ? "created" : "added_to_open_lead",
      leadId: lead.id, contactId: contact.id, contactIsNew, owner, score,
    };
  }

  /** Returns the existing lead id when this submission was already handled. */
  private async save(inbound: InboundLead): Promise<Saved | string> {
    const key = submissionKey(inbound);
    const seen = await this.store.get<{ leadId: string; at: number }>(key);
    const windowMs = this.config.resendWindowMinutes * 60_000;
    if (seen && (inbound.externalId || this.now().getTime() - seen.at < windowMs)) return seen.leadId;

    const existing = await this.crm.findContact({ email: inbound.email, phone: inbound.phone });
    const openLead = existing && this.config.reuseOpenLead ? await this.findOpenLead(existing.id) : undefined;
    const owner = await this.pickOwner(openLead?.ownerId ?? existing?.ownerId);
    const contact = existing ? await this.fillGaps(existing, inbound, owner) : await this.createContact(inbound, owner);

    let lead = openLead;
    if (!lead) {
      lead = await this.crm.createLead({
        contactId: contact.id, source: inbound.source, message: inbound.message, ownerId: owner?.id,
        customFields: inbound.answers,
      });
    } else if (owner && lead.ownerId !== owner.id) {
      lead = await this.crm.updateLead(lead.id, { ownerId: owner.id });
    }
    await this.store.set(key, { leadId: lead.id, at: this.now().getTime() });
    return { contact, contactIsNew: !existing, lead, leadIsNew: !openLead, owner };
  }

  private async findOpenLead(contactId: string): Promise<Lead | undefined> {
    const open = await this.crm.listLeads({ contactId, status: ["new", "contacted", "qualified"] });
    return open.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  }

  private createContact(inbound: InboundLead, owner: User | null): Promise<Contact> {
    const { firstName, lastName, email, phone, company } = inbound;
    return this.crm.createContact({ firstName, lastName, email, phone, company, ownerId: owner?.id });
  }

  /** What the team already wrote in the CRM is never overwritten by a form. */
  private async fillGaps(contact: Contact, inbound: InboundLead, owner: User | null): Promise<Contact> {
    const patch: ContactPatch = {};
    for (const key of ["firstName", "lastName", "email", "phone", "company"] as const) {
      if (!contact[key] && inbound[key]) patch[key] = inbound[key];
    }
    if (owner && contact.ownerId !== owner.id) patch.ownerId = owner.id;
    return Object.keys(patch).length > 0 ? this.crm.updateContact(contact.id, patch) : contact;
  }

  /** Whoever already works with the contact keeps it. Otherwise, the next in turn. */
  private async pickOwner(currentId: string | undefined): Promise<User | null> {
    const active = (await this.crm.listUsers()).filter((user) => user.active);
    const current = active.find((user) => user.id === currentId);
    if (current) return current;
    const { team } = this.config;
    const candidates = team.length > 0 ? team.filter((id) => active.some((u) => u.id === id)) : active.map((u) => u.id);
    const nextId = await this.turns.next(candidates);
    if (!nextId) this.log.warn("Nobody is available, the lead has no owner");
    return active.find((user) => user.id === nextId) ?? null;
  }

  private async score(inbound: InboundLead): Promise<Score | null> {
    const { ai, config } = this.deps;
    const text = [inbound.message, ...Object.entries(inbound.answers).map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join("\n");
    if (!ai || !config.ai.enabled || !text) return null;
    try {
      const result = await ai.classify({
        text,
        labels: [
          { name: "hot", description: "Wants to buy now" },
          { name: "warm", description: "Interested, no date yet" },
          { name: "cold", description: "No intention to buy" },
        ],
        fallback: "warm",
        instructions: config.ai.instructions,
      });
      const needsReview = result.confidence < config.ai.minConfidence;
      return { ...result, value: needsReview ? "warm" : (result.label as LeadScore), needsReview };
    } catch (error) {
      this.log.error("AI scoring failed, the lead stays without a score", { error });
      return null;
    }
  }

  private async alert(contact: Contact, lead: Lead, owner: User | null, score: Score): Promise<void> {
    const { alerts } = this.deps;
    if (!alerts) return;
    await this.attempt("send the alert", () =>
      alerts.send({
        level: score.value === "hot" ? "warning" : "info",
        title: `${score.value.toUpperCase()} lead: ${fullName(contact) || contact.email || contact.phone}`,
        message: `${lead.message ?? "No message"} · ${contact.phone ?? contact.email}`,
        recipientId: owner?.id,
        context: { leadId: lead.id },
      }),
    );
  }

  private async attempt(what: string, action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (error) {
      this.log.error(`Could not ${what}; the lead itself is saved`, { error });
    }
  }
}

const RANK: Record<LeadScore, number> = { cold: 0, warm: 1, hot: 2 };

function submissionKey(inbound: InboundLead): string {
  if (inbound.externalId) return `lead-capture:${inbound.source}:id:${inbound.externalId}`;
  const content = JSON.stringify([inbound.email, inbound.phone, inbound.message, inbound.answers]);
  return `lead-capture:${inbound.source}:hash:${createHash("sha256").update(content).digest("hex")}`;
}

function describe(inbound: InboundLead, contact: Contact, score: Score | null): string {
  const lines = [`New inquiry from ${inbound.source === "web_form" ? "the web form" : "Facebook Lead Ads"}`];
  if (inbound.message) lines.push(`Message: ${inbound.message}`);
  for (const [key, value] of Object.entries(inbound.answers)) lines.push(`${key}: ${value}`);
  // The contact keeps its data, but the new detail must not get lost.
  for (const key of ["email", "phone"] as const) {
    if (inbound[key] && contact[key] !== inbound[key]) lines.push(`Gave a different ${key}: ${inbound[key]}`);
  }
  if (score) {
    lines.push(`AI score: ${score.value} (${Math.round(score.confidence * 100)}% sure). ${score.reason}.`);
    if (score.needsReview) lines.push("The AI was not sure. Please check the score.");
  }
  return lines.join("\n");
}
