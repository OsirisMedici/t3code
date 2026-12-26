import { PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts/model";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { UsageProviderKind } from "@t3tools/contracts/usage";

import type { UsageMetric } from "./usageShortcuts";

type UsageProviderPresentation = {
  readonly label: string;
  readonly color: string;
  readonly driverKind: ProviderDriverKind;
};

export const PROVIDER_PRESENTATION = {
  codex: {
    label: "Codex",
    color: "var(--contrast-foreground)",
    driverKind: ProviderDriverKind.make("codex"),
  },
  claude: {
    label: "Claude Code",
    color: "#d97757",
    driverKind: ProviderDriverKind.make("claudeAgent"),
  },
  grok: {
    label: PROVIDER_DISPLAY_NAMES[ProviderDriverKind.make("grok")] ?? "Grok",
    color: "color-mix(in oklab, var(--contrast-foreground) 72%, var(--background))",
    driverKind: ProviderDriverKind.make("grok"),
  },
  cursor: {
    label: PROVIDER_DISPLAY_NAMES[ProviderDriverKind.make("cursor")] ?? "Grok Build",
    color: "#8b8b8b",
    driverKind: ProviderDriverKind.make("cursor"),
  },
  opencode: {
    label: "OpenCode",
    color: "#5b9bbd",
    driverKind: ProviderDriverKind.make("opencode"),
  },
  antigravity: {
    label: "Antigravity",
    color: "#8c7bd1",
    driverKind: ProviderDriverKind.make("antigravity"),
  },
  pi: {
    label: "Pi",
    color: "#4d9f8a",
    driverKind: ProviderDriverKind.make("pi"),
  },
  githubCopilot: {
    label: "GitHub Copilot",
    color: "#be62bb",
    driverKind: ProviderDriverKind.make("githubCopilot"),
  },
  muse: {
    label: "Muse Code",
    color: "#0866ff",
    driverKind: ProviderDriverKind.make("muse"),
  },
} satisfies Record<UsageProviderKind, UsageProviderPresentation>;

export const PROVIDER_ORDER = Object.keys(PROVIDER_PRESENTATION) as UsageProviderKind[];

export function providersWithUsage(
  totals: readonly {
    readonly provider: UsageProviderKind;
    readonly costUsd: number;
    readonly totalTokens: number;
  }[],
): readonly UsageProviderKind[] {
  const active = new Set(
    totals
      .filter((entry) => entry.totalTokens > 0 || entry.costUsd > 0)
      .map((entry) => entry.provider),
  );
  return PROVIDER_ORDER.filter((provider) => active.has(provider));
}

export function rankProvidersByMetric(
  providers: readonly UsageProviderKind[],
  totals: readonly {
    readonly provider: UsageProviderKind;
    readonly costUsd: number;
    readonly totalTokens: number;
  }[],
  metric: UsageMetric,
): readonly UsageProviderKind[] {
  const field = metric === "cost" ? "costUsd" : "totalTokens";
  const value = (provider: UsageProviderKind) =>
    totals.find((entry) => entry.provider === provider)?.[field] ?? 0;
  return providers.toSorted((left, right) => value(right) - value(left));
}

export function normalizeProviderOrder(
  savedOrder?: readonly UsageProviderKind[],
): readonly UsageProviderKind[] {
  if (!savedOrder || savedOrder.length === 0) return PROVIDER_ORDER;
  const seen = new Set<UsageProviderKind>();
  const normalized: UsageProviderKind[] = [];
  for (const provider of savedOrder) {
    if (provider in PROVIDER_PRESENTATION && !seen.has(provider)) {
      seen.add(provider);
      normalized.push(provider);
    }
  }
  for (const provider of PROVIDER_ORDER) {
    if (!seen.has(provider)) {
      normalized.push(provider);
    }
  }
  return normalized;
}

export function reorderProviders(
  order: readonly UsageProviderKind[],
  activeProvider: UsageProviderKind,
  overProvider: UsageProviderKind,
): readonly UsageProviderKind[] {
  const fromIndex = order.indexOf(activeProvider);
  const toIndex = order.indexOf(overProvider);
  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) {
    return order;
  }
  const next = [...order];
  const [moved] = next.splice(fromIndex, 1);
  if (moved === undefined) return order;
  next.splice(toIndex, 0, moved);
  return next;
}

export function moveProviderByStep(
  order: readonly UsageProviderKind[],
  provider: UsageProviderKind,
  delta: -1 | 1,
): readonly UsageProviderKind[] {
  const index = order.indexOf(provider);
  if (index === -1) return order;
  const targetIndex = index + delta;
  if (targetIndex < 0 || targetIndex >= order.length) return order;
  const target = order[targetIndex];
  return target ? reorderProviders(order, provider, target) : order;
}

export function orderByProviderPreference<T>(
  items: readonly T[],
  providerOrder: readonly UsageProviderKind[],
  getDriver: (item: T) => ProviderDriverKind,
): readonly T[] {
  if (items.length < 2) return items;
  const rankByDriver = new Map<ProviderDriverKind, number>();
  for (const [index, provider] of providerOrder.entries()) {
    rankByDriver.set(PROVIDER_PRESENTATION[provider].driverKind, index);
  }
  return items.toSorted((left, right) => {
    const leftRank = rankByDriver.get(getDriver(left)) ?? Number.POSITIVE_INFINITY;
    const rightRank = rankByDriver.get(getDriver(right)) ?? Number.POSITIVE_INFINITY;
    return leftRank - rightRank;
  });
}
