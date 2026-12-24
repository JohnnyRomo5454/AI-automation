export const MODULE_NAMES = [
  "lead-capture",
  "instant-reply",
  "follow-up",
  "appointments",
  "weekly-report",
  "payment-verification",
  "deal-to-invoice",
  "collections",
  "staff-hours",
  "ai-lead-agent",
  "whatsapp-ai-bot",
  "crm-cleanup",
  "cold-reactivation",
  "google-reviews",
  "conversation-summaries",
] as const;
export type ModuleName = (typeof MODULE_NAMES)[number];
