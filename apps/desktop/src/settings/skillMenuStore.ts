// oxlint-disable-next-line effecttsgo/node-builtin-import -- The standalone Bun CLI and Electron main process share this atomic file store outside the Effect runtime.
import * as NodeCrypto from "node:crypto";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- The standalone Bun CLI and Electron main process share this atomic file store outside the Effect runtime.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- The standalone Bun CLI and Electron main process share this atomic file store outside the Effect runtime.
import * as NodePath from "node:path";
import { blank, parseMenu, type MenuRequest, type Revision } from "@t3tools/shared/skillMenu";

// A complete record becomes visible in one link. Only one writer can publish version N.
export async function menuStore(
  request: MenuRequest,
  root = NodePath.join(NodeOS.homedir(), ".config", "t3-skills", "versions"),
) {
  const { scope, action } = request;
  if (typeof scope !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,120}$/.test(scope))
    throw new Error("Invalid project ID");
  const folder = NodePath.join(root, scope);
  const versions = async () => {
    const files = await NodeFSP.readdir(folder).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    return files
      .filter((f) => /^[1-9]\d*\.json$/.test(f))
      .map((f) => Number(f.split(".")[0]))
      .sort((a, b) => b - a);
  };
  const read = async (version: number): Promise<Revision> => {
    if (!Number.isSafeInteger(version) || version < 0) throw new Error("Invalid version");
    if (version === 0) return blank;
    const record = JSON.parse(
      await NodeFSP.readFile(NodePath.join(folder, version + ".json"), "utf8"),
    ) as Revision;
    if (
      record.version !== version ||
      typeof record.time !== "string" ||
      typeof record.message !== "string"
    )
      throw new Error("Invalid history entry");
    return { ...record, config: parseMenu(record.config) };
  };
  const ids = await versions();
  const current = ids[0] ?? 0;
  if (action === "read") return read(current);
  if (action === "history")
    return Promise.all(
      [...ids.slice(0, 50), 0].map(async (id) => {
        const { version, time, message } = await read(id);
        return { version, time, message };
      }),
    );
  if (action !== "save" && action !== "restore") throw new Error("Unknown command");
  if (request.version !== current) throw new Error("Changed elsewhere. Read again before saving.");
  const config =
    action === "save" ? parseMenu(request.config) : (await read(request.restore ?? -1)).config;
  const message =
    action === "restore"
      ? "Restored revision " + request.restore
      : (request.message ?? "Edited menu");
  if (typeof message !== "string" || message.length > 160) throw new Error("Invalid history note");
  // oxlint-disable-next-line effecttsgo/global-date -- Persist an ISO timestamp for the CLI and desktop history.
  const record = { config, message, time: new Date().toISOString(), version: current + 1 };
  const data = JSON.stringify(record, null, 2);
  if (data.length > 128000) throw new Error("Menu too large");
  await NodeFSP.mkdir(folder, { recursive: true, mode: 0o700 });
  const tmp = NodePath.join(folder, NodeCrypto.randomUUID() + ".tmp");
  try {
    await NodeFSP.writeFile(tmp, data, { mode: 0o600, flag: "wx" });
    await NodeFSP.link(tmp, NodePath.join(folder, record.version + ".json"));
  } finally {
    await NodeFSP.unlink(tmp).catch(() => undefined);
  }
  return record;
}

export async function menuMessage(input: string) {
  return JSON.stringify(await menuStore(JSON.parse(input)));
}
