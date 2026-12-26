import type { AgentCursorTarget } from "@t3tools/contracts/desktopBrowser";
import type { DesktopPreviewPointerEvent } from "@t3tools/contracts/ipc";
import { create } from "zustand";

/** The agent cursor's last spot on a tab; it stays parked there until the agent's turn ends. */
export interface AgentPointer {
  readonly phase: "move" | "click";
  readonly target?: AgentCursorTarget | undefined;
  readonly x: number;
  readonly y: number;
  readonly sequence: number;
  readonly released: boolean;
}

interface BrowserPointerStoreState {
  readonly byTabId: Record<string, AgentPointer>;
  readonly apply: (event: DesktopPreviewPointerEvent) => void;
}

export const useBrowserPointerStore = create<BrowserPointerStoreState>()((set) => ({
  byTabId: {},
  apply: ({ tabId, phase, x, y, sequence, target }) =>
    set((state) => {
      const previous = state.byTabId[tabId];
      const next =
        phase !== "release"
          ? { phase, x, y, sequence, target, released: false }
          : previous && { ...previous, released: true };
      if (!next) return state;
      return { byTabId: { ...state.byTabId, [tabId]: next } };
    }),
}));
