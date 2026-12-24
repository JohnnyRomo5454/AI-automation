/**
 * The numbers of the report, read from the CRM. No AI here: every figure is counted.
 * Amounts are kept per currency and never added together.
 */
import {
  CrmRun,
  INSTANT_REPLY_AT_FIELD,
  knownTeamActivity,
  lastReplyAt,
  lastTeamActivity,
  startOfDay,
  teamWork,
  type ActivityReader,
  type Contact,
  type CrmAdapter,
  type Deal,
  type Lead,
  type Stage,
  type User,
} from "../../../src/core/index.ts";
import type { WeeklyReportConfig } from "./config.ts";

export interface Money {
  currency: string;
  amount: number;
}

export interface SourceCount {
  source: string;
  count: number;
  previous: number;
}

export type FunnelStep = "new" | "contacted" | "qualified" | "deal" | "won";

export interface TeamRow {
  /** Null for what has no owner. */
  userId: string | null;
  name: string;
  newLeads: number;
  won: number;
  wonAmounts: Money[];
  lost: number;
  openDeals: number;
  forgotten: number;
  /** Median minutes until this person first did something on a new lead. */
  responseMinutes: number | null;
}

export interface ForgottenLead {
  leadId: string;
  name: string;
  owner: string | null;
  idleDays: number;
  /** They answered and nobody has replied. */
  waiting: boolean;
}

export interface Metrics {
  /** ISO 8601. `to` is exclusive. */
  period: { from: string; to: string; previousFrom: string };
  leads: { total: number; previous: number; bySource: SourceCount[] };
  response: {
    answered: number;
    unanswered: number;
    /** Until the first answer, automatic or by a person. */
    medianMinutes: number | null;
    /** Until a person did something. */
    personMedianMinutes: number | null;
  };
  funnel: { days: number; steps: { step: FunnelStep; count: number; fromPrevious: number | null }[] };
  /** Deals open right now. */
  pipeline: { stage: string; count: number; amounts: Money[] }[];
  won: { count: number; previous: number; amounts: Money[]; previousAmounts: Money[] };
  lost: { count: number; previous: number; amounts: Money[] };
  team: TeamRow[];
  forgotten: { total: number; waiting: number; leads: ForgottenLead[] };
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const OPEN_LEAD: readonly Lead["status"][] = ["new", "contacted", "qualified"];

export function sumByCurrency(deals: readonly Deal[]): Money[] {
  const totals = new Map<string, number>();
  for (const deal of deals) totals.set(deal.currency, (totals.get(deal.currency) ?? 0) + deal.amount);
  return [...totals]
    .map(([currency, amount]) => ({ currency, amount: Math.round(amount * 100) / 100 }))
    .sort((a, b) => b.amount - a.amount);
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? 0) + upper) / 2;
}

/** The last `periodDays` full days, and the same length before them. */
export function periodFor(now: Date, config: Pick<WeeklyReportConfig, "periodDays" | "timezone">) {
  const to = startOfDay(now, config.timezone);
  // Noon keeps the right day when a daylight saving change falls in between.
  const back = (days: number) => startOfDay(new Date(to.getTime() - days * DAY + 12 * HOUR), config.timezone);
  return { from: back(config.periodDays), to, previousFrom: back(config.periodDays * 2) };
}

const within = (iso: string | undefined, from: Date, to: Date): boolean => {
  const time = iso === undefined ? NaN : Date.parse(iso);
  return time >= from.getTime() && time < to.getTime();
};

const fullName = (contact: Contact | undefined): string =>
  [contact?.firstName, contact?.lastName].filter(Boolean).join(" ") || "Unknown";

interface Data {
  contacts: Map<string, Contact>;
  leads: Lead[];
  deals: Deal[];
  stages: Map<string, Stage>;
  users: User[];
}

async function load(crm: CrmAdapter): Promise<Data> {
  const [contacts, leads, deals, stages, users] = await Promise.all([
    crm.listContacts(),
    crm.listLeads(),
    crm.listDeals(),
    crm.listStages(),
    crm.listUsers(),
  ]);
  return {
    contacts: new Map(contacts.map((contact) => [contact.id, contact])),
    leads,
    deals,
    stages: new Map(stages.map((stage) => [stage.id, stage])),
    users,
  };
}

const sourceOf = (lead: Lead, data: Data): string =>
  lead.source ?? data.contacts.get(lead.contactId)?.source ?? "unknown";

function bySource(current: readonly Lead[], previous: readonly Lead[], data: Data): SourceCount[] {
  const counts = new Map<string, SourceCount>();
  const row = (source: string) => {
    const found = counts.get(source) ?? { source, count: 0, previous: 0 };
    counts.set(source, found);
    return found;
  };
  for (const lead of current) row(sourceOf(lead, data)).count += 1;
  for (const lead of previous) row(sourceOf(lead, data)).previous += 1;
  return [...counts.values()].sort((a, b) => b.count - a.count || b.previous - a.previous || a.source.localeCompare(b.source));
}

/** Minutes from the lead coming in until the automatic answer and until a person acted. */
async function responseTimes(crm: ActivityReader, lead: Lead, now: Date): Promise<{ first?: number; person?: number }> {
  const created = Date.parse(lead.createdAt);
  const minutes = (iso: string | undefined): number | undefined => {
    const time = iso === undefined ? NaN : Date.parse(iso);
    return time >= created && time <= now.getTime() ? (time - created) / 60_000 : undefined;
  };
  const automatic = lead.customFields[INSTANT_REPLY_AT_FIELD];
  const auto = minutes(typeof automatic === "string" ? automatic : undefined);
  const person = minutes((await teamWork(crm, lead)).find((date) => Date.parse(date) >= created));
  const first = Math.min(auto ?? Infinity, person ?? Infinity);
  return { ...(first !== Infinity && { first }), ...(person !== undefined && { person }) };
}

/** The deals that came out of this lead. */
const dealsOf = (lead: Lead, data: Data): Deal[] =>
  data.deals.filter(
    (deal) =>
      deal.leadId === lead.id ||
      (deal.leadId === undefined && deal.contactId === lead.contactId && deal.createdAt >= lead.createdAt),
  );

/** Each step includes the ones after it, so the numbers only go down. */
function funnel(leads: readonly Lead[], data: Data): Metrics["funnel"]["steps"] {
  const counts: Record<FunnelStep, number> = { new: 0, contacted: 0, qualified: 0, deal: 0, won: 0 };
  for (const lead of leads) {
    const deals = dealsOf(lead, data);
    const hasDeal = deals.length > 0;
    counts.new += 1;
    if (hasDeal || lead.status !== "new") counts.contacted += 1;
    if (hasDeal || lead.status === "qualified" || lead.status === "converted") counts.qualified += 1;
    if (hasDeal) counts.deal += 1;
    if (deals.some((deal) => data.stages.get(deal.stageId)?.outcome === "won")) counts.won += 1;
  }
  const steps: FunnelStep[] = ["new", "contacted", "qualified", "deal", "won"];
  return steps.map((step, index) => {
    const before = steps[index - 1];
    return {
      step,
      count: counts[step],
      fromPrevious: before === undefined || counts[before] === 0 ? null : Math.round((counts[step] / counts[before]) * 100),
    };
  });
}

async function forgottenLeads(
  crm: ActivityReader,
  data: Data,
  config: WeeklyReportConfig,
  now: Date,
): Promise<(ForgottenLead & { ownerId?: string; idle: number })[]> {
  const { idleDays, replyHours } = config.forgotten;
  const upcoming = new Set(
    (await crm.listAppointments({ from: now.toISOString() }))
      .filter((item) => item.status === "scheduled" || item.status === "confirmed")
      .map((item) => item.contactId),
  );
  const found: (ForgottenLead & { ownerId?: string; idle: number })[] = [];
  for (const lead of data.leads) {
    const contact = data.contacts.get(lead.contactId);
    if (!OPEN_LEAD.includes(lead.status) || contact?.doNotContact || upcoming.has(lead.contactId)) continue;
    // Every deal already won or lost: there is nothing left to chase.
    const deals = dealsOf(lead, data);
    if (deals.length > 0 && deals.every((deal) => (data.stages.get(deal.stageId)?.outcome ?? "open") !== "open")) continue;
    const replied = Date.parse(lastReplyAt(lead) ?? "");
    // Notes cost a request each, and here they are not needed: somebody was on it these days.
    const known = Date.parse((await knownTeamActivity(crm, lead)) ?? "");
    if (now.getTime() - Math.max(known || 0, Date.parse(lead.createdAt)) < idleDays * DAY && !(replied > (known || Date.parse(lead.createdAt)))) continue;
    const touched = Date.parse((await lastTeamActivity(crm, lead)) ?? lead.createdAt);
    const waiting = replied > touched && now.getTime() - replied >= replyHours * HOUR;
    const idle = now.getTime() - Math.max(touched, Date.parse(lead.createdAt));
    if (!waiting && idle < idleDays * DAY) continue;
    const owner = data.users.find((user) => user.id === lead.ownerId);
    found.push({
      leadId: lead.id,
      name: fullName(contact),
      owner: owner?.name ?? null,
      ...(owner && { ownerId: owner.id }),
      idleDays: Math.floor(idle / DAY),
      idle,
      waiting,
    });
  }
  return found.sort((a, b) => Number(b.waiting) - Number(a.waiting) || b.idle - a.idle);
}

export async function computeMetrics(crm: CrmAdapter, config: WeeklyReportConfig, now: Date): Promise<Metrics> {
  const data = await load(crm);
  const run = new CrmRun(crm);
  const { from, to, previousFrom } = periodFor(now, config);

  const newLeads = data.leads.filter((lead) => within(lead.createdAt, from, to));
  const previousLeads = data.leads.filter((lead) => within(lead.createdAt, previousFrom, from));

  const times: { ownerId?: string; first?: number; person?: number }[] = [];
  for (const lead of newLeads) {
    times.push({ ...(lead.ownerId !== undefined && { ownerId: lead.ownerId }), ...(await responseTimes(run, lead, now)) });
  }
  const defined = (values: (number | undefined)[]) => values.filter((value): value is number => value !== undefined);
  const firsts = defined(times.map((time) => time.first));

  const outcome = (deal: Deal) => data.stages.get(deal.stageId)?.outcome ?? "open";
  const closed = (kind: "won" | "lost", start: Date, end: Date) =>
    data.deals.filter((deal) => outcome(deal) === kind && within(deal.closedAt, start, end));
  const won = closed("won", from, to);
  const lost = closed("lost", from, to);
  const previousWon = closed("won", previousFrom, from);
  const open = data.deals.filter((deal) => outcome(deal) === "open");

  const forgotten = await forgottenLeads(run, data, config, now);
  const cohortFrom = new Date(to.getTime() - config.funnelDays * DAY);

  const teamRow = (userId: string | null, name: string): TeamRow => {
    const mine = <T extends { ownerId?: string }>(items: readonly T[]) =>
      items.filter((item) => (item.ownerId ?? null) === userId);
    const theirWon = mine(won);
    return {
      userId,
      name,
      newLeads: mine(newLeads).length,
      won: theirWon.length,
      wonAmounts: sumByCurrency(theirWon),
      lost: mine(lost).length,
      openDeals: mine(open).length,
      forgotten: mine(forgotten).length,
      responseMinutes: median(defined(mine(times).map((time) => time.person))),
    };
  };
  const busy = (row: TeamRow) => row.newLeads + row.won + row.lost + row.openDeals + row.forgotten > 0;
  const team = [
    ...data.users.map((user) => ({ user, row: teamRow(user.id, user.name) })),
  ]
    // Reps are always listed: a zero is information. Others only when something is theirs.
    .filter(({ user, row }) => busy(row) || (user.role === "rep" && user.active))
    .map(({ row }) => row)
    .sort((a, b) => b.won - a.won || b.newLeads - a.newLeads || a.name.localeCompare(b.name));
  const unassigned = teamRow(null, "Unassigned");
  if (busy(unassigned)) team.push(unassigned);

  return {
    period: { from: from.toISOString(), to: to.toISOString(), previousFrom: previousFrom.toISOString() },
    leads: { total: newLeads.length, previous: previousLeads.length, bySource: bySource(newLeads, previousLeads, data) },
    response: {
      answered: firsts.length,
      unanswered: newLeads.length - firsts.length,
      medianMinutes: median(firsts),
      personMedianMinutes: median(defined(times.map((time) => time.person))),
    },
    funnel: { days: config.funnelDays, steps: funnel(data.leads.filter((lead) => within(lead.createdAt, cohortFrom, to)), data) },
    pipeline: [...data.stages.values()]
      .filter((stage) => stage.outcome === "open")
      .sort((a, b) => a.order - b.order)
      .map((stage) => {
        const deals = open.filter((deal) => deal.stageId === stage.id);
        return { stage: stage.name, count: deals.length, amounts: sumByCurrency(deals) };
      }),
    won: {
      count: won.length,
      previous: previousWon.length,
      amounts: sumByCurrency(won),
      previousAmounts: sumByCurrency(previousWon),
    },
    lost: { count: lost.length, previous: closed("lost", previousFrom, from).length, amounts: sumByCurrency(lost) },
    team,
    forgotten: {
      total: forgotten.length,
      waiting: forgotten.filter((lead) => lead.waiting).length,
      leads: forgotten
        .slice(0, config.forgotten.max)
        .map(({ leadId, name, owner, idleDays, waiting }) => ({ leadId, name, owner, idleDays, waiting })),
    },
  };
}
