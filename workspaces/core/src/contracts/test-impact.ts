import { Effect } from "effect";
import { fingerprint, type Change } from "../snapshot/index.ts";
import type { Span, Assertion, TestFact } from "../graph/index.ts";
import type { View } from "./project.ts";
import { automation, type Automation } from "./automation.ts";

type Pair<T> = { before: T; after: T };
type Loss = { before: Assertion; survivor: Assertion | null; absent: boolean };
export type TestDelta = {
  added: number;
  removed: number;
  assertionsAdded: number;
  assertionsRemoved: number;
  disabled: Span[];
  weakened: Pair<Assertion>[];
  lost: Loss[];
  deleted: { at: Span; absent: boolean; survivors: Span[] }[];
  moved: Pair<Span>[];
  consolidated: Pair<Span>[];
  snapshotsChanged: string[];
  fixturesChanged: string[];
  selectionChanged: string[];
  omitted: string[];
  retries: Span[];
  gaps: string[];
};

function casesOf(data: Automation) {
  return [...data.tests.values()].flat().filter((t) => !t.suite);
}

function index<T>(items: readonly T[], key: (item: T) => string) {
  const result = new Map<string, T[]>();
  for (const item of items) result.getOrInsertComputed(key(item), () => []).push(item);
  return result;
}

function join<T>(left: Set<T>, right: Set<T>, key: (item: T) => string | null) {
  const candidates = index([...right], (item) => key(item) ?? "");
  const pairs: Pair<T>[] = [];
  for (const before of left) {
    const id = key(before);
    if (!id) continue;
    const after = candidates.get(id)?.shift();
    if (!after) continue;
    pairs.push({ before, after });
    left.delete(before);
    right.delete(after);
  }
  return pairs;
}

function pairTests(base: Automation, head: Automation) {
  const removed = new Set(casesOf(base)),
    added = new Set(casesOf(head));
  const pairs = join(removed, added, (t) => fingerprint([t.at.path, t.name]));
  pairs.push(...join(removed, added, (t) => t.name));
  pairs.push(
    ...join(removed, added, (t) =>
      t.assertions.length ? fingerprint(t.assertions.map((a) => a.identity)) : null,
    ),
  );
  return { pairs, removed, added };
}

function weaker({ before, after }: Pair<Assertion>) {
  if (before.precision !== null && after.precision !== null)
    return after.precision < before.precision;
  const exact = /^(?:toBe|toEqual|toStrictEqual|strictEqual|deepStrictEqual)$/u;
  const weak =
    /^(?:toBeTruthy|toBeDefined|toBeCloseTo|toMatch|toContain|toHaveLength|toMatchObject|ok)$/u;
  return exact.test(before.matcher) && weak.test(after.matcher);
}

function assertions(pairs: Pair<TestFact>[], base: Automation, head: Automation) {
  const removed = new Set(casesOf(base).flatMap((t) => t.assertions));
  const added = new Set(casesOf(head).flatMap((t) => t.assertions));
  const owners = new Map<Assertion, number>();
  for (const [i, pair] of pairs.entries()) {
    for (const a of [...pair.before.assertions, ...pair.after.assertions]) owners.set(a, i);
  }
  const owner = (a: Assertion) => owners.get(a);
  join(removed, added, (a) => (owner(a) === undefined ? null : owner(a) + a.identity));
  const relocated = join(removed, added, (a) => a.identity);
  const consolidated = relocated.map(({ before, after }) => ({
    before: before.at,
    after: after.at,
  }));
  const assertionsRemoved = removed.size,
    assertionsAdded = added.size;
  const snapshots = [...removed, ...added].filter((a) => a.snapshot).map((a) => a.at.path);
  const modified = join(removed, added, (a) =>
    owner(a) === undefined ? null : owner(a) + a.actual,
  );
  const weakened = modified.filter(weaker);
  const survivors = index(
    casesOf(head)
      .filter((t) => !t.control && head.active.has(t.at.path))
      .flatMap((t) => t.assertions),
    (a) => a.identity,
  );
  return {
    assertionsAdded,
    assertionsRemoved,
    consolidated,
    removed,
    modified,
    weakened,
    snapshots,
    survivors,
  };
}

function changed(changes: readonly Change[], pattern: RegExp) {
  const paths = changes.flatMap((c) => [c.before?.path, c.after?.path]);
  return [...new Set(paths.filter((p): p is string => !!p && pattern.test(p)))];
}

function runnerChanges(base: Automation, head: Automation) {
  const specs = (data: Automation) => index([...data.runs, ...data.selection], (s) => s.at.path);
  const before = specs(base),
    after = specs(head);
  const selectionChanged: string[] = [],
    increased: Span[] = [];
  for (const path of new Set([...before.keys(), ...after.keys()])) {
    const left = before.get(path) ?? [],
      right = after.get(path) ?? [];
    if (JSON.stringify(left) === JSON.stringify(right)) continue;
    selectionChanged.push(path);
    for (const spec of right)
      if (spec.retry > Math.max(0, ...left.map((s) => s.retry))) increased.push(spec.at);
  }
  return { selectionChanged, increased };
}
function selection(base: Automation, head: Automation) {
  return [...base.active].filter((path) => head.tests.get(path)?.length && !head.active.has(path));
}

function disabled(base: Automation, head: Automation) {
  const controls = (data: Automation) =>
    new Set([...data.tests.values()].flat().filter((t) => t.control));
  const next = controls(head);
  join(controls(base), next, (t) => t.name + t.control);
  return [...next].map((t) => t.at);
}

function moves(pairs: Pair<TestFact>[]) {
  return pairs
    .filter((p) => p.before.at.path !== p.after.at.path)
    .map((p) => ({ before: p.before.at, after: p.after.at }));
}
export const testImpact = Effect.fn("tenet.contracts.testImpact")(function* (
  before: View,
  after: View,
  changes: readonly Change[],
) {
  const base = yield* automation(before);
  const head = yield* automation(after);
  const { pairs, added, removed } = pairTests(base, head);
  const evidence = assertions(pairs, base, head);
  const { assertionsAdded, assertionsRemoved, consolidated, weakened, survivors } = evidence;
  const absent = (at: Span) => !after.snapshot.file(at.path);
  const deleted = [...removed].map((t) => ({
    at: t.at,
    absent: absent(t.at),
    survivors: t.assertions.flatMap((a) => survivors.get(a.identity)?.map((s) => s.at) ?? []),
  }));
  const lost: Loss[] = [...evidence.removed].map((a) => ({
    before: a,
    absent: absent(a.at),
    survivor: survivors.get(a.identity)?.[0] ?? null,
  }));
  for (const pair of evidence.modified)
    lost.push({ before: pair.before, survivor: pair.after, absent: absent(pair.before.at) });
  const moved = moves(pairs);
  const { selectionChanged, increased: retries } = runnerChanges(base, head);
  for (const p of pairs) if (p.after.retry > p.before.retry) retries.push(p.after.at);
  const external = changed(changes, /(?:\.snap$|\.golden$|(?:^|\/)(?:__snapshots__|goldens?)\/)/u);
  const fixturesChanged = changed(changes, /(?:^|\/)__?fixtures__?\/|(?:^|\/)fixtures\//u);
  const snapshotsChanged = [...new Set([...external, ...evidence.snapshots])];
  return {
    added: added.size,
    removed: removed.size,
    assertionsAdded,
    assertionsRemoved,
    disabled: disabled(base, head),
    weakened,
    lost,
    deleted,
    moved,
    consolidated,
    retries,
    snapshotsChanged,
    fixturesChanged,
    selectionChanged,
    omitted: selection(base, head),
    gaps: [...base.testGaps, ...head.testGaps],
  } satisfies TestDelta;
});
