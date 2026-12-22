import { z } from "zod";

const fieldMap = (defaults: Record<string, string>) =>
  z.strictObject({
    firstName: z.string().default(defaults.firstName!),
    lastName: z.string().default(defaults.lastName!),
    fullName: z.string().default(defaults.fullName!),
    email: z.string().default(defaults.email!),
    phone: z.string().default(defaults.phone!),
    company: z.string().default(defaults.company!),
    message: z.string().default(defaults.message!),
    /** Unique id of the submission, if the form sends one. */
    submissionId: z.string().default("submission_id"),
  });

export const configSchema = z.strictObject({
  /** Users who take turns. Empty means every active user. */
  team: z.array(z.string()).default([]),
  defaultCountryCode: z.string().regex(/^\d{1,3}$/).default("1"),
  nationalPhoneLength: z.number().int().min(6).max(12).default(10),
  webForm: z
    .strictObject({
      fields: fieldMap({
        firstName: "first_name", lastName: "last_name", fullName: "name", email: "email", phone: "phone",
        company: "company", message: "message",
      }).prefault({}),
      /** Hidden field. People never see it, so only bots fill it in. */
      honeypotField: z.string().default("website_url"),
    })
    .prefault({}),
  facebook: z
    .strictObject({
      fields: fieldMap({
        firstName: "first_name", lastName: "last_name", fullName: "full_name", email: "email",
        phone: "phone_number", company: "company_name", message: "what_do_you_need",
      }).prefault({}),
    })
    .prefault({}),
  /** The same person sending the same message again within this time counts once. */
  resendWindowMinutes: z.number().min(0).default(10),
  /** If the contact already has an open lead, add to it instead of opening another. */
  reuseOpenLead: z.boolean().default(true),
  ai: z
    .strictObject({
      enabled: z.boolean().default(true),
      /** Below this, the score is saved as warm and marked for a person to check. */
      minConfidence: z.number().min(0).max(1).default(0.6),
      instructions: z.string().default(""),
    })
    .prefault({}),
  alertOnScores: z.array(z.enum(["hot", "warm", "cold"])).default(["hot"]),
});

export type CaptureConfig = z.output<typeof configSchema>;
export type FieldMap = CaptureConfig["webForm"]["fields"];
