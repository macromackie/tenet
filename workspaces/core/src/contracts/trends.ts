import { Effect } from "effect";
import {
  captureSeed,
  hunks,
  type ChangeWindow,
  type Change,
  type DiffPage,
  type HistoryChange,
  type Snapshot,
} from "../snapshot/index.ts";
import { readGeneratedPatterns, roleAssignment } from "../graph/index.ts";
import { explicitRoles } from "./config.ts";
import type { Project } from "./project.ts";
import { source } from "./targets.ts";

type Group = "production" | "test" | "fixture" | "snapshot" | "story";
type File = { group: Group; lines: number };
type Endpoint = ReadonlyMap<string, File>;
function category(path: string, role: string): Group | undefined {
  if (role === "generated") return;
  if (/(?:^|\/)(?:__snapshots__|goldens?)\/|\.(?:snap|golden)$/u.test(path)) return "snapshot";
  if (/(?:^|\/)(?:fixtures|__fixtures__)\//u.test(path)) return "fixture";
  if (role === "story" || /\.stories\./u.test(path)) return "story";
  if (!source.test(path)) return;
  if (role === "test" || role === "production") return role;
  return;
}

const endpoint = Effect.fnUntraced(function* (view: Snapshot, project: Project) {
  const roles = explicitRoles(project.head.policy.config?.roles);
  const files = new Map<string, File>();
  const patterns = [
    "**/generated/**",
    "**/__generated__/**",
    ...(yield* readGeneratedPatterns(view)),
  ];
  for (const path of view.glob("**/*")) {
    const entry = view.file(path);
    if (!entry || entry.mode === "symlink" || !category(path, "production")) continue;
    const bytes = yield* view.bytes(entry.hash);
    if (bytes.includes(0)) continue;
    const text = new TextDecoder().decode(bytes);
    const role = roleAssignment(path, text, patterns, roles(path)[0]).role;
    const group = category(path, role);
    if (!group) continue;
    const lines = text.split("\n").length - Number(text.endsWith("\n"));
    files.set(path, { group, lines });
  }
  return files;
});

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

function churn(group: Group, changes: readonly HistoryChange[], start: Endpoint, end: Endpoint) {
  const before = totals(start, group),
    after = totals(end, group);
  let added = 0,
    deleted = 0;
  for (const c of changes) {
    const path = c.from ?? c.path;
    const role = end.get(c.path)?.group ?? start.get(path)?.group;
    if (role !== group) continue;
    added += c.added ?? 0;
    deleted += c.deleted ?? 0;
  }
  const net = after.lines - before.lines;
  return {
    start: before.lines,
    end: after.lines,
    net,
    added,
    deleted,
    growth: divide(net, before.lines),
  };
}

function fileChanges(start: Endpoint, end: Endpoint, changes: readonly HistoryChange[]) {
  const names = new Map([...end.keys()].map((p) => [p, p]));
  for (const c of changes) {
    if (!c.from) continue;
    const moved = names.get(c.path);
    if (!moved) continue;
    names.delete(c.path);
    names.set(c.from, moved);
  }
  let retained = 0;
  const gaps: string[] = [];
  for (const [path, entry] of start) {
    const current = end.get(names.get(path) ?? path);
    if (!current) continue;
    if (entry.group !== current.group) gaps.push("Classification changed for " + path);
    if (entry.group === "test" && current.group === "test") retained++;
  }
  const count = totals(start, "test").count;
  const removed = count - retained;
  return {
    added: totals(end, "test").count - retained,
    removed,
    deletionRate: divide(removed, count),
    gaps,
  };
}

export function measureTrend(
  start: Endpoint,
  end: Endpoint,
  changes: readonly HistoryChange[],
  commits: number,
) {
  const production = churn("production", changes, start, end);
  const test = churn("test", changes, start, end);
  const fixture = churn("fixture", changes, start, end);
  const snapshot = churn("snapshot", changes, start, end);
  const story = churn("story", changes, start, end);
  const files = fileChanges(start, end, changes);
  const gaps = files.gaps;
  if (production.growth !== null && production.growth <= -0.25)
    gaps.push("Large production contraction");
  if (test.net !== test.added - test.deleted)
    gaps.push("Test churn does not reconcile with endpoint roles");
  const growthLead =
    test.growth === null || production.growth === null
      ? null
      : test.growth - Math.max(production.growth, 0);
  return {
    commits,
    production,
    test,
    fixture,
    snapshot,
    story,
    gaps,
    filesAdded: files.added,
    filesRemoved: files.removed,
    deletionRate: files.deletionRate,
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

function changedPath(change: Change, start: Endpoint, end: Endpoint) {
  const path = change.after?.path ?? change.before?.path;
  if (path && (end.has(path) || start.has(change.before?.path ?? path))) return path;
  return;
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
    for (const line of page.lines) {
      if (line.op === "+") added++;
      if (line.op === "-") deleted++;
    }
    cursor = page.next;
  } while (cursor);

  return { added, deleted };
});
const proposed = Effect.fnUntraced(function* (project: Project, start: Endpoint, end: Endpoint) {
  const changes: HistoryChange[] = [];
  for (const change of project.revision.changes) {
    const path = changedPath(change, start, end);
    if (!path) continue;
    const { added, deleted } = yield* count(project, change);
    const from = change.before?.path;
    changes.push(from && from !== path ? { path, from, added, deleted } : { path, added, deleted });
  }
  return measureTrend(start, end, changes, 0);
});

export const testTrends = Effect.fn("tenet.contracts.testTrends")(function* (
  project: Project,
  history: ChangeWindow,
) {
  const { revision } = project;
  const base = yield* endpoint(revision.base, project);
  const current = yield* proposed(project, base, yield* endpoint(revision.head, project));
  const gaps = [...history.gaps];
  const cache = new Map([[revision.baseSha, base]]);
  const load = Effect.fnUntraced(function* (oid: string) {
    const known = cache.get(oid);
    if (known) return known;
    const view = yield* captureSeed(revision.root, oid, history.head);
    if (!view) return;
    const files = yield* endpoint(view, project);
    cache.set(oid, files);
    return files;
  });
  const measure = Effect.fnUntraced(function* (limit: number) {
    if (!history.head || history.head !== revision.headSha) return;
    const commits = history.commits.slice(0, limit).filter((c) => c.parent !== null);
    const start = commits.at(-1)?.parent;
    if (!start) return;
    const before = yield* load(start),
      after = yield* load(history.head);
    if (!before || !after) return;
    return measureTrend(
      before,
      after,
      commits.flatMap((c) => c.changes),
      commits.length,
    );
  });
  const recent = yield* measure(20);
  const trailing = yield* measure(100);
  if (!trailing) gaps.push("No comparable historical endpoints");
  return {
    current,
    recent,
    trailing,
    partial: history.partial,
    gaps,
    warning: maintenanceWarning(current, recent, trailing),
  };
});
