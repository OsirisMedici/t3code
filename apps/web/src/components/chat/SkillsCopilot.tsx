import type { useSkillMenu } from "./useSkillMenu";
import { SkillManager } from "./SkillManager";
import { useGT } from "gt-react";
import type { ServerProviderSkill } from "@t3tools/contracts";
import { useState } from "react";
import {
  BookOpen,
  Check,
  ChevronRight,
  Compass,
  Layers,
  Pin,
  Search,
  ListChecks,
  X,
  Zap,
} from "lucide-react";
import { Sheet, SheetPopup, SheetHeader, SheetTitle, SheetDescription } from "../ui/sheet";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { cn } from "~/lib/utils";
import { skillMenu } from "./skillGroups";
import {
  catalog,
  category,
  groupKey,
  habit,
  initial,
  label,
  preferences,
  suggest,
  workflows,
} from "./skillCopilot";

type Tab = "Suggested" | "Library" | "Workflows" | "Missing" | "Manage";
interface Props {
  skills: readonly ServerProviderSkill[];
  live: ReturnType<typeof useSkillMenu>;
  scope?: string;
  storageKey: string;
  draft: string;
  goal: string;
  reply: string;
  project: string;
  insert: (prefix: string) => boolean;
}

const action =
  "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40";
const heading = "mb-1.5 mt-5 text-xs font-medium text-muted-foreground";
function toggle(list: readonly string[], name: string) {
  return list.includes(name) ? list.filter((n) => n !== name) : [...list, name];
}

export function SkillsCopilot({
  skills,
  scope = "",
  live,
  storageKey,
  draft,
  goal,
  reply,
  project,
  insert,
}: Props) {
  const gt = useGT();
  const [prefs, setPrefs] = useLocalStorage(storageKey, initial, preferences);
  const [tab, setTab] = useState<Tab | null>(null);
  const [query, setQuery] = useState("");
  const [staged, setStaged] = useState<readonly string[]>([]);
  const [filter, setFilter] = useState("");
  const [view, setFull] = useState<{ layout: string; full: boolean } | null>(null);
  const [expanded, setExpanded] = useState("");

  const config = live.config;
  const full =
    view && view.layout === (config.layout ?? "groups") ? view.full : config.layout === "flat";
  const inventory = catalog([
    ...skills,
    ...live.drafts.filter((d) => !skills.some((s) => s.name === d.name)),
  ]);
  const all = inventory.filter((s) => !config.skills?.[s.name]?.hidden);
  const menu = skillMenu(project, all, full, config);
  const available = new Map(all.map((s) => [s.name, s]));
  const { used, common, suggested, missing, matched, reason } = suggest(
    all,
    prefs,
    project,
    draft,
    reply,
    goal,
    config,
  );
  const tabs = {
    Suggested: gt`Suggested`,
    Library: gt`Library`,
    Workflows: gt`Workflows`,
    Missing: gt`Missing`,
    Manage: gt`Manage`,
  };
  const count = config.count ?? 3;
  const automatic = (s: ServerProviderSkill) =>
    !used.includes(s.name) &&
    !["manual", "phrase"].includes(config.skills?.[s.name]?.when ?? "auto");
  const favorites = menu
    .shortcuts(prefs.pins, common)
    .filter(automatic)
    .slice(0, config.count ?? (menu.grouped ? 3 : 5));
  const recommendations = menu.distinct(suggested);
  const defaults = config.quick ?? prefs.pins;
  const shortcuts = defaults.flatMap((name) => available.get(name) ?? []).filter(automatic);
  const choices =
    !matched && !draft.trim() && (menu.grouped || config.quick !== undefined)
      ? (config.quick ? shortcuts : menu.distinct([...shortcuts, ...favorites])).slice(0, count)
      : recommendations.slice(0, count);
  const title = (s: ServerProviderSkill) => menu.labelFor(s) ?? label(s);
  const pending = staged.filter((n) => available.has(n) && !used.includes(n));
  const learned = habit(prefs, new Set(available.keys()));
  const next = !draft.trim() && Boolean(reply);
  function open(t: Tab) {
    setTab(t);
    setExpanded("");
    setQuery("");
    setFilter("");
    setStaged(t === "Suggested" && matched ? choices.map((s) => s.name) : []);
  }
  function apply(names: readonly string[], instructions = "") {
    const selection = names.filter((n) => available.has(n) && !used.includes(n));
    const extra = selection.map((n) => config.skills?.[n]?.instructions?.trim()).filter(Boolean);
    instructions = [...extra, instructions].filter(Boolean).join("\n\n");
    const tokens = selection
      .filter((n) => !available.get(n)?.path.startsWith("local-draft:"))
      .map((n) => "$" + n + " ")
      .join("");
    if ((tokens || instructions) && insert(tokens + (instructions ? instructions + "\n\n" : "")))
      setTab(null);
  }
  const describe = (names: readonly string[]) =>
    names
      .map((n) => {
        const s = available.get(n);
        return s ? title(s) : n;
      })
      .join(" → ");
  const rows = (items: readonly ServerProviderSkill[], showModes = false): React.ReactNode =>
    items.map((s) => {
      const checked = pending.includes(s.name);
      const pinned = prefs.pins.includes(s.name);
      const already = used.includes(s.name);
      const modes = showModes ? menu.modes(s) : [];
      const active = expanded === s.name;
      return (
        <div key={s.name} data-skill={s.name}>
          <div className="flex items-center gap-1 rounded-lg hover:bg-accent/60">
            <button
              type="button"
              disabled={already}
              aria-pressed={checked || already}
              className="flex min-w-0 flex-1 items-start gap-3 rounded-lg p-2.5 text-start"
              onClick={() => setStaged(toggle(staged, s.name))}
            >
              <span
                className={
                  checked || already
                    ? "mt-0.5 rounded bg-primary text-primary-foreground"
                    : "mt-0.5 rounded border border-input"
                }
              >
                {checked || already ? <Check size={16} /> : <span className="block size-3.5" />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">
                  {title(s)}
                  {already ? gt` · In draft` : ""}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {s.path.startsWith("local-draft:") ? gt`Draft shortcut` : "$" + menu.command(s)}
                </span>
                <span
                  className={
                    menu.grouped && config.density !== "compact"
                      ? "mt-1 block text-xs leading-relaxed text-muted-foreground"
                      : "mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground"
                  }
                >
                  {menu.summary(s) || s.shortDescription || s.description}
                </span>
              </span>
            </button>
            <button
              type="button"
              className={action}
              aria-label={pinned ? gt`Unpin ${{ name: title(s) }}` : gt`Pin ${{ name: title(s) }}`}
              aria-pressed={pinned}
              onClick={() => setPrefs((p) => ({ ...p, pins: toggle(p.pins, s.name) }))}
            >
              <Pin size={14} fill={pinned ? "currentColor" : "none"} />
            </button>
          </div>
          {modes.length > 0 && (
            <>
              <button
                type="button"
                aria-expanded={active}
                aria-label={title(s) + " · " + gt`Commands`}
                className={action + " ms-8 mb-1 text-primary"}
                onClick={() => setExpanded(active ? "" : s.name)}
              >
                <ChevronRight size={13} className={active ? "rotate-90" : ""} />
                {gt`Commands`} {modes.length}
              </button>
              {active && <div className="ms-4 border-s ps-1">{rows(modes)}</div>}
            </>
          )}
        </div>
      );
    });
  const results =
    tab === "Library"
      ? menu.search(query).filter((s) => !filter || category(s.name) === filter)
      : [];
  const groups =
    tab === "Library" ? [...new Set(menu.top.map((s) => category(s.name)))].sort() : [];
  const compact = prefs.compact || count === 0;
  const empty = !all.length;
  const visibleResults = results.filter((s) => query || filter || !favorites.includes(s));
  return (
    <div
      data-testid="skills-copilot"
      className="flex min-w-0 max-w-full items-center gap-1 overflow-hidden text-foreground"
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              className={cn(action, "shrink-0 whitespace-nowrap text-foreground")}
              onClick={() => open("Library")}
            />
          }
        >
          <Layers size={14} className="shrink-0" aria-hidden="true" />
          <span className="@max-[240px]/composer-surface:sr-only">{gt`Skills`}</span>
        </TooltipTrigger>
        <TooltipPopup side="top">{gt`Skills`}</TooltipPopup>
      </Tooltip>
      {!compact && !empty && (
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto pe-3 [mask-image:linear-gradient(to_right,black_calc(100%-1rem),transparent)] [scrollbar-width:none]">
          {next && (
            <span className="hidden shrink-0 whitespace-nowrap text-xs text-muted-foreground @[520px]/composer-surface:inline">
              {gt`Next`}
            </span>
          )}
          {choices.map((s) => (
            <button
              type="button"
              key={s.name}
              className={cn(action, "shrink-0 whitespace-nowrap")}
              aria-description={menu.summary(s) || s.shortDescription || s.description}
              onClick={() => apply([s.name])}
            >
              {title(s)}
            </button>
          ))}
          {learned && (
            <button
              type="button"
              className={cn(action, "shrink-0 whitespace-nowrap")}
              onClick={() => open("Workflows")}
            >
              <Zap size={13} className="shrink-0" aria-hidden="true" />
              {gt`Save routine`}
            </button>
          )}
        </div>
      )}
      <div className="ms-auto flex shrink-0 items-center gap-0.5">
        {!compact && matched && (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={gt`Review selected skills`}
                  className={cn(
                    action,
                    "shrink-0 whitespace-nowrap bg-foreground/8 text-foreground hover:bg-foreground/12",
                  )}
                  onClick={() => open("Suggested")}
                />
              }
            >
              <ListChecks size={13} className="shrink-0" aria-hidden="true" />
              <span className="hidden @[440px]/composer-surface:inline">{gt`Review`}</span>
              <span className="tabular-nums">{choices.length}</span>
            </TooltipTrigger>
            <TooltipPopup side="top">{gt`Review selected skills`}</TooltipPopup>
          </Tooltip>
        )}
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                className={cn(action, "shrink-0 whitespace-nowrap")}
                aria-label={gt`What am I missing?`}
                onClick={() => open("Missing")}
              />
            }
          >
            <Compass size={14} className="shrink-0" aria-hidden="true" />
            <span className="hidden @[560px]/composer-surface:inline">
              {gt`What am I missing?`}
            </span>
          </TooltipTrigger>
          <TooltipPopup side="top">{gt`What am I missing?`}</TooltipPopup>
        </Tooltip>
      </div>
      <Sheet
        open={tab !== null}
        onOpenChange={(v) => {
          if (!v) setTab(null);
        }}
      >
        <SheetPopup
          side="right"
          variant="inset"
          finalFocus={false}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (
              event.key === "Enter" &&
              event.target instanceof HTMLInputElement &&
              event.target.type === "search"
            )
              event.preventDefault();
          }}
        >
          <SheetHeader>
            <SheetTitle>{gt`Skills Copilot`}</SheetTitle>
            <SheetDescription>
              {gt`${{ project }} · ${{ count: menu.top.length }} available · Only adds to your draft`}
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-wrap gap-0.5 border-b px-2 pb-2">
            {(["Suggested", "Library", "Workflows", "Missing", "Manage"] as const)
              .filter((t) => t !== "Manage" || live.enabled)
              .map((t) => (
                <button
                  type="button"
                  key={t}
                  aria-pressed={tab === t}
                  onClick={() => setTab(t)}
                  className={action + " aria-pressed:bg-accent aria-pressed:text-foreground"}
                >
                  {tabs[t]}
                </button>
              ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5" key={tab}>
            {tab === "Manage" && (
              <SkillManager scope={scope} project={project} skills={inventory} live={live} />
            )}
            {empty && tab !== "Manage" && (
              <p className="pt-4 text-sm">
                {gt`No skills are available for this provider and workspace. Try a provider with skills enabled.`}
              </p>
            )}
            {tab === "Library" && !empty && (
              <>
                <label className="mt-4 flex items-center gap-2 rounded-lg border px-3 py-2 text-muted-foreground focus-within:ring-inset focus-within:ring-2 focus-within:ring-ring">
                  <Search size={15} />
                  <input
                    type="search"
                    className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none"
                    placeholder={gt`Find a skill or describe a task`}
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      if (menu.supported) setFilter("");
                    }}
                  />
                </label>
                <div className="mt-3 flex flex-wrap gap-1">
                  {menu.supported && (
                    <button
                      className={action + " border"}
                      type="button"
                      aria-pressed={full}
                      onClick={() => {
                        setFull({ layout: config.layout ?? "groups", full: !full });
                        setFilter("");
                        setExpanded("");
                      }}
                    >
                      {full ? gt`Compact` : gt`Show all`} {full ? null : all.length}
                    </button>
                  )}
                  {["", ...groups].map((g) => (
                    <button
                      type="button"
                      key={g}
                      className={action + " aria-pressed:bg-accent aria-pressed:text-foreground"}
                      aria-pressed={filter === g}
                      onClick={() => setFilter(g)}
                    >
                      {g || gt`All`}
                    </button>
                  ))}
                </div>
                {!query && !filter && favorites.length > 0 && (
                  <>
                    <h3 className={heading}>{gt`For ${{ project }}`}</h3>
                    {rows(favorites, true)}
                  </>
                )}
                {visibleResults.length > 0 && (
                  <h3 className={heading}>{gt`${{ count: visibleResults.length }} skills`}</h3>
                )}
                {rows(visibleResults, !query)}
                {!results.length && (
                  <button
                    type="button"
                    className={action}
                    onClick={() => {
                      setFilter("");
                      setQuery("");
                    }}
                  >
                    {gt`Clear filters`}
                  </button>
                )}
              </>
            )}
            {tab === "Suggested" && !empty && (
              <>
                <h3 className={heading}>
                  {next
                    ? gt`After the last reply`
                    : matched
                      ? gt`For your draft`
                      : gt`Project shortcuts`}
                </h3>
                <p className="mb-3 text-sm">
                  {reason ?? gt`Choose the skills you want to include.`}
                </p>
                {rows(recommendations.slice(0, 8))}
                <button
                  type="button"
                  className={action + " mt-3"}
                  onClick={() => setTab("Library")}
                >
                  <BookOpen size={14} />
                  {gt`Browse all skills`}
                </button>
              </>
            )}
            {tab === "Missing" && !empty && (
              <>
                <h3 className={heading}>{gt`What am I missing?`}</h3>
                <p className="mb-3 text-sm">
                  {reason ?? gt`Consider a second check before moving on.`}
                </p>
                {missing.length ? (
                  rows(missing)
                ) : (
                  <p className="text-sm">
                    {gt`No additional matches. Check the library for other options.`}
                  </p>
                )}
                <p className="mt-4 text-xs text-muted-foreground">
                  {gt`Based on your draft, latest exchange and project. Already mentioned skills are excluded.`}
                </p>
              </>
            )}
            {tab === "Workflows" && (
              <>
                {learned && (
                  <div className="mt-4 rounded-xl border p-3">
                    <p className="text-xs text-muted-foreground">{gt`Used together more than once`}</p>
                    <p className="my-2 text-sm font-medium">{describe(learned)}</p>
                    <button
                      type="button"
                      className={action + " bg-accent text-foreground"}
                      onClick={() => setPrefs((p) => ({ ...p, saved: [...p.saved, learned] }))}
                    >
                      {gt`Save workflow`}
                    </button>
                    <button
                      type="button"
                      className={action}
                      onClick={() =>
                        setPrefs((p) => ({ ...p, ignored: [...p.ignored, groupKey(learned)] }))
                      }
                    >
                      {gt`Dismiss`}
                    </button>
                  </div>
                )}
                {prefs.saved.length > 0 && (
                  <h3 className={heading}>{gt`Saved for ${{ project }}`}</h3>
                )}
                {prefs.saved.map((names) => (
                  <div key={groupKey(names)} className="flex items-center">
                    <button
                      type="button"
                      className={action + " flex-1 text-start"}
                      disabled={names.some((n) => !available.has(n))}
                      onClick={() => apply(names)}
                    >
                      {describe(names)}
                    </button>
                    <button
                      type="button"
                      className={action}
                      aria-label={gt`Remove workflow`}
                      onClick={() =>
                        setPrefs((p) => ({
                          ...p,
                          saved: p.saved.filter((s) => groupKey(s) !== groupKey(names)),
                        }))
                      }
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
                <h3 className={heading}>{gt`Start a workflow`}</h3>
                {workflows.map(([title, names, plan]) => {
                  const list = names.split(" ").filter((n) => available.has(n));
                  return (
                    <button
                      key={title}
                      type="button"
                      className="flex w-full items-center gap-2 rounded-lg p-2.5 text-start hover:bg-accent"
                      onClick={() => apply(list, plan)}
                    >
                      <span className="flex-1">
                        <span className="block text-sm font-medium">{title}</span>
                        <span className="my-1 block text-xs leading-relaxed text-muted-foreground">
                          {plan}
                        </span>
                        <span className="block text-xs">{describe(list) || gt`Prompt only`}</span>
                      </span>
                      <ChevronRight size={15} />
                    </button>
                  );
                })}
              </>
            )}
          </div>
          {tab !== "Manage" && (
            <div className="border-t p-4">
              {tab !== "Workflows" && (
                <>
                  <div className="mb-2 flex max-h-24 flex-wrap gap-1 overflow-auto">
                    {pending.map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={action + " bg-accent"}
                        onClick={() => setStaged(toggle(staged, n))}
                      >
                        {describe([n])}
                        <X size={12} />
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={!pending.length}
                    className="w-full rounded-lg bg-primary py-2 text-sm font-medium text-primary-foreground disabled:opacity-40"
                    onClick={() => apply(pending)}
                  >
                    {pending.length
                      ? gt`Add ${{ count: pending.length }} to draft`
                      : gt`Add skills to draft`}
                  </button>
                </>
              )}
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={!prefs.compact}
                    onChange={() => setPrefs((p) => ({ ...p, compact: !p.compact }))}
                  />
                  {gt`Suggestions`}
                </label>
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={prefs.learn}
                    onChange={() => setPrefs((p) => ({ ...p, learn: !p.learn }))}
                  />
                  {gt`Learn locally`}
                </label>
                <button
                  type="button"
                  className="hover:underline"
                  onClick={() => setPrefs((p) => ({ ...p, recent: [], ignored: [] }))}
                >
                  {gt`Clear history`}
                </button>
              </div>
            </div>
          )}
        </SheetPopup>
      </Sheet>
    </div>
  );
}
