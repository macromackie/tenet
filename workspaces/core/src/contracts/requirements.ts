import { Effect } from "effect";
import { fingerprint, type Digest } from "../kernel/index.ts";
import { ceilingRule } from "./adoption.ts";
import { applies } from "./targets.ts";
import { contractMetadataDigest, type PolicyIndex } from "./changes.ts";
import type {
  Binding,
  Cell,
  Contract,
  Obligation,
  Policy,
  PolicyChange,
  Project,
  Rule,
  Standard,
} from "./index.ts";
import type { AuthorityPlan } from "./authority.ts";
import type { Subject } from "./subjects.ts";
import { unique } from "./validate.ts";

export const canonical = "universal@1#canonical-examples";

export type Requirement = {
  clause: string;
  path?: string;
  contract?: Contract;
  ceilingPolicy?: Policy;
  binding: Binding;
  domain: Rule["domain"];
  scope: string;
  applies: (path: string) => boolean;
  revision: Digest;
};

function ceilingInputs(policy: Policy, clause: string) {
  const paths = (policy.config?.hazard ?? []).map((h) => h.path).sort();
  const roles = policy.config?.roles;
  const record = policy.ceiling_ratchet;
  const ratchet = record?.rules.some((rule) => rule === clause) ? record : null;
  if (!roles && !ratchet) return paths;
  return { paths, roles: roles ?? {}, ratchet };
}

function inputs(policy: Policy, clause: string) {
  const hazards = policy.config?.hazard ?? [];
  switch (clause) {
    case "universal@1#module-dag":
    case "universal@1#no-orphan-helpers":
      return policy.topology;
    case "universal@1#hazard-containment":
      return hazards;
    case canonical:
      return hazards.map(({ path, rule }) => ({ path, rule }));
    case "universal@1#file-ceiling":
    case "universal@1#function-ceiling":
      return ceilingInputs(policy, clause);
    case "rust@1#unsafe-containment":
      return hazards.map((h) => h.path).sort();
    default:
      return null;
  }
}

function* packRequirements(policy: Policy, pack: Standard, clauses?: ReadonlySet<string>) {
  const rules = pack.rules.filter((r) => !clauses || clauses.has(r.clause));
  for (const rule of rules) {
    const { clause, scope, domain, tool } = rule;
    const binding: Binding =
      tool === null ? { kind: "embedded", rule: clause } : { kind: "native", tool };
    const revision = fingerprint({ rule, digest: pack.digest, inputs: inputs(policy, clause) });
    const base: Requirement = {
      clause,
      scope,
      domain: tool ? "package" : domain,
      binding,
      revision,
      applies: (path) => applies(clause, path),
    };
    if (ceilingRule(clause)) base.ceilingPolicy = policy;
    if (clause !== canonical) {
      yield base;
      continue;
    }
    for (const contract of policy.contracts) {
      if (!contract.example) continue;
      const metadata = contractMetadataDigest(contract);
      const { example, exampleSpec = null } = contract;
      yield {
        ...base,
        contract,
        revision: fingerprint({ revision, metadata, example, exampleSpec }),
      };
    }
  }
}

export const requirements = Effect.fn("tenet.contracts.requirements")(function* (
  { policy, entries }: PolicyIndex,
  clauses?: ReadonlySet<string>,
) {
  const result = new Map<string, Requirement>();
  const seen = new Set<string>();
  const add = Effect.fnUntraced(function* (r: Requirement) {
    const key = JSON.stringify([r.clause, r.scope, r.contract?.id]);
    yield* unique(seen, key, "requirement");
    result.set(key, r);
  });
  for (const pack of policy.packs) {
    for (const rule of packRequirements(policy, pack, clauses)) yield* add(rule);
  }
  for (const [id, { clause, applies, contract, effective }] of entries) {
    if (clauses && !clauses.has(id)) continue;
    const { command } = clause;
    const binding: Binding =
      command === null ? { kind: "semantic" } : { kind: "declared", command };
    yield* add({
      clause: id,
      path: contract.path,
      domain: "file",
      scope: "file",
      binding,
      revision: effective,
      applies,
    });
  }
  return result;
});

export function obligation(
  rule: Requirement,
  cell: Cell,
  { subject, target, discovery }: Subject,
): Obligation | null {
  const { clause, revision: requirement } = rule;
  if (!rule.applies(target)) return null;
  const scope = discovery ? "discovery" : rule.scope;
  const binding: Binding = discovery ? { kind: "embedded", rule: clause } : rule.binding;
  const id = fingerprint({ cell, clause, subject, scope });
  return {
    id,
    cell,
    clause,
    subject,
    scope,
    requirement,
    binding,
    target,
  };
}

export type Omitted = {
  cell: Cell;
  clause: string;
  scope: string;
  requirement: Requirement["revision"];
  subjects: string[];
};
export type Selection = { items: Obligation[]; omitted?: Omitted[] };

export function emit(
  { items, omitted }: Selection,
  rule: Requirement,
  cell: Cell,
  subjects: readonly Subject[],
) {
  if (omitted && rule.binding.kind === "semantic") {
    const names: string[] = [];
    for (const { subject, target } of subjects) if (rule.applies(target)) names.push(subject);
    if (names.length)
      omitted.push({
        cell,
        clause: rule.clause,
        scope: rule.scope,
        requirement: rule.revision,
        subjects: names,
      });
    return;
  }
  for (const subject of subjects) {
    const item = obligation(rule, cell, subject);
    if (item) items.push(item);
  }
}

function ceilingKey(item: Obligation) {
  return JSON.stringify([
    item.cell.split("/")[1],
    item.clause,
    item.scope,
    item.target,
    item.subject,
  ]);
}

function missing(item: Obligation) {
  return item.measurementGap || item.ratchet?.outcome === "unverified";
}

function coveredByHead(prior: Obligation, head: Obligation, keepDebt: boolean) {
  if (missing(prior) || missing(head)) return false;
  const before = prior.ratchet;
  const after = head.ratchet;
  if (!before && after?.outcome === "debt") return !keepDebt;
  if (before && after && before.evidence.allowed < after.evidence.allowed)
    return after.outcome === "violated";
  return true;
}

// Compare each source revision once when the destination enforces the same or a stricter
// ceiling. New debt still needs its original strict proof for authority reconciliation.
export function reconcileCeilings(plan: AuthorityPlan, items: Obligation[]) {
  const head = new Map<string, Obligation>();
  for (const item of items)
    if (item.cell.startsWith("head/") && ceilingRule(item.clause)) head.set(ceilingKey(item), item);
  const roles = plan.changes.find((c) => c.clause === "roles");
  const lost = new Set(roles?.lostSubjects);
  const priorCeilings: Obligation[] = [];
  const roleCheck = items.find((o) => o.scope === "roles");
  const keepDebt = items.some((o) => o.clause === "universal@1#policy-authority");
  const result = items.filter((item) => {
    if (!item.cell.startsWith("base/") || !ceilingRule(item.clause)) return true;
    const active = head.get(ceilingKey(item));
    if (active) return !coveredByHead(item, active, keepDebt);
    if (item.cell !== "base/head" || !lost.has(item.target)) return true;
    if (!roleCheck) return !roles?.decision;
    priorCeilings.push(item);
    return false;
  });
  if (roleCheck) {
    const requirement = fingerprint({ change: roleCheck.requirement, priorCeilings });
    result[result.indexOf(roleCheck)] = { ...roleCheck, requirement, priorCeilings };
  }
  return result;
}

// Keep strict proofs for the newly authorized debt in the comparison partition.
export function adoptionChanges(project: Project, items: readonly Obligation[]) {
  const record = project.head.policy.ceiling_ratchet;
  const changes: PolicyChange[] = [];
  if (!record || project.base.policy.ceiling_ratchet) return changes;
  for (const clause of record.rules) {
    const prior = items.filter((item) => item.cell === "base/head" && item.clause === clause);
    const from = prior[0]?.requirement;
    if (!from) continue;
    const subjects = new Set(prior.map((item) => item.subject));
    const covered = items.filter(
      (item) =>
        item.cell === "head/head" &&
        item.clause === clause &&
        subjects.has(item.subject) &&
        item.ratchet?.outcome === "debt",
    );
    const next = covered[0]?.requirement;
    if (!next) continue;
    const { id, owner, reason } = record;
    changes.push({
      clause,
      kind: "modified",
      baseOwner: owner,
      affectedOwners: [owner],
      successors: [clause],
      missingProjections: [],
      obsoleteChecks: [],
      lostSubjects: covered.map((item) => item.subject),
      baseRequirement: from,
      headRequirement: next,
      decision: { id, owner, reason, from, replaces: [clause], successor: [clause] },
    });
  }
  return changes;
}
