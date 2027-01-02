import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as PreviewBrowser from "./PreviewBrowser.ts";

// NTFS cannot enforce POSIX modes; choose the host platform.
const hostPlatform: NodeJS.Platform =
  HostProcess.Platform.defaultValue() === "win32" ? "win32" : "linux";

const makeHarness = Effect.fn("test.makeConfiguredBrowser")(function* (configured: string) {
  const fs = yield* FileSystem.FileSystem;
  const requests: Array<string> = [];
  const browser = yield* PreviewBrowser.makePreviewBrowser({
    baseDir: yield* fs.makeTempDirectoryScoped({ prefix: "t3-preview-browser-test-" }),
  }).pipe(
    Effect.provideService(HostProcess.Platform, hostPlatform),
    Effect.provideService(HostProcess.Architecture, "x64"),
    Effect.provideService(HostProcess.Environment, {
      T3CODE_SERVER_BROWSER_EXECUTABLE: configured,
    }),
    Effect.provideService(
      HttpClient.HttpClient,
      HttpClient.make((request) =>
        Effect.sync(() => {
          requests.push(request.url);
          return HttpClientResponse.fromWeb(request, new Response(null, { status: 404 }));
        }),
      ),
    ),
  );
  return { browser, requests };
});

it.layer(NodeServices.layer)("configured preview browser", (it) => {
  it.effect("uses the configured browser without downloading the bundled shell", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "t3-custom-browser-test-" });
      const configured = path.join(directory, "custom Chrome");
      yield* fs.writeFileString(configured, "#!/bin/sh\n");
      yield* fs.chmod(configured, 0o755);
      const { browser, requests } = yield* makeHarness(`  ${configured}  `);

      expect(yield* browser.installed).toEqual(Option.some(configured));
      expect(yield* browser.executable).toBe(configured);
      expect(requests).toEqual([]);
    }),
  );

  it.effect.each(["missing", "directory", "relative", "non-executable"])(
    "rejects a %s override without downloading a fallback",
    (kind) =>
      Effect.gen(function* () {
        if (kind === "non-executable" && hostPlatform === "win32") return;
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const directory = yield* fs.makeTempDirectoryScoped({ prefix: "t3-custom-browser-test-" });
        const file = path.join(directory, "browser");
        if (kind === "non-executable") {
          yield* fs.writeFileString(file, "#!/bin/sh\n");
          yield* fs.chmod(file, 0o644);
        }
        const { browser, requests } = yield* makeHarness(
          kind === "relative" ? "relative-browser" : kind === "directory" ? directory : file,
        );

        expect(yield* browser.installed).toEqual(Option.none());
        const error = yield* browser.executable.pipe(Effect.flip);
        expect(error._tag).toBe("PreviewBrowserInstallError");
        expect(error.message).toContain("T3CODE_SERVER_BROWSER_EXECUTABLE");
        expect(requests).toEqual([]);
      }),
  );

  it.effect("treats a blank override as the bundled browser", () =>
    Effect.gen(function* () {
      const { browser, requests } = yield* makeHarness("  ");

      yield* browser.executable.pipe(Effect.flip);
      expect(requests).toHaveLength(1);
    }),
  );
});
