import { createContext, use, useState } from "react";
import { useGT, useMessages } from "gt-react";

import type { LimitPoolMember } from "@t3tools/shared/usageLimits";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { DAY, HOUR, forecast, reviewPace, usePaceHistory } from "./usagePace";

export const PaceHistory = createContext<ReturnType<typeof usePaceHistory>>({});

export function PaceLabels() {
  const gt = useGT();
  return (
    <div className="flex flex-col leading-4">
      <span>{gt`Current`}</span>
      <span>{gt`Typical`}</span>
      <span>{gt`Budget`}</span>
    </div>
  );
}

export function PaceValues({
  member,
  now,
}: {
  readonly member: LimitPoolMember;
  readonly now: number;
}) {
  const history = use(PaceHistory);
  const m = useMessages();
  const gt = useGT();
  const { account, window, weeklyBlock } = member;
  if (weeklyBlock || window.usedPercent >= 100) {
    return (
      <span className="flex items-center justify-center font-medium text-foreground/80 @2xl/pool:min-h-12">
        {weeklyBlock ? gt`Weekly limit` : gt`Limit reached`}
      </span>
    );
  }
  const pace = forecast(history, account, window, now);
  const eta = (value: number | "reset" | null | undefined) => {
    if (value === "reset") return gt`To reset`;
    if (value == null) return "–";
    const step = value >= DAY ? HOUR : value >= HOUR ? HOUR / 6 : HOUR / 12;
    return (
      "~" +
      formatDuration(Math.max(step, Math.round(value / step) * step), m).replace(/ 0[mh]$/, "")
    );
  };
  const budget = () => {
    if (!pace) return "–";
    const daily =
      window.kind === "weekly" ||
      window.kind === "monthly" ||
      (window.windowDurationMins ?? 0) > 1440;
    const unit = daily ? DAY : HOUR;
    if (pace.until < unit) return Math.round(pace.left) + "%/" + formatDuration(pace.until, m);
    const rate = Math.floor((pace.left * unit * 10) / pace.until) / 10;
    const amount = rate === 0 ? "<0.1" : String(rate);
    return daily ? gt`${{ amount }}%/day` : gt`${{ amount }}%/h`;
  };
  const rows = [eta(pace?.current), eta(pace?.typical), budget()];
  return (
    <dl className="grid grid-cols-3 gap-1 text-center leading-4 @2xl/pool:grid-cols-1 @2xl/pool:gap-0">
      {[gt`Current`, gt`Typical`, gt`Budget`].map((label, i) => (
        <div key={label}>
          <dt className="@2xl/pool:sr-only">{label}</dt>
          <dd
            className={
              i === 0 && pace?.current != null ? "font-semibold text-foreground" : undefined
            }
          >
            {rows[i]}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function PaceReview() {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <details
      className="space-y-2 text-xs leading-5 text-muted-foreground"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="w-fit cursor-pointer font-medium">{gt`How pace works · 14-day review`}</summary>
      {open ? <ReviewResults /> : null}
    </details>
  );
}

function ReviewResults() {
  const history = use(PaceHistory);
  const gt = useGT();
  const m = useMessages();
  const { first, last, scores } = reviewPace(history);
  return (
    <>
      <p>{gt`Current uses the last 15–35 minutes. Typical uses at least two hours of observed usage. Budget spreads what’s left until reset. A dash means there isn’t enough fresh data.`}</p>
      {last > 0 ? (
        <p>
          {new Date(first).toLocaleString()} – {new Date(last).toLocaleString()}
        </p>
      ) : null}
      <p>{gt`Correct calls about running out before reset, made about 30 minutes before an observed outcome. Timing error covers correctly predicted limits only.`}</p>
      {[gt`Current`, gt`Typical`].map((label, i) => {
        const score = i === 0 ? scores.current : scores.typical;
        const error = score.errors.length
          ? formatDuration(score.errors.reduce((a, b) => a + b, 0) / score.errors.length, m)
          : "–";
        return (
          <div key={label} className="tabular-nums">
            {label} · {score.correct}/{score.total} · {gt`Mean error`} {error} (
            {score.errors.length})
          </div>
        );
      })}
    </>
  );
}
