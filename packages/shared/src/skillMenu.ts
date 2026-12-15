import * as Schema from "effect/Schema";

const name = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9_:-]{0,119}$/i));
const text = Schema.String.check(Schema.isMaxLength(300));
const rule = Schema.Struct({
  label: Schema.optionalKey(text),
  command: Schema.optionalKey(Schema.Union([name, Schema.Literal("")])),
  description: Schema.optionalKey(text),
  parent: Schema.optionalKey(Schema.Union([name, Schema.Literal("")])),
  phrases: Schema.optionalKey(Schema.Array(text)),
  priority: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: -100, maximum: 100 }))),
  when: Schema.optionalKey(Schema.Literals(["auto", "always", "manual", "phrase"])),
  hidden: Schema.optionalKey(Schema.Boolean),
  instructions: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(12000))),
});
export const MenuConfig = Schema.Struct({
  skills: Schema.optionalKey(Schema.Record(name, rule)),
  quick: Schema.optionalKey(Schema.Array(name)),
  order: Schema.optionalKey(Schema.Array(name)),
  count: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 10 }))),
  layout: Schema.optionalKey(Schema.Literals(["groups", "flat"])),
  density: Schema.optionalKey(Schema.Literals(["comfortable", "compact"])),
});
export type MenuConfig = typeof MenuConfig.Type;
export type SkillRule = typeof rule.Type;
export type Revision = { version: number; time: string; config: MenuConfig; message: string };
export type Snapshot = { global: Revision; project: Revision };
export type MenuRequest = {
  scope: string;
  action: "read" | "save" | "history" | "restore";
  version?: number;
  config?: MenuConfig;
  restore?: number;
  message?: string;
};
export const blank: Revision = { version: 0, time: "", config: {}, message: "" };
export function combined(global: MenuConfig, project: MenuConfig): MenuConfig {
  const skills = { ...global.skills };
  for (const [key, value] of Object.entries(project.skills ?? {}))
    skills[key] = { ...skills[key], ...value };
  return { ...global, ...project, skills };
}
const decodeMenu = Schema.decodeUnknownSync(MenuConfig, { onExcessProperty: "error" });
export function parseMenu(value: unknown): MenuConfig {
  const config = decodeMenu(value);
  for (const list of [config.quick, config.order]) {
    if (list && new Set(list).size !== list.length) throw new Error("Duplicate command");
  }
  const aliases = new Set<string>();
  for (const [key, item] of Object.entries(config.skills ?? {})) {
    if (Object.hasOwn(Object.prototype, key) || !/^[a-z0-9][a-z0-9_:-]{0,119}$/i.test(key))
      throw new Error("Invalid command name");
    if (item.command) {
      const alias = item.command.toLowerCase();
      if (
        aliases.has(alias) ||
        alias.startsWith("draft:") ||
        Object.hasOwn(Object.prototype, alias) ||
        config.skills?.[alias]
      )
        throw new Error("Conflicting command rename");
      aliases.add(alias);
    }
    if (key.startsWith("draft:") && !item.instructions?.trim() && !item.hidden)
      throw new Error("Draft shortcuts need instructions");
    if (item.phrases?.some((p) => !p.trim())) throw new Error("Empty trigger phrase");
    if (item.parent === key || (item.parent && config.skills?.[item.parent]?.parent))
      throw new Error("Groups cannot be nested");
  }
  return config;
}
export function ordered<T extends { name: string }>(
  items: readonly T[],
  order: readonly string[] = [],
) {
  const ranks = new Map(order.map((n, i) => [n, i]));
  return [...items].sort(
    (a, b) => (ranks.get(a.name) ?? Infinity) - (ranks.get(b.name) ?? Infinity),
  );
}
