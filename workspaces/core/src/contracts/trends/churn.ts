import { posix } from "node:path";
import { compare } from "../policy/policy-values.ts";
import type { Endpoint, Group } from "./classify-files.ts";
import { inconsistent, transitions, type Transition } from "./trend-history.ts";

const divide = (value: number, base: number) => (base > 0 ? value / base : null);

function lines(files: Endpoint, group: Group) {
  let sum = 0;
  for (const file of files.values()) if (file.group === group) sum += file.lines;
  return sum;
}

const empty = () => ({ added: 0, deleted: 0, transfersIn: 0, transfersOut: 0 });
function record(total: ReturnType<typeof empty>, change: Transition, group: Group) {
  const wasInGroup = change.before?.group === group;
  const isInGroup = change.after?.group === group;

  if (wasInGroup) total.deleted += change.deleted ?? 0;
  if (isInGroup) total.added += change.added ?? 0;

  if (wasInGroup === isInGroup) return;
  if (wasInGroup) total.transfersOut += transferred(change);
  else total.transfersIn += transferred(change);
}

function transferred({ from, before, after, added, deleted }: Transition) {
  if (!from && (!before || !after)) return 0;
  const kept = before ? before.lines - (deleted ?? 0) : (after?.lines ?? 0) - (added ?? 0);
  return Math.max(0, kept);
}

function churn(group: Group, changes: readonly Transition[], start: Endpoint, end: Endpoint) {
  const before = lines(start, group);
  const after = lines(end, group);
  const total = empty();
  for (const change of changes) record(total, change, group);
  const net = after - before;
  const { added, deleted, transfersIn, transfersOut } = total;
  const growth = divide(net, before);
  return { start: before, end: after, net, added, deleted, transfersIn, transfersOut, growth };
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
  change: Transition,
  group: "test" | "fixture" | "snapshot",
) {
  row.paths.set(path, (row.paths.get(path) ?? 0) + (change.added ?? 0) + (change.deleted ?? 0));
  record(row[group], change, group);
  if (group !== "test") return;
  if (change.before?.group !== group) row.filesAdded++;
  else if (change.after?.group !== group) row.filesRemoved++;
  else if (change.from) row.filesRenamed++;
}

export function suites(steps: Transition[]) {
  const rows = new Map<string, ReturnType<typeof suiteRow>>();
  for (const change of steps) {
    const before = change.before?.group;
    const after = change.after?.group;
    const from = change.from ?? change.path;
    for (const group of ["test", "fixture", "snapshot"] as const) {
      if (before !== group && after !== group) continue;
      const path = after === group ? change.path : from;
      const suite = posix.dirname(
        path.replace(/(^|\/)(?:__snapshots__|__fixtures__|fixtures|goldens?)\/.+$/u, "$1_"),
      );
      const row = rows.getOrInsertComputed(suite, () => suiteRow(suite));
      addTo(row, path, change, group);
    }
  }
  return [...rows.values()]
    .sort(
      (left, right) =>
        right.test.added - left.test.added ||
        right.fixture.added + right.snapshot.added - left.fixture.added - left.snapshot.added ||
        compare(left.suite, right.suite),
    )
    .slice(0, 3)
    .map(({ paths, ...row }) => {
      const examples = [...paths]
        .sort(
          ([left, leftLines], [right, rightLines]) =>
            rightLines - leftLines || compare(left, right),
        )
        .slice(0, 3)
        .map(([path]) => path);
      return { ...row, paths: examples };
    });
}

function fileChanges(start: Endpoint, end: Endpoint, steps: readonly Transition[]) {
  const survivors = new Set([...start].filter(([, f]) => f.group === "test").map(([path]) => path));
  const count = survivors.size;
  for (const change of steps) {
    const from = change.from ?? change.path;
    if (!survivors.delete(from)) continue;
    if (change.after?.group === "test") survivors.add(change.path);
  }
  const filesRemoved = count - survivors.size;
  return {
    filesAdded: [...end.values()].filter((f) => f.group === "test").length - survivors.size,
    filesRemoved,
    deletionRate: divide(filesRemoved, count),
  };
}

const trendGroups: readonly Group[] = ["production", "test", "fixture", "snapshot", "story"];
export function measureTrend(
  start: Endpoint,
  end: Endpoint,
  changes: readonly Transition[],
  commits: number,
) {
  const steps = changes.some((change) => change.before === undefined)
    ? transitions(start, end, changes, true)
    : changes;
  const production = churn("production", steps, start, end);
  const test = churn("test", steps, start, end);
  const fixture = churn("fixture", steps, start, end);
  const snapshot = churn("snapshot", steps, start, end);
  const story = churn("story", steps, start, end);
  const gaps: string[] = [];
  const groups = { production, test, fixture, snapshot, story };
  for (const name of trendGroups) {
    const { net, added, deleted, transfersIn, transfersOut } = groups[name];
    if (net !== added - deleted + transfersIn - transfersOut)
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
