import { parseScopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ReadAloudSource } from "@t3tools/client-runtime/read-aloud";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { READ_ALOUD_SPEEDS } from "@t3tools/contracts/readAloud";
import { StackActions } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { memo, useEffect, useSyncExternalStore } from "react";
import { Platform, Pressable, View } from "react-native";
import Animated, {
  Easing,
  FadeInDown,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FullWindowOverlay } from "react-native-screens";

import { ComposerSurface } from "../../components/ComposerSurface";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import { useFormattingLocale } from "../../i18n/formattingLocale";
import { rootNavigationRef } from "../../lib/rootNavigation";
import { useThreadShell } from "../../state/entities";
import { saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOpenThreadLink } from "../threads/useOpenThreadLink";
import { alertReadAloudError } from "./ReadAloudButton";
import { useReadAloudSettings } from "./useReadAloudSettings";
import { readAloudController } from "./playback";
import { getReadAloudAway, scrollToReadAloud, subscribeReadAloudAway } from "./readAloudFollow";

// The same meter as web's player: newest level on the right, bars resting at a fifth.
const WAVEFORM_BAR_COUNT = 24;
const WAVEFORM_HEIGHT = 16;
const WAVEFORM_REST_SCALE = 0.2;
const WAVEFORM_TIMING = { duration: 100, easing: Easing.out(Easing.quad) };
const WAVEFORM_BAR_IDS = Array.from({ length: WAVEFORM_BAR_COUNT }, (_, index) => String(index));
const SILENT_LEVELS: ReadonlyArray<number> = Array<number>(WAVEFORM_BAR_COUNT).fill(0);
const BAR_SHAPE = { borderRadius: 22, borderCurve: "circular", overflow: "hidden" } as const;
const READ_ALOUD_PREVIEW_ID = "read-aloud-preview";

let presentedBarCount = 0;
const presentedBarListeners = new Set<() => void>();

function registerPresentedReadAloudBar() {
  presentedBarCount++;
  if (presentedBarCount === 1) {
    for (const listener of presentedBarListeners) listener();
  }
  return () => {
    presentedBarCount = Math.max(0, presentedBarCount - 1);
    if (presentedBarCount === 0) {
      for (const listener of presentedBarListeners) listener();
    }
  };
}

function isReadAloudBarPresented() {
  return presentedBarCount > 0;
}

function subscribeReadAloudBarPresented(listener: () => void) {
  presentedBarListeners.add(listener);
  return () => {
    presentedBarListeners.delete(listener);
  };
}

function openPlayingThreadFromRoot(threadRef: ScopedThreadRef) {
  if (!rootNavigationRef.isReady()) return;
  const target = {
    environmentId: String(threadRef.environmentId),
    threadId: String(threadRef.threadId),
  };
  const root = rootNavigationRef.getRootState();
  if (root) {
    const at = root.routes.findLastIndex((entry) => {
      if (entry.name !== "Thread") return false;
      const params = entry.params as ReactNavigation.RootParamList["Thread"];
      return params?.environmentId === target.environmentId && params?.threadId === target.threadId;
    });
    if (at !== -1) {
      if (at !== root.index) rootNavigationRef.dispatch(StackActions.pop(root.index - at));
      return;
    }
  }
  rootNavigationRef.dispatch(StackActions.push("Thread", target));
}

function resolvePlayingThreadRef(source: ReadAloudSource | undefined): ScopedThreadRef | null {
  if (source?.environmentId && source.threadId) {
    return scopeThreadRef(EnvironmentId.make(source.environmentId), ThreadId.make(source.threadId));
  }
  if (source?.routeThreadKey) {
    return parseScopedThreadKey(source.routeThreadKey);
  }
  return null;
}

/**
 * Controls for the active read-aloud reply, above the composer while it is read (including
 * after switching to another thread, with a one-tap jump back to the playing chat).
 */
export function ReadAloudBar(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const openThreadLink = useOpenThreadLink(props.environmentId);
  const state = useSyncExternalStore(
    readAloudController.subscribe,
    readAloudController.getSnapshot,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Tells GlobalReadAloudBar a thread screen already renders controls.
  useEffect(() => registerPresentedReadAloudBar(), []);
  const id = state.id;
  if (
    !id ||
    id === READ_ALOUD_PREVIEW_ID ||
    (state.status !== "loading" && state.status !== "playing" && state.status !== "paused")
  )
    return null;
  return (
    <Animated.View
      className="shrink-0 px-3 pb-2"
      entering={FadeInDown.duration(180)}
      exiting={FadeOut.duration(120)}
    >
      <ReadAloudBarControls
        id={id}
        status={state.status}
        source={state.source}
        currentEnvironmentId={props.environmentId}
        currentThreadId={props.threadId}
        onOpenPlayingThread={openThreadLink}
      />
    </Animated.View>
  );
}

/**
 * Floating mini-player shown on non-thread screens (Thread List, Home, Settings) while Read Aloud
 * playback continues so pause, speed, stop, and jump-back controls stay reachable everywhere.
 */
export function GlobalReadAloudBar() {
  const insets = useSafeAreaInsets();
  const state = useSyncExternalStore(
    readAloudController.subscribe,
    readAloudController.getSnapshot,
  );
  const presented = useSyncExternalStore(subscribeReadAloudBarPresented, isReadAloudBarPresented);
  const id = state.id;
  if (
    presented ||
    !id ||
    id === READ_ALOUD_PREVIEW_ID ||
    (state.status !== "loading" && state.status !== "playing" && state.status !== "paused")
  )
    return null;

  const overlay = (
    <View pointerEvents="box-none" className="absolute inset-0 justify-end">
      <Animated.View
        className="shrink-0 px-3"
        style={{ paddingBottom: Math.max(insets.bottom, 12) + 8 }}
        entering={FadeInDown.duration(180)}
        exiting={FadeOut.duration(120)}
      >
        <ReadAloudBarControls
          id={id}
          status={state.status}
          source={state.source}
          currentEnvironmentId={null}
          currentThreadId={null}
          onOpenPlayingThread={(threadRef) => openPlayingThreadFromRoot(threadRef)}
        />
      </Animated.View>
    </View>
  );

  return Platform.OS === "ios" ? <FullWindowOverlay>{overlay}</FullWindowOverlay> : overlay;
}

function ReadAloudBarControls(props: {
  readonly id: string;
  readonly status: "loading" | "playing" | "paused";
  readonly source: ReadAloudSource | undefined;
  readonly currentEnvironmentId: EnvironmentId | null;
  readonly currentThreadId: ThreadId | null;
  readonly onOpenPlayingThread: (threadRef: ScopedThreadRef, title: string) => void;
}) {
  const { id, status, source, currentEnvironmentId, currentThreadId, onOpenPlayingThread } = props;
  const gt = useGT();
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const settings = useReadAloudSettings();
  const away = useSyncExternalStore(subscribeReadAloudAway, getReadAloudAway);
  const playingThreadRef = resolvePlayingThreadRef(source);
  const playingThreadShell = useThreadShell(playingThreadRef);
  const currentThreadKey =
    currentEnvironmentId !== null && currentThreadId !== null
      ? `${currentEnvironmentId}:${currentThreadId}`
      : null;
  const isOtherThread =
    currentThreadKey === null
      ? true
      : playingThreadRef !== null
        ? playingThreadRef.environmentId !== currentEnvironmentId ||
          playingThreadRef.threadId !== currentThreadId
        : !id.startsWith(`${currentThreadKey}:`);
  const playingThreadTitle =
    playingThreadShell?.title?.trim() || source?.threadTitle?.trim() || gt`Another chat`;
  const levels = useSharedValue(SILENT_LEVELS);
  const silent = useSharedValue(SILENT_LEVELS);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- feeds the playback's loudness to the waveform's shared value, which moves the bars without re-rendering
  useEffect(() => {
    let history = SILENT_LEVELS;
    return readAloudController.subscribeLevel((level) => {
      history = [...history.slice(1), level];
      levels.set(history);
    });
  }, [levels]);

  const reportError = () => alertReadAloudError(id, gt`Could not read aloud`);
  const changeSpeed = (speed: number) => {
    if (speed === settings.speed) return;
    void savePreferences({ readAloud: { ...settings, speed } });
    void readAloudController.setSpeed(speed)?.then(reportError);
  };
  const speedFormat = new Intl.NumberFormat(useFormattingLocale());
  const speedLabel = gt`${{ speed: speedFormat.format(settings.speed) }}×`;

  return (
    <ComposerSurface animateLayout={false} style={BAR_SHAPE}>
      <View
        accessibilityRole="toolbar"
        accessibilityLabel={gt`Read aloud`}
        className="h-11 flex-row items-center"
      >
        {status === "loading" ? (
          <View
            accessible
            accessibilityLabel={gt`Preparing speech`}
            accessibilityState={{ busy: true }}
            className="h-11 w-11 items-center justify-center"
          >
            <AppActivityIndicator size="small" colorClassName="accent-icon-muted" />
          </View>
        ) : (
          <BarButton
            label={status === "playing" ? gt`Pause reading` : gt`Resume reading`}
            icon={status === "playing" ? "pause.fill" : "play.fill"}
            onPress={() => {
              if (status === "playing") return readAloudController.pause();
              void readAloudController.resume().then(reportError);
            }}
          />
        )}
        {/* What it is doing; shows playing chat link when on another thread, or Jump to current when scrolled away. */}
        <View className="min-w-0 flex-1 flex-row items-center">
          {isOtherThread ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Jump to playing chat: ${{ chat: playingThreadTitle }}`}
              disabled={playingThreadRef === null}
              className="h-11 min-w-0 shrink flex-row items-center gap-1.5 active:opacity-70"
              onPress={() => {
                if (playingThreadRef) onOpenPlayingThread(playingThreadRef, playingThreadTitle);
              }}
            >
              <SymbolView
                name="arrow.uturn.backward"
                size={12}
                tintColorClassName="accent-icon"
                type="monochrome"
              />
              <Text
                className="min-w-0 shrink font-t3-medium text-sm text-foreground"
                numberOfLines={1}
              >
                {playingThreadTitle}
              </Text>
            </Pressable>
          ) : away?.id === id ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Jump to current`}
              className="h-11 min-w-0 shrink flex-row items-center gap-1 active:opacity-70"
              onPress={scrollToReadAloud}
            >
              <SymbolView
                name={away.side === "above" ? "arrow.up" : "arrow.down"}
                size={12}
                tintColorClassName="accent-icon"
                type="monochrome"
              />
              <Text
                className="min-w-0 shrink font-t3-medium text-sm text-foreground"
                numberOfLines={1}
              >
                {gt`Jump to current`}
              </Text>
            </Pressable>
          ) : (
            <Text
              className="min-w-0 shrink font-t3-medium text-sm text-foreground"
              numberOfLines={1}
            >
              {status === "loading"
                ? gt`Preparing to read`
                : status === "paused"
                  ? gt`Paused`
                  : gt`Reading aloud`}
            </Text>
          )}
        </View>
        <ReadAloudWaveform levels={status === "playing" ? levels : silent} />
        <Menu
          accessible
          accessibilityRole="button"
          accessibilityLabel={gt`Playback speed: ${{ speed: speedFormat.format(settings.speed) }}×`}
          title={gt`Playback speed`}
          actions={READ_ALOUD_SPEEDS.map((speed) => ({
            id: String(speed),
            title: gt`${{ speed: speedFormat.format(speed) }}×`,
            state: speed === settings.speed ? ("on" as const) : ("off" as const),
          }))}
          onPressAction={({ nativeEvent }) => changeSpeed(Number(nativeEvent.event))}
        >
          {/* As wide as the widest speed, so picking one never moves the waveform. */}
          <View className="h-11 w-17 flex-row items-center justify-end gap-1">
            <Text className="font-t3-medium text-sm tabular-nums text-foreground-secondary">
              {speedLabel}
            </Text>
            <SymbolView
              name="chevron.down"
              size={10}
              tintColorClassName="accent-icon-muted"
              type="monochrome"
            />
          </View>
        </Menu>
        <BarButton label={gt`Stop reading`} icon="stop.fill" onPress={readAloudController.stop} />
      </View>
    </ComposerSurface>
  );
}

function BarButton(props: {
  readonly label: string;
  readonly icon: AppSymbolName;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      className="h-11 w-11 items-center justify-center active:opacity-70"
      onPress={props.onPress}
    >
      <SymbolView
        name={props.icon}
        size={13}
        tintColorClassName="accent-foreground-secondary"
        type="monochrome"
      />
    </Pressable>
  );
}

const ReadAloudWaveform = memo(function ReadAloudWaveform(props: {
  readonly levels: SharedValue<ReadonlyArray<number>>;
}) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="h-11 flex-row items-center justify-end gap-0.5"
    >
      {WAVEFORM_BAR_IDS.map((id, index) => (
        <WaveformBar key={id} levels={props.levels} index={index} />
      ))}
    </View>
  );
});

const WaveformBar = memo(function WaveformBar(props: {
  readonly levels: SharedValue<ReadonlyArray<number>>;
  readonly index: number;
}) {
  const { levels, index } = props;
  const reducedMotion = useReducedMotion();
  const style = useAnimatedStyle(() => {
    const level = levels.value[index] ?? 0;
    return {
      opacity: withTiming(0.3 + level * 0.55, WAVEFORM_TIMING),
      transform: [
        {
          scaleY: reducedMotion
            ? 0.4
            : withTiming(Math.max(WAVEFORM_REST_SCALE, level), WAVEFORM_TIMING),
        },
      ],
    };
  });
  return (
    <Animated.View
      className="w-0.5 rounded-full bg-foreground"
      style={[{ height: WAVEFORM_HEIGHT }, style]}
    />
  );
});
