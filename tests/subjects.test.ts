/** The subject of an email is read first: it follows the same rules as the body. */
import { describe, expect, it } from "vitest";
import { reminderProblem } from "../modulos/collections/src/writing.ts";
import { emailProblem } from "../modulos/deal-to-invoice/src/writing.ts";

const body = "Hi Laura, INV-1001 for 1,250.00 USD is due on January 12, 2026.";
const facts = { number: "INV-1001", balance: "1,250.00 USD", total: "1,250.00 USD", dueDate: "January 12, 2026", company: "Acme Roofing", firstName: "Laura" };

describe.each([
  ["collections", (subject: string) => reminderProblem({ subject, body }, facts)],
  ["deal to invoice", (subject: string) => emailProblem({ subject, body }, { ...facts, type: "invoice", language: "en" })],
])("%s", (_, problem) => {
  it("accepts a plain subject", () => {
    expect(problem("Invoice INV-1001 for 1,250.00 USD")).toBeUndefined();
  });

  it.each(["A special discount for INV-1001", "INV-1001: pay at https://pay.example.test", "INV-1001 [name]"])("stops %j", (subject) => {
    expect(problem(subject)).toBeDefined();
  });
});
