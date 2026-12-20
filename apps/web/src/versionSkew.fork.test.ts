import { describe, expect, it, vi } from "vite-plus/test";

import { resolveFleetTargetVersion } from "./components/sidebar/updateEverything.logic";
import { resolveVersionMismatch } from "./versionSkew";

describe("linked server releases on Osiris Nightly", () => {
  it("keeps other desktop feeds unchanged", () => {
    vi.stubEnv("T3CODE_DESKTOP_UPDATE_REPOSITORY", "pingdotgg/t3code");
    try {
      const version = "0.1.18-nightly.20261220.6533001";
      expect(resolveFleetTargetVersion(version, null)).toBe(version);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each([
    ["6504003", "6504"],
    ["6504004", "6504"],
    ["6533001", "6533"],
  ])("targets the published CLI for desktop build %s", (build, release) => {
    vi.stubEnv("T3CODE_DESKTOP_UPDATE_REPOSITORY", "OsirisMedici/t3code");
    try {
      const desktop = `0.1.18-nightly.20261220.${build}`;
      const upstream = `0.1.18-nightly.20261220.${release}`;
      expect(resolveFleetTargetVersion(desktop, null)).toBe(upstream);
      expect(resolveVersionMismatch("0.1.18-nightly.20261220.6501", desktop)?.clientVersion).toBe(
        upstream,
      );
      expect(resolveVersionMismatch(upstream, desktop)).toBeNull();
      expect(resolveVersionMismatch("0.1.18-nightly.20261220.6540", desktop)).toBeNull();
      expect(resolveFleetTargetVersion(desktop, "0.1.18-nightly.20261220.6540")).toBe(
        "0.1.18-nightly.20261220.6540",
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
