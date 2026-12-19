import { useState } from "react";
import { useGT } from "gt-react";
import { ArrowDown, ArrowUp, Check, History, Plus, Undo2 } from "lucide-react";
import {
  combined,
  ordered,
  parseMenu,
  type MenuConfig,
  type Revision,
  type SkillRule,
} from "@t3tools/shared/skillMenu";
import type { ServerProviderSkill } from "@t3tools/contracts";
import { requestMenu, type useSkillMenu } from "./useSkillMenu";
import { defaultParent } from "./skillGroups";
import { label } from "./skillCopilot";

const field =
  "mt-1 w-full rounded-lg border bg-background px-2.5 py-2 text-sm text-foreground focus-visible:outline-ring";
const tool =
  "inline-flex shrink-0 items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs hover:bg-accent disabled:opacity-40";
const caption = "block text-xs font-medium text-muted-foreground";
type Props = {
  live: ReturnType<typeof useSkillMenu>;
  scope: string;
  project: string;
  skills: ServerProviderSkill[];
};

export function SkillManager(props: Props) {
  const gt = useGT();
  const [target, select] = useState<"global" | "project">("global");
  return (
    <div className="pt-4">
      <div className="flex gap-1 rounded-lg bg-muted p-1">
        {(["global", "project"] as const).map((key) => (
          <button
            type="button"
            key={key}
            className="min-w-0 flex-1 truncate rounded-md p-1.5 text-xs font-medium aria-pressed:bg-background aria-pressed:shadow-sm"
            aria-pressed={target === key}
            onClick={() => select(key)}
          >
            {key === "project" ? props.project : gt`All projects`}
          </button>
        ))}
      </div>
      <Editor {...props} key={target} target={target} />
    </div>
  );
}
function Editor({
  live,
  scope,
  project,
  skills,
  target,
}: Props & { target: "project" | "global" }) {
  const gt = useGT();
  const record = live.data[target];
  const [draft, edit] = useState<Revision | null>(null);
  const [chosen, choose] = useState("");
  const [adding, add] = useState(false);
  const [slug, setSlug] = useState("");
  const [generation, bump] = useState(0);
  const [history, showHistory] = useState<Omit<Revision, "config">[] | null>(null);
  const [problem, fail] = useState("");
  const [busy, wait] = useState(false);
  const base = draft ?? record;
  const local = base.config;
  const current = target === "global" ? local : combined(live.data.global.config, local);
  const key = target === "global" ? "global" : scope;
  const stale = base.version !== record.version;
  const update = (part: MenuConfig) => {
    edit({ ...base, config: { ...local, ...part } });
    fail("");
  };
  const list = ordered(skills, current.order);
  const name = chosen || list[0]?.name || "";
  const item = current.skills?.[name] ?? {};
  const change = (part: SkillRule) =>
    update({ skills: { ...local.skills, [name]: { ...local.skills?.[name], ...part } } });
  const quick = current.quick ?? [];
  const names = list.map((s) => s.name);
  const title = (skill: ServerProviderSkill) => current.skills?.[skill.name]?.label || label(skill);
  const command = (n: string) =>
    n.startsWith("draft:") ? n.slice(6) : "$" + (current.skills?.[n]?.command || n);
  const move = (from: string, to: string) => {
    if (!from || !names.includes(from) || !names.includes(to) || from === to) return;
    const next = names.filter((k) => k !== from);
    next.splice(names.indexOf(to), 0, from);
    update({ order: [...next, ...(current.order ?? []).filter((k) => !names.includes(k))] });
    choose(from);
  };
  const act = async (action: "save" | "history" | "restore", restore?: number) => {
    fail("");
    if (
      action === "save" &&
      Object.values(current.skills ?? {}).some(
        (r) => r.command && names.some((n) => n.toLowerCase() === r.command?.toLowerCase()),
      )
    ) {
      fail(gt`Could not save or load. Check the fields and reload the latest revision.`);
      return;
    }
    wait(true);
    try {
      if (action === "history") {
        showHistory(await requestMenu({ scope: key, action }));
      } else {
        if (action === "save") parseMenu(current);
        const saved = await requestMenu({
          action,
          scope: key,
          version: base.version,
          ...(action === "save"
            ? { config: local, message: gt`Menu editor` }
            : { restore: restore ?? 0 }),
        });
        live.save(target, saved);
        edit(null);
        bump((n) => n + 1);
        showHistory(null);
        choose("");
        add(false);
      }
    } catch {
      fail(gt`Could not save or load. Check the fields and reload the latest revision.`);
    }
    wait(false);
  };
  const group = item.parent ?? defaultParent(project, name);
  const metric = gt`Revision ${{ version: record.version }}`;
  return (
    <div className="space-y-4 text-sm">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1 border-b bg-background py-2">
        <span className="me-auto text-xs text-muted-foreground">{metric}</span>
        <button
          className={tool}
          type="button"
          disabled={busy}
          onClick={() => (history ? showHistory(null) : void act("history"))}
        >
          <History size={13} />
          {gt`History`}
        </button>
        {draft ? (
          <button
            className={tool}
            type="button"
            onClick={() => {
              edit(null);
              bump((n) => n + 1);
              choose("");
              fail("");
            }}
          >{gt`Discard`}</button>
        ) : (
          <button
            className={tool}
            type="button"
            disabled={!record.version || busy}
            onClick={() => void act("restore", record.version - 1)}
          >
            <Undo2 size={13} />
            {gt`Undo`}
          </button>
        )}
        <button
          type="button"
          disabled={busy || !draft || stale || live.failed}
          className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground disabled:opacity-40"
          onClick={() => void act("save")}
        >
          <Check size={13} />
          {gt`Save`}
        </button>
        {(problem || stale || live.failed) && (
          <p role="alert" className="w-full pt-1 text-xs text-destructive">
            {stale
              ? gt`Another edit landed. Discard to reload.`
              : problem || gt`Menu unavailable. Keeping the last good version.`}
          </p>
        )}
      </div>
      {history && (
        <div className="rounded-xl border p-2">
          {history.map((h) => (
            <button
              key={h.version}
              className="flex w-full items-center gap-2 rounded-lg p-2 text-start text-xs hover:bg-accent disabled:opacity-50"
              type="button"
              disabled={busy || !!draft || h.version === record.version}
              onClick={() => void act("restore", h.version)}
            >
              <span className="font-medium">#{h.version}</span>
              <span className="me-auto truncate">{h.message || gt`Original defaults`}</span>
              {h.version !== record.version && gt`Restore`}
            </button>
          ))}
        </div>
      )}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">{gt`Quick bar`}</h3>
          <select
            className="rounded-md border bg-background p-1 text-xs"
            aria-label={gt`Number of shortcuts`}
            value={current.count ?? 3}
            onChange={(e) => update({ count: Number(e.target.value) })}
          >
            {Array.from({ length: 11 }, (_, i) => (
              <option key={i} value={i}>
                {i}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {quick.map((n, i) => (
            <button
              type="button"
              key={n}
              className={tool + " bg-muted"}
              onClick={() => update({ quick: quick.filter((k) => k !== n) })}
            >
              {i + 1} {command(n)} ×
            </button>
          ))}
          <select
            className="max-w-full rounded-md border border-dashed bg-background p-1.5 text-xs"
            aria-label={gt`Add shortcut`}
            value=""
            onChange={(e) => update({ quick: [...quick, e.target.value] })}
          >
            <option value="">
              {current.quick ? gt`Add shortcut` : gt`Automatic · add shortcut`}
            </option>
            {list
              .filter((s) => !quick.includes(s.name))
              .map((s) => (
                <option key={s.name} value={s.name}>
                  {title(s)}
                </option>
              ))}
          </select>
          {local.quick && (
            <button
              type="button"
              className={tool}
              onClick={() => {
                const next = { ...local };
                delete next.quick;
                edit({ ...base, config: next });
              }}
            >{gt`Reset`}</button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className={caption}>
            {gt`Library`}
            <select
              className={field}
              value={current.layout ?? "groups"}
              onChange={(e) => update({ layout: e.target.value === "flat" ? "flat" : "groups" })}
            >
              <option value="groups">{gt`Grouped`}</option>
              <option value="flat">{gt`Flat list`}</option>
            </select>
          </label>
          <label className={caption}>
            {gt`Descriptions`}
            <select
              className={field}
              value={current.density ?? "comfortable"}
              onChange={(e) =>
                update({ density: e.target.value === "compact" ? "compact" : "comfortable" })
              }
            >
              <option value="comfortable">{gt`Expanded`}</option>
              <option value="compact">{gt`Compact`}</option>
            </select>
          </label>
        </div>
      </section>
      <section className="space-y-2 border-t pt-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">{gt`Skills & rules`}</h3>
          <button className={tool} type="button" onClick={() => add(!adding)}>
            <Plus size={14} />
            {gt`New draft skill`}
          </button>
        </div>
        {adding && (
          <div className="rounded-lg border p-3">
            <label className={caption}>
              {gt`Shortcut name`}
              <input className={field} value={slug} onChange={(e) => setSlug(e.target.value)} />
            </label>
            <button
              className={tool}
              disabled={
                !/^[a-z][a-z0-9_-]{0,60}$/.test(slug) || !!current.skills?.["draft:" + slug]
              }
              type="button"
              onClick={() => {
                const n = "draft:" + slug;
                choose(n);
                update({ skills: { ...local.skills, [n]: { label: slug, instructions: "" } } });
                setSlug("");
                add(false);
              }}
            >{gt`Create draft skill`}</button>
          </div>
        )}
        <div className="max-h-40 overflow-y-auto rounded-lg border p-1">
          {list.map((s, i) => (
            <div
              key={s.name}
              draggable
              onDragStart={(e) => e.dataTransfer.setData("text/plain", s.name)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                move(e.dataTransfer.getData("text/plain"), s.name);
              }}
              className="flex items-center rounded-md aria-selected:bg-accent"
              aria-selected={name === s.name}
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2 p-2 text-start"
                onClick={() => choose(s.name)}
              >
                <span className="flex-1 truncate text-xs font-medium">{title(s)}</span>
                <span className="max-w-32 truncate text-xs text-muted-foreground">
                  {current.skills?.[s.name]?.hidden ? gt`Hidden` : command(s.name)}
                </span>
              </button>
              <button
                className={tool}
                aria-label={gt`Move up`}
                type="button"
                disabled={!i}
                onClick={() => move(s.name, names[i - 1] ?? "")}
              >
                <ArrowUp size={12} />
              </button>
              <button
                className={tool}
                aria-label={gt`Move down`}
                type="button"
                disabled={i === names.length - 1}
                onClick={() => move(s.name, names[i + 1] ?? "")}
              >
                <ArrowDown size={12} />
              </button>
            </div>
          ))}
        </div>
        {name && (
          <div className="space-y-3 rounded-xl border p-3">
            <div className="flex items-center justify-between gap-2">
              <code className="truncate text-xs">{command(name)}</code>
              <label className="flex items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  checked={!!item.hidden}
                  onChange={(e) => change({ hidden: e.target.checked })}
                />
                {gt`Hide from menu`}
              </label>
            </div>
            <label className={caption}>
              {gt`Label`}
              <input
                className={field}
                maxLength={100}
                value={item.label ?? ""}
                onChange={(e) => change({ label: e.target.value })}
              />
            </label>
            {!name.startsWith("draft:") && (
              <label className={caption}>
                {gt`Rename command in T3`}
                <input
                  className={field}
                  maxLength={100}
                  placeholder={name}
                  value={item.command ?? ""}
                  onChange={(e) =>
                    change({ command: e.target.value.replace(/^[$/]/, "").toLowerCase() })
                  }
                />
                <span className="mt-1 block font-normal">{gt`Selecting this name inserts the original provider command.`}</span>
              </label>
            )}
            <label className={caption}>
              {gt`Description`}
              <textarea
                className={field}
                rows={2}
                maxLength={300}
                value={item.description ?? ""}
                onChange={(e) => change({ description: e.target.value })}
              />
            </label>
            <label className={caption}>
              {gt`Group under`}
              <select
                className={field}
                value={group}
                onChange={(e) => change({ parent: e.target.value })}
              >
                <option value="">{gt`Top level`}</option>
                {list
                  .filter(
                    (s) =>
                      s.name !== name &&
                      !(current.skills?.[s.name]?.parent ?? defaultParent(project, s.name)),
                  )
                  .map((s) => (
                    <option value={s.name} key={s.name}>
                      {title(s)}
                    </option>
                  ))}
              </select>
            </label>
            <div className="grid grid-cols-[1fr_5.5rem] gap-2">
              <label className={caption}>
                {gt`Recommend`}
                <select
                  className={field}
                  value={item.when ?? "auto"}
                  onChange={(e) => change({ when: e.target.value as Required<SkillRule>["when"] })}
                >
                  <option value="auto">{gt`Automatic`}</option>
                  <option value="always">{gt`Always`}</option>
                  <option value="phrase">{gt`Only on a phrase`}</option>
                  <option value="manual">{gt`Manual only`}</option>
                </select>
              </label>
              <label className={caption}>
                {gt`Priority`}
                <input
                  className={field}
                  type="number"
                  min={-100}
                  max={100}
                  value={item.priority ?? 0}
                  onChange={(e) => change({ priority: Number(e.target.value) })}
                />
              </label>
            </div>
            <label className={caption}>
              {gt`Trigger phrases, one per line`}
              <textarea
                key={
                  name + ":" + record.version + ":" + generation + ":" + live.data.global.version
                }
                className={field}
                rows={2}
                defaultValue={item.phrases?.join("\n") ?? ""}
                onChange={(e) =>
                  change({
                    phrases: e.target.value
                      .split("\n")
                      .map((p) => p.trim())
                      .filter(Boolean),
                  })
                }
              />
            </label>
            <label className={caption}>
              {gt`Instructions added to the draft`}
              <textarea
                className={field}
                rows={4}
                maxLength={12000}
                value={item.instructions ?? ""}
                onChange={(e) => change({ instructions: e.target.value })}
              />
            </label>
            <p className="text-xs text-muted-foreground">{gt`Draft only. Provider files and approvals stay unchanged.`}</p>
            {local.skills?.[name] && (
              <button
                type="button"
                className={tool}
                onClick={() => {
                  const rules = { ...local.skills };
                  delete rules[name];
                  update({ skills: rules });
                  choose("");
                }}
              >{gt`Remove override`}</button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
