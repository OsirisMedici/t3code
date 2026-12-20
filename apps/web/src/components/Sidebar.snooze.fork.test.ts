import { DEFAULT_SERVER_SETTINGS, EnvironmentId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

import { serverEnvironment } from "../state/server";
import { pickSnoozePreset, resolveSnoozePresets } from "./Sidebar.snooze";

vi.mock("../state/primaryEnvironment", async () => {
  const { Atom } = await import("effect/reactivity");
  return { primaryEnvironmentIdAtom: Atom.make("mac") };
});

vi.mock("../state/server", () => ({ serverEnvironment: { settingsValueAtom: vi.fn() } }));
vi.mock("./ui/toast", () => ({ toastManager: { add: vi.fn() } }));

const mac = EnvironmentId.make("mac");
const ocean = EnvironmentId.make("ocean");
const dev = EnvironmentId.make("t3-dev");
const opened = new Date("2026-12-20T12:00:00Z");

function setup(local: number[] | null = [15, 30]) {
  const machines = new Map<EnvironmentId, number[] | null>([
    [mac, local],
    [ocean, [20]],
    [dev, [45]],
  ]);
  vi.mocked(serverEnvironment.settingsValueAtom).mockImplementation((id) => {
    const minutes = machines.get(id);
    return Atom.make(
      minutes
        ? {
            ...DEFAULT_SERVER_SETTINGS,
            snoozePresets: minutes.map((minutes) => ({ kind: "after" as const, minutes })),
          }
        : null,
    );
  });
  return machines;
}

function menu(id: EnvironmentId) {
  return resolveSnoozePresets(opened, "24-hour", id).map((preset) => preset.id);
}

describe("sidebar snooze presets", () => {
  it("shows Mac's durations for an Ocean thread and counts from selection", () => {
    setup();
    const shown = resolveSnoozePresets(opened, "24-hour", ocean);
    expect(shown.map((preset) => preset.id)).toEqual(["after:15", "after:30"]);
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-20T12:02:00Z") });
    try {
      expect(pickSnoozePreset(shown, "after:15", "24-hour", ocean)?.snoozedUntil).toBe(
        "2026-12-20T12:17:00.000Z",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses the same menu whichever machine leads a bulk selection, including new links", () => {
    const machines = setup();
    const expected = menu(mac);
    expect(menu(ocean)).toEqual(expected);
    expect(menu(dev)).toEqual(expected);
    const linked = EnvironmentId.make("new");
    machines.set(linked, [90]);
    expect(menu(linked)).toEqual(expected);
  });

  it("falls back to the owner, then built-in presets while settings are unavailable", () => {
    setup(null);
    expect(menu(ocean)).toEqual(["after:20"]);
    expect(menu(EnvironmentId.make("loading"))).toContain("after:60");
  });

  it("respects an empty list on either machine", () => {
    const machines = setup([]);
    expect(menu(ocean)).toEqual([]);
    machines.delete(mac);
    machines.set(ocean, []);
    expect(menu(ocean)).toEqual([]);
  });
});
