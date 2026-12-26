import type { AgentCursorTarget } from "@t3tools/contracts/desktopBrowser";
// oxlint-disable effecttsgo/global-date, effecttsgo/global-timers -- runs in plain DOM pages (guest pages, the mobile WebView) outside any Effect runtime.
import {
  AGENT_CURSOR_EASE_X,
  AGENT_CURSOR_EASE_Y,
  AGENT_CURSOR_FILL,
  AGENT_CURSOR_ICONS,
  AGENT_CURSOR_IDLE_MS,
  AGENT_CURSOR_REVEAL_SHARE,
  AGENT_CURSOR_HALO_PX,
  AGENT_CURSOR_HALO_STOPS,
  AGENT_CURSOR_PRESS_DOWN_MS,
  AGENT_CURSOR_PRESS_AT_SHARE,
  AGENT_CURSOR_PRESS_SCALE,
  AGENT_CURSOR_PRESS_UP_MS,
  AGENT_CURSOR_RING_MS,
  AGENT_CURSOR_RING_PX,
  AGENT_CURSOR_SIZE_PX,
  AGENT_CURSOR_STROKE,
  AGENT_CURSOR_TILT_IN_SHARE,
  agentCursorGlide,
  type AgentCursorGlide,
} from "./agentCursor.ts";

const INK = `var(--primary,${AGENT_CURSOR_FILL})`;
const HALO_LEFT_PX = -AGENT_CURSOR_HALO_PX / 2;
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
  readonly target?: AgentCursorTarget | undefined;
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
    `left:${HALO_LEFT_PX}px;top:${HALO_LEFT_PX}px;width:${AGENT_CURSOR_HALO_PX}px;height:${AGENT_CURSOR_HALO_PX}px;border-radius:50%;background:radial-gradient(closest-side,${AGENT_CURSOR_HALO_STOPS.map(([at, alpha]) => `color-mix(in srgb,${INK} ${alpha * 100}%, transparent) ${at * 100}%`).join(",")});`,
  );
  const ring = part(
    `left:${-RING_PX / 2}px;top:${-RING_PX / 2}px;width:${RING_PX}px;height:${RING_PX}px;box-sizing:border-box;border-radius:50%;border:2px solid color-mix(in srgb,${INK} 72%, transparent);opacity:0;`,
  );
  const tilt = part(
    `width:${AGENT_CURSOR_SIZE_PX}px;height:${AGENT_CURSOR_SIZE_PX}px;transform-origin:0 0;`,
  );
  const press = part(
    `width:${AGENT_CURSOR_SIZE_PX}px;height:${AGENT_CURSOR_SIZE_PX}px;transform-origin:0 0;filter:drop-shadow(0 1.5px 1.8px rgba(0,0,0,.25));`,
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
    ["fill", INK],
    ["stroke", AGENT_CURSOR_STROKE],
    ["stroke-width", "2.35"],
    ["stroke-linejoin", "round"],
    ["paint-order", "stroke"],
  ] as const)
    path.setAttribute(name, value);
  const fold = document.createElementNS(svgNs, "path");

  fold.setAttribute("fill", `color-mix(in srgb,${INK} 55%,white)`);
  svg.append(path, fold);
  press.append(svg);
  tilt.append(press);
  yLayer.append(halo, ring, tilt);
  xLayer.append(yLayer);
  const highlight = part(
    `box-sizing:border-box;border:1.5px solid ${INK};box-shadow:0 0 0 4px color-mix(in srgb,${INK} 16%,transparent);border-radius:9px;opacity:0;`,
  );
  const waiting = part(
    `top:-31px;left:10px;width:38px;height:21px;border:1px solid white;border-radius:12px 12px 12px 4px;background:${INK};box-shadow:0 2px 7px #0002;opacity:0;transition:opacity 170ms ease-out;`,
  );
  for (let i = 0; i < 3; i++)
    waiting.append(
      part(`left:${8 + i * 9}px;top:8px;width:4px;height:4px;border-radius:50%;background:white;`),
    );
  yLayer.append(waiting);
  root.append(highlight, xLayer);
  const shape = (name: keyof typeof AGENT_CURSOR_ICONS) => {
    const icon = AGENT_CURSOR_ICONS[name];
    path.setAttribute("d", icon.path);
    fold.setAttribute("d", icon.fold);
    svg.style.transform = `translate(${(-icon.tipX * AGENT_CURSOR_SIZE_PX) / 24}px,${(-icon.tipY * AGENT_CURSOR_SIZE_PX) / 24}px)`;
  };
  const locate = (frame: AgentCursorFrame) => {
    const t = frame.target;
    if (!t) return;
    highlight.style.width = `${t.width * frame.scale}px`;
    highlight.style.height = `${t.height * frame.scale}px`;
    highlight.style.transform = `translate(${(frame.x - t.width / 2) * frame.scale}px,${(frame.y - t.height / 2) * frame.scale}px)`;
  };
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
  let pendingPress: ReturnType<typeof setTimeout> | undefined;
  let settle: ReturnType<typeof setTimeout> | undefined;

  let idle: ReturnType<typeof setTimeout> | undefined;
  let arrival: ReturnType<typeof setTimeout> | undefined;
  const cancel = (timer: ReturnType<typeof setTimeout> | undefined) => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.delete(timer);
    }
  };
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
    cancel(settle);
    const leanMs = glide.durationMs * AGENT_CURSOR_TILT_IN_SHARE;
    tilt.style.transition = `transform ${leanMs}ms cubic-bezier(.2,.7,.3,1)`;
    tilt.style.transform = `rotate(${glide.tiltDeg}deg)`;
    settle = later(leanMs, () => {
      tilt.style.transition = `transform ${glide.durationMs - leanMs}ms cubic-bezier(.45,0,.25,1)`;
      tilt.style.transform = "rotate(0deg)";
    });
  };
  const click = (delayMs: number) => {
    pendingPress = later(delayMs, () => {
      pendingPress = undefined;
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
  };

  return {
    update: (frame) => {
      root.style.transform = `translate(${frame.offsetX}px,${frame.offsetY}px)`;
      root.style.opacity = PRESENCE_OPACITY[frame.presence];
      const previous = last;
      last = frame;
      if (frame.presence !== "agent") {
        ring.getAnimations?.().forEach((a) => a.cancel());
        press.style.transform = "scale(1)";
      }
      const fresh = previous?.sequence !== frame.sequence;
      const reduce = reducedMotion();
      const glide =
        !fresh || reduce || !previous || previous.presence === "hidden"
          ? { durationMs: 0, tiltDeg: 0 }
          : agentCursorGlide(previous, frame);
      waiting.style.transition = reduce ? "none" : "opacity 170ms ease-out";
      root.style.transition = reduce ? "none" : "opacity 220ms ease-out";
      if (fresh || previous?.presence !== frame.presence) {
        cancel(idle);
        cancel(arrival);
        waiting.style.opacity = "0";
        highlight.getAnimations?.().forEach((a) => a.cancel());
        shape("arrow");
        if (frame.presence === "agent") {
          const target = frame.target;
          if (fresh && target && target.width > 0 && target.height > 0) {
            const delay = glide.durationMs * AGENT_CURSOR_REVEAL_SHARE;
            const reveal = () => {
              shape(target.tool);
              if (!reduce && target.width <= 720 && target.height <= 220)
                highlight.animate?.(
                  [{ opacity: 0 }, { opacity: 0.85, offset: 0.18 }, { opacity: 0 }],
                  { duration: 720, easing: "ease-out" },
                );
            };
            if (delay > 0) arrival = later(delay, reveal);
            else reveal();
          }
          // A single idle cue while the agent retains control. No looping animation.
          idle = later(AGENT_CURSOR_IDLE_MS, () => {
            shape("arrow");
            waiting.style.opacity = "1";
          });
        }
      }
      if (
        fresh ||
        previous?.scale !== frame.scale ||
        previous?.x !== frame.x ||
        previous?.y !== frame.y
      )
        locate(frame);
      // A fast batch may reach the next target before the previous press is due.
      if (
        pendingPress !== undefined &&
        (frame.sequence !== previous?.sequence || frame.presence !== "agent")
      ) {
        cancel(pendingPress);
        pendingPress = undefined;
      }
      if (previous && !fresh) {
        // Scroll, zoom and resize follow at once; only a new agent event glides.
        if (previous.x !== frame.x || previous.y !== frame.y || previous.scale !== frame.scale)
          place(frame, 0);
        return;
      }
      const now = Date.now();
      if (glide.durationMs > 0 || !previous || previous.x !== frame.x || previous.y !== frame.y) {
        place(frame, glide.durationMs);
        pressableAt = now + glide.durationMs * AGENT_CURSOR_PRESS_AT_SHARE;
        if (glide.durationMs > 0) lean(glide);
      }
      if (frame.phase === "click" && frame.presence === "agent" && !reduce)
        click(Math.max(0, pressableAt - now));
    },
    dispose: () => {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      root.remove();
    },
  };
};

/** Convert any resolved CSS color (including imported OKLCH themes) once for the canvas recorder. */
export function recordingCursorColor(document: Document) {
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!ctx) return "#1b4ed8";
  ctx.fillStyle = AGENT_CURSOR_FILL;
  ctx.fillStyle =
    document.defaultView
      ?.getComputedStyle(document.documentElement)
      .getPropertyValue("--primary")
      .trim() || AGENT_CURSOR_FILL;
  ctx.fillRect(0, 0, 1, 1);
  return (
    "#" +
    Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3), (channel) =>
      channel.toString(16).padStart(2, "0"),
    ).join("")
  );
}
