import { Effect } from "effect";
import type * as C from "../contracts/index.ts";
import * as K from "../kernel/index.ts";
import { indexClaims, isComparison } from "./coverage.ts";
import { integrity } from "./errors.ts";
import type { Row } from "./report.ts";

export const authority = "universal@1#policy-authority";

function authorized(change: C.PolicyChange) {
  const { decision, successors } = change;
  return (
    decision !== null &&
    !change.missingProjections.length &&
    decision.owner === change.baseOwner &&
    decision.from === change.baseRequirement &&
    decision.replaces.includes(change.clause) &&
    decision.successor.length === successors.length &&
    successors.every((id) => decision.successor.includes(id))
  );
}

export function loss(change: C.PolicyChange) {
  return (
    change.kind === "deleted" ||
    change.kind === "narrowed" ||
    change.lostSubjects.length > 0 ||
    change.missingProjections.length > 0
  );
}

export type Transition = {
  item: C.Obligation;
  change: C.PolicyChange;
  approved: boolean;
  prior: C.Obligation[];
  dropped: Set<string>;
};

function priorClauses(change: C.PolicyChange) {
  return change.clause.includes("#") ? [change.clause] : change.obsoleteChecks;
}

export function transitions(inv: C.Inventory) {
  const result: Transition[] = [];
  if (!inv.policyChanges?.length) return result;
  const claims = indexClaims(inv);
  const policies = claims("head/head", authority);
  for (const change of inv.policyChanges) {
    const item = policies?.get(change.clause)?.find((o) => o.scope === "policy");
    if (!item || !(loss(change) || change.decision)) continue;
    const clauses = priorClauses(change);
    const prior = clauses.flatMap((id) => [...(claims("base/head", id)?.values() ?? [])].flat());
    const bound = K.fingerprint({ base: inv.basePolicy, head: inv.policy, change });
    const approved = item.requirement === bound && authorized(change);
    result.push({ item, change, prior, approved, dropped: new Set(change.lostSubjects) });
  }
  return result;
}

function retired(
  { change, dropped, approved }: Transition,
  candidate: C.Obligation,
  outcome: Row["outcome"] | undefined,
) {
  // An unauthorized loss folds the concealed defect into the actionable authority finding.
  if (outcome !== "violated" && !(approved && outcome === "holds")) return false;
  return (
    candidate.clause === change.clause &&
    (change.kind === "deleted" || dropped.has(candidate.subject))
  );
}

const resolved = Effect.fnUntraced(function* (
  approved: boolean,
  outcome: Row["outcome"] | undefined,
) {
  if (!outcome || outcome === "unverified") return false;
  yield* integrity(
    outcome === "violated" || (approved && outcome === "holds"),
    "Invalid authority outcome",
  );
  return !approved || outcome === "holds";
});

export const comparisonIds = Effect.fnUntraced(function* (
  inv: C.Inventory,
  rows: ReadonlyMap<string, Pick<Row, "outcome">>,
  plan = transitions(inv),
) {
  const ids = new Set(inv.items.filter(isComparison).map((item) => item.id));
  for (const transition of plan) {
    const { item, approved, prior } = transition;
    if (!(yield* resolved(approved, rows.get(item.id)?.outcome))) continue;
    for (const candidate of prior) {
      const outcome = rows.get(candidate.id)?.outcome;
      if (retired(transition, candidate, outcome)) ids.add(candidate.id);
    }
  }
  return ids;
});
