import { Effect, Schema } from "effect";
import { Digest, fingerprint, diff, Manifest, type Json } from "../../snapshot/index.ts";
import type { ChecklistPlan, PlanClaim, Project } from "../../contracts/index.ts";
import type { Probes, Menu } from "../../tools/index.ts";
import type { Verifier } from "../evidence/verifier.ts";
import { type CheckError, parse, problem } from "../evidence/check-errors.ts";
import type { Origin, Why } from "../evidence/evidence-records.ts";
import type { Archive } from "./sealed-run.ts";
import type { RunStoreShape } from "./run-store.ts";
import { changes } from "./diff.ts";

export const Fact = Schema.Struct({
  kind: Schema.NonEmptyString,
  key: Schema.NonEmptyString,
  value: Digest,
});
export type Fact = typeof Fact.Type;
export type Add = (kind: string, key: string, value: Json) => void;
const piVersion = "1.10.0";

function fact(kind: string, key: string, raw: Json): Fact {
  return { kind, key, value: fingerprint(["fact/2", kind, key, raw]) };
}

export function writer(facts: Map<string, Fact>, cache?: Map<string, Fact>): Add {
  return (kind, key, raw) => {
    const id = kind + "/" + key;
    const item = cache?.get(id) ?? fact(kind, key, raw);
    if (kind === "policy" || kind === "authority" || kind === "roles") cache?.set(id, item);
    facts.set(id, item);
  };
}

export function reviewFacts(add: Add, verifier: Verifier) {
  add("review", "engine", [
    verifier.engine,
    verifier.trust,
    verifier.skills,
    verifier.tools,
    verifier.settings,
    piVersion,
  ]);
  for (const name of ["coordinator", "worker"] as const) {
    const choice = verifier[name];
    add("model", name, [choice.provider, choice.modelId]);
    add("effort", name, choice.effort);
  }
}

export function scopeFacts(
  add: Add,
  { plan, project }: { plan: ChecklistPlan; project: Project },
  claim: PlanClaim,
) {
  add("scope", claim.cell + "/" + claim.id, [
    plan.scope,
    project.revision.baseSha,
    claim,
    plan.changes.filter((change) => change.clause === claim.clause),
  ]);
}

export function* claimPaths(plan: ChecklistPlan, claim: PlanClaim) {
  for (const set of plan.paths)
    if (set.id === claim.governed || set.id === claim.impact) yield* set.paths;
  yield* claim.policyPaths;
}

type ChangedPaths = Map<string, Why>;
const edits = new WeakMap<Project, Map<Digest, ChangedPaths>>();

function indexChange(
  paths: ChangedPaths,
  side: "base" | "head",
  before: Digest,
  after: Digest,
  from?: string,
  to?: string,
) {
  for (const path of new Set([from, to])) {
    if (!path) continue;
    const key = side + "/" + path;
    // A lane change appears once as a deletion and once as an addition.
    const paired = paths.get(path)?.key === key;
    const detail = "file changed · " + path.replace(/\p{Cc}/gu, " ");
    paths.set(path, {
      kind: "file",
      key,
      before: paired || path === from ? before : null,
      after: paired || path === to ? after : null,
      detail,
    });
  }
}

const sourceChanges = Effect.fnUntraced(function* (project: Project, previous: Archive) {
  const { head, base } = project.revision;
  const paths: ChangedPaths = new Map();
  const prior = previous.report;
  if (prior.head !== head.id) {
    const { items } = yield* changes({ project, previous }, true);
    for (const item of items) {
      if ("before" in item)
        indexChange(paths, "head", prior.head, head.id, item.before, item.after);
    }
  }
  if (prior.base !== base.id) {
    const original = yield* parse(Manifest, yield* previous.get(previous.seal.base));
    for (const { before, after } of diff(original, base.manifest))
      indexChange(paths, "base", original.id, base.id, before?.path, after?.path);
  }
  return paths;
});

type Candidate = {
  project: Project;
  plan: ChecklistPlan;
  claim: PlanClaim;
  archive: Archive;
  store?: Pick<RunStoreShape, "read">;
};
const originalChanges = Effect.fnUntraced(function* (
  { project, archive, store }: Candidate,
  origin: Origin | null,
) {
  const cache = edits.getOrInsertComputed(project, () => new Map());
  const id = origin?.manifest ?? archive.manifest;
  let paths = cache.get(id);
  if (!paths) {
    const original = origin && store ? yield* store.read(origin.run) : archive;
    if (original.manifest !== id || original.missing.length)
      return yield* problem("Missing origin");
    paths = yield* sourceChanges(project, original);
    cache.set(id, paths);
  }
  return paths;
}, Effect.scoped);

export const directChange = Effect.fnUntraced(function* (ctx: Candidate, origin: Origin | null) {
  // Native predicates bind their tool manifests instead of graph roots.
  if (ctx.claim.binding.kind === "native" || (origin && !ctx.store)) return;
  const paths = yield* originalChanges(ctx, origin);
  if (!paths.size) return;
  for (const path of claimPaths(ctx.plan, ctx.claim)) {
    const change = paths.get(path);
    if (change) return change;
  }
  return;
});

export function order(a: Fact, b: Fact) {
  if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
  return a.key === b.key ? 0 : a.key < b.key ? -1 : 1;
}
export function reason(detail: string, kind = "history", key = "prior"): Why {
  return { kind, key, detail, before: null, after: null };
}
export function delta(before: readonly Fact[], after: readonly Fact[]) {
  const changes: Why[] = [];
  let i = 0,
    j = 0;
  while (i < before.length || j < after.length) {
    const left = before[i],
      right = after[j];
    const compare = left && right ? order(left, right) : left ? -1 : 1;
    const a = compare <= 0 ? before[i++] : undefined;
    const b = compare >= 0 ? after[j++] : undefined;
    explain(changes, a, b);
  }
  return changes;
}

function explain(changes: Why[], a?: Fact, b?: Fact) {
  const fact = a ?? b;
  if (!fact || a?.value === b?.value) return;
  const { kind, key } = fact;
  const action = actionOf(a, b);
  const label = labelFor(kind);
  const path = key.replace(/^(base|head)\//u, "").replace(/\p{Cc}/gu, " ");
  changes.push({
    kind,
    key,
    before: a?.value ?? null,
    after: b?.value ?? null,
    detail: label + " " + action + " · " + path,
  });
}
function actionOf(a?: Fact, b?: Fact) {
  return !a ? "added" : !b ? "removed" : "changed";
}

function labelFor(kind: string) {
  return kind === "policy" ? "policy including shared Rules" : kind;
}

export const GraphFacts = Schema.Struct({ facts: Schema.Array(Fact), closed: Schema.Boolean });
export type Inputs = {
  previous?: Archive | null;
  comparisons?: ReadonlyMap<string, Archive>;
  project: Project;
  plan: ChecklistPlan;
  menu: Menu;
  probes: Probes;
  verifier: Verifier;
  store?: Pick<RunStoreShape, "read" | "verifiedProof">;
  fresh?: boolean;
  cache?: Map<Digest, Effect.Effect<typeof GraphFacts.Type, CheckError>>;
  policyCache?: Map<string, Fact>;
};
