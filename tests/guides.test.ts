/** The Make and GoHighLevel guides keep the fixed rule: no AI text reaches a customer without a check. */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Their AI text goes to the salesperson (brief) and to the owner (report), never to a customer. */
const INTERNAL = ["appointments/", "weekly-report/"];
const root = new URL("../modulos/", import.meta.url);
const guides = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap(({ name }) => ["make", "gohighlevel"].map((tool) => `${name}/${tool}/${name}.md`));

describe("build guides", () => {
  it.each(guides)("%s numbers its steps and checks the AI before sending", (path) => {
    const steps = [...readFileSync(new URL(path, root), "utf8").matchAll(/^\| (\d+) \| (.+?) \| (.+) \|$/gm)].map(([, number, step]) => ({ number: Number(number), step: step ?? "" }));
    expect(steps.map(({ number }) => number)).toEqual(steps.map((_, index) => index + 1));
    const ai = steps.findIndex(({ step }) => step.startsWith("**AI:**"));
    expect(ai).toBeGreaterThanOrEqual(0);
    if (!INTERNAL.some((module) => path.startsWith(module))) expect(steps[ai + 1]?.step).not.toMatch(/^(?:Email >|WhatsApp|Send (?:Email|SMS|WhatsApp))/);
  });
});
