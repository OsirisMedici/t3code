import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { UsageProviderKind } from "@t3tools/contracts/usage";
import type { LimitPresentations } from "@t3tools/shared/usageLimits";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../../test/render";
import { UsageLimitsPooled } from "./UsageLimitsPooled";
import { UsageProviderFilter } from "./UsageProviderFilter";
import { readUsagePagePreferences, saveUsagePagePreferences } from "./usagePagePreferences";
import { PROVIDER_ORDER, PROVIDER_PRESENTATION, normalizeProviderOrder } from "./usageProviders";

const NOW = Date.parse("2026-12-12T10:00:00Z");

function makeProvider(
  driver: string,
  instanceId: string,
  displayName: string,
  windows: Array<{
    id: string;
    kind: "session" | "weekly" | "monthly";
    label: string;
    usedPercent: number;
    resetsAt?: string;
  }>,
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(instanceId),
    driver: ProviderDriverKind.make(driver),
    displayName,
    enabled: true,
    installed: true,
    models: [],
    slashCommands: [],
    auth: { status: "authenticated" },
    usageLimits: {
      checkedAt: "2026-12-12T09:59:00Z",
      windows: windows.map((w) => ({
        id: w.id,
        kind: w.kind,
        label: w.label,
        usedPercent: w.usedPercent,
        resetsAt: w.resetsAt,
      })),
    },
  } as unknown as ServerProvider;
}

function makePresentations(hiddenProviders: ReadonlySet<UsageProviderKind>): LimitPresentations {
  const hiddenDrivers = new Set(
    [...hiddenProviders].map((provider) => PROVIDER_PRESENTATION[provider].driverKind),
  );
  const providers = [
    makeProvider("codex", "codex", "Codex", [
      {
        id: "secondary",
        kind: "weekly",
        label: "Weekly",
        usedPercent: 100,
        resetsAt: "2026-12-19T09:00:00Z",
      },
      {
        id: "monthly",
        kind: "monthly",
        label: "Monthly",
        usedPercent: 2,
        resetsAt: "2027-01-09T09:00:00Z",
      },
    ]),
    makeProvider("claudeAgent", "claudeAgent", "Claude Pro (Scale)", [
      {
        id: "primary",
        kind: "session",
        label: "Session",
        usedPercent: 46,
        resetsAt: "2026-12-12T14:00:00Z",
      },
      {
        id: "secondary",
        kind: "weekly",
        label: "Weekly",
        usedPercent: 28,
        resetsAt: "2026-12-17T09:00:00Z",
      },
    ]),
    makeProvider("antigravity", "antigravity", "Gemini Neon (Antigravity)", [
      {
        id: "gemini-session",
        kind: "session",
        label: "Gemini Session",
        usedPercent: 18,
        resetsAt: "2026-12-12T15:00:00Z",
      },
    ]),
  ].filter((provider) => !hiddenDrivers.has(provider.driver));

  return new Map([
    [
      EnvironmentId.make("primary"),
      {
        entry: { target: { label: "Mac" } },
        serverConfig: { providers },
      },
    ],
  ]);
}

function Harness() {
  const [prefs, setPrefs] = useState(readUsagePagePreferences);
  const hiddenProviders = new Set(prefs.hiddenProviders);
  const providerOrder = normalizeProviderOrder(prefs.providerOrder);

  const update = (patch: Partial<typeof prefs>) => {
    setPrefs((current) => {
      const next = { ...current, ...patch };
      saveUsagePagePreferences(next);
      return next;
    });
  };

  return (
    <div className="dark min-h-screen bg-background p-6 text-foreground">
      <header className="mb-6 flex items-center gap-2 border-b pb-3 text-sm">
        <span className="font-medium">Usage</span>
        <span className="text-muted-foreground">/</span>
        <span className="text-muted-foreground">All environments</span>
        <span className="text-muted-foreground">/</span>
        <UsageProviderFilter
          providerOrder={providerOrder}
          hiddenProviders={hiddenProviders}
          onHiddenProvidersChange={(next) => update({ hiddenProviders: next })}
          onOrderChange={(next) => update({ providerOrder: next })}
        />
      </header>
      <main data-testid="limits-main">
        <UsageLimitsPooled
          presentations={makePresentations(hiddenProviders)}
          providerOrder={providerOrder}
          now={NOW}
        />
      </main>
    </div>
  );
}

function seedUsagePreferences(): Disposable {
  window.localStorage.clear();
  saveUsagePagePreferences({
    metric: "limits",
    windowDays: 30,
    hiddenProviders: PROVIDER_ORDER.filter(
      (provider) => provider !== "codex" && provider !== "claude" && provider !== "antigravity",
    ),
  });
  return {
    [Symbol.dispose]() {
      window.localStorage.clear();
    },
  };
}

function dispatchPointer(target: EventTarget, type: string, x: number, y: number, buttons: number) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      buttons,
      isPrimary: true,
      clientX: x,
      clientY: y,
    }),
  );
}

async function pointerDragRow(
  sourceEl: HTMLElement,
  targetEl: HTMLElement,
  options: { readonly returnToStart?: boolean } = {},
) {
  const fromRect = sourceEl.getBoundingClientRect();
  const toRect = targetEl.getBoundingClientRect();
  const startX = fromRect.left + fromRect.width / 2;
  const startY = fromRect.top + fromRect.height / 2;
  const endX = toRect.left + toRect.width / 2;
  const endY = toRect.top + toRect.height / 2;
  const itemEl = sourceEl.querySelector<HTMLElement>('[role="menuitemcheckbox"]') ?? sourceEl;

  await act(() => {
    dispatchPointer(itemEl, "pointerdown", startX, startY, 1);
  });

  const steps = 6;
  for (let step = 1; step <= steps; step += 1) {
    const progress = step / steps;
    await act(() => {
      dispatchPointer(
        document,
        "pointermove",
        startX + (endX - startX) * progress,
        startY + (endY - startY) * progress,
        1,
      );
    });
  }

  let finalX = endX;
  let finalY = endY;
  if (options.returnToStart) {
    for (let step = 1; step <= steps; step += 1) {
      const progress = step / steps;
      await act(() => {
        dispatchPointer(
          document,
          "pointermove",
          endX + (startX - endX) * progress,
          endY + (startY - endY) * progress,
          1,
        );
      });
    }
    finalX = startX;
    finalY = startY;
  }

  await act(() => {
    dispatchPointer(document, "pointerup", finalX, finalY, 0);
    // Real browsers also fire a click after pointerup when the pointer remains over the dragged node.
    itemEl.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        clientX: finalX,
        clientY: finalY,
      }),
    );
  });
}

function renderedSectionHeadings(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll("main h2")).map(
    (node) => node.textContent?.trim() ?? "",
  );
}

function menuProviderOrder(): string[] {
  return Array.from(document.querySelectorAll("[data-provider-id]")).map(
    (node) => node.getAttribute("data-provider-id") ?? "",
  );
}

function isProviderChecked(provider: UsageProviderKind): string | null {
  return (
    document
      .querySelector(`[data-provider-id="${provider}"] [role="menuitemcheckbox"]`)
      ?.getAttribute("aria-checked") ?? null
  );
}

describe("Usage provider drag-to-reorder", () => {
  it("drags providers directly without toggling checkboxes, updates Limits hierarchy live, and persists across remount", async () => {
    using _prefs = seedUsagePreferences();
    await using screen = await render(<Harness />);

    expect(renderedSectionHeadings(screen.container)).toEqual(["Codex", "Claude", "Antigravity"]);

    await screen.getByRole("button", { name: "3 providers" }).click();
    await expect.element(page.getByRole("menuitemcheckbox", { name: /Antigravity/ })).toBeVisible();

    const antigravityRow = document.querySelector<HTMLElement>('[data-provider-id="antigravity"]');
    const codexRow = document.querySelector<HTMLElement>('[data-provider-id="codex"]');
    expect(antigravityRow).not.toBeNull();
    expect(codexRow).not.toBeNull();

    // Drag Antigravity to the very top (over Codex)
    await pointerDragRow(antigravityRow!, codexRow!);

    await vi.waitFor(() => {
      expect(menuProviderOrder().slice(0, 3)).toEqual(["antigravity", "codex", "claude"]);
    });
    expect(renderedSectionHeadings(screen.container)).toEqual(["Antigravity", "Codex", "Claude"]);
    expect(isProviderChecked("antigravity")).toBe("true");

    // Drag Claude Code above Codex -> Antigravity, Claude, Codex
    const claudeRow = document.querySelector<HTMLElement>('[data-provider-id="claude"]');
    const updatedCodexRow = document.querySelector<HTMLElement>('[data-provider-id="codex"]');
    await pointerDragRow(claudeRow!, updatedCodexRow!);

    await vi.waitFor(() => {
      expect(menuProviderOrder().slice(0, 3)).toEqual(["antigravity", "claude", "codex"]);
    });
    expect(renderedSectionHeadings(screen.container)).toEqual(["Antigravity", "Claude", "Codex"]);
    expect(isProviderChecked("claude")).toBe("true");

    // Dragging past activation threshold and returning to the same slot must not toggle visibility
    const claudeRowAgain = document.querySelector<HTMLElement>('[data-provider-id="claude"]');
    const codexRowAgain = document.querySelector<HTMLElement>('[data-provider-id="codex"]');
    await pointerDragRow(claudeRowAgain!, codexRowAgain!, { returnToStart: true });
    expect(renderedSectionHeadings(screen.container)).toEqual(["Antigravity", "Claude", "Codex"]);
    expect(isProviderChecked("claude")).toBe("true");

    // Normal click still toggles visibility cleanly
    await userEvent.click(page.getByRole("menuitemcheckbox", { name: /Codex/ }));
    await vi.waitFor(() => {
      expect(renderedSectionHeadings(screen.container)).toEqual(["Antigravity", "Claude"]);
    });

    // Re-check Codex: it returns to its custom 3rd position
    await userEvent.click(page.getByRole("menuitemcheckbox", { name: /Codex/ }));
    await vi.waitFor(() => {
      expect(renderedSectionHeadings(screen.container)).toEqual(["Antigravity", "Claude", "Codex"]);
    });

    // Unmount and remount: persisted order from localStorage applies immediately
    await screen.unmount();
    await using remounted = await render(<Harness />);
    expect(renderedSectionHeadings(remounted.container)).toEqual([
      "Antigravity",
      "Claude",
      "Codex",
    ]);
  });

  it("supports keyboard reordering with Alt+ArrowUp and Alt+ArrowDown", async () => {
    using _prefs = seedUsagePreferences();
    await using screen = await render(<Harness />);

    await screen.getByRole("button", { name: "3 providers" }).click();
    const claudeItem = document.querySelector<HTMLElement>(
      '[data-provider-id="claude"] [role="menuitemcheckbox"]',
    );
    expect(claudeItem).not.toBeNull();
    claudeItem!.focus();

    await act(() => {
      claudeItem!.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowUp",
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    await vi.waitFor(() => {
      expect(menuProviderOrder().slice(0, 2)).toEqual(["claude", "codex"]);
    });
    expect(renderedSectionHeadings(screen.container)).toEqual(["Claude", "Codex", "Antigravity"]);

    const movedClaude = document.querySelector<HTMLElement>(
      '[data-provider-id="claude"] [role="menuitemcheckbox"]',
    );
    await act(() => {
      movedClaude!.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    await vi.waitFor(() => {
      expect(menuProviderOrder().slice(0, 2)).toEqual(["codex", "claude"]);
    });
    expect(renderedSectionHeadings(screen.container)).toEqual(["Codex", "Claude", "Antigravity"]);
  });
});
