import { Effect } from "effect";
import { Digest, fingerprint, type Manifest } from "../../snapshot/index.ts";
import type { PlanClaim, PlanRow } from "./plan-schema.ts";
import { type ChecklistPlan, intern, isAuthority, seal } from "./checklist.ts";
import { authorityPlan } from "./authority.ts";
import { authored, authorityRule, authorityClaims } from "./contract-claims.ts";
import type { Predicate, Context } from "./claim-context.ts";
import { sorted, impact } from "./change-impact.ts";
import { contractsError, invalid, type ContractsError } from "../policy/errors.ts";
import type { Project } from "../policy/project-view.ts";
import type { Policy } from "../policy/policy-schema.ts";
import { standardInventory, standardPredicates, type StandardEntry } from "./plan-standards.ts";
import { compare, unique } from "../policy/policy-values.ts";

const settle = Effect.fnUntraced(function* (
  { subjectsFor, pathId }: ReturnType<typeof intern>,
  item: Predicate,
): Effect.fn.Return<PlanClaim, ContractsError> {
  const { members, gap, force, targetKey = "", governed, impact, ...rest } = item;
  const claim = {
    ...rest,
    governed: pathId(governed),
    impact: pathId(impact),
  };
  const subjects = yield* subjectsFor(members);
  const id = fingerprint(["claim/2", claim.row, claim.clause, claim.cell, claim.scope, targetKey]);
  const problem = gap ?? members.find((m) => m.gap)?.gap;
  if (problem) return { ...claim, id, subjects, disposition: "gap", reason: problem };
  const empty = !members.length && claim.quantifier === "each";
  if (empty || (!force && !impact.length))
    return {
      ...claim,
      id,
      subjects,
      disposition: "unaffected",
      reason: empty ? "No eligible subjects" : "Outside the change and its dependencies",
    };
  return { ...claim, id, subjects, disposition: "review", reason: null };
});

function linkApprovals(rows: PlanRow[], claims: PlanClaim[]) {
  const references = claims.filter(isAuthority).map((c) => c.id);
  return rows.map((row) => {
    if (row.id !== authorityRule || row.removed) return row;
    return { ...row, claims: sortedDigests([...row.claims, ...references]) };
  });
}
function sortedDigests(ids: readonly Digest[]) {
  return [...new Set(ids)].sort();
}
function repositoryApproval(item: Predicate) {
  return item.row === authorityRule && item.clause === authorityRule && item.cell === "head/head";
}

const assemble = Effect.fnUntraced(function* (ctx: Context) {
  const { base, head } = ctx.project;
  const prior = yield* standardInventory(base.policy),
    current = yield* standardInventory(head.policy);
  const contracts = [...head.policy.contracts, ...base.policy.contracts];
  const ids = sorted([...contracts.map((c) => c.id), ...prior.keys(), ...current.keys()]);
  const authority = authorityClaims(ctx, ids);
  const inventory = intern();
  const claims: PlanClaim[] = [],
    rows: PlanRow[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const contract = contracts.find((c) => c.id === id);
    const entry = current.get(id) ?? prior.get(id);
    const owner = yield* rowOwner(id, entry, contract);
    const items = entry
      ? yield* standardPredicates(ctx, prior.get(id), current.get(id))
      : yield* authored(ctx, id);
    items.push(...authority.filter((c) => c.row === id));
    const selected: Digest[] = [];
    for (const item of items) {
      if (authority.length && repositoryApproval(item)) continue;
      const claim = yield* settle(inventory, item);
      yield* unique(seen, claim.id, "claim");
      selected.push(claim.id);
      claims.push(claim);
    }
    const removed = entry ? !current.has(id) : !head.policy.contracts.some((c) => c.id === id);
    rows.push({
      id,
      kind: entry ? "standard" : "contract",
      owner,
      removed,
      claims: selected.sort(),
    });
  }
  return {
    rows: linkApprovals(rows, claims),
    claims: claims.sort((a, b) => compare(a.id, b.id)),
    ...inventory.lists(),
  };
});

export const plan = Effect.fn("tenet.contracts.plan")(function* (
  project: Project,
  scope: ChecklistPlan["scope"] = "changed",
  previous?: Manifest,
  requested: readonly Digest[] = [],
) {
  const authority = yield* authorityPlan(project);
  const selection = yield* impact(project, scope, previous);
  const result = yield* assemble({
    project,
    authority,
    scopes: new Map(),
    impact: requested.length && selection.empty ? { ...selection, empty: false } : selection,
  });
  includeRequested({ result, requested });
  const gaps = [...project.comparisonGaps];
  if (!result.rows.some((row) => !row.removed))
    gaps.push("No authored contracts or adopted standards");
  for (const claim of result.claims)
    if (claim.blocking && claim.disposition === "gap" && claim.reason) gaps.push(claim.reason);
  return yield* seal({
    scope,
    ...result,
    attribution: selection.attribution,
    changes: authority.changes,
    gaps: sorted(gaps),
  });
}, Effect.mapError(contractsError));

function rowOwner(
  id: string,
  entry: StandardEntry | undefined,
  contract: Policy["contracts"][number] | undefined,
) {
  const owner = entry?.owner ?? contract?.owner;
  if (!owner || (entry && contract)) return invalid("Ambiguous plan row: " + id);
  return Effect.succeed(owner);
}

function includeRequested({
  result,
  requested,
}: {
  result: Effect.Success<ReturnType<typeof assemble>>;
  requested: readonly Digest[];
}) {
  if (!requested.length) return;
  for (const [index, claim] of result.claims.entries()) {
    if (claim.disposition !== "unaffected" || !requested.includes(claim.id)) continue;
    const members = result.sets.find((s) => s.id === claim.subjects)?.members;
    if (members?.length) result.claims[index] = { ...claim, disposition: "review", reason: null };
  }
}
