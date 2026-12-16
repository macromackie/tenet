import { Effect } from "effect";
import {
  captureHistory,
  hunks,
  type ChangeWindow,
  type Change,
  type DiffPage,
  type HistoryChange,
} from "../snapshot/index.ts";
import type { Project } from "./project.ts";
import {
  endpoint,
  historical,
  transitions,
  type TestTrends,
  type Group,
  type Endpoint,
  type Transition,
} from "./trend-report.ts";

function divide(value: number, base: number) {
  return base > 0 ? value / base : null;
}

function totals(files: Endpoint, group: Group) {
  let lines = 0,
    count = 0;
  for (const item of files.values()) {
    if (item.group !== group) continue;
    lines += item.lines;
    count++;
  }
  return { lines, count };
}

const additions = (c: Transition) => c.added ?? 0;
const deletions = (c: Transition) => c.deleted ?? 0;
function transferred(c: Transition) {
  if (!c.from && (!c.before || !c.after)) return 0;
  if (c.before) return Math.max(0, c.before.lines - deletions(c));
  return Math.max(0, (c.after?.lines ?? 0) - additions(c));
}

function churn(group: Group, changes: readonly Transition[], start: Endpoint, end: Endpoint) {
  const before = totals(start, group).lines,
    after = totals(end, group).lines;
  let added = 0,
    deleted = 0,
    transfersIn = 0,
    transfersOut = 0;
  for (const c of changes) {
    const a = c.before?.group === group;
    const b = c.after?.group === group;
    if (a) deleted += deletions(c);
    if (b) added += additions(c);
    if (a !== b) {
      if (a) transfersOut += transferred(c);
      else transfersIn += transferred(c);
    }
  }
  const net = after - before;
  return {
    start: before,
    end: after,
    net,
    added,
    deleted,
    transfersIn,
    transfersOut,
    growth: divide(net, before),
  };
}

function fileChanges(start: Endpoint, end: Endpoint, steps: readonly Transition[]) {
  const survivors = new Set([...start].filter(([, f]) => f.group === "test").map(([path]) => path));
  const count = survivors.size;
  for (const c of steps) {
    const from = c.from ?? c.path;
    if (!survivors.delete(from)) continue;
    if (c.after?.group === "test") survivors.add(c.path);
  }
  const filesRemoved = count - survivors.size;
  return {
    filesAdded: totals(end, "test").count - survivors.size,
    filesRemoved,
    deletionRate: divide(filesRemoved, count),
  };
}

function inconsistent(c: Transition) {
  if (c.added === null || c.deleted === null) return true;
  if (c.before && c.deleted > c.before.lines) return true;
  if (c.after && c.added > c.after.lines) return true;
  return c.before && c.after && c.before.lines - c.deleted !== c.after.lines - c.added;
}

export function measureTrend(
  start: Endpoint,
  end: Endpoint,
  changes: readonly Transition[],
  commits: number,
) {
  const steps = changes.some((c) => c.before === undefined)
    ? transitions(start, end, changes, true)
    : changes;
  const production = churn("production", steps, start, end);
  const test = churn("test", steps, start, end);
  const fixture = churn("fixture", steps, start, end);
  const snapshot = churn("snapshot", steps, start, end);
  const story = churn("story", steps, start, end);
  const gaps: string[] = [];
  const groups = { production, test, fixture, snapshot, story };
  for (const [name, c] of Object.entries(groups)) {
    if (c.net !== c.added - c.deleted + c.transfersIn - c.transfersOut)
      gaps.push(name + " churn does not reconcile");
  }
  const invalid = steps.find(inconsistent);
  if (invalid) gaps.push("Incomplete line accounting for " + invalid.path);
  const reconciliationComplete = !gaps.length;
  if (production.growth !== null && production.growth <= -0.25)
    gaps.push("Large production contraction");
  const growthLead =
    test.growth === null || production.growth === null
      ? null
      : test.growth - Math.max(production.growth, 0);
  const files = fileChanges(start, end, steps);
  return {
    commits,
    ...groups,
    gaps,
    reconciliationComplete,
    ...files,
    consolidationRatio: divide(test.deleted, test.added),
    growthLead,
  };
}

type Trend = ReturnType<typeof measureTrend>;
function pressure(trend: Trend) {
  if (trend.gaps.length || trend.test.net < 200) return false;
  return (trend.growthLead ?? 0) >= 0.1 - Number.EPSILON && (trend.consolidationRatio ?? 1) < 0.25;
}

function reason(trend: Trend) {
  if (pressure(trend)) return "Test growth outpaced production with little consolidation.";
  if (trend.test.net >= 200 && trend.filesAdded >= 10 && !trend.filesRemoved)
    return "At least ten test files were added with none retired.";
  if (trend.fixture.net + trend.snapshot.net > Math.max(199, trend.test.net))
    return "Fixtures and snapshots dominate test growth.";
  return null;
}

export function maintenanceWarning(current: Trend, recent?: Trend, trailing?: Trend) {
  if ([current, recent, trailing].some((t) => t && !t.reconciliationComplete)) return null;
  const sustained =
    recent &&
    trailing &&
    trailing.commits > recent.commits &&
    pressure(recent) &&
    pressure(trailing);
  const trend = [trailing, recent, current].find((t) => t && reason(t));
  if (!trend) return null;
  const window = trend.commits ? trend.commits + " commits" : "proposed change";
  const title = sustained ? "Test growth outpaced production in both windows." : reason(trend);
  return `Test maintenance · ${window} · ${title} Review overlapping coverage in the largest changed suites before adding another.`;
}

const count = Effect.fnUntraced(function* (project: Project, change: Change) {
  let added = 0,
    deleted = 0;
  let cursor: string | null = null;
  do {
    const page: DiffPage = yield* hunks(
      change,
      (hash) =>
        project.head.snapshot
          .bytes(hash)
          .pipe(Effect.catch(() => project.base.snapshot.bytes(hash))),
      cursor,
    );
    if (page.kind !== "text" || page.gaps.length) return { added: null, deleted: null };
    for (const line of page.lines) {
      if (line.op === "+") added++;
      if (line.op === "-") deleted++;
    }
    cursor = page.next;
  } while (cursor);

  return { added, deleted };
});

function relevant(change: Change, start: Endpoint, end: Endpoint) {
  const before = change.before?.path;
  const path = change.after?.path ?? before;
  if (path && (end.get(path)?.group || start.get(before ?? path)?.group)) return path;
  return;
}

const proposed = Effect.fnUntraced(function* (project: Project, start: Endpoint, end: Endpoint) {
  const changes: HistoryChange[] = [];
  for (const change of project.revision.changes) {
    const path = relevant(change, start, end);
    const from = change.before?.path;
    if (!path) continue;
    const { added, deleted } = yield* count(project, change);
    changes.push(from && from !== path ? { path, from, added, deleted } : { path, added, deleted });
  }
  return measureTrend(start, end, transitions(start, end, changes, true), 0);
});

export const testTrends = Effect.fn("tenet.contracts.testTrends")(function* (
  project: Project,
  history: ChangeWindow,
) {
  const issues = new Set<string>();
  const base = yield* endpoint(project.revision.base, issues);
  const head = yield* endpoint(project.revision.head, issues);
  const current = yield* proposed(project, base.files, head.files);
  const series = yield* historical(project, history, base, issues).pipe(
    Effect.catch(() => Effect.succeed(undefined)),
  );
  const gaps = [...history.gaps, ...project.comparisonGaps, ...issues];
  if (!series) gaps.push("No comparable historical endpoints");
  const captureComplete =
    !!series && !history.partial && !history.gaps.length && !project.comparisonGaps.length;
  const classificationComplete = !issues.size;
  const measure = (limit: number) => {
    if (!series) return;
    const steps = series.steps.slice(-limit);
    const start = limit === 20 ? series.recent : series.start;
    return measureTrend(start, series.end, steps.flat(), steps.length);
  };
  const recent = measure(20);
  const trailing = measure(100);
  const reconciliationComplete = [current, recent, trailing].every(
    (t) => !t || t.reconciliationComplete,
  );
  const partial = !captureComplete || !classificationComplete || !reconciliationComplete;
  return {
    current,
    recent,
    trailing,
    partial,
    gaps,
    captureComplete,
    classificationComplete,
    reconciliationComplete,
    warning: partial ? null : maintenanceWarning(current, recent, trailing),
  };
});

export const trendReport = Effect.fn("tenet.contracts.trendReport")(function* (
  project: Project,
  window?: ChangeWindow,
): Effect.fn.Return<TestTrends> {
  const history = window ?? (yield* captureHistory(project.revision));
  return yield* testTrends(project, history).pipe(
    Effect.map((t) => ({ ...t, recent: t.recent ?? null, trailing: t.trailing ?? null })),
    Effect.catch(() =>
      Effect.succeed({
        current: null,
        recent: null,
        trailing: null,
        partial: true,
        captureComplete: false,
        classificationComplete: false,
        reconciliationComplete: false,
        warning: null,
        gaps: [...history.gaps, "Test history unavailable"],
      }),
    ),
  );
});
