import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GROUPS, PAGES, renderPage, type Language } from "../../scripts/lib/site.ts";

const file = (path: string): URL => new URL(`../../${path}`, import.meta.url);

describe("portfolio site", () => {
  const modules = GROUPS.flatMap((group) => group.modules);

  it("has a card for every module, and no other", () => {
    const folders = readdirSync(file("modulos"), { withFileTypes: true }).filter((entry) => entry.isDirectory());
    expect(modules.map((module) => module.slug).sort()).toEqual(folders.map((entry) => entry.name).sort());
  });

  it.each(["en", "es"] as Language[])("the published %s page is up to date (run: npm run site)", (language) => {
    expect(readFileSync(file(`docs/site/${PAGES[language].file}`), "utf8")).toBe(renderPage(language));
  });

  it.each(["en", "es"] as Language[])("the %s page is complete and needs nothing from outside", (language) => {
    const html = renderPage(language);
    expect(html).toContain(`<html lang="${language}">`);
    expect(html).toContain("[UPWORK_LINK]");
    expect(html.match(/<li class="card">/g)).toHaveLength(15);
    // One place for each module's video, filled from VIDEOS.
    expect(html.match(/data-video="\[VIDEO_LINK\]"/g)).toHaveLength(15);
    // No scripts and no third-party files: it loads fast and tracks nobody.
    expect(html).not.toMatch(/<script|<link[^>]+href="https?:|<img[^>]+src="https?:/);
    for (const [, anchor] of html.matchAll(/href="#([a-z]+)"/g)) expect(html).toContain(`id="${anchor}"`);
    for (const [, slug] of html.matchAll(/blob\/main\/modulos\/([a-z-]+\/README(?:\.es)?\.md)/g)) expect(existsSync(file(`modulos/${slug}`))).toBe(true);
  });
});
