/**
 * What only Acme Roofing asked for. The modules stay as they are, so they can be updated without losing this.
 * Three real cases: a rule when a lead arrives, a webhook of a system that no module knows, and a job of their own.
 */
import { z } from "zod";
import { defineClient, ok } from "../../src/client/index.ts";

export default defineClient({
  extend: ({ crm, alerts, logger, now }) => {
    // 1. A rule: storms are urgent, whatever the score says.
    crm.on("lead.created", async ({ record }) => {
      if (!/\b(?:storm|hail|tornado)\b/i.test(record.message ?? "")) return;
      await crm.createTask({
        title: "Storm damage: call within the hour",
        target: { type: "lead", id: record.id },
        priority: "urgent",
        dueAt: new Date(now().getTime() + 60 * 60_000).toISOString(),
        ...(record.ownerId !== undefined && { assigneeId: record.ownerId }),
      });
    });

    return {
      // 2. Their supplier calls this address when the materials of a job arrive.
      hooks: [
        {
          method: "POST",
          path: "/hooks/acme/materials",
          about: "The supplier says that the materials arrived: `{ dealId, items }`",
          auth: "token",
          run: async (request) => {
            const { dealId, items } = z.object({ dealId: z.string().min(1), items: z.array(z.string().max(200)).max(100) }).parse(request.json());
            await crm.createNote({ target: { type: "deal", id: dealId }, body: `Materials arrived: ${items.join(", ")}` });
            return ok();
          },
        },
      ],
      // 3. Every working day at 16:30, the visits of tomorrow without a phone.
      jobs: [
        {
          name: "acme:visits-without-phone",
          schedule: { at: "16:30", days: [1, 2, 3, 4, 5] },
          run: async () => {
            const from = now();
            const visits = await crm.listAppointments({ from: from.toISOString(), to: new Date(from.getTime() + 36 * 60 * 60_000).toISOString() });
            const contacts = await Promise.all(visits.map((visit) => crm.getContact(visit.contactId)));
            const missing = contacts.filter((contact) => contact.phone === undefined).map((contact) => contact.firstName);
            logger.info("Visits checked", { visits: visits.length, missing: missing.length });
            if (missing.length > 0) await alerts.send({ level: "warning", title: "Visits without a phone", message: missing.join(", ") });
          },
        },
      ],
    };
  },
});
