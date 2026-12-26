import { useEffect, useSyncExternalStore } from "react";
import { useGT } from "gt-react-native";
import type { ReadAloudSettings } from "@t3tools/contracts/readAloud";
import { Pressable } from "react-native";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import * as Dialog from "../../components/ui/Dialog";
import {
  readAloudButtonAction,
  type ReadAloudHighlight,
  type ReadAloudSource,
} from "@t3tools/client-runtime/read-aloud";
import { readAloudController, warmReadAloud } from "./playback";
import { useReadAloudSettings } from "./useReadAloudSettings";

/**
 * The block and word being read in message `id` (the button's id), as markdown ranges of the
 * text that message renders plus text cues, or null while another message or none is read.
 */
export function useReadAloudHighlight(id: string): ReadAloudHighlight | null {
  return useSyncExternalStore(readAloudController.subscribeHighlight, () => {
    const highlight = readAloudController.getHighlight();
    return highlight?.id === id ? highlight : null;
  });
}

/** Shows `title` and the error when reading message `id` failed. */
export function alertReadAloudError(id: string, title: string) {
  const result = readAloudController.getSnapshot();
  if (result.id === id && result.status === "error") Dialog.alert(title, result.error);
}

type ReadAloudButtonProps = {
  id: string;
  text: string;
  source?: ReadAloudSource | undefined;
  placement?: "opening" | "footer";
  buttonSize: number;
  iconSize: number;
  /** The reply's host's `windowsDrivePaths` capability. */
  windowsDrivePaths: boolean | undefined;
};

export function ReadAloudButton(props: ReadAloudButtonProps) {
  const settings = useReadAloudSettings();
  if (settings.provider === "off") return null;
  return <EnabledReadAloudButton {...props} settings={settings} />;
}

function EnabledReadAloudButton({
  id,
  text,
  source,
  placement = "footer",
  buttonSize,
  iconSize,
  windowsDrivePaths,
  settings,
}: ReadAloudButtonProps & { settings: ReadAloudSettings }) {
  const action = useSyncExternalStore(readAloudController.subscribe, () =>
    readAloudButtonAction(readAloudController.getSnapshot(), id),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Loading the environment's local model while replies are on screen hides its startup from the first click.
  useEffect(() => warmReadAloud(settings), [settings]);
  const gt = useGT();
  const reading = action !== "read";
  const label =
    action === "cancel"
      ? gt`Cancel speech generation`
      : action === "stop"
        ? gt`Stop reading`
        : action === "resume"
          ? gt`Resume reading`
          : gt`Read aloud`;
  const isOpening = placement === "opening";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: reading }}
      className={
        isOpening
          ? "flex-row items-center gap-1.5 self-start rounded-full py-1 pr-2 active:opacity-70"
          : "items-center justify-center"
      }
      style={isOpening ? { minHeight: buttonSize } : { width: buttonSize, height: buttonSize }}
      onPress={async () => {
        await readAloudController.toggle(id, text, settings, source, { windowsDrivePaths });
        alertReadAloudError(id, gt`Could not read aloud`);
      }}
    >
      {/* The same speaker as web; the player above the composer shows what is being read. */}
      <SymbolView
        name={
          action === "stop" ? "stop.fill" : action === "resume" ? "play.fill" : "speaker.wave.2"
        }
        size={iconSize}
        tintColorClassName={reading ? "accent-foreground" : "accent-foreground-secondary"}
      />
      {isOpening ? (
        <Text
          className={
            reading
              ? "font-t3-medium text-xs text-foreground"
              : "font-t3-medium text-xs text-foreground-secondary"
          }
          numberOfLines={1}
        >
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}
