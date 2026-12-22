import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLogger, MockCrm, type User } from "../../../src/core/index.ts";
import { FileAssignmentStore, MemoryAssignmentStore, parseConfig, RoundRobin, type AssignmentStore } from "./index.ts";

const user = (id: string, extra: Partial<User> = {}): User => ({
  id,
  name: id,
  email: `${id}@demo.test`,
  role: "rep",
  active: true,
  ...extra,
});

function setup(users: User[], store: AssignmentStore = new MemoryAssignmentStore(), assignment = {}) {
  const lines: string[] = [];
  const logger = createLogger({ level: "debug", sink: (line) => lines.push(line) });
  const turns = new RoundRobin(new MockCrm({ seed: { users } }), store, parseConfig({ assignment }).assignment, logger);
  const take = async (count: number) => {
    const ids: (string | undefined)[] = [];
    for (let i = 0; i < count; i++) ids.push((await turns.next())?.id);
    return ids;
  };
  return { take, lines };
}

describe("RoundRobin", () => {
  it("takes turns among active users with the role", async () => {
    const team = [user("c"), user("a"), user("off", { active: false }), user("boss", { role: "manager" }), user("b")];
    await expect(setup(team).take(5)).resolves.toEqual(["a", "b", "c", "a", "b"]);
  });

  it("can be limited to some users and roles", async () => {
    const team = [user("a"), user("b"), user("boss", { role: "manager" })];
    const options = { roles: ["rep", "manager"], userIds: ["b", "boss"] };
    await expect(setup(team, undefined, options).take(3)).resolves.toEqual(["b", "boss", "b"]);
  });

  it("follows the order when the last user left the team", async () => {
    const store = new MemoryAssignmentStore();
    await store.save({ lastUserId: "b" });
    await expect(setup([user("a"), user("c")], store).take(2)).resolves.toEqual(["c", "a"]);
  });

  it("gives undefined when nobody can take it", async () => {
    await expect(setup([user("a", { active: false })]).take(1)).resolves.toEqual([undefined]);
  });

  it("keeps assigning when the store is broken", async () => {
    const broken: AssignmentStore = {
      load: () => Promise.reject(new Error("no disk")),
      save: () => Promise.reject(new Error("no disk")),
    };
    const { take, lines } = setup([user("a"), user("b")], broken);
    await expect(take(1)).resolves.toEqual(["a"]);
    expect(lines).toHaveLength(2);
  });
});

describe("FileAssignmentStore", () => {
  let folder: string;
  beforeEach(async () => void (folder = await mkdtemp(join(tmpdir(), "lead-capture-"))));
  afterEach(() => rm(folder, { recursive: true }));

  it("remembers the turn after a restart", async () => {
    const path = join(folder, "turn.json");
    const team = [user("a"), user("b"), user("c")];
    await expect(setup(team, new FileAssignmentStore(path)).take(2)).resolves.toEqual(["a", "b"]);
    await expect(setup(team, new FileAssignmentStore(path)).take(1)).resolves.toEqual(["c"]);
    await expect(readdir(folder)).resolves.toEqual(["turn.json"]);
  });

  it("starts over, with a warning, if the file is damaged", async () => {
    const path = join(folder, "turn.json");
    await writeFile(path, "{oops");
    const { take, lines } = setup([user("a"), user("b")], new FileAssignmentStore(path));
    await expect(take(2)).resolves.toEqual(["a", "b"]);
    expect(lines).toHaveLength(1);
  });
});
