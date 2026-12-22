/** How values a CRM has no field for are kept: JSON in a text field, or a last line in a note or task. */
import { CrmValidationError, type CustomFieldValue, type Lead } from "../types.ts";

/** HubSpot caps a multi-line text property at 65,536 characters. */
const MAX_JSON = 65_000;

export function toJson(value: unknown, what: string): string {
  const text = JSON.stringify(value);
  if (text.length > MAX_JSON) throw new CrmValidationError(`${what} is too large to store: ${text.length} characters`);
  return text;
}

/** Broken JSON stops the operation: writing over it would lose the data. */
function fromJson<T>(text: string | null | undefined, empty: T, what: string): T {
  if (!text?.trim()) return empty;
  try {
    const value = JSON.parse(text) as unknown;
    if (typeof value === "object" && value !== null && Array.isArray(value) === Array.isArray(empty)) return value as T;
  } catch {
    // Reported below.
  }
  throw new CrmValidationError(`${what} does not hold valid data. Fix or empty that field in the CRM`);
}

export const readCustomFields = (text: string | null | undefined, what: string): Record<string, CustomFieldValue> =>
  fromJson<Record<string, CustomFieldValue>>(text, {}, what);

export const readLeadList = (text: string | null | undefined, what: string): Lead[] => fromJson(text, [] as Lead[], what);

export const readTags = (text: string | null | undefined): string[] =>
  (text ?? "")
    .split(/[\n;,]/)
    .map((tag) => tag.trim())
    .filter(Boolean);

const MARK = /(?:^|\n)\[aa:(\{[^\n]*\})\]\s*$/;

/** Adds what the adapter needs to remember as the last line. */
export function withMarks(body: string, marks: Record<string, string | boolean>): string {
  // A body that already ends like a mark gets an empty one, so it is read back as written.
  if (Object.keys(marks).length === 0 && !MARK.test(body)) return body;
  return `${body}${body === "" ? "" : "\n"}[aa:${JSON.stringify(marks)}]`;
}

export function readMarks(text: string): { body: string; marks: Record<string, string | boolean | undefined> } {
  const match = MARK.exec(text);
  if (!match) return { body: text, marks: {} };
  try {
    return { body: text.slice(0, match.index), marks: JSON.parse(match[1]!) as Record<string, string | boolean> };
  } catch {
    return { body: text, marks: {} };
  }
}

/** What the CRM holds, when the adapter reads it as something else. */
export function asStored(raw: { email?: string; phone?: string }, read: { email?: string; phone?: string }): { email?: string; phone?: string } | undefined {
  const differs = Object.entries(raw).filter(([field, value]) => value !== undefined && value !== read[field as "email" | "phone"]);
  return differs.length > 0 ? Object.fromEntries(differs) : undefined;
}

/** The properties that differ, to write only those. */
export function changed(after: Record<string, string>, before: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(after).filter(([key, value]) => value !== (before[key] ?? "")));
}
