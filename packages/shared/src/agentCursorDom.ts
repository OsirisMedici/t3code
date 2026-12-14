// oxlint-disable effecttsgo/global-date, effecttsgo/global-timers -- runs in plain DOM pages (guest pages, the mobile WebView) outside any Effect runtime.
import {
  AGENT_CURSOR_EASE_X,
  AGENT_CURSOR_EASE_Y,
  AGENT_CURSOR_FILL,
  AGENT_CURSOR_HALO_OFFSET_PX,
  AGENT_CURSOR_HALO_PX,
  AGENT_CURSOR_HALO_STOPS,
  AGENT_CURSOR_PATH,
  AGENT_CURSOR_PRESS_DOWN_MS,
  AGENT_CURSOR_PRESS_AT_SHARE,
  AGENT_CURSOR_PRESS_SCALE,
  AGENT_CURSOR_PRESS_UP_MS,
  AGENT_CURSOR_RING_MS,
  AGENT_CURSOR_RING_PX,
  AGENT_CURSOR_SIZE_PX,
  AGENT_CURSOR_STROKE,
  AGENT_CURSOR_TILT_IN_SHARE,
  AGENT_CURSOR_TIP,
  agentCursorGlide,
  type AgentCursorGlide,
} from "./agentCursor.ts";

const TIP_PX = (AGENT_CURSOR_TIP / 24) * AGENT_CURSOR_SIZE_PX;
const HALO_LEFT_PX = AGENT_CURSOR_HALO_OFFSET_PX - AGENT_CURSOR_HALO_PX / 2;
const RING_PX = AGENT_CURSOR_RING_PX;
const cssBezier = (points: readonly number[]) => `cubic-bezier(${points.join(",")})`;

export type AgentCursorPresence = "agent" | "human" | "hidden";

export interface AgentCursorFrame {
  /** Page CSS px. */
  readonly x: number;
  readonly y: number;
  /** Screen px per page CSS px, and where the page's origin sits in the host. */
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
  /** A new sequence is a new agent event; the same one only follows scroll, zoom or resize. */
  readonly sequence: number;
  readonly phase: "move" | "click";
  readonly presence: AgentCursorPresence;
}

export interface AgentCursorHandle {
  readonly update: (frame: AgentCursorFrame) => void;
  readonly dispose: () => void;
}

const PRESENCE_OPACITY: Record<AgentCursorPresence, string> = {
  agent: "1",
  human: "0.3",
  hidden: "0",
};

// Pages can style bare elements; every part starts from `all:initial` so a guest page cannot.
const RESET = "all:initial;display:block;position:absolute;left:0;top:0;pointer-events:none;";

/**
 * Mount the cursor in `host`, which must be positioned. Builds DOM nodes rather than markup so it
 * also runs in guest pages with Trusted Types.
 */
export const mountAgentCursor = (host: HTMLElement): AgentCursorHandle => {
  const document = host.ownerDocument;
  const view = document.defaultView;
  const part = (css: string) => {
    const element = document.createElement("div");
    element.style.cssText = RESET + css;
    return element;
  };
  const root = part(
    "width:0;height:0;overflow:visible;opacity:0;transition:opacity 220ms ease-out;z-index:2147483647;",
  );
  root.setAttribute("aria-hidden", "true");
  root.setAttribute("data-agent-cursor", "");
  const xLayer = part("width:0;height:0;");
  const yLayer = part("width:0;height:0;");
  const halo = part(
    `left:${HALO_LEFT_PX}px;top:${HALO_LEFT_PX}px;width:${AGENT_CURSOR_HALO_PX}px;height:${AGENT_CURSOR_HALO_PX}px;border-radius:50%;background:radial-gradient(closest-side,${AGENT_CURSOR_HALO_STOPS.map(([at, alpha]) => `rgba(30,35,45,${alpha}) ${at * 100}%`).join(",")});`,
  );
  const ring = part(
    `left:${-RING_PX / 2}px;top:${-RING_PX / 2}px;width:${RING_PX}px;height:${RING_PX}px;box-sizing:border-box;border-radius:50%;border:2px solid rgba(107,114,128,.55);opacity:0;`,
  );
  const tilt = part(
    `left:${-TIP_PX}px;top:${-TIP_PX}px;width:${AGENT_CURSOR_SIZE_PX}px;height:${AGENT_CURSOR_SIZE_PX}px;transform-origin:${TIP_PX}px ${TIP_PX}px;`,
  );
  const press = part(
    `width:${AGENT_CURSOR_SIZE_PX}px;height:${AGENT_CURSOR_SIZE_PX}px;transform-origin:${TIP_PX}px ${TIP_PX}px;filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.28));`,
  );
  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  for (const [name, value] of [
    ["width", String(AGENT_CURSOR_SIZE_PX)],
    ["height", String(AGENT_CURSOR_SIZE_PX)],
    ["viewBox", "0 0 24 24"],
    ["style", "all:initial;display:block;overflow:visible;pointer-events:none;"],
  ] as const)
    svg.setAttribute(name, value);
  const path = document.createElementNS(svgNs, "path");
  for (const [name, value] of [
    ["d", AGENT_CURSOR_PATH],
    ["fill", AGENT_CURSOR_FILL],
    ["stroke", AGENT_CURSOR_STROKE],
    ["stroke-width", "1.9"],
    ["stroke-linejoin", "round"],
    ["paint-order", "stroke"],
  ] as const)
    path.setAttribute(name, value);
  svg.append(path);
  press.append(svg);
  tilt.append(press);
  yLayer.append(halo, ring, tilt);
  xLayer.append(yLayer);
  root.append(xLayer);
  host.append(root);

  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number, run: () => void) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      run();
    }, ms);
    timers.add(timer);
    return timer;
  };
  const reducedMotion = () =>
    view?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  let last: AgentCursorFrame | null = null;
  let pressableAt = 0;
  let settle: ReturnType<typeof setTimeout> | undefined;

  const place = (frame: AgentCursorFrame, durationMs: number) => {
    xLayer.style.transition = durationMs
      ? `transform ${durationMs}ms ${cssBezier(AGENT_CURSOR_EASE_X)}`
      : "none";
    yLayer.style.transition = durationMs
      ? `transform ${durationMs}ms ${cssBezier(AGENT_CURSOR_EASE_Y)}`
      : "none";
    xLayer.style.transform = `translateX(${frame.x * frame.scale}px)`;
    yLayer.style.transform = `translateY(${frame.y * frame.scale}px)`;
  };
  const lean = (glide: AgentCursorGlide) => {
    // A retarget leans from wherever the arrow is; the last glide's settle must not undo it.
    if (settle !== undefined) {
      clearTimeout(settle);
      timers.delete(settle);
    }
    const leanMs = glide.durationMs * AGENT_CURSOR_TILT_IN_SHARE;
    tilt.style.transition = `transform ${leanMs}ms cubic-bezier(.2,.7,.3,1)`;
    tilt.style.transform = `rotate(${glide.tiltDeg}deg)`;
    settle = later(leanMs, () => {
      tilt.style.transition = `transform ${glide.durationMs - leanMs}ms cubic-bezier(.45,0,.25,1)`;
      tilt.style.transform = "rotate(0deg)";
    });
  };
  const click = (delayMs: number) =>
    later(delayMs, () => {
      press.style.transition = `transform ${AGENT_CURSOR_PRESS_DOWN_MS}ms ease-out`;
      press.style.transform = `scale(${AGENT_CURSOR_PRESS_SCALE})`;
      later(AGENT_CURSOR_PRESS_DOWN_MS, () => {
        press.style.transition = `transform ${AGENT_CURSOR_PRESS_UP_MS}ms cubic-bezier(.2,.8,.25,1)`;
        press.style.transform = "scale(1)";
      });
      ring.getAnimations?.().forEach((animation) => animation.cancel());
      ring.animate?.(
        [
          { opacity: 0.9, transform: "scale(.35)" },
          { opacity: 0, transform: "scale(1)" },
        ],
        { duration: AGENT_CURSOR_RING_MS, easing: "cubic-bezier(.2,.7,.3,1)" },
      );
    });

  return {
    update: (frame) => {
      root.style.transform = `translate(${frame.offsetX}px,${frame.offsetY}px)`;
      root.style.opacity = PRESENCE_OPACITY[frame.presence];
      const previous = last;
      last = frame;
      if (previous && previous.sequence === frame.sequence) {
        // Scroll, zoom and resize follow at once; only a new agent event glides.
        if (previous.x !== frame.x || previous.y !== frame.y || previous.scale !== frame.scale)
          place(frame, 0);
        return;
      }
      const reduce = reducedMotion();
      const glide =
        reduce || !previous || previous.presence === "hidden"
          ? { durationMs: 0, tiltDeg: 0 }
          : agentCursorGlide(previous, frame);
      const now = Date.now();
      if (glide.durationMs > 0 || !previous || previous.x !== frame.x || previous.y !== frame.y) {
        place(frame, glide.durationMs);
        pressableAt = now + glide.durationMs * AGENT_CURSOR_PRESS_AT_SHARE;
        if (!reduce) lean(glide);
      }
      if (frame.phase === "click" && !reduce) click(Math.max(0, pressableAt - now));
    },
    dispose: () => {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      root.remove();
    },
  };
};
