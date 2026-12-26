import { describe, expect, it } from "vite-plus/test";

import { agentCursorGlide } from "./agentCursor.ts";

describe("agentCursorGlide", () => {
  it("lengthens with distance up to a cap and leans toward horizontal travel", () => {
    const short = agentCursorGlide({ x: 0, y: 0 }, { x: 40, y: 0 });
    const long = agentCursorGlide({ x: 0, y: 0 }, { x: 4000, y: 0 });
    expect(short.durationMs).toBeGreaterThan(340);
    expect(short.durationMs).toBeLessThan(long.durationMs);
    expect(long.durationMs).toBe(680);
    expect(long.tiltDeg).toBeGreaterThan(20);
    expect(agentCursorGlide({ x: 0, y: 0 }, { x: -4000, y: 0 }).tiltDeg).toBeLessThan(-20);
    expect(agentCursorGlide({ x: 0, y: 0 }, { x: 0, y: 400 }).tiltDeg).toBeCloseTo(0);
  });
});
