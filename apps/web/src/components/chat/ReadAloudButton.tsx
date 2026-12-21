import { useEffect, useSyncExternalStore } from "react";
import { useGT } from "gt-react";
import { Loader2Icon, PlayIcon, SquareIcon, Volume2Icon } from "lucide-react";
import { useClientSettings } from "../../hooks/useSettings";
import { readAloudButtonAction, type ReadAloudSource } from "@t3tools/client-runtime/read-aloud";
import { readAloudController, warmReadAloud } from "../../speech/readAloud";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { toastManager } from "../ui/toast";

/** Shows `title` and the error when reading message `id` failed. */
export function toastReadAloudError(id: string, title: string) {
  const result = readAloudController.getSnapshot();
  if (result.id === id && result.status === "error")
    toastManager.add({ type: "error", title, description: result.error });
}

export function ReadAloudButton({
  id,
  text,
  windowsDrivePaths,
  source,
  placement = "footer",
}: {
  id: string;
  text: string;
  source?: ReadAloudSource | undefined;
  placement?: "opening" | "footer";
  windowsDrivePaths?: boolean | undefined;
}) {
  const settings = useClientSettings((value) => value.readAloud);
  const state = useSyncExternalStore(
    readAloudController.subscribe,
    readAloudController.getSnapshot,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Loading the environment's local model while replies are on screen hides its startup from the first click.
  useEffect(() => warmReadAloud(settings), [settings]);
  const gt = useGT();
  if (settings.provider === "off") return null;
  const action = readAloudButtonAction(state, id);
  const reading = action !== "read";
  const label =
    action === "stop" || action === "cancel"
      ? gt`Stop reading`
      : action === "resume"
        ? gt`Resume reading`
        : gt`Read aloud`;
  const isOpening = placement === "opening";
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            size={isOpening ? "xs-pill" : "xs"}
            data-testid={isOpening ? "read-aloud-opening-button" : "read-aloud-footer-button"}
            variant={reading ? (isOpening ? "secondary" : "ghost") : "ghost-muted"}
            aria-label={label}
            aria-pressed={reading}
            onClick={async () => {
              await readAloudController.toggle(id, text, settings, source, { windowsDrivePaths });
              toastReadAloudError(id, gt`Could not read aloud`);
            }}
          >
            {action === "cancel" ? (
              <Loader2Icon className="size-3 motion-safe:animate-spin" aria-hidden />
            ) : action === "stop" ? (
              <SquareIcon className="size-2.5 fill-current" aria-hidden />
            ) : action === "resume" ? (
              <PlayIcon className="size-3 fill-current" aria-hidden />
            ) : (
              <Volume2Icon className="size-3" aria-hidden />
            )}
            {isOpening ? <span>{label}</span> : null}
          </Button>
        }
      />
      <TooltipPopup>
        {action === "cancel"
          ? gt`Cancel speech generation`
          : state.id === id && state.error
            ? state.error
            : label}
      </TooltipPopup>
    </Tooltip>
  );
}
