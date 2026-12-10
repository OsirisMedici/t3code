import type { DesktopPreviewPointerEvent } from "@t3tools/contracts";
import { MousePointer2 } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "~/lib/utils";

import { useBrowserPointerStore } from "~/browser/browserPointerStore";
import { useBrowserSurfaceStore } from "~/browser/browserSurfaceStore";

import { agentBrowserCursorOpacity, type BrowserController } from "./agentBrowserCursorLogic";

const CURSOR_ACTIVE_MS = 700;

export function AgentBrowserCursor(props: {
  readonly tabId: string;
  readonly zoomFactor: number;
  readonly controller: BrowserController;
}) {
  const { tabId, zoomFactor, controller } = props;
  const event = useBrowserPointerStore((state) => state.byTabId[tabId] ?? null);
  const content = useBrowserSurfaceStore((state) => state.byTabId[tabId]?.content ?? null);

  if (!event) return null;

  return (
    <AgentBrowserCursorEvent
      event={event}
      content={content}
      zoomFactor={zoomFactor}
      controller={controller}
    />
  );
}

function AgentBrowserCursorEvent(props: {
  readonly event: DesktopPreviewPointerEvent;
  readonly content: {
    readonly x: number;
    readonly y: number;
    readonly scale: number;
    readonly scrollLeft: number;
    readonly scrollTop: number;
  } | null;
  readonly zoomFactor: number;
  readonly controller: BrowserController;
}) {
  const { event, content, zoomFactor, controller } = props;
  const scale = zoomFactor * (content?.scale ?? 1);
  const offsetX = (content?.x ?? 0) - (content?.scrollLeft ?? 0);
  const offsetY = (content?.y ?? 0) - (content?.scrollTop ?? 0);
  const { target } = event;
  return (
    <AgentCursorMark
      phase={event.phase}
      sequence={event.sequence}
      left={event.x * scale + offsetX}
      top={event.y * scale + offsetY}
      {...(target && {
        target: {
          left: target.x * scale + offsetX,
          top: target.y * scale + offsetY,
          width: target.width * scale,
          height: target.height * scale,
        },
      })}
      controller={controller}
    />
  );
}

export interface AgentCursorTarget {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

const TARGET_OUTSET_PX = 3;

export function AgentCursorMark(props: {
  readonly phase: "move" | "click";
  readonly sequence: number;
  readonly left: number;
  readonly top: number;
  readonly target?: AgentCursorTarget | undefined;
  readonly controller: BrowserController;
}) {
  const { phase, sequence, left, top, target, controller } = props;
  const [inactiveSequence, setInactiveSequence] = useState<number | null>(null);
  const active = inactiveSequence !== sequence;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- timer fades the agent cursor after each move or click
  useEffect(() => {
    const timeout = window.setTimeout(() => setInactiveSequence(sequence), CURSOR_ACTIVE_MS);
    return () => window.clearTimeout(timeout);
  }, [sequence]);

  return (
    <>
      {target ? (
        <div
          className={cn(
            "pointer-events-none absolute left-0 top-0 z-30 rounded-md ring-2 ring-primary/70 transition-[opacity,transform,width,height,background-color] duration-150 ease-out motion-reduce:transition-none",
            phase === "click" ? "bg-primary/20" : "bg-primary/10",
          )}
          style={{
            opacity: active && controller !== "human" ? 1 : 0,
            transform: `translate3d(${target.left - TARGET_OUTSET_PX}px, ${target.top - TARGET_OUTSET_PX}px, 0)`,
            width: target.width + TARGET_OUTSET_PX * 2,
            height: target.height + TARGET_OUTSET_PX * 2,
          }}
          aria-hidden="true"
          data-agent-browser-cursor-target
        />
      ) : null}
      <div
        className="pointer-events-none absolute left-0 top-0 z-40 transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none"
        style={{
          opacity: agentBrowserCursorOpacity(active, controller),
          transform: `translate3d(${left}px, ${top}px, 0)`,
        }}
        aria-hidden="true"
        data-agent-browser-cursor
      >
        {phase === "click" ? (
          <span
            key={sequence}
            className="absolute left-0.5 top-0.5 size-4 animate-status-ping rounded-full bg-primary/25 motion-reduce:animate-none"
          />
        ) : null}
        <MousePointer2
          className={cn(
            "relative size-5 -translate-x-0.5 -translate-y-0.5 fill-background stroke-2 text-primary drop-shadow-sm transition-transform duration-150 ease-out motion-reduce:transition-none",
            phase === "click" && active && "scale-90",
          )}
        />
      </div>
    </>
  );
}
