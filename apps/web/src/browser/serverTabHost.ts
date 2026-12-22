import { create } from "zustand";

type Role = "host" | "viewer";

export const useServerTabHosts = create<ReadonlyMap<string, Role>>(() => new Map());

// One debugger can drive a server tab. Other windows use the existing stream until
// Chromium releases the owner's lock, including when that renderer crashes.
export function claimServerTab(
  key: string,
  locks: LockManager,
  onRole: (role: Role) => void,
  background = false,
) {
  const controller = new AbortController();
  const { signal } = controller;
  const held = Promise.withResolvers<void>();
  const own = () => {
    if (!signal.aborted) onRole("host");
    return held.promise;
  };
  const name = "t3:server-tab:" + key;
  const request = () =>
    locks
      .request(name, { ifAvailable: true }, async (lock) => {
        if (signal.aborted) return;
        if (lock) return own();
        onRole("viewer");
        await locks.request(name, { signal }, own);
      })
      .catch((error: unknown) => {
        if (!signal.aborted) {
          console.error("Unable to reserve the desktop browser tab", error);
          onRole("viewer");
        }
      });
  // The server announces new tabs to every window. Give the one showing the thread
  // a head start, but still serve agent-initiated tabs when nobody is looking.
  const pending = background ? setTimeout(() => void request(), 750) : undefined;
  if (!background) void request();
  return () => {
    clearTimeout(pending);
    controller.abort();
    held.resolve();
  };
}
