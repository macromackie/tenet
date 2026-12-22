import { measureTrend, suites } from "./churn.ts";
import { Effect } from "effect";
import * as git from "../../snapshot/index.ts";
import { packageOwner } from "../../graph/index.ts";
import type { Project } from "../policy/project-view.ts";
import { classifier, type Endpoint, type State } from "./classify-files.ts";
import { historical, proposed } from "./trend-history.ts";
import { trendCache } from "./trend-cache.ts";
import type { TestTrends } from "./trend-schema.ts";

type Trend = NonNullable<TestTrends["current"]>;
function pressure(trend: Trend) {
  if (trend.gaps.length || trend.test.net < 200) return false;
  return (trend.growthLead ?? 0) >= 0.1 - Number.EPSILON && (trend.consolidationRatio ?? 1) < 0.25;
}

function reason(trend: Trend, recent?: Trend) {
  if (pressure(trend)) {
    if (recent && trend.commits > recent.commits && pressure(recent))
      return "Test growth outpaced production in both windows.";
    return "Test growth outpaced production with little consolidation.";
  }
  if (trend.test.net >= 200 && trend.filesAdded >= 10 && !trend.filesRemoved)
    return "At least ten test files were added with none retired.";
  if (trend.fixture.net + trend.snapshot.net > Math.max(199, trend.test.net))
    return "Fixtures and snapshots dominate test growth.";
  return null;
}

type Window = "trailing" | "recent" | "current";
const windows: Window[] = ["trailing", "recent", "current"];
function advisory(current: Trend, recent?: Trend, trailing?: Trend) {
  const trends = { current, recent, trailing };
  for (const window of windows) {
    const trend = trends[window];
    if (!trend) continue;
    const title = reason(trend, window === "trailing" ? recent : undefined);
    if (!title) continue;
    const span = trend.commits ? trend.commits + " commits" : "proposed change";
    const warning = `Test maintenance · ${span} · ${title} Review overlapping coverage in the largest changed suites before adding another.`;
    return { window, warning };
  }
  return null;
}

export function maintenanceWarning(current: Trend, recent?: Trend, trailing?: Trend) {
  if (!reconciled(current, recent, trailing)) return null;
  return advisory(current, recent, trailing)?.warning ?? null;
}

function reconciled(current: Trend, recent?: Trend, trailing?: Trend) {
  return [current, recent, trailing].every((t) => t?.reconciliationComplete !== false);
}

function measureWindows(series: NonNullable<Effect.Success<ReturnType<typeof historical>>>) {
  function measure(limit: number, start: Endpoint) {
    const steps = series.steps.slice(-limit);
    const changes = steps.flat();
    const trend = measureTrend(start, series.end, changes, steps.length);
    return { trend, suites: suites(changes) };
  }
  return { recent: measure(20, series.recent), trailing: measure(100, series.start) };
}

const loadWindows = Effect.fnUntraced(function* (
  project: Project,
  classify: ReturnType<typeof classifier>,
  base?: State,
  supplied?: git.ChangeWindow,
) {
  const cache = yield* trendCache(project, supplied);
  if (cache?.windows) return { windows: cache.windows, gaps: [], captureComplete: true };
  const history = supplied ?? (yield* git.captureHistory(project.revision));
  const start = base ?? (yield* classify.endpoint(project.revision.base));
  const series = yield* historical(project, history, start, classify).pipe(
    Effect.orElseSucceed(() => undefined),
  );
  const gaps = [...history.gaps, ...project.comparisonGaps];
  if (!series) return { windows: undefined, gaps, captureComplete: false };
  const captureComplete = !history.partial && !gaps.length;
  const windows = { ...measureWindows(series), history: history.digest };
  if (cache && captureComplete && !classify.gaps.size)
    yield* cache.save(windows).pipe(Effect.ignore);
  return { windows, gaps, captureComplete };
});

export const testTrends = Effect.fn("tenet.contracts.testTrends")(function* (
  project: Project,
  supplied?: git.ChangeWindow,
) {
  const classify = classifier();
  const base = yield* classify.endpoint(project.revision.base);
  const head = yield* classify.endpoint(project.revision.head);
  const edits = yield* proposed(project, base.files, head.files);
  const current = measureTrend(base.files, head.files, edits, 0);
  const loaded = yield* loadWindows(project, classify, base, supplied);
  const { windows, captureComplete } = loaded;
  const gaps = [...loaded.gaps, ...classify.gaps];
  if (!windows) gaps.push("No comparable historical endpoints");
  const classificationComplete = !classify.gaps.size;
  const recent = windows?.recent.trend;
  const trailing = windows?.trailing.trend;
  const reconciliationComplete = reconciled(current, recent, trailing);
  const quality = { captureComplete, classificationComplete, reconciliationComplete };
  const partial = !Object.values(quality).every(Boolean);
  const choice = partial ? null : advisory(current, recent, trailing);
  const warning = choice?.warning ?? null;
  const result = { current, recent, trailing, partial, gaps, ...quality, warning };
  if (choice && windows) {
    const { window } = choice;
    const rows = window === "current" ? suites(edits) : windows[window].suites;
    const packages = (yield* project.head.graph.packages(".")).value;
    const contributors = rows.map((row) => ({
      ...row,
      owner: packageOwner(packages, row.paths[0] ?? row.suite)?.id ?? null,
    }));
    return { ...result, drilldown: { window, suites: contributors } };
  }
  return result;
});

const report = Effect.fn("tenet.contracts.trendReport")(function* (
  project: Project,
  window?: git.ChangeWindow,
): Effect.fn.Return<TestTrends> {
  const result = yield* Effect.result(testTrends(project, window));
  if (result._tag === "Success") {
    const { recent, trailing } = result.success;
    return { ...result.success, recent: recent ?? null, trailing: trailing ?? null };
  }
  const history = window ?? (yield* git.captureHistory(project.revision));
  return {
    current: null,
    recent: null,
    trailing: null,
    partial: true,
    captureComplete: false,
    classificationComplete: false,
    reconciliationComplete: false,
    warning: null,
    gaps: [...history.gaps, "Test history unavailable"],
  };
});

export const trendReport = Object.assign(report, {
  warm: (project: Project) => loadWindows(project, classifier()).pipe(Effect.ignore),
});
