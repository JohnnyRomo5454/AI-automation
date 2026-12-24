import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../", import.meta.url);
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8" })
  .split("\0")
  .filter((path) => /\.(?:md|ts|js|json|html|css|yml|example)$/.test(path) && path !== "tests/clean.test.ts" && path !== "package-lock.json");

describe("what a client sees", () => {
  it("has no working notes or unfilled placeholders", () => {
    const left = files.filter((path) => {
      try {
        return /\bVERIFICAR\b|\[[A-Z]+_LINK\]|\b(?:TODO|FIXME):/.test(readFileSync(new URL(path, root), "utf8"));
      } catch {
        return false; // Deleted, and not committed yet.
      }
    });
    expect(left).toEqual([]);
  });
});
