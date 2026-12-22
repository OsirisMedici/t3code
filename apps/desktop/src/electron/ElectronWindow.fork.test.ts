import { assert, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Electron from "electron";

import * as ElectronWindow from "./ElectronWindow.ts";
import * as DesktopIpc from "../ipc/DesktopIpc.ts";

function makeWindow(id: number) {
  const listeners = new Map<string, () => void>();
  const sender = { id, mainFrame: {}, isDestroyed: () => false };
  const window = {
    webContents: sender,
    isDestroyed: () => false,
    on: (name: string, callback: () => void) => listeners.set(name, callback),
  } as unknown as Electron.BrowserWindow;
  return {
    window,
    focus: () => listeners.get("focus")?.(),
    event: { sender, senderFrame: sender.mainFrame },
  };
}

it.effect(
  "uses focus history for commands and the registered sender for IPC, even after focus changes",
  () =>
    Effect.gen(function* () {
      const windows = yield* ElectronWindow.ElectronWindow;
      const a = makeWindow(1);
      const b = makeWindow(2);
      const c = makeWindow(3);
      yield* windows.setMain(a.window);
      yield* windows.setMain(b.window);
      yield* windows.setMain(c.window);
      b.focus();
      a.focus();
      assert.equal(Option.getOrNull(yield* windows.main), a.window);
      let invoke!: DesktopIpc.DesktopIpcHandleListener;
      let sync!: DesktopIpc.DesktopIpcSyncListener;
      const ipc = yield* DesktopIpc.DesktopIpc.pipe(
        Effect.provide(
          DesktopIpc.layer({
            removeHandler: () => {},
            handle: (_, listener) => {
              invoke = listener;
            },
            removeAllListeners: () => {},
            on: (_, listener) => {
              sync = listener;
            },
          }),
        ),
      );
      yield* ipc.handle({
        channel: "dialog",
        handler: () => windows.focusedMainOrFirst.pipe(Effect.map(Option.getOrNull)),
      });
      yield* ipc.handleSync({
        channel: "fullscreen",
        handler: () => windows.currentMainOrFirst.pipe(Effect.map(Option.getOrNull)),
      });
      const check = (event: DesktopIpc.DesktopIpcInvokeEvent, expected?: Electron.BrowserWindow) =>
        Effect.gen(function* () {
          const request = { ...event, returnValue: null as unknown };
          sync(request);
          assert.equal(request.returnValue, expected);
          const result = yield* Effect.promise(() =>
            Promise.resolve(invoke(event, undefined)).catch(() => "denied"),
          );
          assert.equal(result, expected ?? "denied");
        });
      yield* check(b.event, b.window);
      yield* check({ ...b.event, senderFrame: {} });
      yield* check({ ...b.event, sender: { id: 2 } });
      yield* check(makeWindow(4).event);
      yield* windows.clearMain(Option.some(a.window));
      assert.equal(Option.getOrNull(yield* windows.main), b.window);
      yield* check(a.event);
      yield* check(c.event, c.window);
    }).pipe(
      Effect.provide(
        ElectronWindow.layer.pipe(Layer.provide(Layer.succeed(HostProcess.Platform, "linux"))),
      ),
    ),
);
