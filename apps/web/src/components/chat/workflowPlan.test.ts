import { expect, it } from "vite-plus/test";
import { ProviderInstanceId, ProviderDriverKind } from "@t3tools/contracts";
import { deriveProviderInstanceEntries, type ProviderInstanceEntry } from "../../providerInstances";
import {
  assignments,
  candidates,
  inferStage,
  modelKey,
  recommend,
  reviewText,
  teamSize,
} from "./workflowPlan";

function provider(driver: string) {
  const [entry] = deriveProviderInstanceEntries([
    {
      instanceId: ProviderInstanceId.make(driver),
      driver: ProviderDriverKind.make(driver),
      displayName: driver,
      enabled: true,
      installed: true,
      version: null,
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: "2026-01-01T00:00:00.000Z",
      models: [],
      slashCommands: [],
      skills: [],
    },
  ]);
  if (!entry) throw new Error("Missing provider fixture");
  return entry;
}
const codex = provider("codex"),
  cursor = provider("cursor");
const option = (slug: string) => ({ slug, name: slug, isCustom: false });
const options = new Map([
  [codex.instanceId, [option("gpt-6.3-astra")]],
  [cursor.instanceId, [option("gemini-4-neon")]],
]);
const tools = (p: ProviderInstanceEntry) => [
  { name: p === codex ? "design-critique" : "write-like-emily", description: "" },
];
const pool = candidates([codex, cursor], options, () => null, tools);
const current = modelKey("codex", "gpt-6.3-astra");
it("routes the current draft to a skill offered by the recommended provider", () => {
  const visual = recommend("Review these designs for Loss Leader Library", null, pool, current, {});
  expect(visual?.title).toBe("Visual critique");
  expect(visual?.candidate?.id).toBe(current);
  expect(visual?.skill?.name).toBe("design-critique");
  const writing = recommend("Write launch copy for Loss Leader Library", null, pool, current, {});
  expect(writing?.candidate?.id).toBe(modelKey("cursor", "gemini-4-neon"));
  expect(writing?.skill?.name).toBe("write-like-emily");
  expect(inferStage("Investigate the market")).toBe("Research");
  expect(inferStage("Fix this bug")).toBe("Code");
  expect(recommend("Review designs", "Write", pool, current, {})?.skill?.name).toBe(
    "write-like-emily",
  );
});
it("respects unavailable, hidden, manual, and disabled entries without inventing replacements", () => {
  const available = candidates([codex, { ...cursor, enabled: false }], options, () => null, tools);
  expect(available).toHaveLength(1);
  expect(recommend("Write launch copy", null, available, current, {})?.skill).toBeUndefined();
  expect(candidates([cursor], options, () => "not allowed", tools)).toEqual([]);
  expect(
    candidates(
      [cursor],
      new Map([[cursor.instanceId, [{ ...option("absent"), isUnavailable: true }]]]),
      () => null,
      tools,
    ),
  ).toEqual([]);
  for (const rule of [{ hidden: true }, { when: "manual" as const }]) {
    expect(
      recommend("Review designs", null, available, current, { skills: { "design-critique": rule } })
        ?.skill,
    ).toBeUndefined();
  }
  expect(recommend("Review designs", null, [], current, {})?.candidate).toBeUndefined();
  expect(recommend("", null, pool, current, {})).toBeNull();
});
it("plans a solo answer, distinct comparisons or a lead with up to 199 helpers", () => {
  expect(teamSize("One", 50, 2)).toBe(1);
  expect(teamSize("Compare", 200, 2)).toBe(2);
  expect(teamSize("Swarm", null, 2)).toBe(4);
  const team = assignments("Swarm", "Create", teamSize("Swarm", 222, 2), pool);
  expect(team).toHaveLength(200);
  expect(team[0]?.role).toContain("Lead");
  expect(team.at(-1)?.role).toContain("Helper 199");
  expect(new Set(team.map((m) => m.role)).size).toBe(200);
  const brief = {
    mode: "Compare" as const,
    stage: "Write" as const,
    creative: "",
    request: "Keep my draft",
    team: assignments("Compare", "Write", 2, pool),
    skills: [],
    budget: "ten minutes",
    evaluation: "cite sources",
  };
  const request = reviewText({ ...brief, nativeCompare: false });
  expect(request).toContain("Independent answer 2: cursor");
  expect(request).toContain("ten minutes");
  expect(request).toContain("cite sources");
  const native = reviewText({ ...brief, nativeCompare: true });
  expect(native).toContain("Answer independently");
  expect(native).not.toContain("delegation");
  expect(native).toContain("Keep my draft");
});
