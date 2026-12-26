import {
  scopedProjectKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  compileResolvedKeybindingsConfig,
  DEFAULT_RESOLVED_KEYBINDINGS,
} from "@t3tools/shared/keybindings";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createMemoryStorage } from "./lib/storage";

const env = EnvironmentId.make("local");
const ref = scopeThreadRef(env, ThreadId.make("thread"));
const project = scopeProjectRef(env, ProjectId.make("project"));
const secondary = "d55412fe-3f21-4405-a733-e3ecbcbbc260";

function openWindow(storage: ReturnType<typeof createMemoryStorage>, windowId?: string) {
  vi.resetModules();
  const view = Object.assign(new EventTarget(), {
    localStorage: storage,
    desktopBridge: windowId ? { windowId } : undefined,
  });
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", view);
  return view;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("independent desktop windows", () => {
  it("restores each sidebar, panel and terminal for the same thread without taking over primary keys", async () => {
    const storage = createMemoryStorage();
    const open = async (id?: string) => {
      const view = openWindow(storage, id);
      const ui = await import("./uiStateStore");
      const panels = await import("./rightPanelStore");
      const terminal = await import("./terminalUiStateStore");
      return {
        save(scope: string) {
          const sidebar = ui.useUiStateStore.getState();
          sidebar.setSidebarProjectScopeKeys([scope]);
          sidebar.setProjectExpanded(scope, false);
          panels.useRightPanelStore.getState().openFile(ref, scope);
          terminal.useTerminalUiStateStore.getState().setTerminalOpen(ref, id === secondary);
          view.dispatchEvent(new Event("beforeunload"));
        },
        restored() {
          const sidebar = ui.useUiStateStore.getState();
          return {
            scopes: sidebar.sidebarProjectScopeKeys,
            expanded: sidebar.projectExpandedById,
            panel: panels.selectActiveRightPanelSurface(
              panels.useRightPanelStore.getState().byThreadKey,
              ref,
            )?.id,
            terminal: terminal.selectThreadTerminalUiState(
              terminal.useTerminalUiStateStore.getState().terminalUiStateByThreadKey,
              ref,
            ).terminalOpen,
          };
        },
      };
    };
    (await open("main")).save("work");
    const second = await open(secondary);
    expect(second.restored()).toEqual({
      scopes: [],
      expanded: {},
      panel: undefined,
      terminal: false,
    });
    second.save("play");
    expect((await open(secondary)).restored()).toEqual({
      scopes: ["play"],
      expanded: { play: false },
      panel: "file:play",
      terminal: true,
    });
    expect((await open()).restored()).toEqual({
      scopes: ["work"],
      expanded: { work: false },
      panel: "file:work",
      terminal: false,
    });
  });

  it("preserves shared draft content but only reuses this window's project draft after reload", async () => {
    const storage = createMemoryStorage();
    const key = scopedProjectKey(project);
    const open = async (id: string) => {
      const view = openWindow(storage, id);
      const { useComposerDraftStore, DraftId } = await import("./composerDraftStore");
      const store = useComposerDraftStore.getState();
      return {
        save() {
          const draft = DraftId.make(id);
          store.setProjectDraftThreadId(project, draft, { threadId: ThreadId.make(id) });
          store.setPrompt(draft, id);
          view.dispatchEvent(new Event("beforeunload"));
        },
        selected: () => store.getDraftSessionByLogicalProjectKey(key),
        text: (name: string) => store.getComposerDraft(DraftId.make(name))?.prompt,
      };
    };
    (await open("main")).save();
    const second = await open(secondary);
    expect(second.selected()).toBeNull();
    second.save();
    for (const id of ["main", secondary]) {
      const restored = await open(id);
      expect(restored.selected()).toMatchObject({ draftId: id, logicalProjectKey: key });
      expect(restored.text("main")).toBe("main");
      expect(restored.text(secondary)).toBe(secondary);
    }
  });

  it("reserves Shift+N with the platform modifier on desktop only and keeps custom bindings", async () => {
    const storage = createMemoryStorage();
    for (const id of [undefined, "main", secondary]) {
      openWindow(storage, id);
      const { mergeClientKeybindings, serverDefaultKey } = await import("./clientKeybindings");
      const { resolveShortcutCommand, shortcutLabelForCommand } = await import("./keybindings");
      const { buildKeybindingRows } =
        await import("./components/settings/KeybindingsSettings.logic");
      const event = {
        key: "N",
        code: "KeyN",
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: true,
      };
      const platform = "Win32";
      for (const defaults of [[], structuredClone(DEFAULT_RESOLVED_KEYBINDINGS)]) {
        const keys = mergeClientKeybindings(defaults);
        expect(resolveShortcutCommand(event, keys, { platform })).toBe(id ? null : "chat.newLocal");
        expect(resolveShortcutCommand({ ...event, altKey: true }, keys, { platform })).toBe(
          id ? "chat.newLocal" : null,
        );
        expect(shortcutLabelForCommand(keys, "chat.newLocal", platform)).toBe(
          id ? "Ctrl+Alt+Shift+N" : "Ctrl+Shift+N",
        );
        const row = buildKeybindingRows(keys, platform).find(
          (entry) => entry.command === "chat.newLocal",
        )!;
        expect(row.source).toBe("Default");
        expect(serverDefaultKey(row.command, row.key)).toBe("mod+shift+n");
      }
      const custom = mergeClientKeybindings(
        compileResolvedKeybindingsConfig([{ command: "chat.newLocal", key: "mod+j" }]),
      );
      expect(shortcutLabelForCommand(custom, "chat.newLocal", platform)).toBe("Ctrl+J");
      expect(resolveShortcutCommand({ ...event, altKey: true }, custom, { platform })).toBeNull();
    }
  });
});
