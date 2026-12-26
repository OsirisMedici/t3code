import { parseScopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ReadAloudSource } from "@t3tools/client-runtime/read-aloud";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  clampReadAloudSpeed,
  READ_ALOUD_LABELS,
  READ_ALOUD_MAX_SPEED,
  READ_ALOUD_MIN_SPEED,
  READ_ALOUD_SPEED_STEP,
} from "@t3tools/contracts/readAloud";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CornerUpLeftIcon,
  Loader2Icon,
  MinusIcon,
  MousePointerClickIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { cn } from "~/lib/utils";
import { useClientSettings, updateClientSettings } from "../../hooks/useSettings";
import { useQuietThreadShell } from "../../state/entities";
import { readAloudController } from "../../speech/readAloud";
import {
  isReadAloudBarPresented,
  readAloudAway,
  readAloudPickMode,
  registerPresentedReadAloudBar,
  requestReturnToReadAloud,
  returnToReadAloud,
  setReadAloudPickMode,
  stepReadAloudBlock,
  subscribeReadAloudAway,
  subscribeReadAloudBarPresented,
  subscribeReadAloudPickMode,
  toggleReadAloudPickMode,
} from "../../speech/readAloudHighlight";
import { useReadAloudVoices, voiceAvatarPresentation } from "../../speech/useReadAloudVoices";
import { buildThreadRouteParams } from "../../threadRoutes";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { toastReadAloudError } from "./ReadAloudButton";

const SPEED_PRESETS = [0.75, 1, 1.5, 2, 2.5, 3, 4, 4.5] as const;
const METER_BAR_IDS = ["left", "center", "right"] as const;
const WORDS_PER_MINUTE_AT_1X = 180;
const RAIL_TOP_DEFAULT = 84;
const RAIL_TOP_MIN = 52;
const RAIL_TOP_MAX = 420;
const READ_ALOUD_PREVIEW_ID = "read-aloud-preview";

/**
 * Minimum right-edge gutter (px) required so the 46px vertical rail + 12px right inset
 * never overlaps chat text, keeping at least 18px of clear breathing room.
 */
export const READ_ALOUD_RAIL_MIN_GUTTER_PX = 76;

export function hasReadAloudRightRailClearance(rightGutterPx: number): boolean {
  return Number.isFinite(rightGutterPx) && rightGutterPx >= READ_ALOUD_RAIL_MIN_GUTTER_PX;
}

export function resolvePlayingThreadRef(
  source: ReadAloudSource | undefined,
): ScopedThreadRef | null {
  if (source?.environmentId && source.threadId) {
    return scopeThreadRef(EnvironmentId.make(source.environmentId), ThreadId.make(source.threadId));
  }
  if (source?.routeThreadKey) {
    return parseScopedThreadKey(source.routeThreadKey);
  }
  return null;
}

export interface ReadAloudBarProps {
  readonly routeThreadKey?: string;
  readonly latestReadable?: {
    readonly id: string;
    readonly text: string;
    readonly source?: ReadAloudSource;
  } | null;
  /** True when the timeline has enough empty right gutter for the floating vertical rail. */
  readonly hasRightRailGutter?: boolean;
  /** Right inset (px) reserved by floating right-side canvas chrome such as the thread details card. */
  readonly rightRailOffsetPx?: number;
  /** Navigates back to the thread whose message is currently playing aloud. */
  readonly onJumpToThread?: (threadRef: ScopedThreadRef) => void;
}

/** Adaptive Speechify-style read-aloud player that floats in wide gutters or docks cleanly above chat text. */
export function ReadAloudBar({
  routeThreadKey,
  latestReadable = null,
  hasRightRailGutter = false,
  rightRailOffsetPx = 0,
  onJumpToThread,
}: ReadAloudBarProps) {
  const gt = useGT();
  const ownerWindow = useOwnerWindow();
  const speedFormat = new Intl.NumberFormat(useFormattingLocale(), {
    maximumFractionDigits: 2,
  });
  const state = useSyncExternalStore(
    readAloudController.subscribe,
    readAloudController.getSnapshot,
  );
  const away = useSyncExternalStore(subscribeReadAloudAway, readAloudAway);
  const pickMode = useSyncExternalStore(subscribeReadAloudPickMode, readAloudPickMode);
  const settings = useClientSettings((value) => value.readAloud);
  const isPreview = state.id === READ_ALOUD_PREVIEW_ID;
  const reading =
    !isPreview &&
    (state.status === "loading" || state.status === "playing" || state.status === "paused");
  const active = reading || pickMode;
  const playingThreadRef = reading ? resolvePlayingThreadRef(state.source) : null;
  const playingThreadShell = useQuietThreadShell(playingThreadRef);
  const playingRouteThreadKey =
    state.source?.routeThreadKey ??
    (playingThreadRef ? `${playingThreadRef.environmentId}:${playingThreadRef.threadId}` : null);
  const isPlayingOtherThread =
    reading &&
    Boolean(routeThreadKey) &&
    (playingRouteThreadKey !== null
      ? playingRouteThreadKey !== routeThreadKey
      : Boolean(state.id && !state.id.startsWith(`${routeThreadKey}:`)));
  const playingThreadTitle =
    playingThreadShell?.title?.trim() || state.source?.threadTitle?.trim() || gt`Another chat`;
  const [level, setLevel] = useState(0);
  const [railTop, setRailTop] = useState(RAIL_TOP_DEFAULT);
  const [voicePopoverOpen, setVoicePopoverOpen] = useState(false);
  const [speedPopoverOpen, setSpeedPopoverOpen] = useState(false);
  const dragRef = useRef<{ readonly startY: number; readonly startTop: number } | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Tells GlobalReadAloudBar an in-timeline player is already mounted.
  useEffect(() => registerPresentedReadAloudBar(), []);

  const {
    voices,
    activeVoice,
    loading: loadingVoices,
  } = useReadAloudVoices(settings, settings.provider !== "off" && (active || voicePopoverOpen));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Follows the playing audio's loudness, which only the player reports.
  useEffect(() => (reading ? readAloudController.subscribeLevel(setLevel) : undefined), [reading]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Holds a document listener that pauses reading when a page video or audio starts.
  useEffect(() => {
    if (!reading) return;
    const doc = ownerWindow.document;
    const pauseForMedia = () => readAloudController.pause();
    doc.addEventListener("play", pauseForMedia, true);
    return () => doc.removeEventListener("play", pauseForMedia, true);
  }, [ownerWindow, reading]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Escape exits click-to-read block selection mode.
  useEffect(() => {
    if (!pickMode) return;
    const doc = ownerWindow.document;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      setReadAloudPickMode(false);
    };
    doc.addEventListener("keydown", onKeyDown);
    return () => doc.removeEventListener("keydown", onKeyDown);
  }, [ownerWindow, pickMode]);

  if (settings.provider === "off") return null;

  const paused = state.status === "paused";
  const loading = state.status === "loading";
  const speed = clampReadAloudSpeed(settings.speed);
  const formattedSpeed = `${speedFormat.format(speed)}×`;
  const defaultVoiceLabel = gt({ context: "default voice" })`Default`;
  const activeVoiceName = activeVoice?.name ?? (settings.voice || defaultVoiceLabel);
  const avatar = voiceAvatarPresentation(settings.voice, activeVoiceName);
  const providerLabel = READ_ALOUD_LABELS[settings.provider];

  const applySpeed = (nextRaw: number) => {
    const nextSpeed = clampReadAloudSpeed(nextRaw);
    if (nextSpeed === settings.speed) return;
    void updateClientSettings({ readAloud: { ...settings, speed: nextSpeed } });
    const pending = readAloudController.setSpeed(nextSpeed);
    if (pending && state.id) {
      const id = state.id;
      void pending.then(() => toastReadAloudError(id, gt`Could not read aloud`));
    }
  };

  const applyVoice = (voice: string) => {
    if (voice === settings.voice) {
      setVoicePopoverOpen(false);
      return;
    }
    void updateClientSettings({ readAloud: { ...settings, voice } });
    const pending = readAloudController.setVoice(voice);
    if (pending && state.id) {
      const id = state.id;
      void pending.then(() => toastReadAloudError(id, gt`Could not read aloud`));
    }
    setVoicePopoverOpen(false);
  };

  const handlePrimaryPlayPause = () => {
    if (loading) return;
    if (reading) {
      if (paused) {
        const id = state.id;
        void readAloudController.resume().then(() => {
          if (id) toastReadAloudError(id, gt`Could not read aloud`);
        });
      } else {
        readAloudController.pause();
      }
      return;
    }
    if (!latestReadable) return;
    const { id, text, source } = latestReadable;
    void readAloudController
      .start(id, text, settings, undefined, false, undefined, source)
      .then(() => toastReadAloudError(id, gt`Could not read aloud`));
  };

  const handleJumpToPlayingThread = () => {
    if (!playingThreadRef || !onJumpToThread) return;
    requestReturnToReadAloud(state.id);
    onJumpToThread(playingThreadRef);
  };

  const handleStepBlock = (direction: -1 | 1) => {
    const pending = stepReadAloudBlock(direction, settings.skipCodeBlocks);
    if (pending && state.id) {
      const id = state.id;
      void pending.then(() => toastReadAloudError(id, gt`Could not read aloud`));
    }
  };

  const handleStopAndCollapse = () => {
    readAloudController.stop();
    setReadAloudPickMode(false);
    setVoicePopoverOpen(false);
    setSpeedPopoverOpen(false);
  };

  const handleDragStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    dragRef.current = { startY: event.clientY, startTop: railTop };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const handleDragMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = event.clientY - drag.startY;
    setRailTop(Math.max(RAIL_TOP_MIN, Math.min(RAIL_TOP_MAX, drag.startTop + delta)));
  };

  const handleDragEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  // Idle state: quiet right-edge trigger shown only when the right gutter has room.
  if (!active) {
    if (!latestReadable || !hasRightRailGutter) return null;
    return (
      <div
        className="group/read-aloud-edge pointer-events-auto absolute top-24 z-40 hidden h-36 w-12 items-center justify-end pr-2.5 sm:flex"
        style={{ right: rightRailOffsetPx }}
        data-testid="read-aloud-edge-trigger"
      >
        <button
          type="button"
          onClick={() => setReadAloudPickMode(true)}
          aria-label={gt`Open read aloud`}
          className="inline-flex h-9 translate-x-1 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-popover/95 pr-3 pl-1.5 text-xs font-medium text-popover-foreground opacity-0 shadow-lg backdrop-blur-md transition-[opacity,transform,border-color] duration-150 group-hover/read-aloud-edge:translate-x-0 group-hover/read-aloud-edge:opacity-100 hover:border-primary/40 focus-visible:translate-x-0 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span className="flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <PlayIcon className="size-3 fill-current" aria-hidden />
          </span>
          <span>
            <T>Listen</T>
          </span>
        </button>
      </div>
    );
  }

  const primaryLabel = loading
    ? gt`Preparing to read`
    : reading
      ? paused
        ? gt`Resume reading`
        : gt`Pause reading`
      : gt`Read aloud`;

  const voiceLabel = gt`Change voice: ${{ voice: activeVoiceName }}`;
  const speedLabel = gt`Read-aloud speed: ${{ speed: formattedSpeed }}`;
  const stopLabel = reading ? gt`Stop reading` : gt`Close read aloud`;

  // Dock into a non-overlapping in-flow top bar whenever horizontal space is tight
  // or playback belongs to another chat so chat text is never occluded.
  const useDockedBar = !hasRightRailGutter || isPlayingOtherThread;

  if (useDockedBar) {
    return (
      <div
        className="chat-composer-lane shrink-0 pt-2 pb-1"
        data-testid="read-aloud-docked-container"
      >
        <div
          role="toolbar"
          aria-label={gt`Read aloud`}
          className="mx-auto flex w-full max-w-(--chat-content-max-width) items-center justify-between gap-2 rounded-full border border-border bg-popover/95 px-2 py-1 text-popover-foreground shadow-sm backdrop-blur-md"
          data-testid="read-aloud-docked-bar"
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              aria-label={primaryLabel}
              disabled={!reading && !latestReadable}
              onClick={handlePrimaryPlayPause}
              className="flex size-7.5 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-ring"
            >
              {loading ? (
                <Loader2Icon className="size-3.5 motion-safe:animate-spin" aria-hidden />
              ) : reading && !paused ? (
                <PauseIcon className="size-3 fill-current" aria-hidden />
              ) : (
                <PlayIcon className="size-3 translate-x-px fill-current" aria-hidden />
              )}
            </button>

            <ReadAloudMicroMeter
              level={reading && !paused ? level : 0}
              active={reading && !paused}
            />

            <Popover
              open={voicePopoverOpen}
              onOpenChange={(open) => {
                setVoicePopoverOpen(open);
                if (open) setSpeedPopoverOpen(false);
              }}
            >
              <PopoverTrigger
                render={
                  <button
                    type="button"
                    aria-label={voiceLabel}
                    data-testid="read-aloud-voice-trigger"
                    className={cn(
                      "flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border/80 text-3xs font-semibold",
                      avatar.tone,
                    )}
                  >
                    {avatar.initials}
                  </button>
                }
              />
              <PopoverPopup side="bottom" align="start" sideOffset={8} padding="compact" width="sm">
                <VoiceChangerContent
                  providerLabel={providerLabel}
                  selectedVoice={settings.voice}
                  voices={voices}
                  loading={loadingVoices}
                  onSelect={applyVoice}
                />
              </PopoverPopup>
            </Popover>

            {isPlayingOtherThread ? (
              <button
                type="button"
                data-testid="read-aloud-jump-thread"
                disabled={!playingThreadRef || !onJumpToThread}
                onClick={handleJumpToPlayingThread}
                aria-label={gt`Jump to playing chat: ${{ chat: playingThreadTitle }}`}
                className="inline-flex h-7 min-w-0 max-w-56 cursor-pointer items-center gap-1.5 rounded-full border border-primary/25 bg-primary/8 px-2.5 text-xs font-medium text-primary transition-colors hover:bg-primary/14 disabled:cursor-default disabled:opacity-75 focus-visible:outline-2 focus-visible:outline-ring sm:max-w-72"
              >
                <CornerUpLeftIcon className="size-3 shrink-0" aria-hidden />
                <span className="truncate">{playingThreadTitle}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  aria-label={
                    pickMode ? gt`Exit click-to-read mode` : gt`Click any paragraph to read`
                  }
                  aria-pressed={pickMode}
                  onClick={toggleReadAloudPickMode}
                  className={cn(
                    "flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                    pickMode
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  <MousePointerClickIcon className="size-3.5" aria-hidden />
                </button>

                {reading ? (
                  <>
                    <button
                      type="button"
                      aria-label={gt`Previous paragraph`}
                      onClick={() => handleStepBlock(-1)}
                      className="flex size-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <ChevronUpIcon className="size-3.5" aria-hidden />
                    </button>
                    <button
                      type="button"
                      aria-label={gt`Next paragraph`}
                      onClick={() => handleStepBlock(1)}
                      className="flex size-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <ChevronDownIcon className="size-3.5" aria-hidden />
                    </button>
                  </>
                ) : null}

                {pickMode ? (
                  <span className="hidden truncate text-xs text-muted-foreground sm:inline">
                    <T>Click any paragraph to listen from there.</T>
                  </span>
                ) : null}
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {!isPlayingOtherThread && away ? (
              <button
                type="button"
                aria-label={gt`Jump to current`}
                onClick={returnToReadAloud}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-primary/12 px-2 text-xs font-medium text-primary hover:bg-primary/18 focus-visible:outline-2 focus-visible:outline-ring"
              >
                {away === "above" ? (
                  <ArrowUpIcon className="size-3" aria-hidden />
                ) : (
                  <ArrowDownIcon className="size-3" aria-hidden />
                )}
                <span className="hidden sm:inline">
                  <T>Jump to current</T>
                </span>
              </button>
            ) : null}

            <Popover
              open={speedPopoverOpen}
              onOpenChange={(open) => {
                setSpeedPopoverOpen(open);
                if (open) setVoicePopoverOpen(false);
              }}
            >
              <PopoverTrigger
                render={
                  <button
                    type="button"
                    aria-label={speedLabel}
                    data-testid="read-aloud-speed-trigger"
                    className={cn(
                      "flex h-7 cursor-pointer items-center rounded-full border px-2.5 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                      speedPopoverOpen
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-muted text-foreground hover:border-primary/40",
                    )}
                  >
                    {formattedSpeed}
                  </button>
                }
              />
              <PopoverPopup side="bottom" align="end" sideOffset={8} padding="compact" width="sm">
                <SpeedPopoverContent
                  speed={speed}
                  formattedSpeed={formattedSpeed}
                  speedFormat={speedFormat}
                  onChange={applySpeed}
                />
              </PopoverPopup>
            </Popover>

            <button
              type="button"
              aria-label={stopLabel}
              onClick={handleStopAndCollapse}
              className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              {reading ? (
                <SquareIcon className="size-3 fill-current" aria-hidden />
              ) : (
                <XIcon className="size-3.5" aria-hidden />
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* In-flow top notice while click-to-read block selection mode is armed */}
      {pickMode ? (
        <div className="chat-composer-lane shrink-0 pt-2 pb-1">
          <div
            role="status"
            data-testid="read-aloud-pick-banner"
            className="mx-auto flex max-w-md items-center justify-between gap-2 rounded-full border border-primary/25 bg-popover/95 py-1 pr-1.5 pl-3 text-xs text-popover-foreground shadow-sm backdrop-blur-md"
          >
            <span className="truncate">
              <span className="font-medium text-primary">
                <T>Click-to-read.</T>
              </span>{" "}
              <T>Click any paragraph to listen from there.</T>
            </span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => setReadAloudPickMode(false)}
            >
              <T>Done</T>
            </Button>
          </div>
        </div>
      ) : null}

      {/* Wide desktop: floating draggable right-edge Speechify rail inside verified right gutter */}
      <div
        className="pointer-events-none absolute z-40 flex flex-col items-end gap-2"
        style={{ top: railTop, right: 12 + rightRailOffsetPx }}
        data-testid="read-aloud-floating-rail"
      >
        <div className="relative flex items-start">
          {away ? (
            <button
              type="button"
              onClick={returnToReadAloud}
              aria-label={gt`Jump to current`}
              className="pointer-events-auto absolute top-2 right-14 inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-primary/30 bg-popover/95 px-2.5 text-xs font-medium whitespace-nowrap text-primary shadow-md backdrop-blur-md hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
            >
              {away === "above" ? (
                <ArrowUpIcon className="size-3" aria-hidden />
              ) : (
                <ArrowDownIcon className="size-3" aria-hidden />
              )}
              <T>Jump to current</T>
            </button>
          ) : null}

          <div
            role="toolbar"
            aria-label={gt`Read aloud`}
            className="pointer-events-auto flex w-11.5 flex-col items-center gap-1 rounded-full border border-border bg-popover/95 px-1 py-1.5 text-popover-foreground shadow-lg backdrop-blur-md"
          >
            {/* Vertical drag handle */}
            <div
              role="presentation"
              aria-label={gt`Drag to move player`}
              onPointerDown={handleDragStart}
              onPointerMove={handleDragMove}
              onPointerUp={handleDragEnd}
              onPointerCancel={handleDragEnd}
              className="flex h-3 w-full cursor-grab items-center justify-center touch-none active:cursor-grabbing"
            >
              <span className="h-0.75 w-4 rounded-full bg-border" />
            </div>

            {/* Primary Play / Pause */}
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label={primaryLabel}
                    disabled={!reading && !latestReadable}
                    onClick={handlePrimaryPlayPause}
                    className="flex size-8.5 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {loading ? (
                      <Loader2Icon className="size-4 motion-safe:animate-spin" aria-hidden />
                    ) : reading && !paused ? (
                      <PauseIcon className="size-3.5 fill-current" aria-hidden />
                    ) : (
                      <PlayIcon className="size-3.5 translate-x-px fill-current" aria-hidden />
                    )}
                  </button>
                }
              />
              <TooltipPopup side="left">{primaryLabel}</TooltipPopup>
            </Tooltip>

            {/* 3-bar loudness meter (driven by audio level, never infinite CSS loop) */}
            <ReadAloudMicroMeter
              level={reading && !paused ? level : 0}
              active={reading && !paused}
            />

            {/* Speechify-style Voice / Avatar Changer */}
            <Popover
              open={voicePopoverOpen}
              onOpenChange={(open) => {
                setVoicePopoverOpen(open);
                if (open) setSpeedPopoverOpen(false);
              }}
            >
              <Tooltip>
                <TooltipTrigger
                  render={
                    <PopoverTrigger
                      render={
                        <button
                          type="button"
                          aria-label={voiceLabel}
                          data-testid="read-aloud-voice-trigger"
                          className={cn(
                            "flex size-7.5 cursor-pointer items-center justify-center rounded-full border border-border/80 text-3xs font-semibold tracking-tight transition-[transform,border-color] hover:scale-105 hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-ring",
                            avatar.tone,
                          )}
                        >
                          {avatar.initials}
                        </button>
                      }
                    />
                  }
                />
                <TooltipPopup side="left">{voiceLabel}</TooltipPopup>
              </Tooltip>
              <PopoverPopup side="left" align="start" sideOffset={10} padding="compact" width="sm">
                <VoiceChangerContent
                  providerLabel={providerLabel}
                  selectedVoice={settings.voice}
                  voices={voices}
                  loading={loadingVoices}
                  onSelect={applyVoice}
                />
              </PopoverPopup>
            </Popover>

            {/* Click-to-read block pick toggle */}
            <RailIconButton
              label={pickMode ? gt`Exit click-to-read mode` : gt`Click any paragraph to read`}
              pressed={pickMode}
              onClick={toggleReadAloudPickMode}
            >
              <MousePointerClickIcon className="size-3.5" aria-hidden />
            </RailIconButton>

            {/* Previous / Next block */}
            <RailIconButton
              label={gt`Previous paragraph`}
              disabled={!reading}
              onClick={() => handleStepBlock(-1)}
            >
              <ChevronUpIcon className="size-3.5" aria-hidden />
            </RailIconButton>
            <RailIconButton
              label={gt`Next paragraph`}
              disabled={!reading}
              onClick={() => handleStepBlock(1)}
            >
              <ChevronDownIcon className="size-3.5" aria-hidden />
            </RailIconButton>

            <div className="my-0.5 h-px w-5 bg-border" />

            {/* Speed selector popover (0.5x to 4.5x) */}
            <Popover
              open={speedPopoverOpen}
              onOpenChange={(open) => {
                setSpeedPopoverOpen(open);
                if (open) setVoicePopoverOpen(false);
              }}
            >
              <Tooltip>
                <TooltipTrigger
                  render={
                    <PopoverTrigger
                      render={
                        <button
                          type="button"
                          aria-label={speedLabel}
                          data-testid="read-aloud-speed-trigger"
                          className={cn(
                            "flex h-6.5 w-9.5 cursor-pointer items-center justify-center rounded-md border text-2xs font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                            speedPopoverOpen
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border bg-muted text-foreground hover:border-primary/40",
                          )}
                        >
                          {formattedSpeed}
                        </button>
                      }
                    />
                  }
                />
                <TooltipPopup side="left">{speedLabel}</TooltipPopup>
              </Tooltip>
              <PopoverPopup side="left" align="end" sideOffset={10} padding="compact" width="sm">
                <SpeedPopoverContent
                  speed={speed}
                  formattedSpeed={formattedSpeed}
                  speedFormat={speedFormat}
                  onChange={applySpeed}
                />
              </PopoverPopup>
            </Popover>

            {/* Stop and collapse */}
            <RailIconButton label={stopLabel} onClick={handleStopAndCollapse}>
              {reading ? (
                <SquareIcon className="size-3 fill-current" aria-hidden />
              ) : (
                <XIcon className="size-3.5" aria-hidden />
              )}
            </RailIconButton>
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * Keeps Read Aloud controls reachable when the user navigates to a non-thread view
 * (such as Settings, Usage, or Home) where no interactive timeline ReadAloudBar is visible.
 */
export function GlobalReadAloudBar({ forceVisible = false }: { readonly forceVisible?: boolean }) {
  const gt = useGT();
  const ownerWindow = useOwnerWindow();
  const navigate = useNavigate();
  const speedFormat = new Intl.NumberFormat(useFormattingLocale(), {
    maximumFractionDigits: 2,
  });
  const state = useSyncExternalStore(
    readAloudController.subscribe,
    readAloudController.getSnapshot,
  );
  const presented = useSyncExternalStore(subscribeReadAloudBarPresented, isReadAloudBarPresented);
  const settings = useClientSettings((value) => value.readAloud);
  const isPreview = state.id === READ_ALOUD_PREVIEW_ID;
  const reading =
    !isPreview &&
    (state.status === "loading" || state.status === "playing" || state.status === "paused");
  const visible = reading && settings.provider !== "off" && (forceVisible || !presented);
  const playingThreadRef = visible ? resolvePlayingThreadRef(state.source) : null;
  const playingThreadShell = useQuietThreadShell(playingThreadRef);
  const [level, setLevel] = useState(0);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Follows the playing audio's loudness while GlobalReadAloudBar is visible.
  useEffect(() => (visible ? readAloudController.subscribeLevel(setLevel) : undefined), [visible]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Holds a document listener that pauses reading when a page video or audio starts.
  useEffect(() => {
    if (!visible) return;
    const doc = ownerWindow.document;
    const pauseForMedia = () => readAloudController.pause();
    doc.addEventListener("play", pauseForMedia, true);
    return () => doc.removeEventListener("play", pauseForMedia, true);
  }, [ownerWindow, visible]);

  if (!visible) return null;

  const paused = state.status === "paused";
  const loading = state.status === "loading";
  const speed = clampReadAloudSpeed(settings.speed);
  const formattedSpeed = `${speedFormat.format(speed)}×`;
  const playingThreadTitle =
    playingThreadShell?.title?.trim() || state.source?.threadTitle?.trim() || gt`Another chat`;
  const primaryLabel = loading
    ? gt`Preparing to read`
    : paused
      ? gt`Resume reading`
      : gt`Pause reading`;

  const applySpeed = (nextRaw: number) => {
    const nextSpeed = clampReadAloudSpeed(nextRaw);
    if (nextSpeed === settings.speed) return;
    void updateClientSettings({ readAloud: { ...settings, speed: nextSpeed } });
    const pending = readAloudController.setSpeed(nextSpeed);
    if (pending && state.id) {
      const id = state.id;
      void pending.then(() => toastReadAloudError(id, gt`Could not read aloud`));
    }
  };

  const handlePlayPause = () => {
    if (loading) return;
    if (paused) {
      const id = state.id;
      void readAloudController.resume().then(() => {
        if (id) toastReadAloudError(id, gt`Could not read aloud`);
      });
      return;
    }
    readAloudController.pause();
  };

  const handleJumpBack = () => {
    if (!playingThreadRef) return;
    requestReturnToReadAloud(state.id);
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(playingThreadRef),
    });
  };

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-4 z-100 flex justify-center px-4"
      data-testid="read-aloud-global-bar"
    >
      <div
        role="toolbar"
        aria-label={gt`Read aloud`}
        className="pointer-events-auto flex max-w-full items-center gap-1.5 rounded-full border border-border bg-popover/95 px-2 py-1 text-popover-foreground shadow-lg backdrop-blur-md [-webkit-app-region:no-drag]"
      >
        <button
          type="button"
          aria-label={primaryLabel}
          onClick={handlePlayPause}
          className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-ring"
        >
          {loading ? (
            <Loader2Icon className="size-3.5 motion-safe:animate-spin" aria-hidden />
          ) : paused ? (
            <PlayIcon className="size-3 translate-x-px fill-current" aria-hidden />
          ) : (
            <PauseIcon className="size-3 fill-current" aria-hidden />
          )}
        </button>

        <ReadAloudMicroMeter level={!paused ? level : 0} active={!paused} />

        <button
          type="button"
          data-testid="read-aloud-jump-thread"
          disabled={!playingThreadRef}
          onClick={handleJumpBack}
          aria-label={gt`Jump to playing chat: ${{ chat: playingThreadTitle }}`}
          className="inline-flex h-7 min-w-0 max-w-56 cursor-pointer items-center gap-1.5 rounded-full border border-primary/25 bg-primary/8 px-2.5 text-xs font-medium text-primary transition-colors hover:bg-primary/14 disabled:cursor-default disabled:opacity-75 focus-visible:outline-2 focus-visible:outline-ring"
        >
          <CornerUpLeftIcon className="size-3 shrink-0" aria-hidden />
          <span className="truncate">{playingThreadTitle}</span>
        </button>

        <Popover>
          <PopoverTrigger
            render={
              <button
                type="button"
                aria-label={gt`Read-aloud speed: ${{ speed: formattedSpeed }}`}
                className="flex h-7 cursor-pointer items-center rounded-full border border-border bg-muted px-2.5 text-xs font-semibold tabular-nums text-foreground hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-ring"
              >
                {formattedSpeed}
              </button>
            }
          />
          <PopoverPopup side="bottom" align="end" sideOffset={8} padding="compact" width="sm">
            <SpeedPopoverContent
              speed={speed}
              formattedSpeed={formattedSpeed}
              speedFormat={speedFormat}
              onChange={applySpeed}
            />
          </PopoverPopup>
        </Popover>

        <button
          type="button"
          aria-label={gt`Stop reading`}
          onClick={readAloudController.stop}
          className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          <SquareIcon className="size-3 fill-current" aria-hidden />
        </button>
      </div>
    </div>
  );
}

function RailIconButton(props: {
  readonly label: string;
  readonly pressed?: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={props.label}
            aria-pressed={props.pressed}
            disabled={props.disabled}
            onClick={props.onClick}
            className={cn(
              "flex size-7.5 cursor-pointer items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-ring",
              props.pressed
                ? "bg-primary/15 text-primary"
                : "text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            {props.children}
          </button>
        }
      />
      <TooltipPopup side="left">{props.label}</TooltipPopup>
    </Tooltip>
  );
}

function ReadAloudMicroMeter({
  level,
  active,
}: {
  readonly level: number;
  readonly active: boolean;
}) {
  const clamped = Math.max(0, Math.min(1, level));
  const heights = active
    ? [Math.round(3 + clamped * 6), Math.round(4 + clamped * 8), Math.round(3 + clamped * 5)]
    : [3, 3, 3];
  return (
    <div
      aria-hidden
      className={cn(
        "flex h-3 items-end justify-center gap-0.5 transition-opacity",
        active ? "opacity-100" : "opacity-35",
      )}
    >
      {heights.map((height, index) => (
        <span
          key={METER_BAR_IDS[index]}
          className="w-0.5 rounded-full bg-primary transition-[height] duration-100"
          style={{ height }}
        />
      ))}
    </div>
  );
}

function SpeedPopoverContent(props: {
  readonly speed: number;
  readonly formattedSpeed: string;
  readonly speedFormat: Intl.NumberFormat;
  readonly onChange: (speed: number) => void;
}) {
  const gt = useGT();
  const wpm = Math.round(props.speed * WORDS_PER_MINUTE_AT_1X);
  return (
    <div className="flex flex-col gap-2.5" data-testid="read-aloud-speed-popover">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-base font-semibold tabular-nums tracking-tight">
          {props.formattedSpeed}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">{gt`~${{ wpm }} wpm`}</span>
      </div>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="icon-xs"
          variant="outline"
          aria-label={gt`Decrease reading speed`}
          disabled={props.speed <= READ_ALOUD_MIN_SPEED}
          onClick={() => props.onChange(props.speed - READ_ALOUD_SPEED_STEP)}
        >
          <MinusIcon className="size-3" aria-hidden />
        </Button>
        <input
          type="range"
          min={READ_ALOUD_MIN_SPEED}
          max={READ_ALOUD_MAX_SPEED}
          step={READ_ALOUD_SPEED_STEP}
          value={props.speed}
          aria-label={gt`Read-aloud speed`}
          onChange={(event) => props.onChange(Number(event.target.value))}
          className="h-1.5 flex-1 cursor-pointer accent-primary"
        />
        <Button
          type="button"
          size="icon-xs"
          variant="outline"
          aria-label={gt`Increase reading speed`}
          disabled={props.speed >= READ_ALOUD_MAX_SPEED}
          onClick={() => props.onChange(props.speed + READ_ALOUD_SPEED_STEP)}
        >
          <PlusIcon className="size-3" aria-hidden />
        </Button>
      </div>

      <div className="flex justify-between px-7 text-3xs text-muted-foreground tabular-nums">
        <span>{props.speedFormat.format(READ_ALOUD_MIN_SPEED)}×</span>
        <span>{props.speedFormat.format(2.5)}×</span>
        <span>{props.speedFormat.format(READ_ALOUD_MAX_SPEED)}×</span>
      </div>

      <div className="grid grid-cols-4 gap-1">
        {SPEED_PRESETS.map((preset) => {
          const selected = Math.abs(props.speed - preset) < 0.01;
          return (
            <button
              key={preset}
              type="button"
              onClick={() => props.onChange(preset)}
              aria-pressed={selected}
              className={cn(
                "h-7 cursor-pointer rounded-md border text-xs font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                selected
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              {props.speedFormat.format(preset)}×
            </button>
          );
        })}
      </div>
    </div>
  );
}

function VoiceChangerContent(props: {
  readonly providerLabel: string;
  readonly selectedVoice: string;
  readonly voices: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly subtitle?: string;
  }>;
  readonly loading: boolean;
  readonly onSelect: (voiceId: string) => void;
}) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const defaultVoiceName = gt({ context: "default voice" })`Default`;
  const allVoices = [
    { id: "", name: defaultVoiceName, subtitle: props.providerLabel },
    ...props.voices,
  ];
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filtered = normalizedQuery
    ? allVoices.filter((voice) =>
        `${voice.name} ${voice.subtitle ?? ""}`.toLocaleLowerCase().includes(normalizedQuery),
      )
    : allVoices;

  return (
    <div className="flex flex-col gap-2" data-testid="read-aloud-voice-popover">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">
          <T>Voice</T>
        </span>
        <span className="truncate text-2xs text-muted-foreground">{props.providerLabel}</span>
      </div>

      {allVoices.length > 8 ? (
        <Input
          size="compact"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={gt`Search voices`}
          aria-label={gt`Search voices`}
        />
      ) : null}

      <div className="flex max-h-60 flex-col gap-0.5 overflow-y-auto pr-0.5">
        {props.loading && props.voices.length === 0 ? (
          <div className="flex items-center gap-2 px-2 py-3 text-xs text-muted-foreground">
            <Loader2Icon className="size-3.5 motion-safe:animate-spin" aria-hidden />
            <T>Loading voices…</T>
          </div>
        ) : filtered.length === 0 ? (
          <p className="px-2 py-3 text-xs text-muted-foreground">
            <T>No voice matches.</T>
          </p>
        ) : (
          filtered.map((voice) => {
            const selected = voice.id === props.selectedVoice;
            const avatar = voiceAvatarPresentation(voice.id, voice.name);
            return (
              <button
                key={voice.id || "__default__"}
                type="button"
                onClick={() => props.onSelect(voice.id)}
                aria-pressed={selected}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                  selected ? "bg-primary/10 text-foreground" : "hover:bg-accent",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full text-2xs font-semibold",
                    avatar.tone,
                  )}
                >
                  {avatar.initials}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-foreground">
                    {voice.name}
                  </span>
                  {voice.subtitle ? (
                    <span className="block truncate text-2xs text-muted-foreground">
                      {voice.subtitle}
                    </span>
                  ) : null}
                </span>
                {selected ? (
                  <CheckIcon className="size-3.5 shrink-0 text-primary" aria-hidden />
                ) : null}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
