/** The AI step: one reminder in the customer's language. What is owed and how to pay are not up to it. */
import {
  draftProblem,
  fillTemplate,
  hasUnknownNumber,
  whatsAppTemplate,
  withTimeout,
  type AiAdapter,
  type ChannelName,
  type Draft,
  type Language,
  type OutgoingMessage,
} from "../../../src/core/index.ts";
import type { CollectionsConfig, Tone } from "./config.ts";

export interface ReminderFacts {
  firstName?: string;
  company: string;
  number: string;
  /** Already formatted, with the currency. */
  balance: string;
  dueDate: string;
}

export interface Reminder {
  message: Omit<OutgoingMessage, "to">;
  writtenBy: "ai" | "template" | "whatsapp_template";
  aiProblem?: string;
}

/** Nothing that sounds like a threat, a new charge or a legal step leaves without a person. */
const THREAT =
  /(?<![\p{L}])(?:lawyer|attorney|legal|court|lawsuit|sue|collections? agency|credit (?:bureau|score|report)|interests?|penalt\p{L}*|late fees?|surcharge|suspend\p{L}*|shut ?off|police|consequences|abogad\p{L}*|demanda\p{L}*|juicio|bur[oó]|historial crediticio|inter[eé]s(?:es)?|recargos?|multas?|penaliza\p{L}*|embarg\p{L}*|suspender\p{L}*|suspenderemos|polic[ií]a|consecuencias)(?![\p{L}])/iu;

export function reminderProblem(draft: Draft, facts: ReminderFacts): string | undefined {
  const all = `${draft.subject ?? ""}\n${draft.body}`;
  if (!draft.body.includes(facts.number)) return "it does not say the invoice number";
  if (!draft.body.includes(facts.balance)) return "it does not say the amount owed";
  if (hasUnknownNumber(all, Object.values(facts) as (string | undefined)[])) return "it has a number that is not on the invoice";
  if (THREAT.test(all)) return "it sounds like a threat or adds a charge";
  return draftProblem(draft.body, [facts.balance, facts.company]);
}

export async function writeReminder(options: {
  ai: AiAdapter;
  config: CollectionsConfig;
  channel: ChannelName;
  tone: Tone;
  language: Language;
  facts: ReminderFacts;
  overdue: boolean;
  /** WhatsApp takes free text only within 24 hours of the customer's last message. */
  whatsAppOpen: boolean;
}): Promise<Reminder> {
  const { ai, config, channel, tone, language, facts, overdue, whatsAppOpen } = options;
  const templates = config.templates[language];
  const context = { ...facts };

  if (channel === "whatsapp" && !whatsAppOpen) {
    const template = overdue ? templates.whatsappOverdue : templates.whatsappBeforeDue;
    return { message: whatsAppTemplate(template, context, language), writtenBy: "whatsapp_template" };
  }

  const fixed = templates[tone];
  const footer = [channel === "email" ? config.paymentInstructions[language] : undefined, templates.alreadyPaid].filter(Boolean).join("\n\n");
  const finish = (body: string, subject: string): Omit<OutgoingMessage, "to"> => ({
    body: `${body}\n\n${footer}`,
    ...(channel === "email" && { subject }),
  });
  let aiProblem: string | undefined;

  if (config.ai.enabled) {
    try {
      const draft = await withTimeout(
        ai.draft({
          purpose: `payment_reminder_${tone}`,
          language,
          channel,
          tone,
          context,
          instructions:
            "A respectful payment reminder. State the invoice number, the amount and the due date exactly as given. No other numbers. No threats, fees, legal steps, discounts or links.",
        }),
        config.ai.timeoutMs,
      );
      aiProblem = reminderProblem(draft, facts);
      if (aiProblem === undefined) {
        return { message: finish(draft.body, draft.subject ?? fillTemplate(fixed.subject, context)), writtenBy: "ai" };
      }
      aiProblem = `the draft was discarded: ${aiProblem}`;
    } catch {
      aiProblem = "the AI did not answer";
    }
  }

  return {
    message: finish(fillTemplate(fixed.body, context), fillTemplate(fixed.subject, context)),
    writtenBy: "template",
    ...(aiProblem !== undefined && { aiProblem }),
  };
}
