import { posix } from "node:path";
import { Effect, Schema } from "effect";
import {
  Tool,
  exampleRule,
  type PlanClaim,
  type Subject,
  type ChecklistPlan,
} from "../contracts/index.ts";
import { packageOwner } from "../graph/index.ts";
import type { Digest } from "../snapshot/index.ts";
import { reusable, type ProbeReceipt, type Outcome, type Diagnostic } from "./receipt.ts";
import { containment } from "./hazards.ts";
import { missingEntry, type ExampleScope } from "./example-scope.ts";
import { checks } from "./catalog.ts";
import { invalid, type ToolsError } from "./errors.ts";

export type Use = {
  claim: PlanClaim;
  subjects: readonly Subject[];
  sources?: readonly string[];
  problem?: string | null;
  example?: ExampleScope;
  use: "predicate" | "required";
};
type Group = { uses: Use[]; adapter: string };
export class Requirements extends Map<Digest, Set<string>> {
  readonly hazardTests = new Set<string>();
  readonly bound = new Set<string>();
  constructor(readonly example?: ExampleScope) {
    super();
  }

  bind(key: Digest | undefined, clause: string, subjects: readonly Subject[]) {
    if (!key) return false;
    this.bound.add(clause);
    const members = this.getOrInsertComputed(key, () => new Set());
    for (const subject of subjects) members.add(subject.id);
    return true;
  }

  missing() {
    if (!this.example) return [];
    const { required, path } = this.example;
    const absent = [...required.difference(this.bound)];
    return [
      ...this.example.gaps,
      ...absent.map((rule) => "Missing " + rule + " coverage for " + path),
    ];
  }
}

export const predicates = Effect.fnUntraced(function* (plan: ChecklistPlan) {
  const sets = new Map(plan.sets.map((s) => [s.id, s.members]));
  const examples = plan.claims.some(
    (c) => c.clause === exampleRule && c.disposition !== "unaffected",
  );
  const result: Use[] = [];
  for (const claim of plan.claims) {
    if (claim.disposition === "unaffected" && !examples) continue;
    const subjects = sets.get(claim.subjects);
    if (!subjects) return yield* invalid("Missing subjects");
    if (!subjects.length && claim.quantifier === "each") continue;
    const problem = discoveryGap(claim, subjects);
    result.push({ claim, subjects, use: "predicate", problem });
  }
  return result;
});

function discoveryGap(claim: PlanClaim, subjects: readonly Subject[]) {
  if (claim.disposition !== "gap" || subjects.some((s) => s.gap === claim.reason)) return null;
  return claim.reason ?? "Incomplete discovery";
}

function touchesHazard(scope: ExampleScope, { path, target }: Subject) {
  const owner = packageOwner(scope.owners, target);
  if (owner && scope.locations.has(owner.manifest)) return true;
  return scope.files.has(target) || (path !== null && scope.files.has(path));
}

function related(scope: ExampleScope, use: Use, member: Subject) {
  if (member.role === "hazard") return touchesHazard(scope, member);
  if (use.sources) return use.sources.includes(scope.path);
  if (member.role === "repository") return checks.get(use.claim.clause)?.example !== false;
  if (member.role === "component") return scope.files.has(member.target);
  if (member.role === "package") return scope.packages.get(use.claim.clause) === member.target;
  return member.path === scope.path || member.target === scope.path;
}

function needed(adapter: string, owner: Use, use: Use) {
  if (adapter === containment)
    return owner.claim.id === use.claim.id && use.use === "required" ? use.subjects : null;
  const scope = owner.example;
  if (!scope || use.claim.cell !== owner.claim.cell || use.claim.scope === "scope-loss")
    return null;
  const matches = use.subjects.filter((m) => related(scope, use, m));
  return matches.length || use.claim.scope === "component" ? matches : null;
}

function recordTest(ids: Requirements, owner: Use, use: Use, id: Digest) {
  // The example reads related test receipts directly. Containment also lists
  // failed tests by key, including tests for unrelated packages.
  if (!owner.example || use.claim.cell !== owner.claim.cell) return;
  if (use.use === "required" && use.claim.clause === containment)
    ids.hazardTests.add("Unverified prerequisite declared " + id);
}

export function dependencies(
  job: Group,
  groups: Map<Digest, Group>,
  resolved: Map<Digest, Digest>,
) {
  const ids = new Requirements(job.uses[0]?.example);
  if (job.adapter !== exampleRule && job.adapter !== containment) return ids;
  for (const [id, other] of groups) {
    if (other.adapter === exampleRule) continue;
    for (const owner of job.uses) {
      for (const use of other.uses) {
        const subjects = needed(job.adapter, owner, use);
        recordTest(ids, owner, use, id);
        if (subjects && !ids.bind(resolved.get(id), use.claim.clause, subjects)) return null;
      }
    }
  }
  return ids;
}

const graphRules = new Set([
  "universal@1#acyclic-components",
  "universal@1#module-dag",
  containment,
  "universal@2#folder-dag",
  "universal@2#public-entries",
  "universal@2#hazard-discovery",
  "universal@2#zero-junk",
]);

function unrelatedGap(scope: ExampleScope, rule: string, gap: string) {
  if (checks.has(rule) && gap.startsWith("Base: ")) return true;
  if (!graphRules.has(rule)) return false;
  if (rule === "universal@2#zero-junk") {
    const owner = missingEntry(gap);
    if (owner) return !scope.locations.has(owner);
    if (
      scope.javascriptOnly &&
      /^Unsupported zero-junk coverage (?:outside JS\/TS: |for Go$)/u.test(gap)
    )
      return true;
  }
  const origin = scope.attributed.get(gap);
  return origin !== undefined && !scope.files.has(origin);
}

function boundary(scope: ExampleScope, d: Diagnostic, path: string) {
  if (scope.files.has(path) || scope.locations.has(path)) return true;
  if (d.code === "universal@2#folder-dag") {
    const group = scope.folders.get(d.anchor);
    return group !== undefined && !group.isDisjointFrom(scope.locations);
  }
  if (d.observed.startsWith("Unowned directory "))
    return scope.locations.has(d.observed.slice("Unowned directory ".length).replace(/\/$/u, ""));
  if (d.observed.startsWith("Unknown module "))
    return scope.locations.has(d.observed.slice("Unknown module ".length));
  if (d.observed.startsWith("Missing public entry point"))
    return scope.locations.has(posix.dirname(path));
  if (d.observed.startsWith("Module cycle "))
    return d.observed
      .slice("Module cycle ".length)
      .split(" → ")
      .some((name) => scope.modules.has(name));
  return false;
}
const native = Schema.is(Tool);
function relevant(scope: ExampleScope, adapter: string, d: Diagnostic) {
  if (!d.location) return true;
  const { path } = d.location;
  if (adapter === "universal@2#hazard-discovery" && scope.deferred(d.location)) return false;
  if (graphRules.has(adapter) || adapter === "universal@1#no-orphan-helpers")
    return boundary(scope, d, path);
  return fileRelevant({ adapter, path, scope });
}
type FileCheck = { adapter: string; path: string; scope: ExampleScope };
function fileRelevant({ adapter, path, scope }: FileCheck) {
  if (adapter === "oxfmt" || adapter === "oxlint") return path === scope.path;
  if (native(adapter)) return path === scope.path || !/\.(?:[cm]?[jt]sx?|pyi?|rs)$/u.test(path);
  return true;
}

function describe(d: Diagnostic) {
  const location = d.location ? d.location.path + ":" + d.location.line + " · " : "";
  return location + d.observed;
}

function violations(receipt: ProbeReceipt, expected: Set<string>, scope?: ExampleScope) {
  const { adapter, diagnostics, inheritedDiagnostics = [] } = receipt;
  const reasons: string[] = [];
  for (const d of [...diagnostics, ...inheritedDiagnostics]) {
    if (!expected.has(d.subject) || (scope && !relevant(scope, adapter, d))) continue;
    reasons.push(adapter + " · " + describe(d));
  }
  return reasons;
}

function coverageGaps(
  scope: ExampleScope | undefined,
  receipt: ProbeReceipt,
  expected: Set<string>,
) {
  const { adapter, gaps } = receipt;
  if (!gaps.length) {
    const covered = new Set(receipt.covered);
    return [...expected]
      .filter((id) => !covered.has(id))
      .map((id) => "Missing " + adapter + " coverage for " + id);
  }
  if (!scope) return [...gaps];
  // The receipt combines gaps across the batch. The original HEAD inspections
  // retain each subject's gaps and any failures suppressed by the comparison.
  const local = scope.local.get(adapter);
  if (local) {
    const problems: string[] = [];
    for (const id of expected) {
      const check = local.get(id);
      if (!check) return ["Missing " + adapter + " coverage for " + id];
      problems.push(...check.gaps, ...check.failures.map(describe));
    }
    return problems;
  }
  return graphGaps(scope, receipt);
}

function graphGaps(scope: ExampleScope, { adapter, gaps }: ProbeReceipt) {
  const problems = gaps.filter((gap) => !unrelatedGap(scope, adapter, gap));
  const proof = scope.proofs.get(adapter);
  if (!proof) return problems;
  for (const d of proof.failures) if (relevant(scope, adapter, d)) problems.push(describe(d));
  if (adapter === "universal@2#zero-junk" && scope.resolved && !problems.length) {
    problems.push(...scope.resolved.gaps);
    for (const d of scope.resolved.failures)
      if (relevant(scope, adapter, d)) problems.push(describe(d));
  }
  return problems;
}

function blockers(needs: Requirements, receipt: ProbeReceipt, seen = new Set<string>()) {
  const { adapter } = receipt;
  const scope = needs.example;
  const expected = needs.get(receipt.key);
  if (!expected) return ["Unknown prerequisite " + adapter];
  const reasons = violations(receipt, expected, scope);
  for (const gap of coverageGaps(scope, receipt, expected)) {
    if (adapter === containment && needs.hazardTests.has(gap)) continue;
    if (seen.has(gap)) continue;
    seen.add(gap);
    reasons.push(adapter + " · " + gap);
  }
  return reasons;
}

export function verified(needs: Requirements, receipt: ProbeReceipt) {
  return !blockers(needs, receipt).length;
}

type Result = Outcome & { needs?: Requirements };
type Run = (subjects: readonly Subject[]) => Effect.Effect<Outcome, ToolsError>;
export function withRequirements(run: Run, needs: Requirements): Run {
  if (!needs.example) return run;
  return (subjects) => Effect.map(run(subjects), (result) => ({ ...result, needs }));
}

export function prerequisites(
  { needs, ...outcome }: Result,
  prior: readonly ProbeReceipt[],
  failed: readonly ProbeReceipt[],
): Outcome {
  if (!needs && !failed.length) return outcome;
  const gaps = new Set(outcome.gaps);
  if (needs) for (const gap of needs.missing()) gaps.add(gap);
  const seen = new Set(gaps);
  for (const r of failed) {
    if (needs) for (const reason of blockers(needs, r, seen)) gaps.add(reason);
    else gaps.add("Unverified prerequisite " + r.adapter + " " + r.key);
  }
  if (!gaps.size) return outcome;
  const disposition = prerequisiteStatus(needs, prior, outcome);
  return { ...outcome, covered: [], gaps: [...gaps], disposition };
}
function prerequisiteStatus(
  needs: Requirements | undefined,
  prior: readonly ProbeReceipt[],
  outcome: Outcome,
) {
  const missing = needs?.example && !needs.example.required.isSubsetOf(needs.bound);
  const incomplete = prior.some((r) => !reusable(r)) || missing || needs?.example?.unavailable;
  if (incomplete) return "missing-prerequisite";
  if (outcome.gaps.length) return outcome.disposition ?? "invalid";
  return "deterministic-limitation";
}
