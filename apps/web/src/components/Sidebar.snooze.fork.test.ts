import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { appAtomRegistry } from "../rpc/atomRegistry";
import { localEnvironmentIdAtom } from "../state/primaryEnvironment";
import { serverEnvironment } from "../state/server";
import { pickSnoozePreset, resolveSnoozePresets } from "./Sidebar.snooze";

const mac = EnvironmentId.make("mac");
const ocean = EnvironmentId.make("ocean");
const dev = EnvironmentId.make("t3-dev");
const opened = new Date("2026-12-20T12:00:00Z");

afterEach(() => appAtomRegistry.reset());

function setPresets(id: EnvironmentId, minutes: number[] | null) {
  appAtomRegistry.ensureNode(serverEnvironment.settingsValueAtom(id)).setInitialValue(
    minutes === null
      ? null
      : {
          ...DEFAULT_SERVER_SETTINGS,
          snoozePresets: minutes.map((minutes) => ({ kind: "after", minutes })),
        },
  );
}

function setup(local: number[] | null = [15, 30]) {
  appAtomRegistry.ensureNode(localEnvironmentIdAtom).setInitialValue(mac);
  setPresets(mac, local);
  setPresets(ocean, [20]);
  setPresets(dev, [45]);
}

function menu(id: EnvironmentId) {
  return resolveSnoozePresets(opened, "24-hour", id).map((preset) => preset.id);
}

describe("sidebar snooze presets", () => {
  it("shows Mac's durations for an Ocean thread and counts from selection", () => {
    setup();
    const shown = resolveSnoozePresets(opened, "24-hour", ocean);
    expect(shown.map((preset) => preset.id)).toEqual(["after:15", "after:30", "indefinite"]);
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
    setup();
    const expected = menu(mac);
    expect(menu(ocean)).toEqual(expected);
    expect(menu(dev)).toEqual(expected);
    const linked = EnvironmentId.make("new");
    setPresets(linked, [90]);
    expect(menu(linked)).toEqual(expected);
  });

  it("falls back to the owner, then built-in presets while settings are unavailable", () => {
    setup(null);
    expect(menu(ocean)).toEqual(["after:20", "indefinite"]);
    expect(menu(EnvironmentId.make("loading"))).toContain("after:60");
  });

  it("respects an empty list on either machine", () => {
    setup([]);
    expect(menu(ocean)).toEqual(["indefinite"]);
    appAtomRegistry.ensureNode(localEnvironmentIdAtom).setInitialValue(null);
    setPresets(ocean, []);
    expect(menu(ocean)).toEqual(["indefinite"]);
  });
});
