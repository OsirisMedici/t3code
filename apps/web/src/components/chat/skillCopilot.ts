import type { MenuConfig } from "@t3tools/shared/skillMenu";
import type { ServerProviderSkill } from "@t3tools/contracts";
import {
  dedupeProviderSkillsByName,
  isProviderSkillUserInvocable,
} from "@t3tools/client-runtime/providerSkills";
import { matchInlineSkills, formatProviderSkillDisplayName } from "@t3tools/shared/inlineSkills";
import * as Schema from "effect/Schema";
import { writeLocalStorageValue } from "../../hooks/useLocalStorage";

export const preferences = Schema.Struct({
  pins: Schema.Array(Schema.String),
  recent: Schema.Array(Schema.Array(Schema.String)),
  saved: Schema.Array(Schema.Array(Schema.String)),
  ignored: Schema.Array(Schema.String),
  learn: Schema.Boolean,
  compact: Schema.Boolean,
});
export type Preferences = typeof preferences.Type;
export const initial: Preferences = {
  pins: [],
  recent: [],
  saved: [],
  ignored: [],
  learn: true,
  compact: false,
};

export function catalog(skills: readonly ServerProviderSkill[]) {
  return dedupeProviderSkillsByName(skills.filter(isProviderSkillUserInvocable)).filter(
    (s) => /^[a-z0-9][a-z0-9_-]*(?::[a-z0-9_-]+)*$/i.test(s.name) && /[a-z]/i.test(s.name),
  );
}
export function mentioned(text: string, skills: readonly ServerProviderSkill[]) {
  return [...new Set(Array.from(matchInlineSkills(text, skills), (m) => m.skill.name))];
}
export function recordSelection(key: string, text: string, skills: readonly ServerProviderSkill[]) {
  if (!text.includes("$")) return;
  const names = mentioned(text, catalog(skills)).slice(0, 8);
  if (names.length)
    writeLocalStorageValue(
      key,
      (p) => (p.learn ? { ...p, recent: [...p.recent.slice(-39), names] } : p),
      initial,
      preferences,
    );
}
export const groupKey = (group: readonly string[]) => group.join(" ");
export function habit(p: Preferences, available: Set<string>) {
  if (!p.learn) return;
  const counts = new Map<string, number>();
  const pairs: (readonly string[])[] = [];
  for (const [i, group] of p.recent.entries()) {
    const previous = p.recent[i - 1];
    const candidate =
      group.length > 1 ? group : previous?.length === 1 ? [...previous, ...group] : [];
    if (
      candidate.length < 2 ||
      new Set(candidate).size !== candidate.length ||
      !candidate.every((n) => available.has(n))
    )
      continue;
    const key = groupKey(candidate);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    pairs.unshift(candidate);
  }
  return pairs.find(
    (g) =>
      (counts.get(groupKey(g)) ?? 0) >= 2 &&
      !p.ignored.includes(groupKey(g)) &&
      !p.saved.some((s) => groupKey(s) === groupKey(g)),
  );
}
const categories: [string, RegExp][] = [
  ["Business", /crm|ads-|meta-|campaign|sales|feedback|highlevel|newsletter|whatsapp|client/],
  ["Design", /design|prototype|hallmark|canva|figma|motion|cinematic|image|visual|stageshow/],
  ["Release", /ship|push|deploy|pr$|review|council|visible-test/],
  ["Research", /research|analytics|data-|benchmark|video-understanding|capture-and-clone/],
  ["Content", /write|writing|brand|video|content|draft|tweet|presentation|document|pdf|unslop/],
  ["Personal", /life-|daily-|watch|youtube|right-now|veronica/],
  ["Infrastructure", /hostinger|boat|vps|storage|sweep|t3|infrastructure/],
  ["Build", /code|bug|full-flow|react|app|tdd|architecture|testing|performance|migration/],
];
export const category = (name: string) =>
  categories.find(([, pattern]) => pattern.test(name))?.[0] ?? "More";
const titles: Record<string, string> = {
  "design-experiments": "Compare designs",
  prototype: "Prototype",
  hallmark: "Art direction",
  "design-toolkit": "Design brief",
  "product-design:audit": "Audit design",
  "visible-test": "Test visually",
  "code-optimization-migration": "Optimize",
  "diagnosing-bugs": "Diagnose",
  "model-benchmarks": "Benchmark models",
  "model-routing": "Choose model",
  "ship-to-95": "Check quality",
  "code-review": "Review code",
  "continuous-improvement": "Find gaps",
  "sol-loop": "Review changes",
  "send-confidence": "Check draft",
  "brand-voice": "Use my voice",
  "video-tool:video-understanding": "Analyze video",
  "chat-rescue": "Rescue chat",
  "full-flow": "Build feature",
  "campaign-blueprint": "Plan campaign",
  "cinematic-web": "Design hero",
  "go-highlevel-operator": "Open CRM tools",
  "product-motion": "Add motion",
  "skill-creator": "Create skill",
  "capture-and-clone": "Study reference",
};
function role(name: string) {
  if (name.endsWith("-brand")) return "brand-voice";
  if (name.startsWith("content-engine-")) return "content-engine";
  if (name.includes("visual-newsletter-")) return "visual-newsletter";
  if (name.endsWith("-design-toolkit")) return "design-toolkit";
  if (name.endsWith("-cinematic-web")) return "cinematic-web";
  return name;
}
export function label(s: ServerProviderSkill) {
  const title = titles[role(s.name)];
  if (typeof title === "string") return title;
  return (
    formatProviderSkillDisplayName(s)
      .split(":")
      .at(-1)
      ?.replaceAll("-", " ")
      .replace(/^./, (c) => c.toUpperCase()) ?? s.name
  );
}
type Intent = { match: RegExp; pick: string[]; next: string[]; reason: string };
const intents: Intent[] = [
  {
    match:
      /\b(slow|latency|taking too long|faster|speed up|performance|optimi[sz]e|laggy|bottleneck)\b/i,
    pick: ["diagnosing-bugs", "code-optimization-migration", "visible-test"],
    next: ["code-optimization-migration", "visible-test", "code-review"],
    reason: "Measure the bottleneck before changing code.",
  },
  {
    match: /\b(fail\w*|broken|bugs?|crash\w*|error|fix|doesn't work|not working)\b/i,
    pick: ["diagnosing-bugs", "tdd", "visible-test"],
    next: ["visible-test", "code-review", "continuous-improvement"],
    reason: "Reproduce the failure and check for regressions.",
  },
  {
    match:
      /\b(design\w*|redesign\w*|landing page|ui|ux|website|dashboard|hero|mockup|beautiful|layout|prototype)\b/i,
    pick: [
      "design-experiments",
      "prototype",
      "hallmark",
      "design-toolkit",
      "product-design:audit",
      "cinematic-web",
      "product-motion",
    ],
    next: ["product-design:audit", "visible-test", "design-experiments", "ship-to-95"],
    reason: "Compare alternatives and verify the main interaction.",
  },
  {
    match: /\b(email|mail|draft|newsletter|copywriting|rewrite|reply)\b/i,
    pick: ["unslop", "send-confidence", "brand-voice", "visual-newsletter"],
    next: ["send-confidence", "unslop", "brand-voice"],
    reason: "Check voice, claims and recipients before sending.",
  },
  {
    match: /\b(ads?|campaign|leads?|crm|highlevel|ghl|meta ads)\b/i,
    pick: [
      "ads-and-crm-review",
      "campaign-blueprint",
      "meta-ads-insights",
      "go-highlevel-operator",
    ],
    next: ["ads-and-crm-review", "meta-ads-insights", "campaign-blueprint"],
    reason: "Check audience and attribution.",
  },
  {
    match: /youtube|youtu\.be|\bvideo\b/i,
    pick: ["video-tool:video-understanding", "research", "content-engine"],
    next: ["research", "skill-creator", "content-engine"],
    reason: "Check the source before extracting lessons.",
  },
  {
    match: /\b(research|investigate|findings|sources|report|summari[sz]e)\b/i,
    pick: ["research", "data-analytics:validate-data", "presentations:Presentations"],
    next: [
      "presentations:Presentations",
      "visualize:visualize",
      "skill-creator",
      "design-experiments",
    ],
    reason: "Verify sources and turn findings into a usable result.",
  },
  {
    match:
      /\b(build|built|implemented|feature|tests? passed|code|app|pull request|merged|changes|commit\w*)\b/i,
    pick: ["prototype", "tdd", "code-review", "visible-test"],
    next: ["visible-test", "code-review", "council", "ship-to-95"],
    reason: "Check the actual flow and review the changes.",
  },
  {
    match: /\b(stuck|blocked|stalled|rescue)\b/i,
    pick: ["chat-rescue", "continuous-improvement", "diagnosing-bugs"],
    next: ["continuous-improvement", "gap-check"],
    reason: "Recheck the original blocker.",
  },
];
const shelves: [RegExp, string[]][] = [
  [
    /crm|sales|pipeline/i,
    ["code-optimization-migration", "ads-and-crm-review", "visible-test", "ship-to-95"],
  ],
  [
    /marketing|creative studio|campaign/i,
    ["campaign-blueprint", "content-engine", "visual-newsletter", "ads-and-crm-review"],
  ],
  [
    /operations|workspace/i,
    ["research", "skill-creator", "continuous-improvement", "daily-checkpoint"],
  ],
  [/t3.?code/i, ["prototype", "code-review", "visible-test", "diagnosing-bugs"]],
];
export function suggest(
  skills: readonly ServerProviderSkill[],
  prefs: Preferences,
  project: string,
  draft: string,
  reply: string,
  goal: string,
  config: MenuConfig = {},
) {
  const available = new Map(skills.map((s) => [s.name, s]));
  const used = mentioned(draft, skills);
  const typed = draft.trim().length > 0;
  const context = (typed ? draft : reply || goal).slice(-2400);
  const intent =
    intents.find((i) => i.match.test(context)) ??
    (!typed ? intents.find((i) => i.match.test(goal.slice(-800))) : undefined);
  const shelf = shelves.find(([re]) => re.test(project))?.[1] ?? [];
  const aliases = new Map(skills.map((skill) => [role(skill.name), skill]));
  const ranked = (names: readonly string[]) =>
    [...new Set(names.map((n) => available.get(n) ?? aliases.get(n)))].flatMap((skill) => {
      return skill && !used.includes(skill.name) ? [skill] : [];
    });
  const recent = prefs.learn ? prefs.recent.slice().reverse().flat() : [];
  const pool = ranked([
    ...prefs.pins,
    ...recent,
    ...shelf,
    ...skills.filter((s) => s.scope === "project" || s.scope === "repo").map((s) => s.name),
    "research",
    "prototype",
    "visible-test",
    "code-review",
    ...skills.slice(0, 3).map((s) => s.name),
  ]);
  const terms = [...new Set(context.toLowerCase().match(/[a-z0-9]{4,}/g) ?? [])]
    .filter(
      (t) =>
        ![
          "this",
          "that",
          "with",
          "from",
          "have",
          "your",
          "what",
          "when",
          "should",
          "would",
          "please",
          "make",
          "need",
          "want",
          "about",
          "will",
          "help",
          "some",
          "into",
          "them",
          "they",
          "more",
          "like",
          "just",
        ].includes(t),
    )
    .slice(-12);
  const hits = terms.length
    ? skills
        .map((s) => {
          const words = new Set(
            (s.name + " " + (s.displayName ?? "")).toLowerCase().split(/[^a-z0-9]+/),
          );
          const desc = (s.shortDescription ?? s.description ?? "").toLowerCase();
          return {
            name: s.name,
            score: terms.reduce((v, t) => v + (words.has(t) ? 5 : desc.includes(t) ? 1 : 0), 0),
          };
        })
        .filter((x) => x.score >= 2)
        .sort((a, b) => b.score - a.score)
        .map((x) => x.name)
    : [];
  const trigger = context.toLowerCase();
  const matching = skills.filter((s) => {
    const rule = config.skills?.[s.name];
    return (
      rule?.when === "always" ||
      rule?.phrases?.some((p) => trigger.includes(p.trim().toLowerCase()))
    );
  });
  const matches = new Set(matching.map((s) => s.name));
  const allowed = (s: ServerProviderSkill) => {
    const rule = config.skills?.[s.name];
    return (
      !rule?.hidden && rule?.when !== "manual" && (rule?.when !== "phrase" || matches.has(s.name))
    );
  };
  const priority = (name: string) => config.skills?.[name]?.priority ?? 0;
  const compare = (a: ServerProviderSkill, b: ServerProviderSkill) =>
    priority(b.name) - priority(a.name);
  const direct = ranked([
    ...matching.map((s) => s.name),
    ...(intent ? (typed ? intent.pick : intent.next) : []),
    ...hits,
  ])
    .filter(allowed)
    .sort(compare);
  const common = pool.filter(allowed).sort(compare);
  const suggested = direct.length ? direct : common;
  const past = mentioned(goal, skills);
  const missing = ranked([
    ...suggested.slice(3).map((s) => s.name),
    "gap-check",
    "continuous-improvement",
    "code-review",
    "visible-test",
    "research",
    ...common.map((s) => s.name),
    ...suggested.map((s) => s.name),
  ])
    .filter((s) => allowed(s) && !past.includes(s.name))
    .sort(
      (a, b) =>
        Number(suggested.slice(0, 3).includes(a)) - Number(suggested.slice(0, 3).includes(b)),
    )
    .slice(0, 3);
  return {
    used,
    common,
    suggested,
    missing,
    reason: matches.has(direct[0]?.name ?? "") ? undefined : intent?.reason,
    matched: direct.length > 0,
  };
}
export const workflows = [
  [
    "Build it properly",
    "prototype tdd code-review visible-test",
    "Prototype the smallest useful slice, implement it, review the diff and verify the user journey.",
  ],
  [
    "Make it beautiful",
    "design-experiments hallmark visible-test",
    "Compare distinct design directions, refine the best fit and test the interaction.",
  ],
  [
    "Make it faster",
    "diagnosing-bugs code-optimization-migration",
    "Measure a baseline, isolate the bottleneck, optimize and compare matched runs.",
  ],
  [
    "Ready to ship",
    "code-review visible-test ship-to-95",
    "Review changes, fix blockers, run acceptance checks and prepare a release report. Do not publish or deploy.",
  ],
  [
    "Learn from this",
    "research skill-creator",
    "Extract the lessons, compare them with installed skills and recommend additions before making changes.",
  ],
  [
    "Rescue this project",
    "chat-rescue continuous-improvement",
    "Recover the goal, check the blocker, prioritize a recovery step and verify it.",
  ],
] as const;
