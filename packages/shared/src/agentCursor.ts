/**
 * The agent's browser cursor. The panel, mini-player, mobile stream and both recorders draw it from
 * this one motion model, and the server paces actions with the same numbers, so every surface glides
 * the same way. Motion runs only on CSS transitions started by an event, never a repaint loop.
 */

export interface AgentCursorPoint {
  readonly x: number;
  readonly y: number;
}

export interface AgentCursorGlide {
  readonly durationMs: number;
  readonly tiltDeg: number;
}

// Long hops are capped so the arrow is nearly there by the time the action's effect paints.
const GLIDE_BASE_MS = 340;
const GLIDE_MS_PER_PX = 0.5;
const GLIDE_MAX_MS = 680;
const MAX_TILT_DEG = 28;
/** Hops shorter than this tilt proportionally less, so a nudge does not swing the arrow. */
const FULL_TILT_DISTANCE_PX = 140;
const LEAD_SHARE = 0.35;
/** Under the 160 ms move plus 40 ms click lead actions used to wait, so no step gets slower. */
const MAX_LEAD_MS = 160;
const APPEAR_LEAD_MS = 120;

/**
 * Cubic-bezier control points: steep ease-outs that cover most of a hop within the action's lead,
 * then a long soft settle. X leads Y, so a diagonal hop bows into a gentle arc.
 */
export const AGENT_CURSOR_EASE_X = [0.16, 1, 0.3, 1] as const;
export const AGENT_CURSOR_EASE_Y = [0.22, 1, 0.36, 1] as const;
/** The arrow leans toward its heading over this share of the glide, then settles upright. */
export const AGENT_CURSOR_TILT_IN_SHARE = 0.3;
export const AGENT_CURSOR_PRESS_DOWN_MS = 90;
export const AGENT_CURSOR_PRESS_UP_MS = 260;
export const AGENT_CURSOR_PRESS_SCALE = 0.86;
export const AGENT_CURSOR_RING_MS = 560;
/** A click presses once the glide has covered about nine tenths of the hop, as the page reacts. */
export const AGENT_CURSOR_PRESS_AT_SHARE = 0.36;

/** Lucide's MousePointer2 in a 24px box; its tip sits at about (4.3, 4.3). */
export const AGENT_CURSOR_PATH =
  "M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z";
export const AGENT_CURSOR_FILL = "#6b7280";
export const AGENT_CURSOR_STROKE = "#ffffff";
export const AGENT_CURSOR_SIZE_PX = 22;
export const AGENT_CURSOR_TIP = 4.3;
const TIP_PX = (AGENT_CURSOR_TIP / 24) * AGENT_CURSOR_SIZE_PX;
export const AGENT_CURSOR_HALO_PX = 68;
/** The halo centres on the arrow's body, this far right of and below the tip. */
export const AGENT_CURSOR_HALO_OFFSET_PX = 10 - TIP_PX;
export const AGENT_CURSOR_RING_PX = 36;
/** Radial halo stops as [offset, alpha] over a dark slate. */
export const AGENT_CURSOR_HALO_STOPS = [
  [0, 0.3],
  [0.4, 0.18],
  [0.72, 0.06],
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

/**
 * How long an action waits after reporting its move before it dispatches. The ease-out curve has
 * covered most of the hop by then; the rest of the glide overlaps the action itself.
 */
export const agentCursorLeadMs = (from: AgentCursorPoint | null, to: AgentCursorPoint) => {
  if (!from) return APPEAR_LEAD_MS;
  return Math.round(Math.min(MAX_LEAD_MS, agentCursorGlide(from, to).durationMs * LEAD_SHARE));
};
