import { normalizeEmail, normalizePhone } from "../../../src/core/crm/index.js";
import type { CaptureConfig, FieldMap } from "./config.js";

/** A lead after cleaning, whatever its source. Has an email, a phone or both. */
export interface InboundLead {
  source: "web_form" | "facebook_lead_ads";
  /** Id given by the source. The same id is never processed twice. */
  externalId?: string;
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  company?: string;
  message?: string;
  /** Any other answer in the form. */
  answers: Record<string, string>;
}

export type ParseResult =
  | { ok: true; lead: InboundLead }
  | { ok: false; reason: "spam" | "invalid"; detail: string };

type Raw = Record<string, unknown>;

export function parseWebForm(body: unknown, config: CaptureConfig): ParseResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, reason: "invalid", detail: "The form body must be an object" };
  }
  const raw = body as Raw;
  if (text(raw[config.webForm.honeypotField])) {
    return { ok: false, reason: "spam", detail: `Hidden field "${config.webForm.honeypotField}" was filled in` };
  }
  return clean("web_form", raw, config.webForm.fields, config, [config.webForm.honeypotField]);
}

/** Lead as returned by the Graph API for a leadgen id. [VERIFICAR] against the official docs. */
export interface FacebookLead {
  id: string;
  created_time: string;
  form_id?: string;
  ad_id?: string;
  field_data: { name: string; values: string[] }[];
}

export function parseFacebookLead(lead: FacebookLead, config: CaptureConfig): ParseResult {
  const raw: Raw = Object.fromEntries(lead.field_data.map((field) => [field.name, field.values.join(", ")]));
  const result = clean("facebook_lead_ads", raw, config.facebook.fields, config);
  if (!result.ok) return result;
  const answers = { ...result.lead.answers };
  if (lead.form_id) answers.facebook_form_id = lead.form_id;
  if (lead.ad_id) answers.facebook_ad_id = lead.ad_id;
  return { ok: true, lead: { ...result.lead, externalId: lead.id, answers } };
}

function clean(
  source: InboundLead["source"],
  raw: Raw,
  fields: FieldMap,
  config: CaptureConfig,
  ignore: readonly string[] = [],
): ParseResult {
  const email = normalizeEmail(text(raw[fields.email]));
  const phone = normalizePhone(text(raw[fields.phone]), {
    defaultCountryCode: config.defaultCountryCode,
    nationalLength: config.nationalPhoneLength,
  });
  if (!email && !phone) return { ok: false, reason: "invalid", detail: "No valid email or phone to answer to" };

  const [first = "", ...rest] = text(raw[fields.fullName]).split(" ");
  const known = new Set([...Object.values(fields), ...ignore]);
  const answers: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) if (!known.has(key) && text(value)) answers[key] = text(value);
  // A typo in one of the two should not be lost: a person may still be able to read it.
  if (!email && text(raw[fields.email])) answers.unreadable_email = text(raw[fields.email]);
  if (!phone && text(raw[fields.phone])) answers.unreadable_phone = text(raw[fields.phone]);

  return {
    ok: true,
    lead: {
      source,
      externalId: text(raw[fields.submissionId]) || undefined,
      firstName: properCase(text(raw[fields.firstName]) || first),
      lastName: properCase(text(raw[fields.lastName]) || rest.join(" ")),
      email,
      phone,
      company: text(raw[fields.company]) || undefined,
      message: text(raw[fields.message], 5000) || undefined,
      answers,
    },
  };
}

/** Trims, collapses spaces and limits the length: forms are open to the world. */
function text(value: unknown, max = 200): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value).replace(/\s+/g, " ").trim().slice(0, max);
}

/** "LAURA GOMEZ" and "laura gomez" become "Laura Gomez"; "McDonald" stays as typed. */
function properCase(name: string): string {
  if (name !== name.toUpperCase() && name !== name.toLowerCase()) return name;
  return name.toLowerCase().replace(/(?<![\p{L}'’])\p{L}/gu, (letter) => letter.toUpperCase());
}
