import {
  mountAgentCursor,
  type AgentCursorFrame,
  type AgentCursorHandle,
} from "@t3tools/shared/agentCursorDom";
import { useLayoutEffect, useRef } from "react";

import { useBrowserPointerStore } from "~/browser/browserPointerStore";
import { useBrowserSurfaceStore } from "~/browser/browserSurfaceStore";

export function AgentBrowserCursor(props: {
  readonly tabId: string;
  readonly zoomFactor: number;
  readonly controller: "human" | "agent" | "none";
}) {
  const { tabId, zoomFactor, controller } = props;
  const event = useBrowserPointerStore((state) => state.byTabId[tabId] ?? null);
  const content = useBrowserSurfaceStore((state) => state.byTabId[tabId]?.content ?? null);

  if (!event) return null;

  return (
    <AgentCursorMark
      x={event.x}
      y={event.y}
      sequence={event.sequence}
      phase={event.phase}
      target={event.target}
      scale={zoomFactor * (content?.scale ?? 1)}
      offsetX={(content?.x ?? 0) - (content?.scrollLeft ?? 0)}
      offsetY={(content?.y ?? 0) - (content?.scrollTop ?? 0)}
      presence={event.released ? "hidden" : controller === "human" ? "human" : "agent"}
    />
  );
}

export function AgentCursorMark(props: AgentCursorFrame) {
  const { x, y, scale, offsetX, offsetY, sequence, phase, target, presence } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<AgentCursorHandle | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mounts the imperative cursor, whose glides are CSS transitions React must not restart
  useLayoutEffect(() => {
    const cursor = mountAgentCursor(hostRef.current!);
    cursorRef.current = cursor;
    return () => {
      cursor.dispose();
      cursorRef.current = null;
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands each pointer event and layout change to the cursor, which decides between gliding and following
  useLayoutEffect(() => {
    cursorRef.current?.update({ x, y, scale, offsetX, offsetY, sequence, phase, target, presence });
  }, [x, y, scale, offsetX, offsetY, sequence, phase, target, presence]);

  return (
    <div
      ref={hostRef}
      className="pointer-events-none absolute left-0 top-0 z-40 size-0 overflow-visible"
      aria-hidden="true"
      data-agent-browser-cursor
    />
  );
}
