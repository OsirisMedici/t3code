import type { ProviderInstanceId } from "@t3tools/contracts";
import type { MenuConfig } from "@t3tools/shared/skillMenu";
import type { ProviderInstanceEntry } from "../../providerInstances";
import type { AppModelOption } from "../../modelSelection";
import { isProviderInstancePickerReady } from "../../providerInstances";

export const modes = ["One", "Compare", "Swarm"] as const;
export const stages = ["Research", "Write", "Create", "Code"] as const;
export type Mode = (typeof modes)[number];
export type Stage = (typeof stages)[number];
export type Tool = { name: string; description: string };
export type Candidate = {
  id: string;
  entry: ProviderInstanceEntry;
  model: string;
  label: string;
  tools: readonly Tool[];
};
export const modelKey = (id: string, model: string) => JSON.stringify([id, model]);

export function selectable(
  entry: ProviderInstanceEntry,
  m: AppModelOption,
  disabled: (instance: ProviderInstanceId, model: string) => string | null,
) {
  return (
    !m.isUnavailable &&
    !disabled(entry.instanceId, m.slug) &&
    !entry.snapshot.subProviders?.some(
      (p) => p.name === m.subProvider && p.unavailableReason !== undefined,
    )
  );
}

export function candidates(
  entries: readonly ProviderInstanceEntry[],
  options: ReadonlyMap<ProviderInstanceId, readonly AppModelOption[]>,
  disabled: (instance: ProviderInstanceId, model: string) => string | null,
  tools: (entry: ProviderInstanceEntry) => readonly Tool[],
) {
  return entries.flatMap((entry) => {
    if (!isProviderInstancePickerReady(entry)) return [];
    const available = tools(entry);
    return (options.get(entry.instanceId) ?? [])
      .filter((m) => selectable(entry, m, disabled))
      .map((m) => ({
        id: modelKey(entry.instanceId, m.slug),
        entry,
        model: m.slug,
        label: entry.displayName + " / " + m.slug,
        tools: available,
      }));
  });
}

export function inferStage(text: string): Stage | null {
  if (
    /\b(write|writing|copywriting|rewrite|copy|newsletter|tweet|blog|article|caption)\b/i.test(text)
  )
    return stages[1];
  if (
    /\b(designs?|visuals?|layout|image|video|storyboard|illustrate|critique|art direction|mockups?)\b/i.test(
      text,
    )
  )
    return stages[2];
  if (/\b(research|sources?|investigate|compare|find|explore|evidence)\b/i.test(text))
    return stages[0];
  if (/\b(code|debug|test|implement|build|refactor|fix|bug|typescript|api)\b/i.test(text))
    return stages[3];
  return null;
}
export const presets = {
  Research: "Research the question, compare primary sources and cite the evidence.",
  Write: "Write launch copy with a clear opening, an example and a call to action.",
  Create: "Show why a first purchase matters. Try a hook, a doorway and a pencil trail.",
  Code: "Implement the change and verify the expected behavior with a focused test.",
};
const patterns = {
  Critique: [
    /design[- ]critique|visual[- ]critique/i,
    /design[- ]review|review[- ]design|visual review/i,
  ],
  Create: [
    /imagegen|image[- ]gen|art[- ]direction|storyboard|visual[- ]design/i,
    /design|illustrat|visual/i,
  ],
  Write: [/write[- ]like|copywrit|writing[- ]style/i, /writ|launch copy|editorial|copy/i],
  Code: [/^(build|fix-bug|debug|code)$/i, /coding|implement|debug|build code/i],
  Research: [/research|fact[- ]check/i, /sources|investigat|evidence/i],
} as const;
export function recommend(
  draft: string,
  selected: Stage | null,
  pool: readonly Candidate[],
  current: string,
  config: MenuConfig,
) {
  const stage = selected ?? inferStage(draft);
  if (!stage || !draft.trim()) return null;
  const critique =
    stage === "Create" && /\b(review|critique|assess|feedback|evaluate)\b/i.test(draft);
  const intent = critique ? "Critique" : stage;
  const [first, second] = patterns[intent];
  const title = critique
    ? "Visual critique"
    : stage === "Write"
      ? "Writing"
      : stage === "Code"
        ? "Coding"
        : stage === "Create"
          ? "Visual creation"
          : stage;
  const weights = new Map<readonly Tool[], { skill: Tool | undefined; weight: number }>();
  let best: Candidate | undefined,
    skill: Tool | undefined,
    score = -1;
  for (const candidate of pool) {
    let match = weights.get(candidate.tools);
    if (!match) {
      match = { skill: undefined, weight: 0 };
      for (const tool of candidate.tools) {
        const rule = config.skills?.[tool.name];
        if (rule?.hidden || rule?.when === "manual") continue;
        const phrase = rule?.phrases?.some(
          (p) => p.trim() && draft.toLowerCase().includes(p.toLowerCase()),
        );
        if (rule?.when === "phrase" && !phrase) continue;
        const name = tool.name.split(":").at(-1) ?? tool.name;
        const weight = phrase
          ? 6
          : first.test(name)
            ? 5
            : second.test(name)
              ? 4
              : first.test(tool.description)
                ? 3
                : second.test(tool.description)
                  ? 2
                  : 0;
        if (weight > match.weight) match = { skill: tool, weight };
      }
      weights.set(candidate.tools, match);
    }
    const family = candidate.entry.driverKind;
    const preferred =
      stage === "Write"
        ? Number(family === "cursor") +
          Number(/gemini/i.test(candidate.model)) +
          Number(/neon/i.test(candidate.model))
        : stage === "Research"
          ? Number(/claude|gemini/i.test(candidate.model))
          : Number(family === "codex") + Number(/astra/i.test(candidate.model));
    const value = match.weight * 10 + preferred + Number(candidate.id === current) * 0.25;
    if (value > score) {
      score = value;
      best = candidate;
      skill = match.skill;
    }
  }
  return { stage, title, candidate: best, skill };
}

export function teamSize(mode: Mode, manual: number | null, ready: number) {
  if (mode === "One") return 1;
  const size = Math.min(200, Math.max(2, Math.round(manual ?? (mode === "Compare" ? 2 : 4))));
  return mode === "Compare" ? Math.min(ready, size) : size;
}
const roles = {
  Research: ["Find primary sources", "Check counterexamples", "Verify citations"],
  Write: ["Draft the opening", "Develop examples", "Edit for tone"],
  Create: [
    "Explore a visual direction",
    "Develop a contrasting concept",
    "Critique the composition",
  ],
  Code: ["Inspect the existing path", "Implement a focused change", "Test the result"],
};
export function assignments(mode: Mode, stage: Stage, size: number, models: readonly Candidate[]) {
  if (!models.length) return [];
  return Array.from({ length: size }, (_, index) => ({
    role:
      mode === "Compare"
        ? "Independent answer " + (index + 1)
        : index === 0
          ? "Lead · synthesize and verify"
          : "Helper " + index + " · " + roles[stage][(index - 1) % 3],
    model: models[index % models.length]!,
  }));
}

export function reviewText(input: {
  mode: Mode;
  stage: Stage;
  creative: string;
  request: string;
  team: ReturnType<typeof assignments>;
  evaluation: string;
  budget: string;
  skills: readonly string[];
  nativeCompare: boolean;
}) {
  const { mode, stage, creative, request, team, skills } = input;
  const rows = team.map(({ role, model }) => role + ": " + model.label);
  const plan =
    mode === "Compare"
      ? input.nativeCompare
        ? "Answer independently. Do not coordinate with or read the other answers."
        : "Request independent answers from these models using available T3 delegation. Keep answers separate. If a model is unavailable, say so."
      : mode === "Swarm"
        ? "Coordinate a team of " +
          team.length +
          " using available T3 delegation. Assign these roles, then synthesize the results. Report any unavailable roles."
        : "";
  return [
    request,
    stage + (stage === "Create" ? " · " + creative : ""),
    plan,
    ...(mode === "Swarm" || (mode === "Compare" && !input.nativeCompare) ? rows : []),
    skills.length ? "Skills: " + skills.map((name) => "$" + name).join(" ") : "",
    input.evaluation.trim() ? "Evaluate against: " + input.evaluation.trim() : "",
    input.budget.trim() ? "Requested limits: " + input.budget.trim() : "",
  ]
    .filter(Boolean)
    .join("\n");
}
