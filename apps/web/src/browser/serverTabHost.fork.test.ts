import { expect, it, vi } from "vite-plus/test";
import { claimServerTab } from "./serverTabHost";

it("streams a second viewer and hands off only to a live window", async () => {
  const events: string[] = [];
  const claim = (windowId: string, background = false) => {
    const attached = Promise.withResolvers<void>();
    const owner = Promise.withResolvers<void>();
    const release = claimServerTab(
      "shared",
      navigator.locks,
      (role) => {
        events.push(windowId + ":" + role);
        attached.resolve();
        if (role === "host") owner.resolve();
      },
      background,
    );
    return { ...attached, owner, release };
  };
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const idle = claim("idle", true);
    const first = claim("work");
    await first.owner.promise;
    vi.runAllTimers();
    await idle.promise;
    idle.release();
    const closed = claim("closed");
    await closed.promise;
    const next = claim("playground");
    await next.promise;
    closed.release();
    first.release();
    await next.owner.promise;
    next.release();
    expect(events).toEqual([
      "work:host",
      "idle:viewer",
      "closed:viewer",
      "playground:viewer",
      "playground:host",
    ]);
  } finally {
    vi.useRealTimers();
  }
});
