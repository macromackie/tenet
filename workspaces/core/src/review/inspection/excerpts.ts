import { Effect } from "effect";
import type { ReviewJob, Batch } from "../../check/index.ts";
import { semanticStandard, type PlanClaim, type Side } from "../../contracts/index.ts";
import { redact } from "../journal/review-errors.ts";
import { defaultSide, handle, resolve, planIndex, changedPaths } from "../journal/handles.ts";
import { cached } from "./cache.ts";
import type { View } from "../../contracts/index.ts";
import type { Change } from "../../snapshot/index.ts";

type Request = {
  kind: "policy" | "file";
  side: Side;
  path: string;
  rules: PlanClaim[];
};
export function policies(rule: PlanClaim) {
  const side = defaultSide(rule, "policy");
  if (semanticStandard(rule)) return [{ side, path: "tenet.toml" }];
  if (rule.binding.kind === "semantic" && rule.binding.equivalence)
    return rule.binding.equivalence.policies;
  return rule.policyPaths
    .filter((path) => path.endsWith("CONTRACT.md"))
    .map((path) => ({ side, path }));
}
type Inputs = Map<string, Omit<Request, "rules">>;
function changed(rule: PlanClaim, change: Change, side: Side) {
  if (
    !change.after &&
    change.before &&
    semanticStandard(rule)?.removed.includes(change.before.path)
  )
    return { side: "base" as const, path: change.before.path };
  return { side, path: (side === "head" ? change.after : change.before)?.path };
}

function changes(job: ReviewJob, rule: PlanClaim, side: Side, relevant: Set<string>) {
  const inputs: Inputs = new Map();
  const edits = changedPaths(job);
  const positions = new Set<number>();
  for (const path of relevant) {
    const position = edits.get(path);
    if (position !== undefined) positions.add(position);
  }
  for (const i of [...positions].sort((a, b) => a - b)) {
    const change = job.project.revision.changes[i];
    if (!change) continue;
    const { side: code, path } = changed(rule, change, side);
    if (path && relevant.has(path) && !rule.policyPaths.includes(path))
      inputs.set(path, { kind: "file", side: code, path });
    if (inputs.size >= 6) break;
  }
  return inputs;
}

const adjacent = Effect.fnUntraced(function* (view: View, path: string) {
  const [imports, callers] = yield* Effect.all(
    [Effect.option(view.graph.imports(path)), Effect.option(view.graph.reverse(path))],
    { concurrency: 2 },
  );
  const dependencies =
    imports._tag === "Some" ? imports.value.value.slice(0, 3).map((link) => link.to) : [];
  const reverse = callers._tag === "Some" ? callers.value.value.slice(0, 3) : [];
  return [...dependencies, ...reverse].filter((p): p is string => !!p);
});
const graphs = new WeakMap<View, Map<string, ReturnType<typeof adjacent>>>();
const neighbors = Effect.fnUntraced(function* (job: ReviewJob, rule: PlanClaim, inputs: Inputs) {
  const groups = yield* Effect.forEach(
    [...inputs.values()],
    ({ path, side }) => {
      const view = job.project[side];
      const memo = graphs.getOrInsertComputed(view, () => new Map());
      return cached(memo, path, adjacent(view, path), 8192).pipe(
        Effect.map((paths) => ({ side, paths })),
      );
    },
    { concurrency: 4 },
  );
  for (const { side, paths } of groups) {
    for (const path of paths) {
      if (inputs.size >= 16) return;
      if (!rule.policyPaths.includes(path)) inputs.getOrInsert(path, { kind: "file", side, path });
    }
  }
});
const files = Effect.fnUntraced(function* (
  job: ReviewJob,
  rule: PlanClaim,
  paths: Map<PlanClaim["id"], readonly string[]>,
) {
  const side = defaultSide(rule, "file");
  const view = job.project[side];
  const governed = paths.get(rule.governed) ?? [];
  const relevant = new Set([...governed, ...(paths.get(rule.impact) ?? [])]);
  const inputs = changes(job, rule, side, relevant);
  for (const path of governed) {
    if (inputs.size >= 6) break;
    if (!rule.policyPaths.includes(path) && view.snapshot.projectedFile(path))
      inputs.getOrInsert(path, { kind: "file", side, path });
  }
  yield* neighbors(job, rule, inputs);
  return inputs.values();
});
const requests = Effect.fnUntraced(function* (job: ReviewJob, batch: Batch) {
  const selected = new Map<string, Request>();
  function add(rule: PlanClaim, input: Omit<Request, "rules">) {
    const key = [input.kind, input.side, input.path].join("/");
    const item = selected.getOrInsertComputed(key, () => ({ ...input, rules: [] }));
    if (!item.rules.includes(rule)) item.rules.push(rule);
  }
  const { paths } = planIndex(job.plan);
  for (const part of batch.parts) {
    const rule = resolve(job.plan.claims, part.claim);
    if (!rule) continue;
    for (const { path, side } of policies(rule)) add(rule, { kind: "policy", side, path });
    if (rule.scope === "equivalence") continue;
    for (const input of yield* files(job, rule, paths)) add(rule, input);
  }
  return [...selected.values()].sort(
    (a, b) => Number(a.kind === "file") - Number(b.kind === "file"),
  );
});

function buildPolicy({ contracts }: View["policy"]) {
  const byPath = new Map(contracts.map((p) => [p.path, p]));
  const byRow = new Map(contracts.map((p) => [p.id, p]));
  const clauses = new Map(
    contracts.flatMap((policy) =>
      policy.clauses.map((clause) => [clause.id, { policy, clause }] as const),
    ),
  );
  const closures = new Map<string, Set<string>>();
  function closure(id: string) {
    return closures.getOrInsertComputed(id, () => {
      const ids = new Set([id]);
      for (const key of ids)
        for (const parent of clauses.get(key)?.clause.parents ?? []) ids.add(parent);
      return ids;
    });
  }
  return { byPath, byRow, clauses, closure };
}
const policiesByView = new WeakMap<View["policy"], ReturnType<typeof buildPolicy>>();
export function policyIndex(view: View) {
  return policiesByView.getOrInsertComputed(view.policy, buildPolicy);
}
function clausePointers(job: ReviewJob, { side, path, rules }: Request) {
  const index = policyIndex(job.project[side]);
  const policy = index.byPath.get(path);
  if (!policy) return;
  const ids = new Set(rules.flatMap((r) => [...index.closure(r.clause)]));
  const selected = [];
  for (const id of ids) {
    const entry = index.clauses.get(id);
    if (entry?.policy === policy) selected.push(entry.clause);
  }
  const clauses = selected
    .sort((a, b) => a.range.startLine - b.range.startLine)
    .map(({ id, text, range }) => ({
      id,
      title: redact(text.split("\n", 1)[0] ?? "").slice(0, 96),
      startLine: range.startLine,
      endLine: range.endLine,
    }));
  const shared = policy.shared.map(({ startLine, endLine }) => [startLine, endLine]);
  return { clauses, shared };
}
export const pointers = Effect.fnUntraced(function* (job: ReviewJob, batch: Batch) {
  const inputs = yield* requests(job, batch);
  const changed = changedPaths(job);
  return inputs.map((req) => {
    const { kind, side, path, rules } = req;
    const claims = rules.map((r) => handle(job.plan.claims, r.id));
    const item = { kind, side, path, claims, diff: changed.has(path) };
    if (kind === "policy") return { ...item, ...clausePointers(job, req) };
    return item;
  });
});
