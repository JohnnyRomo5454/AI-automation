/** Every relative link of the documentation opens a file that exists, and every anchor a title that exists. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const SKIP = new Set(["node_modules", ".git", "output", "coverage"]);

const documents = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (SKIP.has(entry.name)) return [];
    const path = join(folder, entry.name);
    return entry.isDirectory() ? documents(path) : path.endsWith(".md") ? [path] : [];
  });
const withoutCode = (path: string): string => readFileSync(path, "utf8").replace(/```[\s\S]*?```/g, "");
/** The anchor GitHub gives to a title. */
const anchor = (title: string): string => title.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");

it("has no broken links in its documents", () => {
  const broken = documents(root).flatMap((path) =>
    [...withoutCode(path).matchAll(/\]\(([^)\s]+)\)/g)].flatMap(([, link = ""]) => {
      if (/^(?:https?|mailto):/.test(link)) return [];
      const [file = "", title] = link.split("#");
      const target = file ? join(dirname(path), decodeURIComponent(file)) : path;
      const found = existsSync(target) && (!title || !target.endsWith(".md") || [...withoutCode(target).matchAll(/^#+\s+(.+)$/gm)].some(([, text = ""]) => anchor(text) === title));
      return found ? [] : [`${relative(root, path)}: ${link}`];
    }),
  );
  expect(broken).toEqual([]);
});
