import { Effect } from "effect";
import * as git from "../snapshot/index.ts";
import { posix } from "node:path";
import { packageOwner, type PackageNode } from "../graph/index.ts";
import { compare } from "./validate.ts";
import type { Project } from "./project.ts";
import {
  endpoint,
  historical,
  inconsistent,
  transitions,
  type TestTrends,
  type Group,
  type Endpoint,
  type Transition,
} from "./trend-report.ts";

function divide(value: number, base: number) {
  return base > 0 ? value / base : null;
}

function lines(files: Endpoint, group: Group) {
  let sum = 0;
  for (const file of files.values()) if (file.group === group) sum += file.lines;
  return sum;
}
const empty = () => ({ added: 0, deleted: 0, transfersIn: 0, transfersOut: 0 });
function record(total: ReturnType<typeof empty>, c: Transition, group: Group) {
  const a = c.before?.group === group,
    b = c.after?.group === group;
  if (a) total.deleted += c.deleted ?? 0;
  if (b) total.added += c.added ?? 0;
  if (a !== b) total[a ? "transfersOut" : "transfersIn"] += transferred(c);
}
function transferred({ from, before, after, added, deleted }: Transition) {
  if (!from && (!before || !after)) return 0;
  const kept = before ? before.lines - (deleted ?? 0) : (after?.lines ?? 0) - (added ?? 0);
  return Math.max(0, kept);
}
function churn(group: Group, changes: readonly Transition[], start: Endpoint, end: Endpoint) {
  const before = lines(start, group),
    after = lines(end, group);
  const total = empty();
  for (const c of changes) record(total, c, group);
  const net = after - before;
  return { start: before, end: after, net, ...total, growth: divide(net, before) };
}
function suiteRow(suite: string) {
  return {
    suite,
    paths: new Map<string, number>(),
    filesAdded: 0,
    filesRemoved: 0,
    filesRenamed: 0,
    test: empty(),
    fixture: empty(),
    snapshot: empty(),
  };
}
function addTo(
  row: ReturnType<typeof suiteRow>,
  path: string,
  c: Transition,
  group: "test" | "fixture" | "snapshot",
) {
  row.paths.set(path, (row.paths.get(path) ?? 0) + (c.added ?? 0) + (c.deleted ?? 0));
  record(row[group], c, group);
  if (group !== "test") return;
  if (c.before?.group !== group) row.filesAdded++;
  else if (c.after?.group !== group) row.filesRemoved++;
  else if (c.from) row.filesRenamed++;
}
function suites(steps: Transition[], packages: readonly PackageNode[]) {
  const rows = new Map<string, ReturnType<typeof suiteRow>>();
  for (const c of steps) {
    const before = c.before?.group,
      after = c.after?.group;
    const from = c.from ?? c.path;
    for (const group of ["test", "fixture", "snapshot"] as const) {
      if (before !== group && after !== group) continue;
      const path = after === group ? c.path : from;
      const suite = posix.dirname(
        path.replace(/(^|\/)(?:__snapshots__|__fixtures__|fixtures|goldens?)\/.+$/u, "$1_"),
      );
      const row = rows.getOrInsertComputed(suite, () => suiteRow(suite));
      addTo(row, path, c, group);
    }
  }
  return [...rows.values()]
    .sort(
      (a, b) =>
        b.test.added - a.test.added ||
        b.fixture.added + b.snapshot.added - a.fixture.added - a.snapshot.added ||
        compare(a.suite, b.suite),
    )
    .slice(0, 3)
    .map(({ paths, ...row }) => {
      const examples = [...paths]
        .sort(([a, x], [b, y]) => y - x || compare(a, b))
        .slice(0, 3)
        .map(([path]) => path);
      return {
        ...row,
        paths: examples,
        owner: packageOwner(packages, examples[0] ?? row.suite)?.id ?? null,
      };
    });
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
    filesAdded: [...end.values()].filter((f) => f.group === "test").length - survivors.size,
    filesRemoved,
    deletionRate: divide(filesRemoved, count),
  };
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
    gaps.push(
      "Large production contraction. A higher test ratio alone cannot establish redundant coverage.",
    );
  const growthLead =
    test.growth === null || production.growth === null
      ? null
      : test.growth - Math.max(production.growth, 0);
  const files = fileChanges(start, end, steps);
  const ratios = { consolidationRatio: divide(test.deleted, test.added), growthLead };
  return { commits, ...groups, gaps, reconciliationComplete, ...files, ...ratios };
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

function selected(recent?: Trend, trailing?: Trend) {
  if (trailing && reason(trailing)) return "trailing";
  if (recent && reason(recent)) return "recent";
  return "current";
}
export function maintenanceWarning(current: Trend, recent?: Trend, trailing?: Trend) {
  if ([current, recent, trailing].some((t) => t && !t.reconciliationComplete)) return null;
  const sustained =
    recent &&
    trailing &&
    trailing.commits > recent.commits &&
    pressure(recent) &&
    pressure(trailing);
  const trend = { current, recent, trailing }[selected(recent, trailing)];
  if (!trend || !reason(trend)) return null;
  const window = trend.commits ? trend.commits + " commits" : "proposed change";
  const title = sustained ? "Test growth outpaced production in both windows." : reason(trend);
  return `Test maintenance · ${window} · ${title} Review overlapping coverage in the largest changed suites before adding another.`;
}

const count = Effect.fnUntraced(function* (project: Project, change: git.Change) {
  let added = 0,
    deleted = 0;
  let cursor: string | null = null;
  do {
    const page: git.DiffPage = yield* git.hunks(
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

function tracked(start: Endpoint, end: Endpoint, path: string, from?: string) {
  return end.get(path)?.group || start.get(from ?? path)?.group;
}
const proposed = Effect.fnUntraced(function* (project: Project, start: Endpoint, end: Endpoint) {
  const changes: git.HistoryChange[] = [];
  for (const change of project.revision.changes) {
    const from = change.before?.path;
    const path = change.after?.path ?? from;
    if (!path || !tracked(start, end, path, from)) continue;
    const { added, deleted } = yield* count(project, change);
    changes.push(from && from !== path ? { path, from, added, deleted } : { path, added, deleted });
  }
  return transitions(start, end, changes, true);
});

export const testTrends = Effect.fn("tenet.contracts.testTrends")(function* (
  project: Project,
  history: git.ChangeWindow,
) {
  const issues = new Set<string>();
  const base = yield* endpoint(project.revision.base, issues);
  const head = yield* endpoint(project.revision.head, issues);
  const edits = yield* proposed(project, base.files, head.files);
  const current = measureTrend(base.files, head.files, edits, 0);
  const series = yield* historical(project, history, base, issues).pipe(
    Effect.catch(() => Effect.succeed(undefined)),
  );
  const gaps = [...history.gaps, ...project.comparisonGaps, ...issues];
  if (!series) gaps.push("No comparable historical endpoints");
  const captureComplete =
    !!series && !history.partial && !(history.gaps.length + project.comparisonGaps.length);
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
    (t) => t?.reconciliationComplete !== false,
  );
  const quality = { captureComplete, classificationComplete, reconciliationComplete };
  const partial = !Object.values(quality).every(Boolean);
  const warning = partial ? null : maintenanceWarning(current, recent, trailing);
  const result = { current, recent, trailing, partial, gaps, ...quality, warning };
  if (warning && series) {
    const window = selected(recent, trailing);
    const changes =
      window === "current" ? edits : series.steps.slice(window === "recent" ? -20 : -100).flat();
    const packages = (yield* project.head.graph.packages(".")).value;
    return { ...result, drilldown: { window, suites: suites(changes, packages) } as const };
  }
  return result;
});

export const trendReport = Effect.fn("tenet.contracts.trendReport")(function* (
  project: Project,
  window?: git.ChangeWindow,
): Effect.fn.Return<TestTrends> {
  const history = window ?? (yield* git.captureHistory(project.revision));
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
