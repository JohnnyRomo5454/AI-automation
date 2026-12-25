/** The dry run, as people read it. */
import { toCsv } from "../../../src/core/index.ts";
import type { Plan } from "./cleanup.ts";

export function renderPlan(plan: Plan): string {
  const format = plan.changes.filter((change) => change.kind === "format");
  const suggestions = plan.changes.filter((change) => change.kind === "suggestion");
  const block = (title: string, lines: string[]): string[] => (lines.length === 0 ? [] : ["", `${title} (${lines.length})`, ...lines.map((line) => `  ${line}`)]);
  return [
    `CRM cleanup · ${plan.contacts} contacts checked · nothing has been changed`,
    ...block("Format fixes", format.map((change) => `${change.name}: ${change.field} "${change.from ?? ""}" → "${change.to}"`)),
    ...block("Suggestions", suggestions.map((change) => `${change.name}: ${change.field} → "${change.to}" (${change.reason})`)),
    ...block(
      "Duplicates",
      plan.duplicates.map((group) => {
        const [kept = "", ...others] = group.contactIds.map((id) => `${plan.names[id] ?? id} [${id}]`);
        const conflicts = group.conflicts.map(({ field, values }) => `; two values of ${field}: ${values.join(" / ")}`).join("");
        return `${group.id} ${group.confidence === "strong" ? "MERGE" : "ASK"}: keep ${kept}, mark ${others.join(", ")}. ${group.reason}${conflicts}`;
      }),
    ),
    ...block("To fix by hand", plan.issues.map((issue) => `${issue.name}: ${issue.field} "${issue.value}": ${issue.problem}`)),
    ...(plan.unread > 0 ? ["", `${plan.unread} contacts without a company or a language were not read this time. The ones that changed last go first.`] : []),
  ].join("\n");
}

/** Every proposed change in one table, for a spreadsheet. */
export function planCsv(plan: Plan): string {
  return toCsv([
    ["id", "type", "contact", "field", "from", "to", "reason"],
    ...plan.changes.map((change) => [change.id, change.kind, change.name, change.field, change.from, change.to, change.reason]),
    ...plan.duplicates.map((group) => [group.id, `duplicate (${group.confidence})`, plan.names[group.contactIds[0] ?? ""], group.matchedOn.join("+"), group.contactIds.slice(1).join(" "), group.contactIds[0], group.reason]),
    ...plan.issues.map((issue) => [`${issue.contactId}:${issue.field}`, "fix by hand", issue.name, issue.field, issue.value, "", issue.problem]),
  ]);
}
