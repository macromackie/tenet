import { Effect } from "effect";
import type { ReviewJob, Batch } from "../../check/index.ts";
import { semanticStandard, type PlanClaim, type Side } from "../../contracts/index.ts";
import { redact } from "../journal/review-errors.ts";
import { defaultSide, handle } from "../journal/handles.ts";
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
  for (const change of job.project.revision.changes) {
    const { side: code, path } = changed(rule, change, side);
    if (path && relevant.has(path) && !rule.policyPaths.includes(path))
      inputs.set(path, { kind: "file", side: code, path });
    if (inputs.size >= 6) break;
  }
  return inputs;
}

const neighbors = Effect.fnUntraced(function* ({
  job,
  rule,
  inputs,
}: {
  job: ReviewJob;
  rule: PlanClaim;
  inputs: Inputs;
}) {
  for (const { path, side } of Array.from(inputs.values())) {
    const graph = job.project[side].graph;
    const imports = yield* graph.imports(path).pipe(Effect.option);
    const callers = yield* graph.reverse(path).pipe(Effect.option);
    const dependencies = imports._tag === "Some" ? imports.value.value.map((link) => link.to) : [];
    const reverse = callers._tag === "Some" ? callers.value.value : [];
    for (const related of [dependencies, reverse]) {
      for (const target of related.slice(0, 3)) {
        if (inputs.size >= 16) return;
        if (target && !rule.policyPaths.includes(target))
          inputs.getOrInsert(target, { kind: "file", side, path: target });
      }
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
  yield* neighbors({ job, rule, inputs });
  return inputs.values();
});
const requests = Effect.fnUntraced(function* (job: ReviewJob, batch: Batch) {
  const selected = new Map<string, Request>();
  function add(rule: PlanClaim, input: Omit<Request, "rules">) {
    const key = [input.kind, input.side, input.path].join("/");
    const item = selected.getOrInsertComputed(key, () => ({ ...input, rules: [] }));
    if (!item.rules.includes(rule)) item.rules.push(rule);
  }
  const paths = new Map(job.plan.paths.map((p) => [p.id, p.paths]));
  for (const part of batch.parts) {
    const rule = job.plan.claims.find((x) => x.id === part.claim);
    if (!rule) continue;
    for (const { path, side } of policies(rule)) add(rule, { kind: "policy", side, path });
    if (rule.scope === "equivalence") continue;
    for (const input of yield* files(job, rule, paths)) add(rule, input);
  }
  return [...selected.values()].sort(
    (a, b) => Number(a.kind === "file") - Number(b.kind === "file"),
  );
});

function clausePointers(job: ReviewJob, { side, path, rules }: Request) {
  const policy = job.project[side].policy.contracts.find((c) => c.path === path);
  if (!policy) return;
  const ids = new Set(rules.map((r) => r.clause));
  const clausesById = new Map(
    job.project[side].policy.contracts.flatMap((c) => c.clauses.map((q) => [q.id, q] as const)),
  );
  for (const id of ids) for (const parent of clausesById.get(id)?.parents ?? []) ids.add(parent);
  const clauses = policy.clauses
    .filter((c) => ids.has(c.id))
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
  const changed = new Set(
    job.project.revision.changes.flatMap((c) => [c.before?.path, c.after?.path]),
  );
  return inputs.map((req) => {
    const { kind, side, path, rules } = req;
    const claims = rules.map((r) => handle(job.plan.claims, r.id));
    const claim = claims[0];
    const diff = changed.has(path) ? { kind: "diff", claim, path } : undefined;
    const item = { kind, side, path, claims, diff };
    if (kind === "policy") return { ...item, ...clausePointers(job, req) };
    const symbols = diff ? { kind: "graph", op: "facts", claim, side, input: path } : undefined;
    return { ...item, symbols };
  });
});
