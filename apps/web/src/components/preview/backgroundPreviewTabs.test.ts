import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { describe, expect, it } from "vite-plus/test";

import {
  hiddenBackgroundPreviewSessions,
  preferredPreviewTabToShow,
} from "./backgroundPreviewTabs";

const session = (
  tabId: string,
  overrides: Partial<PreviewSessionSnapshot> = {},
): PreviewSessionSnapshot => ({
  threadId: "thread-1",
  tabId,
  navStatus: { _tag: "Success", url: `http://localhost:3000/${tabId}`, title: tabId },
  canGoBack: false,
  canGoForward: false,
  runtime: "server",
  reveal: false,
  updatedAt: "2026-12-14T00:00:00.000Z",
  ...overrides,
});

describe("backgroundPreviewTabs", () => {
  it("surfaces hidden background agent tabs before creating a blank tab", () => {
    const idle = session("tab_idle", {
      navStatus: { _tag: "Idle" },
      updatedAt: "2026-12-14T00:02:00.000Z",
    });
    const activeBg = session("tab_agent", {
      updatedAt: "2026-12-14T00:01:00.000Z",
    });
    const closingBg = session("tab_closing", {
      updatedAt: "2026-12-14T00:03:00.000Z",
    });
    const state = {
      sessions: { tab_idle: idle, tab_agent: activeBg, tab_closing: closingBg },
      closingTabIds: new Set(["tab_closing"]),
      activeTabId: "tab_idle",
    };

    expect(hiddenBackgroundPreviewSessions(state, []).map((s) => s.tabId)).toEqual([
      "tab_agent",
      "tab_idle",
    ]);
    expect(preferredPreviewTabToShow(state, [])).toBe("tab_agent");

    // Once tab_agent is already open in the panel, it is no longer hidden.
    const shown = [
      { id: "browser:tab_agent" as const, kind: "preview" as const, resourceId: "tab_agent" },
    ];
    expect(hiddenBackgroundPreviewSessions(state, shown).map((s) => s.tabId)).toEqual(["tab_idle"]);
  });
});
