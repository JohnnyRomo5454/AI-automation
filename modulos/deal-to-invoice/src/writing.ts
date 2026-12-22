/**
 * The AI step: a short scope taken from the salesperson's notes, and the email that goes with the document.
 * Both reach the customer, so both are checked.
 */
import {
  draftProblem,
  fillTemplate,
  withTimeout,
  DEFAULT_TEMPLATES,
  type AiAdapter,
  type CrmAdapter,
  type Deal,
  type Draft,
  type Language,
} from "../../../src/core/index.ts";
import type { DocumentType } from "./document.ts";

const MARK = /^\s*(?:scope|alcance)\s*:\s*/i;
const MAX_SCOPE = 600;

export interface Scope {
  /** Goes on the document: taken only from notes written for the customer. */
  text?: string;
  /** Summary of internal notes, for the salesperson. It never goes on the document. */
  suggestion?: string;
  /** Why a person must look before anything reaches the customer. */
  concern?: string;
}

/**
 * Notes that start with "Scope:" (or "Alcance:") are written for the customer, and only they reach the
 * document. With other notes only, the AI suggests a scope and a person decides.
 */
export async function writeScope(options: {
  crm: CrmAdapter;
  ai: AiAdapter;
  deal: Deal;
  language: Language;
  useAi: boolean;
  timeoutMs: number;
}): Promise<Scope> {
  const { crm, ai, deal, language, useAi, timeoutMs } = options;
  // Only what a person wrote: automatic notes are not part of what was sold.
  const notes = (await crm.listNotes({ type: "deal", id: deal.id })).filter((note) => note.authorId !== undefined);
  const marked = notes.filter((note) => MARK.test(note.body)).map((note) => note.body.replace(MARK, "").trim());
  const source = (marked.length > 0 ? marked : notes.map((note) => note.body)).join("\n").slice(-4000);
  if (source.trim() === "") return {};

  let summary = "";
  if (useAi) {
    try {
      summary = (await withTimeout(ai.summarize({ text: source, maxSentences: 3, language }), timeoutMs)).trim();
    } catch {
      // The notes written for the customer can go as they are.
    }
  }

  if (marked.length === 0) {
    return {
      concern: 'there is no note written for the customer (start one with "Scope:")',
      ...(summary !== "" && { suggestion: summary.slice(0, MAX_SCOPE) }),
    };
  }
  const text = (summary || marked.join(" ")).trim().slice(0, MAX_SCOPE);
  if (text === "") return {};
  // An amount, a discount or a promise in the scope is read by a person first.
  const problem = draftProblem(text);
  return { text, ...(problem !== undefined && { concern: `the scope ${problem}` }) };
}

export interface EmailFacts {
  type: DocumentType;
  language: Language;
  firstName: string;
  company: string;
  number: string;
  total: string;
  /** Invoices only. */
  dueDate?: string;
}

export interface Email extends Draft {
  subject: string;
  writtenBy: "ai" | "template";
}

const digits = (value: string): string[] => (value.match(/\d+(?:[.,]\d+)*/g) ?? []).map((item) => item.replaceAll(",", ""));

/** The number and the total must be there, and nothing that was not agreed. */
export function emailProblem(draft: Draft, facts: EmailFacts): string | undefined {
  const all = `${draft.subject ?? ""}\n${draft.body}`;
  if (!all.includes(facts.number)) return "it does not say the document number";
  if (!draft.body.includes(facts.total)) return "it does not say the total";
  const known = new Set(Object.values(facts).flatMap((value) => digits(String(value))));
  if (digits(all).some((value) => !known.has(value))) return "it has a number that is not in the document";
  return draftProblem(draft.body, [facts.total, facts.company]);
}

export async function writeEmail(options: {
  ai: AiAdapter;
  facts: EmailFacts;
  useAi: boolean;
  timeoutMs: number;
}): Promise<Email> {
  const { ai, facts, useAi, timeoutMs } = options;
  const purpose = `${facts.type}_email`;
  const context = { ...facts, type: undefined, language: undefined };
  const fallback = (): Email => {
    const template = DEFAULT_TEMPLATES[purpose]?.[facts.language];
    if (!template) throw new Error(`No template for ${purpose}`);
    const fill = (value: string) => fillTemplate(value, context);
    return { subject: fill(template.subject ?? facts.number), body: fill(template.body), writtenBy: "template" };
  };
  if (!useAi) return fallback();
  try {
    const draft = await withTimeout(
      ai.draft({
        purpose,
        language: facts.language,
        context,
        channel: "email",
        instructions: "A short, warm email that goes with the attached document. Say its number and total exactly as given. No other numbers, no promises, no links.",
      }),
      timeoutMs,
    );
    if (emailProblem(draft, facts) !== undefined) return fallback();
    return { subject: draft.subject ?? fallback().subject, body: draft.body, writtenBy: "ai" };
  } catch {
    return fallback();
  }
}
