import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";

import type { ThreadPreviewState } from "~/previewStateStore";
import type { RightPanelSurface } from "~/rightPanelStore";

const isLiveSession = (session: PreviewSessionSnapshot) => session.navStatus._tag !== "Idle";

const byActivityDesc = (left: PreviewSessionSnapshot, right: PreviewSessionSnapshot) =>
  Number(isLiveSession(right)) - Number(isLiveSession(left)) ||
  right.updatedAt.localeCompare(left.updatedAt);

/**
 * Returns open preview sessions for a thread that are not yet shown as tabs in
 * the right panel (for example, background agent tabs opened with `open: false`),
 * ordered with active non-idle pages first and most recently updated first.
 */
export function hiddenBackgroundPreviewSessions(
  previewState: Pick<ThreadPreviewState, "sessions" | "closingTabIds">,
  surfaces: ReadonlyArray<RightPanelSurface>,
): Array<PreviewSessionSnapshot> {
  const shownTabIds = new Set(
    surfaces
      .filter((surface) => surface.kind === "preview" && surface.resourceId !== null)
      .map((surface) => surface.resourceId!),
  );
  return Object.values(previewState.sessions)
    .filter(
      (session) =>
        !shownTabIds.has(session.tabId) && !previewState.closingTabIds.has(session.tabId),
    )
    .toSorted(byActivityDesc);
}

/**
 * Picks the best existing tab to show when the user opens the Browser panel:
 * prefers an unshown live background tab, then any live tab, then the active tab.
 */
export function preferredPreviewTabToShow(
  previewState: Pick<ThreadPreviewState, "sessions" | "closingTabIds" | "activeTabId">,
  surfaces: ReadonlyArray<RightPanelSurface>,
): string | null {
  const hidden = hiddenBackgroundPreviewSessions(previewState, surfaces);
  if (hidden[0]) return hidden[0].tabId;
  if (previewState.activeTabId) {
    const active = previewState.sessions[previewState.activeTabId];
    if (active && isLiveSession(active) && !previewState.closingTabIds.has(active.tabId)) {
      return active.tabId;
    }
  }
  const live = Object.values(previewState.sessions)
    .filter((session) => !previewState.closingTabIds.has(session.tabId))
    .toSorted(byActivityDesc)[0];
  return live?.tabId ?? previewState.activeTabId;
}
