import { useGT } from "gt-react";
import { useState } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle, DialogDescription } from "../ui/dialog";
import { field, tabs, pill } from "./ProjectLoops";
import {
  type Mode,
  type Stage,
  type Candidate,
  assignments,
  teamSize,
  presets,
  reviewText,
  modes,
  stages,
} from "./workflowPlan";

export function Segments<T extends string>({
  choices,
  value,
  choose,
}: {
  choices: readonly T[];
  value: T;
  choose: (option: T) => void;
}) {
  return (
    <div className={tabs}>
      {choices.map((option) => (
        <button
          type="button"
          className={pill}
          key={option}
          aria-pressed={option === value}
          onClick={() => choose(option)}
        >
          {option}
        </button>
      ))}
    </div>
  );
}
function Section({
  title,
  hint,
  children,
  expanded = false,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
  expanded?: boolean;
}) {
  return (
    <details className="group border-b last:border-b-0" open={expanded || undefined}>
      <summary className="flex cursor-pointer items-center gap-1 py-2.5 text-xs font-medium">
        {title}
        <span className="ms-auto text-muted-foreground">{hint}</span>
        <ChevronRight className="size-3 group-open:rotate-90" />
      </summary>
      <div className="max-h-56 space-y-2 overflow-auto pb-2 text-xs">{children}</div>
    </details>
  );
}

export function WorkflowPlanner({
  initialMode,
  initialStage,
  draft,
  pool,
  providers,
  badges,
  modelsOpen,
  selected,
  current,
  allowCompare,
  close,
  review,
}: {
  initialMode: Mode;
  initialStage: Stage;
  draft: string;
  pool: readonly Candidate[];
  providers: readonly Candidate["entry"][];
  badges: React.ReactNode;
  modelsOpen: boolean;
  selected: readonly string[];
  current: string;
  allowCompare: boolean;
  close: () => void;
  review: (mode: Mode, stage: Stage, request: string, models: readonly Candidate[]) => boolean;
}) {
  const gt = useGT();
  const [mode, setMode] = useState(initialMode);
  const [stage, setStage] = useState(initialStage);
  const [original] = useState(draft);
  const [request, setRequest] = useState(draft);
  const [creative, setCreative] = useState("Image");
  const [manual, setManual] = useState<number | null>(null);
  const [budget, setBudget] = useState("");
  const [evaluation, setEvaluation] = useState("");
  const [skills, setSkills] = useState<string[]>([]);
  const [showPresets, setShowPresets] = useState(false);
  const [ids, setIds] = useState<readonly string[] | null>(null);
  const [error, setError] = useState("");
  const ranked = [...pool].sort((a, b) => Number(b.id === current) - Number(a.id === current));
  const first = new Map<string, Candidate>();
  const others: Candidate[] = [];
  for (const m of ranked) {
    if (first.has(m.entry.instanceId)) others.push(m);
    else first.set(m.entry.instanceId, m);
  }
  const defaults = [...first.values(), ...others];
  const preferred = ids ?? (mode === "Compare" && selected.length > 1 ? selected : null);
  const chosen = preferred
    ? preferred.flatMap((id) => pool.find((m) => m.id === id) ?? [])
    : defaults;
  const size = teamSize(
    mode,
    manual ?? (mode === "Compare" ? (preferred?.length ?? null) : null),
    chosen.length,
  );
  const members = chosen.slice(0, size);
  const team = assignments(mode, stage, size, members);
  const ready = new Set(pool.map((m) => m.entry.instanceId)).size;
  const tools = (members[0]?.tools ?? []).filter(
    (s) => mode !== "Compare" || members.every((m) => m.tools.some((t) => t.name === s.name)),
  );
  const used = skills.filter((name) => tools.some((s) => s.name === name));
  const summary =
    mode === "One"
      ? "Solo"
      : mode === "Compare"
        ? gt`${{ size }} independent answers`
        : gt`1 lead + ${{ count: size - 1 }} helpers`;
  const stale = original !== draft;
  function pick(next: Mode) {
    setMode(next);
    setManual(null);
    setIds(null);
    setError("");
  }
  function toggle(id: string) {
    if (mode === "One") {
      setIds([id]);
      return;
    }
    const next = members.map((x) => x.id);
    const list = next.includes(id) ? next.filter((x) => x !== id) : [...next, id];
    if (mode === "Swarm" && list.length > size) setManual(list.length);
    setIds(list);
    if (mode === "Compare") setManual(null);
  }
  const max = mode === "Compare" ? Math.max(2, Math.min(200, pool.length)) : 200;

  const modelOnly =
    mode === "One" && original === request && !used.length && !evaluation.trim() && !budget.trim();
  const noTeam = !members.length || (mode === "Compare" && size < 2);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup className="max-h-[82dvh] overflow-y-auto sm:max-w-md">
        <div className="space-y-3 p-5 text-sm">
          <DialogTitle>
            {mode === "One"
              ? gt`One model`
              : mode === "Compare"
                ? gt`Compare models`
                : gt`Swarm mode`}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {gt`Prepare a request in the current chat`}
          </DialogDescription>
          <div className="mt-3 space-y-3">
            <Segments choices={stages} value={stage} choose={setStage} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Segments choices={modes} value={mode} choose={pick} />
              {badges}
            </div>
            <div className="rounded-xl border bg-muted/30 p-2.5">
              <textarea
                aria-label={gt`Request`}
                className="min-h-14 w-full resize-y bg-transparent text-sm"
                value={request}
                onChange={(e) => setRequest(e.target.value)}
              />
              <div className="flex items-center gap-2 text-xs">
                <span className="me-auto text-muted-foreground">{gt`Current chat`}</span>
                <button type="button" onClick={() => setRequest("")}>
                  {gt`Clear`}
                </button>
                <button
                  type="button"
                  aria-expanded={showPresets}
                  onClick={() => setShowPresets(!showPresets)}
                >
                  {gt`Presets ›`}
                </button>
              </div>
              {showPresets && (
                <button
                  type="button"
                  className="mt-2 text-start text-xs"
                  onClick={() => {
                    setRequest([request, presets[stage]].filter(Boolean).join("\n"));
                    setShowPresets(false);
                  }}
                >
                  {presets[stage]}
                </button>
              )}
            </div>
            <div className="flex items-center justify-between">
              <strong className="text-xs">{gt`Team size`}</strong>
              <button
                type="button"
                className="rounded-lg bg-muted px-2 py-1 text-xs"
                aria-pressed={manual === null}
                onClick={() => {
                  setManual(null);
                  setIds(null);
                }}
              >
                {gt`Auto`}
              </button>
            </div>
            <input
              className="block w-full accent-foreground"
              type="range"
              min={1}
              max={max}
              value={Math.max(1, size)}
              aria-label={gt`Team size`}
              aria-valuetext={String(size)}
              onChange={(e) => {
                const count = e.target.valueAsNumber;
                if (count === 1) pick("One");
                else {
                  if (mode === "One") setMode("Swarm");
                  setManual(count);
                  if (mode === "Compare")
                    setIds(
                      [...chosen, ...defaults.filter((m) => !chosen.includes(m))]
                        .slice(0, count)
                        .map((m) => m.id),
                    );
                }
              }}
            />
            <div className="flex justify-between text-2xs text-muted-foreground">
              <span>{gt`Solo`}</span>
              <span>{gt`Parallel`}</span>
              <span>{gt`Swarm`}</span>
              <span>{max}</span>
            </div>
            <p className="text-xs font-medium">
              {mode} · {summary}
            </p>
            {stage === "Create" && (
              <Segments
                choices={["Image", "Video", "Storyboard", "Art direction"]}
                value={creative}
                choose={setCreative}
              />
            )}
            <div className="rounded-xl border px-3">
              <Section
                title={gt`Skills & evaluation`}
                hint={gt`Coverage · ${{ count: used.length }} skills`}
              >
                {tools.map((t) => (
                  <label className="flex items-center gap-2" key={t.name}>
                    <input
                      type="checkbox"
                      checked={used.includes(t.name)}
                      onChange={() =>
                        setSkills(
                          used.includes(t.name)
                            ? used.filter((n) => n !== t.name)
                            : [...used, t.name],
                        )
                      }
                    />
                    {t.name}
                  </label>
                ))}
                <input
                  aria-label={gt`Evaluation`}
                  className={field}
                  placeholder={gt`What should a good answer include?`}
                  value={evaluation}
                  onChange={(e) => setEvaluation(e.target.value)}
                />
              </Section>
              <Section
                title={gt`Models`}
                hint={gt`${{ ready }} of ${{ total: providers.length }} ready`}
                expanded={modelsOpen}
              >
                {providers.map(({ displayName: name, instanceId }) => (
                  <div key={instanceId}>
                    <strong>{name}</strong>
                    {!pool.some((m) => m.entry.instanceId === instanceId) && (
                      <p>{gt`No selectable models`}</p>
                    )}
                    {pool
                      .filter((m) => m.entry.instanceId === instanceId)
                      .map((m) => (
                        <label className="mt-1 flex items-center gap-2 break-all" key={m.id}>
                          <input
                            type={mode === "One" ? "radio" : "checkbox"}
                            checked={members.includes(m)}
                            disabled={!members.includes(m) && members.length >= 200}
                            onChange={() => toggle(m.id)}
                          />
                          {m.model}
                        </label>
                      ))}
                  </div>
                ))}
              </Section>
              <Section title={gt`Assignments`} hint={summary}>
                {team.map(({ role, model }) => (
                  <div key={role}>
                    <strong>{role}</strong>
                    <p className="text-muted-foreground">{model.label}</p>
                  </div>
                ))}
              </Section>
              <Section
                title={gt`Costs & limits`}
                hint={budget ? gt`Requested limits` : gt`Set budget`}
              >
                <p>{gt`Cost unknown. Limits go in the request and are not enforced here.`}</p>
                <input
                  className={field}
                  aria-label={gt`Budget or limits`}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                />
              </Section>
            </div>
            {mode === "Compare" && (
              <p className="text-xs text-muted-foreground">
                {allowCompare
                  ? gt`Sending later will start separate model runs.`
                  : gt`Current chat · Requests independent answers in the draft only.`}
              </p>
            )}
            {mode === "Swarm" && (
              <p className="text-xs text-muted-foreground">
                {gt`Requested roles only. Actual concurrency depends on the provider.`}
              </p>
            )}
            {(error || stale || noTeam) && (
              <p role="alert" className="text-xs">
                {stale
                  ? gt`Draft changed. Reopen to use the latest text.`
                  : noTeam
                    ? gt`Choose enough available models to continue.`
                    : error}
              </p>
            )}
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                {modelOnly ? gt`Keeps current draft` : gt`Adds to draft`}
              </span>
              <Button
                type="button"
                size="compact"
                disabled={stale || noTeam || (!request.trim() && !modelOnly)}
                onClick={() => {
                  const text = modelOnly
                    ? original
                    : reviewText({
                        mode,
                        stage,
                        creative,
                        team,
                        request,
                        evaluation,
                        budget,
                        skills: used,
                        nativeCompare: allowCompare,
                      });
                  if (!review(mode, stage, text, members))
                    setError(gt`Draft changed. Reopen to review.`);
                }}
              >
                {modelOnly ? gt`Use model` : gt`Review request`} <ArrowRight className="size-3" />
              </Button>
            </div>
          </div>
        </div>
      </DialogPopup>
    </Dialog>
  );
}
