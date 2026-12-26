import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { UsageProviderKind } from "@t3tools/contracts/usage";
import { describe, expect, it } from "vite-plus/test";

import {
  PROVIDER_ORDER,
  moveProviderByStep,
  normalizeProviderOrder,
  orderByProviderPreference,
  reorderProviders,
} from "./usageProviders";

describe("usageProviders ordering helpers", () => {
  it("normalizes missing, partial, and duplicated provider orders without dropping defaults", () => {
    expect(normalizeProviderOrder()).toEqual(PROVIDER_ORDER);
    expect(normalizeProviderOrder([])).toEqual(PROVIDER_ORDER);

    const partial: readonly UsageProviderKind[] = ["antigravity", "claude", "antigravity", "codex"];
    const normalized = normalizeProviderOrder(partial);
    expect(normalized.slice(0, 3)).toEqual(["antigravity", "claude", "codex"]);
    expect(normalized).toHaveLength(PROVIDER_ORDER.length);
    expect(new Set(normalized).size).toBe(PROVIDER_ORDER.length);
  });

  it("reorders providers cleanly when dragged to another slot", () => {
    const moved = reorderProviders(PROVIDER_ORDER, "antigravity", "codex");
    expect(moved[0]).toBe("antigravity");
    expect(moved[1]).toBe("codex");
    expect(moved[2]).toBe("claude");
    expect(moved).toHaveLength(PROVIDER_ORDER.length);

    // Moving an item onto itself returns the same reference
    expect(reorderProviders(moved, "antigravity", "antigravity")).toBe(moved);
  });

  it("steps a provider up or down with boundary clamping", () => {
    const order: readonly UsageProviderKind[] = ["codex", "claude", "antigravity"];
    expect(moveProviderByStep(order, "codex", -1)).toBe(order);
    expect(moveProviderByStep(order, "antigravity", 1)).toBe(order);
    expect(moveProviderByStep(order, "antigravity", -1)).toEqual([
      "codex",
      "antigravity",
      "claude",
    ]);
    expect(moveProviderByStep(order, "codex", 1)).toEqual(["claude", "codex", "antigravity"]);
  });

  it("sorts limit pools stably by provider driver preference and keeps unknown drivers last", () => {
    const unknownDriver = ProviderDriverKind.make("customUnknown");
    const items = [
      { id: "codex-pool", driver: ProviderDriverKind.make("codex") },
      { id: "unknown-1", driver: unknownDriver },
      { id: "claude-pool", driver: ProviderDriverKind.make("claudeAgent") },
      { id: "antigravity-pool", driver: ProviderDriverKind.make("antigravity") },
      { id: "unknown-2", driver: unknownDriver },
    ];
    const preferred: readonly UsageProviderKind[] = normalizeProviderOrder([
      "antigravity",
      "claude",
      "codex",
    ]);

    const ordered = orderByProviderPreference(items, preferred, (item) => item.driver);
    expect(ordered.map((item) => item.id)).toEqual([
      "antigravity-pool",
      "claude-pool",
      "codex-pool",
      "unknown-1",
      "unknown-2",
    ]);
  });
});
