import { hashTelemetryId } from "@t3tools/shared/telemetryId";
import {
  collectLimitAccounts,
  collectLimitPools,
  type LimitAccount,
  type LimitPresentations,
} from "@t3tools/shared/usageLimits";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import * as Schema from "effect/Schema";
import {
  readLocalStorageValue,
  useLocalStorage,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";

const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
const KEY = "t3code:limit-pace:v1";
const History = Schema.Record(
  Schema.String,
  Schema.Array(Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite])),
);
type History = typeof History.Type;
type Reading = readonly [at: number, used: number, reset: number];

function paceKey(account: LimitAccount, window: ServerProviderUsageWindow) {
  return hashTelemetryId(
    JSON.stringify([
      account.driver,
      account.key,
      account.email,
      account.plan,
      window.kind,
      window.id,
    ]),
  );
}

export function usePaceHistory() {
  return useLocalStorage<History, History>(KEY, {}, History)[0];
}

function reading(account: LimitAccount, window: ServerProviderUsageWindow): Reading {
  return [
    Date.parse(account.limits.checkedAt),
    window.usedPercent,
    Date.parse(window.resetsAt ?? ""),
  ];
}

export function recordPace(presentations: LimitPresentations, now: number) {
  const updates = collectLimitPools(collectLimitAccounts(presentations), now).flatMap((pool) =>
    pool.windows.flatMap((row) =>
      row.members.flatMap(({ account, window, weeklyBlock }) => {
        if (weeklyBlock) return [];
        const value = reading(account, window);
        if (!(value[0] <= now + MINUTE && value[0] > now - 14 * DAY && value[2] > value[0]))
          return [];
        return [{ key: paceKey(account, window), value }];
      }),
    ),
  );
  if (!updates.length) return;
  const history = readLocalStorageValue<History, History>(KEY, {}, History);
  const changed = updates.filter(({ key, value }) => value[0] > (history[key]?.at(-1)?.[0] ?? 0));
  if (!changed.length) return;
  const next = { ...history };
  for (const { key, value } of changed) {
    const rows = next[key] ?? [];
    const last = rows.at(-1);
    const replace =
      last &&
      last[2] === value[2] &&
      last[1] <= value[1] &&
      Math.floor(last[0] / (15 * MINUTE)) === Math.floor(value[0] / (15 * MINUTE));
    next[key] = [...(replace ? rows.slice(0, -1) : rows), value];
  }
  const bounded = Object.entries(next)
    .map(([key, rows]) => [key, rows.filter(([at]) => at > now - 14 * DAY).slice(-1350)] as const)
    .filter(([, rows]) => rows.length)
    .sort((a, b) => b[1].at(-1)![0] - a[1].at(-1)![0])
    .slice(0, 32);
  writeLocalStorageValue<History, History>(KEY, Object.fromEntries(bounded), {}, History);
}

// Crossing a reset, a top-up or a long gap would turn unobserved usage into a rate.
export function estimate(rows: readonly Reading[], latest: Reading, now: number) {
  const [at, used, reset] = latest;
  const left = 100 - used;
  if (!(left > 0 && reset > now && at <= now + MINUTE && at > now - 20 * MINUTE)) return null;
  let recent = latest;
  let newer = latest;
  let elapsed = 0;
  let spent = 0;
  let intervals = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    const older = rows[i]!;
    if (older[0] >= at) continue;
    if (older[0] < at - 14 * DAY) break;
    const gap = newer[0] - older[0];
    if (newer[2] === older[2] && older[1] <= newer[1] && older[1] < 100 && gap <= 4 * HOUR) {
      elapsed += gap;
      spent += newer[1] - older[1];
      intervals++;
      if (recent === newer && at - older[0] <= 35 * MINUTE) recent = older;
    }
    newer = older;
  }
  const project = (duration: number, delta: number) => {
    const end = delta === 0 ? Infinity : at + (left * duration) / delta;
    return end >= reset ? ("reset" as const) : end <= now ? null : end - now;
  };
  return {
    current: at - recent[0] >= 15 * MINUTE ? project(at - recent[0], used - recent[1]) : null,
    typical: elapsed >= 2 * HOUR && intervals >= 4 ? project(elapsed, spent) : null,
    left,
    until: reset - now,
  };
}

export function forecast(
  history: History,
  account: LimitAccount,
  window: ServerProviderUsageWindow,
  now: number,
) {
  return estimate(history[paceKey(account, window)] ?? [], reading(account, window), now);
}

// Score one prediction per observed outcome, using only data available at prediction time.
export function reviewPace(history: History) {
  const scores = {
    current: { correct: 0, total: 0, errors: [] as number[] },
    typical: { correct: 0, total: 0, errors: [] as number[] },
  };
  let first = Infinity;
  let last = 0;
  for (const rows of Object.values(history)) {
    if (!rows.length) continue;
    first = Math.min(first, rows[0]![0]);
    last = Math.max(last, rows.at(-1)![0]);
    for (let i = 1; i < rows.length; i++) {
      const [at, used, reset] = rows[i]!;
      const prev = rows[i - 1]!;
      if (prev[1] >= 100 || at - prev[0] > 20 * MINUTE) continue;
      const hit = used >= 100 && prev[2] === reset;
      if (!hit && !(prev[2] <= at && prev[2] > prev[0] && reset > prev[2])) continue;
      const outcome = hit ? at : prev[2];
      for (let j = i - 1; j >= 0; j--) {
        const sample = rows[j]!;
        if (
          sample[2] !== prev[2] ||
          (sample[1] > rows[j + 1]![1] && j < i - 1) ||
          rows[j + 1]![0] - sample[0] > 20 * MINUTE
        )
          break;
        if (outcome - sample[0] < 30 * MINUTE) continue;
        const prediction = estimate(rows.slice(0, j), sample, sample[0]);
        for (const kind of ["current", "typical"] as const) {
          const eta = prediction?.[kind];
          if (eta == null) continue;
          const score = scores[kind];
          score.total++;
          if (hit === (eta !== "reset")) score.correct++;
          if (hit && typeof eta === "number")
            score.errors.push(Math.abs(sample[0] + eta - outcome));
        }
        break;
      }
    }
  }
  return { first, last, scores };
}
