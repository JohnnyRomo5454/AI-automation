import { fillTemplate, type TemplateValues } from "../utils/template.ts";
import type { Language } from "../ai/types.ts";
import type { OutgoingMessage } from "./types.ts";

const PLACEHOLDER = /\{\{\w+(?:\|[^}]*)?\}\}/g;

/**
 * A message built from a template approved by Meta. `body` must match it word for word:
 * each `{{placeholder}}` is one of its {{n}}, in order.
 */
export function whatsAppTemplate(
  template: { name: string; body: string },
  values: TemplateValues,
  language: Language,
): Omit<OutgoingMessage, "to"> {
  const variables = [...template.body.matchAll(PLACEHOLDER)].map(([placeholder]) => fillTemplate(placeholder, values));
  return { body: fillTemplate(template.body, values), template: { name: template.name, language, variables } };
}
