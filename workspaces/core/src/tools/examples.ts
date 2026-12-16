import type { PlanClaim, Subject } from "../contracts/index.ts";
import type { Digest } from "../snapshot/index.ts";
import type { ProbeReceipt, Outcome } from "./receipt.ts";
import { containment } from "./hazards.ts";

export const exampleRule = "universal@1#canonical-examples";
export type Use = {
  claim: PlanClaim;
  subjects: readonly Subject[];
  sources?: readonly string[];
  use: "predicate" | "required";
};
type Group = { uses: Use[]; adapter: string };
export type Requirements = ReadonlyMap<Digest, ReadonlySet<string>>;

function related(path: string, use: Use, member: Subject) {
  if (use.sources) return use.sources.includes(path);
  if (member.role === "repository" || member.role === "component") return true;
  if (member.role === "package")
    return member.target === "." || path.startsWith(member.target + "/");
  return member.path === path || member.target === path;
}

function needed(adapter: string, owner: Use, use: Use) {
  if (adapter === containment)
    return owner.claim.id === use.claim.id && use.use === "required" ? use.subjects : null;
  if (use.claim.cell !== owner.claim.cell || use.claim.scope === "scope-loss") return null;
  // An empty component set can certify acyclicity only after complete discovery.
  if (use.claim.scope === "component") return use.subjects;
  const matches = use.subjects.filter((m) => owner.subjects.some((s) => related(s.target, use, m)));
  return matches.length ? matches : null;
}

export function dependencies(job: Group, groups: Map<Digest, Group>) {
  const ids = new Map<Digest, Set<string>>();
  if (job.adapter !== exampleRule && job.adapter !== containment) return ids;
  for (const [id, other] of groups) {
    if (other.adapter === exampleRule) continue;
    for (const owner of job.uses) {
      for (const use of other.uses) {
        const subjects = needed(job.adapter, owner, use);
        if (!subjects) continue;
        const members = ids.getOrInsertComputed(id, () => new Set());
        for (const subject of subjects) members.add(subject.id);
      }
    }
  }
  return ids;
}

export function verified(needs: Requirements, receipt: ProbeReceipt) {
  const expected = needs.get(receipt.key);
  if (!expected || receipt.gaps.length) return false;
  const covered = new Set(receipt.covered);
  for (const id of expected) if (!covered.has(id)) return false;
  const applies = (d: ProbeReceipt["diagnostics"][number]) => expected.has(d.subject);
  return !receipt.diagnostics.some(applies) && !receipt.inheritedDiagnostics?.some(applies);
}

export function prerequisites(outcome: Outcome, failed: readonly ProbeReceipt[]) {
  if (!failed.length) return outcome;
  const gaps = [...outcome.gaps];
  for (const r of failed) gaps.push("Unverified prerequisite " + r.adapter + " " + r.key);
  return { ...outcome, covered: [], gaps };
}
