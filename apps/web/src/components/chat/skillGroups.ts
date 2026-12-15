import { msg, type Msg } from "gt-react";
import { m } from "../../i18n/messages";
import type { ServerProviderSkill } from "@t3tools/contracts";
import { searchProviderSkills } from "../../providerSkillSearch";
type Group = { description: string | Msg; modes: string[] };
const groups = new Map<string, Group>(
  Object.entries({
    chief: {
      description: msg(
        "Check open chats, show decisions and keep follow-ups in their original chats.",
      ),
      modes: ["night-chief", "80-20-next", "handoff"],
    },
    "nightly-ten": {
      description: msg(
        "Rank ten ways to improve a customer's whole job. Build only approved ideas.",
      ),
      modes: [],
    },
    build: {
      description: msg(
        "Plan a feature or build it in Ocean. Verify the change before opening a PR.",
      ),
      modes: ["spec", "grill-me", "grilling", "parallel-10", "arena", "file-pr", "babysit-pr"],
    },
    "fix-bug": {
      description: msg("Reproduce the failure and add a regression check that proves the fix."),
      modes: [],
    },
    interrogate: {
      description: msg("Review code, check risks or walk through the app visibly on request."),
      modes: [
        "blast-radius",
        "council",
        "visible-test",
        "codebase-design",
        "domain-modeling",
        "improve-codebase-architecture",
      ],
    },
    polish: {
      description: msg("Compare layouts and show the result in Light mode on two screen sizes."),
      modes: [],
    },
    "ship-live": {
      description: msg("Release approved work and verify it on the team's official app."),
      modes: [],
    },
    "boat-dev": {
      description: msg("Start or resume a private Ocean sandbox for builds, tests and previews."),
      modes: [],
    },
    "client-ops": {
      description: msg(
        "Check client or team updates, review WhatsApp and draft replies for approval.",
      ),
      modes: ["team-ea", "whatsapp-catchup", "send-confidence"],
    },
    "campaign-blueprint": {
      description: msg("Plan eight Eden boards using buyer research and verified client examples."),
      modes: [],
    },
    "osiris-t3": {
      description: msg("Check T3 settings and connections or prepare a requested Nightly update."),
      modes: ["update-osiris-t3"],
    },
    sweep: {
      description: msg(
        "Audit storage or check skill updates. Get approval before changing anything.",
      ),
      modes: ["osiris-skills-sync"],
    },
    tweet: {
      description: msg("Draft a personal X post. Identify fork changes and credit the T3 team."),
      modes: ["t3-build-in-public"],
    },
    unslop: {
      description: msg("Keep the writer's meaning and cut vague claims, filler and jargon."),
      modes: [],
    },
  }),
);
const extraSearch = new Map<string, string[]>(
  Object.entries({
    "night-chief": ["going to sleep", "wrapping up", "1 and 3", "all", "skip"],
    "80-20-next": ["what's next"],
    "nightly-ten": ["test only", "build n03 v1 and n07 v2 here", "delegate n03 v1 only"],
    spec: ["go", "new chat", "tweaks"],
    "grill-me": ["architectural change", "architecture shift", "ui redesigns"],
    "file-pr": ["file a pr", "open a pr"],
    "babysit-pr": ["monitor a pr", "watch a pr", "ready", "green", "any-change"],
    "blast-radius": ["reviewing a small diff you don't trust yet"],
    "visible-test": ["watch live", "deep acceptance", "full regression", "whole-app testing"],
    "boat-dev": ["/ocean", "$ocean"],
    "team-ea": ["all team members", "read-only catch-up", "a specific date window"],
    "whatsapp-catchup": [
      "named group",
      "feedback review",
      "date-bounded request",
      "global checkpoint catch-up",
    ],
    "osiris-t3": [
      "connect/sign in",
      "settings",
      "update",
      "update my custom t3",
      "confused about its machines or builds",
    ],
    "update-osiris-t3": [
      "prepare only",
      "explicit version",
      "fork-release request",
      "update the osiris t3 installation",
      "prepare its next release",
    ],
    sweep: ["rescue"],
    "osiris-skills-sync": ["team-best", "--list-packs", "--all-skills", "--apply", "--publish"],
    tweet: ["personal brand on x"],
    "t3-build-in-public": ["share my latest t3 code work on x"],
  }),
);
const modeLabels = new Map<string, string>([
  ["interrogate", "Review and test"],
  ["visible-test", "Test visually"],
  ["team-ea", "Team follow-up"],
  ["whatsapp-catchup", "WhatsApp catch-up"],
  ["osiris-skills-sync", "Skill sync"],
  ["send-confidence", "Check draft"],
  ["osiris-t3", "Osiris T3"],
  ["t3-build-in-public", "T3 post"],
]);
const owners = new Map<string, string>();
for (const [name, group] of groups) {
  for (const member of group.modes) owners.set(member, name);
}
export function skillMenu(project: string, all: ServerProviderSkill[], full: boolean) {
  const available = new Map(all.map((s) => [s.name, s]));
  const find = (names: readonly string[]) => names.flatMap((n) => available.get(n) ?? []);
  const owner = (s: ServerProviderSkill) => available.get(owners.get(s.name) ?? "") ?? s;
  const supported = project.trim().toLowerCase() === "scalehq" && all.some((s) => owner(s) !== s);
  const grouped = supported && !full;
  const top = grouped ? all.filter((s) => owner(s) === s) : all;
  function modes(s: ServerProviderSkill) {
    return grouped ? find(groups.get(s.name)?.modes ?? []) : [];
  }
  function summary(s: ServerProviderSkill) {
    if (!grouped) return undefined;
    if (s.name === "team-ea")
      return m(
        msg("Review the selected teammate's messages and open items. Ask before follow-ups."),
      );
    if (s.name === "whatsapp-catchup")
      return m(msg("Review a chat, date range or checkpoint without advancing unread batches."));
    if (s.name === "osiris-skills-sync")
      return m(msg("Preview pack changes. Apply or publish only within a separate approval."));
    if (s.name === "blast-radius")
      return m(msg("Test what a change could break in other parts of the app."));
    const group = groups.get(s.name);
    return group ? m(group.description) : undefined;
  }
  function distinct(items: readonly ServerProviderSkill[]) {
    if (!grouped) return items;
    const seen = new Set<string>();
    return items.filter((s) => {
      const key = owner(s).name;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  function shortcuts(pins: readonly string[], common: readonly ServerProviderSkill[]) {
    if (!grouped) return common;
    return distinct(
      [...find(pins), ...find(["chief", "build", "client-ops"]), ...common].map(owner),
    );
  }
  function search(input: string) {
    const q = input.trim().toLowerCase();
    if (!q) return top;
    if (!supported) return searchProviderSkills(all, input);
    const name = q.replace(/^[$/]/, "");
    const direct = available.get(name);
    const prompt = q.match(/^use \$([\w-]+)\b/)?.[1];
    const related = all.filter(
      (s) => s.description?.toLowerCase().includes(q) || summary(s)?.toLowerCase().includes(q),
    );
    const hits = searchProviderSkills(all, name);
    const priority = all.filter(
      (s) =>
        s.name === prompt ||
        modeLabels.get(s.name)?.toLowerCase() === q ||
        extraSearch.get(s.name)?.includes(q) ||
        s.displayName?.toLowerCase() === q,
    );
    return [...new Set([...(direct ? [direct] : []), ...priority, ...hits, ...related])];
  }
  return {
    labelFor: (s: ServerProviderSkill) => (grouped ? modeLabels.get(s.name) : undefined),
    supported,
    grouped,
    top,
    summary,
    search,
    shortcuts,
    distinct,
    modes,
  };
}
