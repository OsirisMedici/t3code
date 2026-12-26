import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import {
  DEFAULT_KEYBINDINGS,
  DEFAULT_RESOLVED_KEYBINDINGS,
  mergeWithDefaultKeybindings,
} from "@t3tools/shared/keybindings";
import * as Equal from "effect/Equal";
import { isElectron } from "./env";

const localChat = DEFAULT_RESOLVED_KEYBINDINGS.find((rule) => rule.command === "chat.newLocal")!;
const serverKey = DEFAULT_KEYBINDINGS.find((rule) => rule.command === "chat.newLocal")!.key;
const desktopKey = "mod+alt+shift+n";

// Full configs and overrides-only configs must give dispatch and Settings the same defaults.
export function mergeClientKeybindings(
  custom: ResolvedKeybindingsConfig,
): ResolvedKeybindingsConfig {
  const merged = mergeWithDefaultKeybindings(custom);
  if (!isElectron) return merged;
  return merged.map((rule) =>
    rule.command === "chat.newLocal" && Equal.equals(rule, localChat)
      ? { ...rule, shortcut: { ...rule.shortcut, altKey: true } }
      : rule,
  );
}

export const clientDefaultKeybindings = mergeClientKeybindings([]);

// Editing an inherited shortcut must replace the server's original rule or it survives as a sibling.
export function serverDefaultKey(command: string, key: string): string {
  return isElectron && command === "chat.newLocal" && key === desktopKey ? serverKey : key;
}
