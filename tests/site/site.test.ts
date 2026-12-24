import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTACT_LINK, GROUPS, PAGES, SHARED, VIDEOS, browserCode, renderPage, type Language } from "../../scripts/lib/site.ts";

const file = (path: string): URL => new URL(`../../${path}`, import.meta.url);

describe("portfolio site", () => {
  const modules = GROUPS.flatMap((group) => group.modules);

  it("has a card for every module, and no other", () => {
    const folders = readdirSync(file("modulos"), { withFileTypes: true }).filter((entry) => entry.isDirectory());
    expect(modules.map((module) => module.slug).sort()).toEqual(folders.map((entry) => entry.name).sort());
  });

  it("has videos only for modules that exist, with full addresses", () => {
    for (const [slug, video] of Object.entries(VIDEOS)) {
      expect(modules.map((module) => module.slug)).toContain(slug);
      expect(video).toMatch(/^https:\/\/[^\s"&<>]+$/);
    }
  });

  it.each(["en", "es"] as Language[])("the published %s page is up to date (run: npm run site)", (language) => {
    expect(readFileSync(file(`docs/site/${PAGES[language].file}`), "utf8")).toBe(renderPage(language));
  });

  it.each(["en", "es"] as Language[])("the %s page is complete and needs nothing from outside", (language) => {
    const html = renderPage(language);
    expect(html).toContain(`<html lang="${language}">`);
    expect(html.split(`href="${CONTACT_LINK}"`)).toHaveLength(3);
    expect(html.match(/<li class="card">/g)).toHaveLength(15);
    // One place for each module's video: "coming soon", or the link once it is in VIDEOS.
    expect(html.split('data-video="[VIDEO_LINK]"')).toHaveLength(16 - Object.keys(VIDEOS).length);
    for (const video of Object.values(VIDEOS)) expect(html).toContain(`href="${video}"`);
    // No scripts and no third-party files: it loads fast and tracks nobody.
    expect(html).not.toMatch(/<script|<link[^>]+href="https?:|<img[^>]+src="https?:/);
    for (const [, anchor] of html.matchAll(/href="#([a-z]+)"/g)) expect(html).toContain(`id="${anchor}"`);
    for (const [, slug] of html.matchAll(/blob\/main\/modulos\/([a-z-]+\/README(?:\.es)?\.md)/g)) expect(existsSync(file(`modulos/${slug}`))).toBe(true);
  });
});

describe("live demo", () => {
  const page = readFileSync(file("docs/site/index.html"), "utf8");
  const app = readFileSync(file("docs/site/app/app.js"), "utf8");

  it.each(SHARED)("runs the same $from as the modules (run: npm run site)", ({ from, to }) => {
    expect(readFileSync(file(to), "utf8")).toBe(browserCode(from));
  });

  it("loads only files that exist, and nothing from other sites", () => {
    const own = [...page.matchAll(/(?:href|src)="(?!data:|#)([^"]+)"/g)].map(([, path = ""]) => path);
    expect(own.length).toBeGreaterThan(3);
    for (const path of own) expect(existsSync(file(`docs/site/${path}`)), path).toBe(true);
    for (const [, path = ""] of readFileSync(file("docs/site/app/app.css"), "utf8").matchAll(/url\(([^)]+)\)/g)) {
      expect(existsSync(file(`docs/site/app/${path.replace(/["']/g, "")}`)), path).toBe(true);
    }
    expect(app).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon/);
  });

  it("says that the data and the AI are not real, and can hide the contact details", () => {
    expect(app).toContain("Demo with sample data and a simulated AI");
    expect(app).toContain("Demo con datos inventados y una IA simulada");
    // One place builds the contact link, and both places that show it check NO_CONTACT first.
    expect(app.match(/wa\.me/g)).toHaveLength(1);
    expect(app.match(/NO_CONTACT(?: \?|\n\s+\?|\) return)/g)).toHaveLength(2);
  });

  it("keeps the old Spanish address working", () => {
    expect(readFileSync(file("docs/site/es/index.html"), "utf8")).toContain("url=../#es");
  });
});
