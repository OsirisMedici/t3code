import { useGT } from "gt-react";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { ModelSelection, ProviderInstanceId } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import type { MenuConfig } from "@t3tools/shared/skillMenu";
import { resolveProviderSkillsForCwd } from "@t3tools/client-runtime/providerSkills";
import type { AppModelOption } from "../../modelSelection";
import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "../../providerInstances";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { Button } from "../ui/button";
import { catalog } from "./skillCopilot";
import { Loops, useRatings } from "./ProjectLoops";
import { WorkflowPlanner, Segments } from "./WorkflowPlanner";
import {
  candidates,
  selectable,
  inferStage,
  modelKey,
  modes,
  recommend,
  stages,
  type Mode,
  type Stage,
} from "./workflowPlan";

type Props = {
  scope: string | null;
  project: string;
  links: readonly { name: string; url: string }[];
  draft: string;
  config: MenuConfig;
  cwd: string | null;
  entries: readonly ProviderInstanceEntry[];
  options: ReadonlyMap<ProviderInstanceId, readonly AppModelOption[]>;
  disabled: (instance: ProviderInstanceId, model: string) => string | null;
  current: ModelSelection;
  multi: readonly ModelSelection[] | null;
  canCompare: boolean;
  select: (instance: ProviderInstanceId, model: string) => void;
  compare: (models: readonly ModelSelection[] | null) => void;
  replace: (draft: string) => boolean;
};
function Logo({ entry }: { entry: ProviderInstanceEntry }) {
  return (
    <ProviderInstanceIcon
      driverKind={entry.driverKind}
      displayName={entry.displayName}
      accentColor={entry.accentColor}
      acpRegistryAgentId={entry.acpRegistryAgentId}
      acpRegistryIconUrl={entry.acpRegistryIconUrl}
      className="size-5 rounded-full bg-background ring-2 ring-background"
      iconClassName="size-4"
    />
  );
}

export function ComposerWorkflow(props: Props) {
  const gt = useGT();
  const { draft, scope, current, multi, config, replace } = props;
  const [dialog, setDialog] = useState<{ mode: Mode; models: boolean } | null>(null);
  const [prepared, setPrepared] = useState<{ mode: Mode; text: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState<{ stage: Stage; draft: string } | null>(null);
  const [history] = useRatings(scope ?? "t3.loops.none");
  const stage = manual?.draft === draft ? manual.stage : inferStage(draft);
  const mode = multi !== null ? "Compare" : prepared?.text === draft ? prepared.mode : "One";
  const entries = props.entries.filter((x) => x.enabled);
  const currentKey = modelKey(current.instanceId, current.model);
  const toolsFor = (entry: ProviderInstanceEntry) =>
    catalog(resolveProviderSkillsForCwd(entry.snapshot, props.cwd))
      .filter((s) => !config.skills?.[s.name]?.hidden)
      .map((s) => ({ name: s.name, description: s.description ?? "" }));
  const pool = dialog || open ? candidates(entries, props.options, props.disabled, toolsFor) : [];
  const ready = entries.filter(
    (entry) =>
      isProviderInstancePickerReady(entry) &&
      props.options.get(entry.instanceId)?.some((m) => selectable(entry, m, props.disabled)),
  );
  const suggestion = open ? recommend(draft, stage, pool, currentKey, config) : null;
  const model = suggestion?.candidate;
  const tool = suggestion?.skill;
  const matches = model?.id === currentKey && multi === null;
  const active = entries.find((e) => e.instanceId === current.instanceId);
  const available = active ? toolsFor(active) : [];
  const count = scope ? history.length : 0;
  const badges = (
    <span
      className="flex shrink-0 items-center gap-2 text-xs tabular-nums"
      aria-label={gt`${{ ready: ready.length }} of ${{ total: entries.length }} providers ready`}
    >
      <span className="flex -space-x-1">
        {entries.slice(0, 5).map((entry) => (
          <Logo key={entry.instanceId} entry={entry} />
        ))}
      </span>
      {ready.length}/{entries.length}
    </span>
  );
  function applyModel() {
    if (!model) return;
    if (multi) props.compare(null);
    props.select(model.entry.instanceId, model.model);
  }
  function append(text: string) {
    return replace([draft, text].filter(Boolean).join("\n\n"));
  }
  return (
    <div className="min-w-0 space-y-1 px-2 pb-1.5 text-foreground">
      <div className="flex flex-wrap items-center gap-1.5">
        <Segments
          choices={modes}
          value={mode}
          choose={(next) => {
            if (next === "One") {
              if (multi) props.compare(null);
              setPrepared(null);
            } else setDialog({ mode: next, models: false });
          }}
        />
        <button
          type="button"
          aria-label={gt`Choose providers and models`}
          className="flex items-center gap-1.5 rounded-xl bg-muted/60 px-2 py-1.5 text-xs"
          onClick={() => setDialog({ mode, models: true })}
        >
          {badges} <ChevronDown className="size-3" />
        </button>
        {scope && (
          <Loops
            key={scope}
            scope={scope}
            project={props.project}
            tools={available}
            links={props.links}
            add={append}
          />
        )}
      </div>
      {dialog && (
        <WorkflowPlanner
          initialMode={dialog.mode}
          initialStage={stage ?? "Research"}
          draft={draft}
          pool={pool}
          providers={entries}
          badges={badges}
          modelsOpen={dialog.models}
          selected={multi?.map((m) => modelKey(m.instanceId, m.model)) ?? []}
          current={currentKey}
          allowCompare={props.canCompare}
          close={() => setDialog(null)}
          review={(next, chosen, text, models) => {
            if (text !== draft && !replace(text)) return false;
            const lead = models[0]!;
            if (next === "Compare" && props.canCompare) {
              props.compare(
                models.map(
                  (m) =>
                    multi?.find((old) => modelKey(old.instanceId, old.model) === m.id) ??
                    (m.id === currentKey
                      ? current
                      : createModelSelection(m.entry.instanceId, m.model)),
                ),
              );
            } else {
              if (multi) props.compare(null);
              if (lead.id !== currentKey) props.select(lead.entry.instanceId, lead.model);
            }
            setPrepared({ mode: next, text });
            setManual({ stage: chosen, draft: text });
            setDialog(null);
            return true;
          }}
        />
      )}
      <details
        open={open}
        onToggle={(e) => setOpen(e.currentTarget.open)}
        className="max-h-[34dvh] overflow-y-auto rounded-lg text-xs open:border open:bg-muted/20 open:p-2"
      >
        <summary className="cursor-pointer font-medium">{gt`Suggested tools & models`}</summary>
        {open && (
          <div className="mt-2 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="compact"
                onClick={() => setManual(null)}
              >
                {gt`Check current draft`}
              </Button>
              <select
                aria-label={gt`Stage`}
                value={stage ?? ""}
                onChange={(e) =>
                  setManual(e.target.value ? { stage: e.target.value as Stage, draft } : null)
                }
                className="rounded-md border bg-background p-1"
              >
                <option value="">{gt`Auto`}</option>
                {stages.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </div>
            {suggestion ? (
              <div className="space-y-1" aria-live="polite">
                <strong>{suggestion.title}</strong>
                {model ? (
                  <div className="flex items-center gap-2">
                    <Logo entry={model.entry} />
                    <span className="break-all font-medium">
                      {model.entry.driverKind} / {model.model}
                    </span>
                    {!matches && (
                      <Button type="button" variant="outline" size="compact" onClick={applyModel}>
                        {gt`Use model`}
                      </Button>
                    )}
                  </div>
                ) : (
                  <p>{gt`No selectable model available`}</p>
                )}
                {tool ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span>{tool.name}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="compact"
                      disabled={draft.split(/\s+/).includes("$" + tool.name)}
                      onClick={() => {
                        if (replace("$" + tool.name + " " + draft) && !matches) applyModel();
                      }}
                    >
                      {matches ? gt`Add skill` : gt`Use model & add skill`}
                    </Button>
                  </div>
                ) : (
                  <p>{gt`No matching skill available`}</p>
                )}
                <p className="text-muted-foreground">
                  {tool ? gt`Matching skill` : gt`Stage match`} · {gt`Tool access unverified`} ·{" "}
                  {count ? gt`${{ count }} rated outcomes in this project` : gt`No rated outcomes`}{" "}
                  · {gt`Cost unknown`}
                </p>
              </div>
            ) : (
              <p className="text-muted-foreground">
                {draft.trim()
                  ? gt`Select a stage to check this draft.`
                  : gt`Write a draft to see suggestions.`}
              </p>
            )}
          </div>
        )}
      </details>
    </div>
  );
}
