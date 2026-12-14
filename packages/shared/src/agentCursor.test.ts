import { describe, expect, it } from "vite-plus/test";

import { agentCursorGlide, agentCursorLeadMs } from "./agentCursor.ts";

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

  it("never holds an action longer than the old 160 ms move and 40 ms click wait", () => {
    for (const to of [
      { x: 1, y: 1 },
      { x: 300, y: 200 },
      { x: 5000, y: 5000 },
    ]) {
      expect(agentCursorLeadMs({ x: 0, y: 0 }, to)).toBeLessThanOrEqual(160);
    }
    expect(agentCursorLeadMs({ x: 5, y: 5 }, { x: 5, y: 5 })).toBe(0);
  });
});
