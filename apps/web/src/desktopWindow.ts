const windowId = typeof window === "undefined" ? undefined : window.desktopBridge?.windowId;
export const secondaryWindowId = windowId && windowId !== "main" ? windowId : null;

export function isSecondaryWindow(): boolean {
  return secondaryWindowId !== null;
}

/** Web tabs and the first desktop window keep their existing storage keys. */
export function windowStorageKey(key: string): string {
  return secondaryWindowId === null ? key : `window:${secondaryWindowId}:${key}`;
}
