import { exampleRule, type PlanClaim, type Subject } from "../contracts/index.ts";
import { packageOwner } from "../graph/index.ts";
import type { Digest } from "../snapshot/index.ts";
import { checks } from "./catalog.ts";
import type { ExampleScope } from "./example-scope.ts";
import { containment } from "./hazards.ts";

export type Use = {
  claim: PlanClaim;
  subjects: readonly Subject[];
  sources?: readonly string[];
  problem?: string | null;
  example?: ExampleScope;
  use: "predicate" | "required";
};

export type RequiredSubjects = ReadonlyMap<Digest, ReadonlySet<string>>;
export type ProbeRequirements = {
  subjects: RequiredSubjects;
  example?: {
    scope: ExampleScope;
    missingRules: ReadonlySet<string>;
    hazardTests: ReadonlySet<string>;
  };
};

type Member = { scope: ExampleScope; use: Use; subject: Subject };
function touchesHazard({ scope, subject: { path, target } }: Member) {
  const owner = packageOwner(scope.owners, target);
  if (owner && scope.locations.has(owner.manifest)) return true;
  return scope.files.has(target) || (path !== null && scope.files.has(path));
}

function related(member: Member) {
  const { scope, use, subject } = member;
  if (subject.role === "hazard") return touchesHazard(member);
  if (use.sources) return use.sources.includes(scope.path);
  if (subject.role === "repository") return checks.get(use.claim.clause)?.example !== false;
  if (subject.role === "component") return scope.files.has(subject.target);
  if (subject.role === "package") return scope.packages.get(use.claim.clause) === subject.target;
  return subject.path === scope.path || subject.target === scope.path;
}

type Selection = { adapter: string; owner: Use; use: Use };
function selectSubjects({ adapter, owner, use }: Selection) {
  if (adapter === containment)
    return owner.claim.id === use.claim.id && use.use === "required" ? use.subjects : null;
  const scope = owner.example;
  if (!scope || use.claim.cell !== owner.claim.cell || use.claim.scope === "scope-loss")
    return null;
  const matches = use.subjects.filter((subject) => related({ scope, use, subject }));
  return matches.length || use.claim.scope === "component" ? matches : null;
}

type Group = { work: { header: { adapter: string } }; uses: readonly Use[] };
type Binding = {
  group: Group;
  groups: ReadonlyMap<Digest, Group>;
  resolved: ReadonlyMap<Digest, Digest>;
};

function* prerequisites({ group, groups }: Binding) {
  const { adapter } = group.work.header;
  if (adapter !== exampleRule && adapter !== containment) return;
  for (const [key, candidate] of groups) {
    if (candidate.work.header.adapter === exampleRule) continue;
    for (const owner of group.uses) {
      for (const use of candidate.uses) yield { key, adapter, owner, use };
    }
  }
}

function isHazardTest({ owner, use }: Selection) {
  return (
    owner.example &&
    use.claim.cell === owner.claim.cell &&
    use.use === "required" &&
    use.claim.clause === containment
  );
}

export function bindRequirements(binding: Binding): ProbeRequirements | null {
  const scope = binding.group.uses[0]?.example;
  const subjects = new Map<Digest, Set<string>>();
  const missingRules = new Set(scope?.required);
  const hazardTests = new Set<string>();
  for (const selection of prerequisites(binding)) {
    const { key, use } = selection;
    // Containment lists every failed hazard test. Examples read the related tests directly.
    if (isHazardTest(selection)) hazardTests.add("Unverified prerequisite declared " + key);

    const required = selectSubjects(selection);
    if (!required) continue;
    const target = binding.resolved.get(key);
    if (!target) return null;
    missingRules.delete(use.claim.clause);
    const members = subjects.getOrInsertComputed(target, () => new Set());
    for (const subject of required) members.add(subject.id);
  }
  if (!scope) return { subjects };
  return { subjects, example: { scope, missingRules, hazardTests } };
}
