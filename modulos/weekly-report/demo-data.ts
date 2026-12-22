/** Two invented weeks of a roofing company, written through the CRM interface like real use would. */
import type { CrmAdapter } from "../../src/core/index.ts";

export interface SeedOptions {
  /** Moves the clock of the mock CRM. */
  setTime: (time: number) => void;
  instantReplyField: string;
  repliedField: string;
}

type Outcome = "won" | "lost" | "open";

interface Story {
  name: string;
  source: string;
  owner: "user_ana" | "user_ben" | "user_carla";
  /** Days after Monday, January 5. Negative is the week before. */
  day: number;
  /** Minutes until the automatic answer. Missing when there was none. */
  auto?: number;
  /** Hours until the salesperson did something. Missing when nobody did. */
  person?: number;
  status: "new" | "contacted" | "qualified" | "unqualified" | "converted";
  deal?: { amount: number; outcome: Outcome; closedDay?: number };
  /** Days after Monday of the salesperson's latest note. */
  touched?: number;
  /** Days after Monday when the person wrote back. */
  repliedDay?: number;
}

const HOUR = 3_600_000;
const MONDAY = Date.parse("2026-01-05T15:00:00Z"); // 9:00 in Chicago

const STORIES: Story[] = [
  // The week before
  { name: "Olivia Brown", source: "Website", owner: "user_ana", day: -7, auto: 2, person: 1, status: "converted", deal: { amount: 6200, outcome: "won", closedDay: -3 } },
  { name: "Mason Clark", source: "Facebook Ads", owner: "user_ben", day: -7, auto: 1, person: 20, status: "converted", deal: { amount: 4100, outcome: "won", closedDay: 1 } },
  { name: "Sophia Reyes", source: "Referral", owner: "user_carla", day: -6, person: 3, status: "converted", deal: { amount: 9800, outcome: "won", closedDay: 2 } },
  { name: "James Young", source: "Google", owner: "user_ana", day: -6, auto: 2, person: 26, status: "qualified", deal: { amount: 3500, outcome: "lost", closedDay: 0 } },
  { name: "Ava Flores", source: "Facebook Ads", owner: "user_ben", day: -5, auto: 2, status: "new" },
  { name: "Noah Kim", source: "Website", owner: "user_carla", day: -4, auto: 1, person: 5, status: "contacted", repliedDay: 3 },
  { name: "Isabella Cruz", source: "Facebook Ads", owner: "user_ben", day: -4, auto: 3, status: "new" },
  { name: "Liam Ortiz", source: "Website", owner: "user_ana", day: -3, auto: 2, person: 2, status: "unqualified" },
  { name: "Mia Novak", source: "Referral", owner: "user_carla", day: -3, person: 4, status: "qualified", touched: 4, deal: { amount: 7400, outcome: "open" } },
  // Last week
  { name: "Emma Davis", source: "Facebook Ads", owner: "user_ana", day: 0, auto: 1, person: 1, status: "converted", deal: { amount: 8600, outcome: "won", closedDay: 4 } },
  { name: "Lucas Moore", source: "Website", owner: "user_ben", day: 0, auto: 2, person: 3, status: "qualified", touched: 4, deal: { amount: 5200, outcome: "open" } },
  { name: "Amelia Hall", source: "Facebook Ads", owner: "user_carla", day: 0, auto: 1, person: 30, status: "contacted", touched: 4 },
  { name: "Ethan Ramos", source: "Google", owner: "user_ana", day: 1, auto: 2, person: 2, status: "qualified", touched: 4, deal: { amount: 4800, outcome: "open" } },
  { name: "Harper Lewis", source: "Facebook Ads", owner: "user_ben", day: 1, auto: 1, status: "new", touched: 4 },
  { name: "Daniel Vega", source: "Referral", owner: "user_ana", day: 1, person: 1, status: "converted", deal: { amount: 11200, outcome: "won", closedDay: 3 } },
  { name: "Ella Sanchez", source: "Website", owner: "user_carla", day: 2, auto: 2, person: 4, status: "qualified", deal: { amount: 2900, outcome: "lost", closedDay: 4 } },
  { name: "Henry Walker", source: "Facebook Ads", owner: "user_ben", day: 2, auto: 2, status: "new" },
  { name: "Grace Nguyen", source: "Website", owner: "user_ana", day: 2, auto: 1, person: 6, status: "contacted", touched: 4 },
  { name: "Jack Turner", source: "Facebook Ads", owner: "user_ben", day: 3, auto: 3, person: 44, status: "contacted", touched: 6 },
  { name: "Lily Adams", source: "Google", owner: "user_carla", day: 3, auto: 1, person: 2, status: "qualified", touched: 4, deal: { amount: 6700, outcome: "open" } },
  { name: "Owen Castillo", source: "Facebook Ads", owner: "user_ana", day: 4, auto: 2, person: 1, status: "contacted", touched: 4 },
  { name: "Chloe Bennett", source: "Website", owner: "user_ben", day: 4, auto: 1, status: "new" },
  { name: "Leo Morales", source: "Facebook Ads", owner: "user_carla", day: 6, status: "new" },
];

export async function seedWeek(crm: CrmAdapter, { setTime, instantReplyField, repliedField }: SeedOptions): Promise<void> {
  const stages = await crm.listStages();
  const stageFor = (outcome: Outcome) =>
    (outcome === "open" ? stages.find((stage) => stage.name === "Proposal") : stages.find((stage) => stage.outcome === outcome))?.id;

  for (const story of STORIES) {
    const created = MONDAY + story.day * 24 * HOUR;
    setTime(created);
    const [firstName = "", lastName = ""] = story.name.split(" ");
    const contact = await crm.createContact({
      firstName,
      lastName,
      email: `${firstName.toLowerCase()}@example.test`,
      source: story.source,
      ownerId: story.owner,
    });
    const lead = await crm.createLead({
      contactId: contact.id,
      source: story.source,
      ownerId: story.owner,
      service: "roof repair",
      customFields: {
        ...(story.auto !== undefined && { [instantReplyField]: new Date(created + story.auto * 60_000).toISOString() }),
      },
    });
    if (story.person !== undefined) {
      setTime(created + story.person * HOUR);
      await crm.createNote({ target: { type: "lead", id: lead.id }, body: "Called and talked about the roof.", authorId: story.owner });
    }
    if (story.touched !== undefined) {
      setTime(MONDAY + story.touched * 24 * HOUR + HOUR);
      await crm.createNote({ target: { type: "lead", id: lead.id }, body: "Checked in with them.", authorId: story.owner });
    }
    if (story.status !== "new") await crm.updateLead(lead.id, { status: story.status });
    if (story.repliedDay !== undefined) {
      await crm.updateLead(lead.id, { customFields: { [repliedField]: new Date(MONDAY + story.repliedDay * 24 * HOUR).toISOString() } });
    }
    if (story.deal) {
      const deal = await crm.createDeal({
        title: `Roof for ${story.name}`,
        contactId: contact.id,
        leadId: lead.id,
        amount: story.deal.amount,
        currency: "USD",
        ownerId: story.owner,
        stageId: stageFor("open"),
      });
      const stageId = stageFor(story.deal.outcome);
      if (story.deal.outcome !== "open" && stageId) {
        setTime(MONDAY + (story.deal.closedDay ?? story.day) * 24 * HOUR + 6 * HOUR);
        await crm.updateDeal(deal.id, { stageId });
      }
    }
  }
}
