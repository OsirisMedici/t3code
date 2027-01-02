// oxlint-disable effecttsgo/node-builtin-import -- checks real files left in the collector's queue directory.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";

import { flushTelemetry } from "./telemetry.ts";

it("does not recreate a removed telemetry queue", async () => {
  const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "cache-removed-queue-"));
  try {
    await flushTelemetry(home, {});
    expect(NodeFS.readdirSync(home)).toEqual([]);
  } finally {
    NodeFS.rmSync(home, { recursive: true, force: true });
  }
});
