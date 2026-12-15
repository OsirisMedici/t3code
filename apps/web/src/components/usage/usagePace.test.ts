import { describe, it, expect } from "vite-plus/test";
import { estimate, HOUR, reviewPace } from "./usagePace";

const min = HOUR / 60;
const reset = 5 * HOUR;
const rows = [0, 30, 60, 90, 120].map((t) => [t * min, t / 3, reset] as const);

describe("subscription allowance forecasts", () => {
  it("distinguishes current bursts from sustained pace, with no extrapolation across resets or refills", () => {
    expect(estimate(rows, [150 * min, 60, reset], 150 * min)).toMatchObject({
      current: HOUR,
      typical: 100 * min,
    });
    expect(estimate(rows, [150 * min, 40, reset], 150 * min)?.current).toBe("reset");
    expect(estimate(rows, [150 * min, 10, reset], 150 * min)?.current).toBeNull();
    expect(estimate(rows, [150 * min, 60, reset + 1], 150 * min)?.current).toBeNull();
    expect(estimate(rows, [150 * min, 60, reset], 180 * min)).toBeNull();
    expect(estimate([], [150 * min, 60, reset], 150 * min)).toMatchObject({
      current: null,
      typical: null,
    });
    expect(estimate(rows, [150 * min, 100, reset], 150 * min)).toBeNull();
    expect(estimate(rows, [150 * min, 60, reset], reset)).toBeNull();
  });

  it("scores a depletion once and ignores unobserved gaps", () => {
    const hit = [0, 15, 30, 45, 60, 75].map(
      (t) => [t * min, Math.min(100, 40 + t), reset] as const,
    );
    const resetSeen = [240, 255, 270, 285, 300].map(
      (t) => [t * min, t === 300 ? 0 : 10, t === 300 ? 2 * reset : reset] as const,
    );
    expect(
      reviewPace({ hit, resetSeen, gap: [...hit.slice(0, 3), hit[4]!] }).scores.current,
    ).toEqual({ correct: 2, total: 2, errors: [0] });
  });
});
