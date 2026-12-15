import { Effect } from "effect";
import { authorityEscalationReason, health } from "../../contracts/index.ts";
import type { Clause, Policy, PolicyChange, DecisionRecord } from "../../contracts/index.ts";
import type { Inspection } from "../inspection.ts";

// The authority plan validates the whole decision, then projects one predecessor per change.
function authorized(check: Inspection, change: PolicyChange) {
  const { basePolicy, policy } = check.ctx;
  if (!basePolicy || !change.decision) return false;
  const owner = index(basePolicy).owners.get(change.clause);
  const source = index(policy).decisions.get(change.decision.id);
  if (!owner || !source || source.root !== owner.root || source.owner !== owner.owner) return false;
  const prefix = owner.root ? owner.root + "/" : "";
  if (source.file !== prefix + ".contracts/decisions.yaml") return false;
  return matches(source, change);
}

function matches(
  source: DecisionRecord | NonNullable<PolicyChange["decision"]>,
  change: PolicyChange,
) {
  const from = typeof source.from === "string" ? source.from : source.from[change.clause];
  if (from !== change.baseRequirement || !source.replaces.includes(change.clause)) return false;
  if ("to" in source && typeof source.to === "string" && source.to !== change.headRequirement)
    return false;
  return projected(change);
}

function projected(change: PolicyChange) {
  const { decision, successors } = change;
  return (
    decision !== null &&
    decision.owner === change.baseOwner &&
    decision.from === change.baseRequirement &&
    decision.replaces.includes(change.clause) &&
    decision.successor.length === successors.length &&
    successors.every((id) => decision.successor.includes(id))
  );
}

function lost(change: PolicyChange) {
  return (
    change.kind === "deleted" ||
    change.kind === "narrowed" ||
    change.lostSubjects.length > 0 ||
    change.obsoleteChecks.length > 0 ||
    !change.successors.length
  );
}

function violation(check: Inspection, change: PolicyChange, absent: readonly string[]) {
  const { baseOwner, affectedOwners, missingProjections, obsoleteChecks, lostSubjects } = change;
  const listed = (values: readonly string[]) => values.join(", ") || "none";
  const name = change.clause.includes("#") ? change.clause : "Pack " + change.clause;
  const details = [
    `${name} was ${change.kind} without complete authorization or migration.`,
    "Base owner — " + baseOwner,
    "Affected owners — " + listed(affectedOwners),
    "Missing projections — " + listed(missingProjections),
    "Obsolete checks — " + listed(obsoleteChecks),
    "Lost subjects — " + listed(lostSubjects),
    "Missing successors — " + listed(absent),
    "Decision — " +
      (change.decision?.id ?? "no matching approval for this owner, scope and revision"),
  ];
  check.fail(
    check.path,
    details.join("\n"),
    "Code can escape a previously required guarantee.",
    change.clause,
  );
}

const changes = new WeakMap<readonly PolicyChange[], Map<string, PolicyChange>>();
function policyIndex(policy: Policy) {
  const clauses = new Map<string, Clause>();
  const owners = new Map<string, Policy["contracts"][number]>();
  for (const contract of policy.contracts) {
    for (const clause of contract.clauses) {
      clauses.set(clause.id, clause);
      owners.set(clause.id, contract);
    }
  }
  const decisions = new Map(policy.decisions?.map((decision) => [decision.id, decision]));
  return { clauses, owners, decisions };
}

const byPolicy = new WeakMap<Policy, ReturnType<typeof policyIndex>>();

function index(policy: Policy) {
  return byPolicy.getOrInsertComputed(policy, policyIndex);
}

function equivalent(check: Inspection, change: PolicyChange, head: ReadonlyMap<string, Clause>) {
  const { basePolicy } = check.ctx;
  if (!basePolicy) return change.kind !== "modified";
  const before = index(basePolicy).clauses.get(change.clause);
  if (!before) return false;
  return change.successors.every((id) => head.get(id)?.text === before.text);
}

export const authority = Effect.fn("tenet.packs.authority")(function* (check: Inspection) {
  const { policyChanges } = check.ctx;
  const { subject } = check.item;
  if (subject === ".") {
    const { read, snapshot, policy } = check.ctx;
    check.support.health = health(policy, yield* read.get(snapshot.glob, "**/*"));
    check.support.clauses = [...index(policy).clauses.keys()];
  }
  if (check.item.scope === "comparison") {
    check.gaps.add(
      "Head-only assessment cannot verify policy authority against a comparison base.",
    );
    return;
  }
  if (subject === "." && check.item.scope === "repository") return;
  const change =
    policyChanges &&
    changes
      .getOrInsertComputed(policyChanges, () => new Map(policyChanges.map((c) => [c.clause, c])))
      .get(subject);
  if (!change) {
    check.gaps.add("Missing policy change for " + subject);
    return;
  }
  return assess(check, change);
});

function assess(check: Inspection, change: PolicyChange) {
  const { policy } = check.ctx;
  const { clause: subject } = change;
  const { baseRequirement, successors, decision } = change;
  Object.assign(check.support, {
    baseRequirement,
    successors,
    decision: decision?.id ?? null,
    change,
  });
  if (approvedAdoption(policy, change)) return;
  const head = index(policy).clauses;
  const absent = successors.filter((id) => !head.has(id));
  if (change.missingProjections.length || absent.length) return violation(check, change, absent);
  if (authorized(check, change)) return;
  if (lost(change)) return violation(check, change, absent);
  if (!equivalent(check, change, head)) check.gaps.add(authorityEscalationReason(subject));
}

function approvedAdoption(policy: Policy, change: PolicyChange) {
  const record = policy.ceiling_ratchet;
  return (
    record &&
    record.id === change.decision?.id &&
    record.owner === change.baseOwner &&
    record.rules.some((rule) => rule === change.clause) &&
    projected(change)
  );
}
