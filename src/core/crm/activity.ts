import type { ActivityReader } from "./run.ts";
import type { Lead, RecordRef } from "./types.ts";

/**
 * When people of the team wrote a note or completed a task for this lead (on the lead, its contact or
 * their deals), oldest first. What the automation does on its own does not count.
 */
export async function teamWork(crm: ActivityReader, lead: Lead): Promise<string[]> {
  const targets: RecordRef[] = [
    { type: "lead", id: lead.id },
    { type: "contact", id: lead.contactId },
    ...(await crm.listDeals({ contactId: lead.contactId })).map((deal) => ({ type: "deal" as const, id: deal.id })),
  ];
  const dates: string[] = [];
  for (const target of targets) {
    for (const note of await crm.listNotes(target)) if (note.authorId) dates.push(note.createdAt);
    for (const task of await crm.listTasks({ target })) if (task.completedAt) dates.push(task.completedAt);
  }
  return dates.sort();
}

/** The last thing the team did for this lead, a booked appointment included. Undefined when there is nothing. */
export async function lastTeamActivity(crm: ActivityReader, lead: Lead): Promise<string | undefined> {
  const dates = await teamWork(crm, lead);
  for (const item of await crm.listAppointments({ contactId: lead.contactId })) dates.push(item.createdAt);
  return dates.sort().at(-1);
}

/** The same without reading notes, which cost one request each: at least this recent, and maybe more. */
export async function knownTeamActivity(crm: ActivityReader, lead: Lead): Promise<string | undefined> {
  return lastTeamActivity({ listDeals: (filter) => crm.listDeals(filter), listTasks: (filter) => crm.listTasks(filter), listAppointments: (filter) => crm.listAppointments(filter), listNotes: () => Promise.resolve([]) }, lead);
}
