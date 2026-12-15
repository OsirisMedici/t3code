import { msg, useGT } from "gt-react";
import { m } from "../../i18n/messages";
import { createContext, use, useState } from "react";
import * as Schema from "effect/Schema";
import { ThumbsDown, ThumbsUp, ExternalLink, Repeat2 } from "lucide-react";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle, DialogDescription } from "../ui/dialog";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import type { Tool } from "./workflowPlan";

export function projectKey(environment: string, project: string | null) {
  return project ? JSON.stringify(["t3.loops.v1", environment, project]) : null;
}
export const FeedbackProject = createContext<string | null>(null);
const rating = Schema.Struct({
  id: Schema.String,
  example: Schema.String,
  positive: Schema.Boolean,
  reasons: Schema.Array(Schema.String),
  why: Schema.String,
  outcome: Schema.String,
  time: Schema.Number,
});
type Rating = typeof rating.Type;
const ratings = Schema.Array(rating);
const snapshot = Schema.Struct({
  time: Schema.Number,
  skills: Schema.Array(Schema.Struct({ name: Schema.String, description: Schema.String })),
});
const reasons = ["Too long", "Too generic", "Wrong tone", "Busy layout", "Weak evidence"] as const;
export const field = "w-full min-w-0 rounded-lg border bg-background p-2 text-sm text-foreground";
export const tabs = "flex min-w-0 flex-wrap gap-1 rounded-xl bg-muted p-1";
export const pill =
  "min-w-fit flex-auto whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium hover:bg-background/60 aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm disabled:opacity-50";

const labels = {
  "Too long": msg("Too long"),
  "Too generic": msg("Too generic"),
  "Wrong tone": msg("Wrong tone"),
  "Busy layout": msg("Busy layout"),
  "Weak evidence": msg("Weak evidence"),
  Overview: msg("Overview"),
  Learnings: msg("Learnings"),
  Skills: msg("Skills"),
};
const emptyRatings: readonly Rating[] = [];
export function useRatings(scope: string) {
  return useLocalStorage(scope, emptyRatings, ratings);
}
export function updateFeedback(items: readonly Rating[], id: string, next: Rating | null) {
  const rest = items.filter((r) => r.id !== id);
  return next ? [next, ...rest].slice(0, 100) : rest;
}
export function ResponseFeedback({ id, text }: { id: string; text: string }) {
  const scope = use(FeedbackProject);
  return scope ? (
    <RatingButtons key={JSON.stringify([scope, id])} scope={scope} id={id} text={text} />
  ) : null;
}
function RatingButtons({ scope, id, text }: { scope: string; id: string; text: string }) {
  const gt = useGT();
  const [opened, setOpen] = useState(false);
  const [items, save] = useRatings(scope);
  const current = items.find((r) => r.id === id);
  function change(patch: Partial<Rating>) {
    save((prev) =>
      updateFeedback(prev, id, {
        id,
        example: text.slice(0, 480),
        positive: false,
        reasons: [],
        why: "",
        outcome: "",
        ...prev.find((r) => r.id === id),
        ...patch,
        time: Date.now(),
      }),
    );
  }
  return (
    <>
      {([true, false] as const).map((positive) => {
        const Icon = positive ? ThumbsUp : ThumbsDown;
        return (
          <Button
            key={String(positive)}
            type="button"
            variant={current?.positive === positive ? "secondary" : "ghost"}
            size="xs"
            aria-label={positive ? gt`Helpful response` : gt`What should we avoid?`}
            aria-pressed={current?.positive === positive}
            onClick={() => {
              if (current?.positive !== positive)
                change({ positive, reasons: [], why: "", outcome: "" });
              setOpen(true);
            }}
          >
            <Icon className="size-3" />
          </Button>
        );
      })}
      {opened && current && (
        <Dialog open onOpenChange={setOpen}>
          <DialogPopup className="max-h-[82dvh] overflow-y-auto sm:max-w-md">
            <div className="space-y-3 p-5 text-sm">
              <DialogTitle>
                {current.positive ? gt`What should we keep?` : gt`What should we avoid?`}
              </DialogTitle>
              <DialogDescription>
                {gt`Saved locally for this project. Add a reason or a note anytime.`}
              </DialogDescription>
              {!current.positive && (
                <div className="my-3 flex flex-wrap gap-1">
                  {reasons.map((reason) => (
                    <Button
                      key={m(labels[reason])}
                      type="button"
                      size="compact"
                      variant={current.reasons.includes(reason) ? "default" : "outline"}
                      aria-pressed={current.reasons.includes(reason)}
                      onClick={() =>
                        change({
                          reasons: current.reasons.includes(reason)
                            ? current.reasons.filter((s) => s !== reason)
                            : [...current.reasons, reason],
                        })
                      }
                    >
                      {m(labels[reason])}
                    </Button>
                  ))}
                </div>
              )}
              <label className="my-3 block">
                {gt`Why?`} <span className="text-xs text-muted-foreground">{gt`Optional`}</span>
                <textarea
                  className={field + " mt-2"}
                  rows={3}
                  maxLength={1500}
                  value={current.why}
                  onChange={(e) => change({ why: e.target.value })}
                />
              </label>
              <details>
                <summary className="cursor-pointer text-xs">{gt`What happened to this output?`}</summary>
                <input
                  className={field + " mt-2"}
                  aria-label={gt`Outcome`}
                  placeholder={gt`Used, revised, rejected…`}
                  maxLength={300}
                  value={current.outcome}
                  onChange={(e) => change({ outcome: e.target.value })}
                />
              </details>
              <div className="mt-4 flex justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  size="compact"
                  onClick={() => {
                    save((prev) => updateFeedback(prev, id, null));
                    setOpen(false);
                  }}
                >
                  {gt`Undo feedback`}
                </Button>
                <Button type="button" size="compact" onClick={() => setOpen(false)}>
                  {gt`Done`}
                </Button>
              </div>
            </div>
          </DialogPopup>
        </Dialog>
      )}
    </>
  );
}

const corrections: Record<string, string> = {
  "Too long": "Lead with the result and cut repetition.",
  "Too generic": "Use specific details from the brief.",
  "Wrong tone": "Use the voice of the supplied examples.",
  "Busy layout": "Use a single focal point and simplify the layout.",
  "Weak evidence": "Back each material claim with a source.",
};
export function proposal(project: string, skill: string, r: Rating) {
  const rule =
    [r.why.trim(), ...r.reasons.map((x) => corrections[x])].filter(Boolean).join(" ") ||
    (r.positive
      ? "Retain what worked in the example."
      : "Avoid repeating the rejected approach. Ask what should change before revising.");
  return [
    "Proposed edit · " + skill,
    "Scope: " + project + " only.",
    "Example: " +
      (r.outcome.trim() || (r.positive ? "Helpful response" : "Rejected response")) +
      " · " +
      "“" +
      r.example.replace(/\s+/g, " ").trim() +
      "”",
    "Proposed rule: " + rule,
    "Test: Try a different brief. Check that " +
      (r.positive ? "the useful pattern still works." : "the rejected pattern does not return.") +
      " Compare against the example.",
    "Awaiting approval. Do not edit any skill.",
  ].join("\n\n");
}

export function readSnapshot(value: unknown): Tool[] {
  const list = Array.isArray(value)
    ? value
    : value && typeof value === "object" && "skills" in value
      ? value.skills
      : null;
  if (!Array.isArray(list) || !list.length || list.length > 500)
    throw Error("Expected a list of up to 500 skills.");
  return list.map((s) => {
    if (typeof s?.name !== "string" || !/^[-a-z0-9_:]{1,120}$/i.test(s.name))
      throw Error("Invalid skill name");
    return {
      name: s.name,
      description: typeof s.description === "string" ? s.description.slice(0, 300) : "",
    };
  });
}
export function Loops({
  scope,
  project,
  tools,
  links,
  add,
}: {
  scope: string;
  project: string;
  tools: readonly Tool[];
  links: readonly { name: string; url: string }[];
  add: (text: string) => boolean;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("Overview");
  const [items, save] = useRatings(scope);
  const [selected, setSelected] = useState("");
  const [snap, setSnap] = useLocalStorage(scope + ".skills", { time: 0, skills: [] }, snapshot);
  const [error, setError] = useState("");
  const chosen = items.find((r) => r.id === selected) ?? items[0];
  const list = snap.time ? snap.skills : tools;
  async function load(file: File) {
    try {
      if (file.size > 500000) throw Error();
      const skills = readSnapshot(JSON.parse(await file.text()));
      setSnap({ skills, time: Date.now() });
      setError("");
    } catch {
      setError(gt`Choose a skill catalog JSON file under 500 KB with a skills list.`);
    }
  }
  return (
    <>
      <Button type="button" variant="ghost" size="compact" onClick={() => setOpen(true)}>
        <Repeat2 className="size-3" />
        {gt`Loops`}
      </Button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogPopup className="max-h-[82dvh] overflow-y-auto sm:max-w-md">
            <div className="space-y-3 p-5 text-sm">
              <DialogTitle>{gt`Loops`}</DialogTitle>
              <DialogDescription>
                {project} · {gt`Local to this project`}
              </DialogDescription>
              <div className={tabs + " my-3"}>
                {(["Overview", "Learnings", "Skills"] as const).map((x) => (
                  <button
                    type="button"
                    className={pill}
                    key={m(labels[x])}
                    aria-pressed={tab === x}
                    onClick={() => setTab(x)}
                  >
                    {m(labels[x])}
                  </button>
                ))}
              </div>
              {tab === "Overview" && (
                <>
                  <p>
                    {gt`${{ count: items.length }} rated responses · ${{ skills: list.length }} skills`}
                  </p>
                  {!!links.length && (
                    <div className="mt-4">
                      <h3 className="font-medium">{gt`Project links`}</h3>
                      {links.map((link) => (
                        <a
                          key={link.name}
                          className="mt-1 flex items-center gap-1 text-xs underline"
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {link.name}
                          <ExternalLink className="size-3" />
                        </a>
                      ))}
                    </div>
                  )}
                </>
              )}
              {tab === "Learnings" &&
                (!chosen ? (
                  <p>{gt`No rated outcomes`}</p>
                ) : (
                  items.map((r) => (
                    <article className="space-y-2 border-b py-3 break-words" key={r.id}>
                      <strong>
                        {r.positive ? gt`Helpful` : gt`Avoid`} ·{" "}
                        {new Date(r.time).toLocaleDateString()}
                      </strong>
                      <p className="line-clamp-3 text-muted-foreground">{r.example}</p>
                      <p>{[...r.reasons, r.why, r.outcome].filter(Boolean).join(" · ")}</p>
                      <Button
                        type="button"
                        size="compact"
                        variant="outline"
                        onClick={() => {
                          setSelected(r.id);
                          setTab("Skills");
                        }}
                      >
                        {gt`Review skills`}
                      </Button>
                      <Button
                        type="button"
                        size="compact"
                        variant="ghost"
                        onClick={() => save((prev) => updateFeedback(prev, r.id, null))}
                      >
                        {gt`Undo feedback`}
                      </Button>
                    </article>
                  ))
                ))}
              {tab === "Skills" && (
                <div className="space-y-3">
                  <div className="text-xs text-muted-foreground">
                    {snap.time
                      ? gt`Snapshot saved for this project · ${{ date: new Date(snap.time).toLocaleString() }}`
                      : gt`Current provider catalog`}
                  </div>
                  <Button
                    type="button"
                    size="compact"
                    variant="outline"
                    disabled={!tools.length}
                    onClick={() => {
                      setSnap({
                        time: Date.now(),
                        skills: tools.map(({ name, description }) => ({
                          name,
                          description: description.slice(0, 300),
                        })),
                      });
                      setError("");
                    }}
                  >
                    {gt`Request fresh snapshot`}
                  </Button>
                  <label className="block text-xs">
                    {gt`Load local snapshot`}
                    <input
                      type="file"
                      accept=".json"
                      className="mt-1 block w-full"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void load(file);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {chosen ? (
                    <label className="block text-xs">
                      {gt`Example`}
                      <select
                        className={field}
                        value={chosen.id}
                        onChange={(e) => setSelected(e.target.value)}
                      >
                        {items.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.example.slice(0, 70)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <p>{gt`Rate a response to propose a skill edit.`}</p>
                  )}
                  {error && <p role="alert">{error}</p>}
                  {list.map((s) => (
                    <div className="space-y-1 border-t pt-3" key={s.name}>
                      <strong>{s.name}</strong>
                      <p className="line-clamp-2 text-xs text-muted-foreground">{s.description}</p>
                      <Button
                        type="button"
                        size="compact"
                        variant="outline"
                        disabled={!chosen}
                        onClick={() => {
                          if (chosen && add(proposal(project, s.name, chosen))) setOpen(false);
                        }}
                      >
                        {gt`Review in chat`}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </DialogPopup>
        </Dialog>
      )}
    </>
  );
}
