import * as NodeStreamConsumers from "node:stream/consumers";
import { menuStore } from "../apps/desktop/src/settings/skillMenuStore.ts";
import {
  combined,
  parseMenu,
  type Revision,
  type MenuConfig,
} from "../packages/shared/src/skillMenu.ts";

const help = `t3-skills <project-id|global> show | history | undo <current-version> | restore <current-version> <version>
t3-skills <project-id|global> preview | patch | replace <current-version> '<JSON or ->' [short note]
Omit scope for global changes. Use t3_thread_list to find projectId only for project-specific requests.
t3-skills [scope] rename <current-version> <original-name> <new-name> creates an explicit T3 command and keeps the original provider name.
For a label change use patch. Never rename a command by inference.
Patch example: {"quick":["build","chief"],"count":3,"skills":{"visible-test":{"parent":"","phrases":["test live"],"priority":10},"sweep":{"when":"manual"}}}
Fields: quick, count (0-10), order, layout (groups/flat), density (compact/comfortable).
Per command: label, description, parent (empty for top level), hidden, when (auto/manual/always/phrase), priority (-100 to 100), phrases, instructions.
Use draft:slug plus instructions for a draft-only shortcut. Never sends. Existing provider skills keep their real command.
Null in a patch clears an override. Arrays replace. Use preview before broad changes. Show returns the version, overrides and effective configuration.`;
function patch(base: unknown, delta: unknown): unknown {
  if (!delta || typeof delta !== "object" || Array.isArray(delta)) return delta;
  const result: Record<string, unknown> = Object.create(null);
  if (base && typeof base === "object" && !Array.isArray(base)) Object.assign(result, base);
  for (const [k, v] of Object.entries(delta)) {
    if (["__proto__", "prototype", "constructor"].includes(k)) throw new Error("Invalid property");
    if (v === null) delete result[k];
    else result[k] = patch(result[k], v);
  }
  return result;
}
async function main() {
  const args = process.argv.slice(2);
  const verbs = ["show", "history", "restore", "undo", "preview", "patch", "replace", "rename"];
  if (verbs.includes(args[0] ?? "")) args.unshift("global");
  const [scope, action, version, input, message] = args;
  if (!scope || scope === "--help") {
    process.stdout.write(help + "\n");
    return;
  }
  if (!action || !verbs.includes(action)) throw new Error(help);
  const read = async (key: string) => (await menuStore({ scope: key, action: "read" })) as Revision;
  const current = await read(scope);
  const global = scope === "global" ? {} : (await read("global")).config;
  const report = (row: Revision) => ({ scope, ...row, effective: combined(global, row.config) });
  if (action === "show") return report(current);
  if (action === "history") return menuStore({ scope, action: "history" });
  if (String(current.version) !== version)
    throw new Error("Missing or stale version. Run show first.");
  if (action === "undo" || action === "restore") {
    const restore = action === "undo" ? current.version - 1 : Number(input);
    if (!Number.isSafeInteger(restore) || restore < 0 || restore >= current.version)
      throw new Error("No earlier revision selected");
    return report(
      (await menuStore({
        scope,
        action: "restore",
        version: current.version,
        restore,
      })) as Revision,
    );
  }
  if (action === "rename" && (!input || !message))
    throw new Error("Specify existing and new command names");
  const delta: unknown =
    action === "rename"
      ? { skills: { [input!]: { command: message } } }
      : JSON.parse(input === "-" ? await NodeStreamConsumers.text(process.stdin) : (input ?? ""));
  if (!delta || typeof delta !== "object" || Array.isArray(delta))
    throw new Error("Expected a JSON object");
  const config: MenuConfig = parseMenu(action === "replace" ? delta : patch(current.config, delta));
  parseMenu(combined(global, config));
  if (action === "preview") return { ...report({ ...current, config }), preview: true };
  return report(
    (await menuStore({
      scope,
      version: current.version,
      action: "save",
      config,
      message:
        action === "rename" ? "Rename " + input + " to " + message : (message ?? "Agent edit"),
    })) as Revision,
  );
}
try {
  const result = await main();
  if (result) process.stdout.write(JSON.stringify(result, null, 2) + "\n");
} catch (error) {
  process.stderr.write(
    (error instanceof Error ? error.message : "Skill menu update failed") + "\n",
  );
  process.exitCode = 1;
}
