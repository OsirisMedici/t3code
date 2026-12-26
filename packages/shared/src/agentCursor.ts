import type { AgentCursorTarget } from "@t3tools/contracts/desktopBrowser";
/**
 * The agent's browser cursor. The panel, mini-player, mobile stream and both recorders draw it from
 * this one motion model, independent of action dispatch. Motion runs only on CSS transitions started by an event, never a repaint loop.
 */

export interface AgentCursorPoint {
  readonly x: number;
  readonly y: number;
}

export const isAgentCursorTarget = (target: unknown): target is AgentCursorTarget =>
  typeof target === "object" &&
  target !== null &&
  "tool" in target &&
  (target.tool === "point" ||
    target.tool === "drag" ||
    target.tool === "type" ||
    target.tool === "select") &&
  "width" in target &&
  typeof target.width === "number" &&
  Number.isFinite(target.width) &&
  "height" in target &&
  typeof target.height === "number" &&
  Number.isFinite(target.height);

export const AGENT_CURSOR_IDLE_MS = 1250;
export const AGENT_CURSOR_REVEAL_SHARE = 0.29;
export interface AgentCursorGlide {
  readonly durationMs: number;
  readonly tiltDeg: number;
}

// Limit the settling time even on a large display.
const GLIDE_BASE_MS = 340;
const GLIDE_MS_PER_PX = 0.5;
const GLIDE_MAX_MS = 680;
const MAX_TILT_DEG = 28;
/** Hops shorter than this tilt proportionally less, so a nudge does not swing the arrow. */
const FULL_TILT_DISTANCE_PX = 140;
/**
 * Cubic-bezier control points: steep ease-outs that cover most of a hop early,
 * then a long soft settle. X leads Y, so a diagonal hop bows into a gentle arc.
 */
export const AGENT_CURSOR_EASE_X = [0.16, 1, 0.3, 1] as const;
export const AGENT_CURSOR_EASE_Y = [0.22, 1, 0.36, 1] as const;
/** The arrow leans toward its heading over this share of the glide, then settles upright. */
export const AGENT_CURSOR_TILT_IN_SHARE = 0.3;
export const AGENT_CURSOR_PRESS_DOWN_MS = 90;
export const AGENT_CURSOR_PRESS_UP_MS = 260;
export const AGENT_CURSOR_PRESS_SCALE = 0.76;
export const AGENT_CURSOR_RING_MS = 560;
/** A click presses once the glide has covered about nine tenths of the hop, as the page reacts. */
export const AGENT_CURSOR_PRESS_AT_SHARE = 0.36;

/** Icons use a 24px viewBox. The anchor stays on the actual hit point as tools change. */
export const AGENT_CURSOR_ICONS = {
  arrow: {
    tipX: 4.3,
    tipY: 4.3,
    path: "M4.3 4.3Q4.8 3.8 5.9 4.2L21 10.2Q22.7 11 20.9 11.9L14.6 14.4Q14.4 14.5 14.3 14.8L11.9 21Q11 22.8 10.2 21L4.2 5.9Q3.8 4.8 4.3 4.3Z",
    fold: "M5 5L14.5 14.4L20.8 11.7Q21.8 11.1 20.6 10.6Z",
  },
  point: {
    tipX: 9,
    tipY: 2,
    path: "M7.5 12V3.6C7.5 1 11 1 11 3.6V9C11 7 14.3 7 14.3 9.5C14.3 7.7 17.3 8.5 17.4 10.6C18 9.4 20.7 10 20.6 12.6L20 17Q19.6 19 18 21.5H9.7L4 14Q2.6 11.5 5.4 11L7.5 13Z",
    fold: "M9 4Q9 2.6 10 3.8V12L9 11Z",
  },
  type: {
    tipX: 12,
    tipY: 12,
    path: "M7 2H9Q11 2 12 3Q13 2 15 2H17V5H15Q13.5 5 13.5 6.5V17.5Q13.5 19 15 19H17V22H15Q13 22 12 21Q11 22 9 22H7V19H9Q10.5 19 10.5 17.5V6.5Q10.5 5 9 5H7Z",
    fold: "M8 3H11L12 4L13 3H16V4H14L12 6L10 4H8Z",
  },
  select: {
    tipX: 12,
    tipY: 12,
    path: "M7 2H10L12 4L14 2H17V5H15Q13.5 5 13.5 6.5V17.5Q13.5 19 15 19H17V22H14L12 20L10 22H7V19H9Q10.5 19 10.5 17.5V6.5Q10.5 5 9 5H7Z M8 8L3 12L8 16Z",
    fold: "M4 12L7 10V14Z",
  },
  drag: {
    tipX: 12,
    tipY: 12,
    path: "M5 13V9Q5 6.5 8.5 7.1V6Q8.5 3.5 12.3 5V4.8Q15.7 3 16.2 6.5V7Q20 5.5 20.2 9V14Q20 19 17.5 21H9Q5 18 2.8 13.8Q2 10.8 5 11.3Z",
    fold: "M8 8H9V12H8ZM12 6H13V11H12ZM16 7H17V12H16Z",
  },
} as const;
export const AGENT_CURSOR_FILL = "oklch(0.488 0.217 264)";
export const AGENT_CURSOR_STROKE = "#ffffff";
export const AGENT_CURSOR_SIZE_PX = 32;
export const AGENT_CURSOR_HALO_PX = 74;
export const AGENT_CURSOR_RING_PX = 56;
/** Radial halo stops as [offset, alpha] over the accent color. */
export const AGENT_CURSOR_HALO_STOPS = [
  [0, 0.24],
  [0.4, 0.13],
  [0.72, 0.04],
  [1, 0],
] as const;

export const agentCursorGlide = (
  from: AgentCursorPoint | null,
  to: AgentCursorPoint,
): AgentCursorGlide => {
  if (!from) return { durationMs: 0, tiltDeg: 0 };
  const dx = to.x - from.x;
  const distance = Math.hypot(dx, to.y - from.y);
  if (distance < 1) return { durationMs: 0, tiltDeg: 0 };
  return {
    durationMs: Math.round(Math.min(GLIDE_MAX_MS, GLIDE_BASE_MS + GLIDE_MS_PER_PX * distance)),
    tiltDeg: MAX_TILT_DEG * (dx / distance) * Math.min(1, distance / FULL_TILT_DISTANCE_PX),
  };
};
