/** Which contacts look like the same person. Fixed rules: no AI decides who is who. */
import {
  compatibleNames,
  nameParts,
  normalizeEmail,
  normalizePhone,
  similarNames,
  type Contact,
  type Deal,
  type Lead,
  type NameParts,
  type Stage,
} from "../../../src/core/index.ts";
import type { CleanupConfig } from "./config.ts";

export type MatchedOn = "email" | "phone" | "name";

export interface DuplicateGroup {
  id: string;
  /** The first one is kept. */
  contactIds: string[];
  /** `strong` groups are merged on confirmation. `review` ones only when their id is asked for. */
  confidence: "strong" | "review";
  matchedOn: MatchedOn[];
  reason: string;
  /** Values that differ. The one of the first contact stays; the others are written in a note. */
  conflicts: { field: "email" | "phone" | "company"; values: string[] }[];
}

interface Person {
  contact: Contact;
  name: NameParts;
  email?: string;
  phone?: string;
}

export interface History {
  leads: readonly Lead[];
  deals: readonly Deal[];
  stages: readonly Stage[];
}

const person = (contact: Contact, config: CleanupConfig): Person => {
  const email = normalizeEmail(contact.email);
  const phone = normalizePhone(contact.phone, config.phone);
  return { contact, name: nameParts(contact), ...(email !== undefined && { email }), ...(phone !== undefined && { phone }) };
};

interface Match {
  matchedOn: MatchedOn[];
  strong: boolean;
  reason: string;
}

const differ = (a?: string, b?: string): boolean => a !== undefined && b !== undefined && a !== b;

function compare(a: Person, b: Person, config: CleanupConfig): Match | undefined {
  const email = a.email !== undefined && a.email === b.email;
  const phone = a.phone !== undefined && a.phone === b.phone;
  const name = config.duplicates.similarNames && similarNames(a.name, b.name);
  const matchedOn: MatchedOn[] = [...(email ? (["email"] as const) : []), ...(phone ? (["phone"] as const) : []), ...(name ? (["name"] as const) : [])];

  if (!email && !phone) {
    // Two "John Smith" with another email and another phone are two people until someone says otherwise.
    if (!name || (differ(a.email, b.email) && differ(a.phone, b.phone))) return undefined;
    return { matchedOn, strong: false, reason: "Nearly the same name, and nothing else to tell" };
  }

  const what = [email && "email", phone && "phone"].filter(Boolean).join(" and ");
  if (!compatibleNames(a.name, b.name)) return { matchedOn, strong: false, reason: `Same ${what}, different names: may be a family or a company` };
  const shared = email && config.duplicates.roleEmailNames.includes(a.email?.split("@")[0] ?? "");
  if (shared && !phone) return { matchedOn, strong: false, reason: "Same address, but it is a shared mailbox" };
  return { matchedOn, strong: true, reason: `Same ${what}` };
}

/** True when two contacts still look alike. Used to check a plan before applying it. */
export function stillAlike(a: Contact, b: Contact, config: CleanupConfig): boolean {
  return compare(person(a, config), person(b, config), config) !== undefined;
}

const countBy = (records: readonly { contactId: string }[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const { contactId } of records) counts.set(contactId, (counts.get(contactId) ?? 0) + 1);
  return counts;
};

/** The one with sales, then with more history, then with more data, then the oldest. */
function keeper(history: History): (a: Person, b: Person) => number {
  const won = new Set(history.stages.filter((stage) => stage.outcome === "won").map((stage) => stage.id));
  const counts = [countBy(history.deals.filter((deal) => won.has(deal.stageId))), countBy(history.deals), countBy(history.leads)];
  const score = ({ contact }: Person): number[] => [
    ...counts.map((count) => count.get(contact.id) ?? 0),
    [contact.lastName, contact.email, contact.phone, contact.company, contact.ownerId].filter(Boolean).length,
  ];
  return (a, b) => {
    const [first, second] = [score(a), score(b)];
    const index = first.findIndex((value, i) => value !== second[i]);
    return index >= 0 ? (second[index] ?? 0) - (first[index] ?? 0) : a.contact.createdAt.localeCompare(b.contact.createdAt);
  };
}

/**
 * What two nearly equal names have in common, so a thousand people called Maria are not compared with each other:
 * the same words, the same last name and initial, or the same text without one letter.
 */
function nameKeys({ first, last }: NameParts): string[] {
  if (first.length === 0 || last.length === 0) return [];
  const words = [...first, ...last];
  const full = [...words.join(" ")];
  return [
    `w:${[...words].sort().join(" ")}`,
    `l:${last.join(" ")}:${first[0]?.[0] ?? ""}`,
    `t:${full.join("")}`,
    ...full.map((_, index) => `t:${full.toSpliced(index, 1).join("")}`),
  ];
}

/** Pairs worth comparing: they share an email, a phone or nearly all of the name. */
function candidates(people: readonly Person[], byName: boolean): [number, number][] {
  const blocks = new Map<string, number[]>();
  people.forEach(({ email, phone, name }, index) => {
    const keys = [email && `e:${email}`, phone && `p:${phone}`, ...(byName ? nameKeys(name) : [])];
    for (const key of new Set(keys)) {
      if (!key) continue;
      const block = blocks.get(key);
      if (block) block.push(index);
      else blocks.set(key, [index]);
    }
  });
  const pairs = new Map<string, [number, number]>();
  for (const block of blocks.values()) {
    for (const [i, first] of block.entries()) for (const second of block.slice(i + 1)) pairs.set(`${first}-${second}`, [first, second]);
  }
  return [...pairs.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

function conflictsOf(people: readonly Person[]): DuplicateGroup["conflicts"] {
  return (["email", "phone", "company"] as const).flatMap((field) => {
    const values = people.map((item) => (field === "company" ? item.contact.company?.trim() : item[field])).filter((value) => value !== undefined && value !== "");
    const different = [...new Set(values as string[])];
    return different.length > 1 ? [{ field, values: different }] : [];
  });
}

export function findDuplicates(contacts: readonly Contact[], history: History, config: CleanupConfig): DuplicateGroup[] {
  if (!config.duplicates.enabled) return [];
  const people = contacts.map((contact) => person(contact, config));
  const cluster = people.map((_, index) => [index]);
  const found: { pair: [number, number]; match: Match }[] = [];

  for (const [i, j] of candidates(people, config.duplicates.similarNames)) {
    const match = compare(people[i]!, people[j]!, config);
    if (!match) continue;
    found.push({ pair: [i, j], match });
    const [first, second] = [cluster[i]!, cluster[j]!];
    if (!match.strong || first === second) continue;
    // "Laura" matches both "Laura Smith" and "Laura Jones": they must not end up together through her.
    if (!first.every((a) => second.every((b) => compatibleNames(people[a]!.name, people[b]!.name)))) continue;
    first.push(...second);
    for (const index of second) cluster[index] = first;
  }

  const order = keeper(history);
  const groups: Omit<DuplicateGroup, "id">[] = [];
  const build = (members: number[], confidence: DuplicateGroup["confidence"], matches: Match[], reason: string): void => {
    const sorted = members.map((index) => people[index]!).sort(order);
    groups.push({
      contactIds: sorted.map((item) => item.contact.id),
      confidence,
      matchedOn: (["email", "phone", "name"] as const).filter((field) => matches.some((match) => match.matchedOn.includes(field))),
      reason,
      conflicts: conflictsOf(sorted),
    });
  };
  const strongIn = new Map<number[], Match[]>();
  for (const { pair, match } of found) {
    const members = cluster[pair[0]]!;
    if (match.strong && members === cluster[pair[1]]) strongIn.set(members, [...(strongIn.get(members) ?? []), match]);
  }
  for (const members of new Set(cluster)) {
    if (members.length < 2) continue;
    const strong = strongIn.get(members) ?? [];
    build(members, "strong", strong, [...new Set(strong.map((match) => match.reason))].join("; "));
  }
  const reviewed = new Set<string>();
  for (const { pair, match } of found) {
    const [first, second] = [cluster[pair[0]]!, cluster[pair[1]]!];
    if (first === second) continue;
    // One question per pair of groups, about the contacts that would be kept.
    const heads = [first, second].map((members) => [...members].sort((a, b) => order(people[a]!, people[b]!))[0]!).sort((a, b) => a - b);
    const key = heads.join("-");
    if (reviewed.has(key)) continue;
    reviewed.add(key);
    build(heads, "review", [match], match.reason);
  }
  return groups.map((group, index) => ({ id: `dup-${index + 1}`, ...group }));
}
