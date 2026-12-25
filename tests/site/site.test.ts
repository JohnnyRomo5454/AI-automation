import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AUTOMATIONS } from "../../scripts/lib/automations.ts";
import { CONTACT_LINK, PAGES, SHARED, browserCode, renderPage, type Language } from "../../scripts/lib/site.ts";

const file = (path: string): URL => new URL(`../../${path}`, import.meta.url);

describe("the page of the 15 automations", () => {
  const automations = AUTOMATIONS.flatMap(({ items }) => items);

  it("shows every module, and no other, each one with its example", () => {
    const folders = readdirSync(file("modulos"), { withFileTypes: true }).filter((entry) => entry.isDirectory());
    expect(automations.map(({ slug }) => slug).sort()).toEqual(folders.map((entry) => entry.name).sort());
    for (const { slug, scene } of automations) expect(scene.length, slug).toBeGreaterThan(2);
  });

  it.each(["en", "es"] as Language[])("the published %s page is up to date (run: npm run site)", (language) => {
    expect(readFileSync(file(`docs/site/${PAGES[language].file}`), "utf8")).toBe(renderPage(language));
  });

  it.each(["en", "es"] as Language[])("the %s page is complete and needs nothing from outside", (language) => {
    const html = renderPage(language);
    expect(html).toContain(`<html lang="${language}">`);
    expect(html.split(`href="${CONTACT_LINK}"`)).toHaveLength(2);
    expect(html.match(/<div class="scene">/g)).toHaveLength(15);
    // Nothing unfinished is shown: no placeholders and no "coming soon".
    expect(html).not.toMatch(/\[[A-Z_]{4,}\]|coming soon|pronto/i);
    // Every file is its own: it loads fast and tracks nobody.
    const folder = PAGES[language].file.replace(/[^/]+$/, "");
    const files = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+)"/g)].map(([, path = ""]) => path).filter((path) => !/^(data:|https:\/\/johnnyromo5454)/.test(path));
    expect(files.length).toBeGreaterThan(4);
    for (const path of files) expect(existsSync(file(`docs/site/${folder}${path}`)), path).toBe(true);
    expect(readFileSync(file("docs/site/modules/modules.js"), "utf8")).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon/);
    // Phones and addresses of the examples are invented ones.
    for (const [phone] of html.matchAll(/\(?\d{3}\)?[ -]\d{3}[ -]\d{4}/g)) expect(phone).toContain("555");
  });

  it("uses nothing that a phone from 2021 cannot read, and says so if it still cannot open", () => {
    for (const path of ["modules/modules.js", ...readdirSync(file("docs/site/app")).filter((name) => name.endsWith(".js")).map((name) => `app/${name}`)]) {
      expect(readFileSync(file(`docs/site/${path}`), "utf8"), path).not.toMatch(/\(\?<[=!]/);
    }
    expect(readFileSync(file("docs/site/index.html"), "utf8")).toMatch(/<script src="app\/start.js"><\/script>\s*<script type="module"/);
  });

  it("says the same in both languages", () => {
    for (const { slug, scene } of automations) {
      const words = scene.flatMap((piece) => (piece.kind === "paper" ? [] : piece.kind === "step" ? [piece.what, piece.text] : [piece.text])).filter((text) => text !== undefined);
      for (const { en, es } of words) expect((en.match(/\d[\d,.]*/g) ?? []).length, `${slug}: ${en}`).toBe((es.match(/\d[\d,.]*/g) ?? []).length);
    }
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
    // One place builds the contact link, and it checks NO_CONTACT first.
    expect(app.match(/wa\.me/g)).toHaveLength(1);
    expect(app).toMatch(/const contact = \(style\) =>\s+NO_CONTACT\s+\? ""\s+: `<a class="btn \$\{style\}" href="https:\/\/wa\.me/);
    expect(app).toMatch(/const ask = \(\) => \(NO_CONTACT \? "" :/);
  });

  it("keeps the old Spanish address working", () => {
    expect(readFileSync(file("docs/site/es/index.html"), "utf8")).toContain("url=../#es");
  });
});
