import { describe, it, expect } from "vite-plus/test";
import { skillMenu, skillAliases } from "./skillGroups";
import { catalog, initial, habit, groupKey, mentioned, suggest, workflows } from "./skillCopilot";

const pool = [
  "design-experiments",
  "prototype",
  "hallmark",
  "diagnosing-bugs",
  "code-optimization-migration",
  "visible-test",
  "research",
  "code-review",
  "send-confidence",
  "gap-check",
  "campaign-blueprint",
  "plugin:task",
  "newsletter",
  "skill-creator",
].map((name) => ({ name, path: "/example/" + name, enabled: true }));
const names = (list: readonly { name: string }[]) => list.map((s) => s.name);
describe("Skills Copilot", () => {
  it("offers only eligible skills once", () => {
    const first = { name: "test", path: "/test", enabled: true };
    expect(
      names(
        catalog([
          first,
          first,
          { ...first, name: "private", userInvocable: false },
          { ...first, name: "disabled", enabled: false },
          { ...first, name: "unsafe name" },
        ]),
      ),
    ).toEqual(["test"]);
  });
  it("changes suggestions with the goal", () => {
    expect(
      names(suggest(pool, initial, "", "redesign a dashboard", "", "").suggested).slice(0, 3),
    ).toEqual(["design-experiments", "prototype", "hallmark"]);
    expect(names(suggest(pool, initial, "", "this website is slow", "", "").suggested)[0]).toBe(
      "diagnosing-bugs",
    );
  });
  it("uses the last response for next steps", () => {
    expect(names(suggest(pool, initial, "", "", "Implemented the feature", "").suggested)[0]).toBe(
      "visible-test",
    );
    expect(
      names(suggest(pool, initial, "", "", "Email draft for the client", "").suggested)[0],
    ).toBe("send-confidence");
  });
  it("keeps projects separate and respects pins", () => {
    expect(names(suggest(pool, initial, "Sales CRM", "", "", "").common)[0]).toBe(
      "code-optimization-migration",
    );
    expect(names(suggest(pool, initial, "Marketing Studio", "", "", "").common)[0]).toBe(
      "campaign-blueprint",
    );
    expect(
      names(suggest(pool, { ...initial, pins: ["prototype"] }, "Sales CRM", "", "", "").common)[0],
    ).toBe("prototype");
  });
  it("omits duplicate mentions including plugin names", () => {
    expect(mentioned("$plugin:task $plugin:task $10", pool)).toEqual(["plugin:task"]);
    const result = suggest(pool, initial, "", "$prototype redesign", "", "$hallmark previous");
    expect(names(result.suggested)).not.toContain("prototype");
    expect(names(result.missing)).not.toContain("hallmark");
    expect(names(result.missing)).not.toContain("prototype");
    expect(result.missing.length).toBeLessThanOrEqual(3);
  });
  it("discovers previously unseen provider skills from metadata", () => {
    const skills = [
      ...pool,
      {
        name: "custom",
        description: "audit invoice payments",
        enabled: true,
        path: "/example/custom",
      },
    ];
    expect(names(suggest(skills, initial, "", "invoice payments", "", "").suggested)[0]).toBe(
      "custom",
    );
  });
  it("learns ordered pairs only when repeated and available", () => {
    const pair = ["prototype", "hallmark"];
    const set = new Set(pair);
    const p = { ...initial, recent: pair.concat(pair).map((n) => [n]) };
    expect(habit({ ...initial, recent: [pair] }, set)).toBeUndefined();
    expect(habit(p, set)).toEqual(pair);
    expect(habit(p, new Set(["prototype"]))).toBeUndefined();
    expect(habit({ ...p, ignored: [groupKey(pair)] }, set)).toBeUndefined();
    expect(habit({ ...p, learn: false }, set)).toBeUndefined();
    expect(habit({ ...p, saved: [pair] }, set)).toBeUndefined();
  });
  it("provides all six starter workflows", () => {
    expect(new Set(workflows.map(([name]) => name)).size).toBe(6);
  });
});

describe("ScaleHQ command groups", () => {
  it("keeps exact mode tokens and never hides a child with no parent", () => {
    const available = catalog(
      ["chief", "night-chief", "interrogate", "visible-test", "team-ea", "plugin:custom"].map(
        (name) => ({ name, enabled: true, path: "/skills/" + name }),
      ),
    );
    const menu = skillMenu("ScaleHQ", available, false);
    expect(names(menu.top)).toEqual(["chief", "interrogate", "team-ea", "plugin:custom"]);
    expect(names(menu.top.flatMap((s) => [s, ...menu.modes(s)]))).toEqual(names(available));
    expect(menu.search("/visible-test")[0]?.name).toBe("visible-test");
    expect(menu.search("Test visually")[0]?.name).toBe("visible-test");
    expect(mentioned("$night-chief $visible-test", available)).toEqual([
      "night-chief",
      "visible-test",
    ]);
    expect(skillMenu("ScaleHQ", available, true).top).toEqual(available);
    expect(skillMenu("Other", available, false).top).toEqual(available);
  });
});

describe("Live skill edits", () => {
  const list = catalog(
    ["chief", "night-chief", "build", "sweep", "visible-test", "interrogate"].map((name) => ({
      name,
      path: "/s/" + name,
      enabled: true,
    })),
  );
  it("routes a new command and the original to the same provider and never shadows a real command", () => {
    const config = { skills: { build: { command: "make" }, chief: { command: "sweep" } } };
    const menu = skillMenu("ScaleHQ", list, false, config);
    expect(menu.search("$make")[0]?.name).toBe("build");
    expect(menu.search("/build")[0]?.name).toBe("build");
    expect(menu.search("$sweep")[0]?.name).toBe("sweep");
    expect(skillAliases(list, config).entries.map((s) => s.name)).toEqual(["make"]);
  });
  it("keeps every child reachable with orphaned or conflicting groups", () => {
    const menu = skillMenu("ScaleHQ", list, false, {
      skills: { chief: { parent: "build" }, "visible-test": { parent: "missing" } },
    });
    const commands = menu.top.flatMap((s) => [s, ...menu.modes(s)]).map((s) => s.name);
    expect(commands.sort()).toEqual(list.map((s) => s.name).sort());
  });
  it("ranks explicit phrases and omits manual skills from automatic choices", () => {
    const config = {
      skills: {
        chief: { when: "manual" as const },
        build: { when: "phrase" as const, phrases: ["make this"], priority: 50 },
        sweep: { when: "always" as const },
      },
    };
    const idle = suggest(list, initial, "ScaleHQ", "", "", "", config);
    expect(idle.suggested.map((s) => s.name)).toEqual(["sweep"]);
    const active = suggest(list, initial, "ScaleHQ", "Make this today", "", "", config);
    expect(active.suggested[0]?.name).toBe("build");
    expect(active.missing.map((s) => s.name)).not.toContain("chief");
  });
});
