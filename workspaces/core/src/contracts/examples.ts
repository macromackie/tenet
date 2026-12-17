import { Effect, Struct } from "effect";
import { matchRole, type RoleMatch } from "./example-role.ts";
import { invalid } from "./errors.ts";
import { compare } from "./validate.ts";
import { specificity, type rankContracts } from "./ranking.ts";
import { moduleAt, sorted, type Guide } from "./guide.ts";

import { fingerprint, type Digest } from "../snapshot/index.ts";
import { plan as inventory } from "./plan.ts";
import { intern } from "./members.ts";
import { internPaths, seal } from "./checklist.ts";
import type { Cell, PlanClaim, Subject } from "./bindings.ts";
import type { View } from "./project.ts";
import { governed } from "./scope.ts";
import { posix } from "node:path";
import type { ExportOrigin, FileFacts, FileOperations, PackageNode } from "../graph/index.ts";
import type { Contract, Policy, ExampleVisibility } from "./policy.ts";

const kinds = ["machine", "boundary", "package"];

function matches(shape: string, expected: string) {
  const actual = ["fn", "def"].includes(shape) ? "function" : shape;
  if (!kinds.includes(expected)) return actual === expected;
  return ["function", "class", "struct", "enum", "const", "let", "var"].includes(actual);
}

function local(origin: ExportOrigin) {
  return !origin.sourcePath && !origin.sourceName && !origin.wildcard;
}

function localNames(contract: Contract, file: FileOperations) {
  const { shape, export: name } = contract.exampleSpec ?? {};
  const types = shape === "interface" || shape === "type";
  const names = new Set<string>();
  for (const origin of file.exports) {
    if (!local(origin)) continue;
    if (name && origin.exportedName !== name) continue;
    if (origin.typeOnly && !types) continue;
    names.add(origin.localName);
  }
  return names;
}

function nominated(contract: Contract, path: string, file?: FileOperations) {
  if (!contract.example || !governed(contract)(path) || /\.d\.[cm]?ts$/u.test(path)) return false;
  if (posix.join(contract.root, contract.example) !== path) return false;
  return !file || file.path === path;
}

export function evaluateExampleShape(
  contract: Contract,
  facts: FileFacts | null,
  file?: FileOperations,
): boolean {
  if (!facts || !nominated(contract, facts.path, file)) return false;
  const name = contract.exampleSpec?.export;
  const expected = contract.exampleSpec?.shape ?? contract.kind;
  if (contract.kind === "function" && expected !== "function") return false;
  const names = file ? localNames(contract, file) : null;
  return facts.symbols.some(
    (symbol) =>
      symbol.exported &&
      !symbol.erased &&
      symbol.name !== "default" &&
      (names ? names.has(symbol.name) : !name || symbol.name === name) &&
      matches(symbol.shape, expected),
  );
}
export function hazardStatus(policy: Policy, path: string) {
  const declarations = policy.config?.hazard.filter((hazard) => hazard.path === path) ?? [];
  const hazards = sorted(declarations.map((hazard) => hazard.id));
  const boundary = path
    .split("/")
    .slice(0, -1)
    .find((dir) => dir === "unsafe" || dir === "unsafe_");
  const undeclared = boundary !== undefined && hazards.length === 0;
  if (undeclared) hazards.push(`Undeclared hazard in ${boundary}/`);
  return { hazards, undeclared };
}
export const exampleRule = "universal@1#canonical-examples";

// Use the planner's claim/2 identity. Edits change the requirement and receipt,
// while the same contract and path keep their claim across runs.
export function exampleClaimId(cell: Cell, contract: string, path: string) {
  const targetKey = JSON.stringify([contract, path]);
  return fingerprint(["claim/2", exampleRule, exampleRule, cell, "contract", targetKey]);
}

function nomination(claim: PlanClaim, subject: Subject, doc: Contract) {
  return {
    ...claim,
    id: exampleClaimId(claim.cell, doc.id, subject.target),
    requirement: fingerprint([claim.requirement, doc.sourceHash, subject]),
    policyPaths: sorted([...claim.policyPaths, doc.path]),
  };
}

export const plan = Effect.fn("tenet.contracts.nominations")(function* (
  ...[project, scope, previous]: Parameters<typeof inventory>
) {
  const body = yield* inventory(project, scope, previous);
  const canonical = body.claims.filter((c) => c.clause === exampleRule);
  if (!canonical.length) return body;
  const sets = new Map(body.sets.map((s) => [s.id, s]));
  const paths = new Map(body.paths.map((s) => [s.id, s]));
  const subjects = intern(sets);
  const governed = internPaths(paths);
  const replacements = new Map<Digest, PlanClaim[]>();
  for (const claim of canonical) {
    const members = sets.get(claim.subjects)?.members;
    if (!members?.length) continue;
    const view = claim.cell.startsWith("head/") ? project.head : project.base;
    const claims: PlanClaim[] = [];
    for (const member of members) {
      const doc = view.policy.contracts.find((c) => c.id === member.id);
      if (!doc) return yield* invalid("Unknown nomination " + member.id);
      claims.push({
        ...nomination(claim, member, doc),
        subjects: yield* subjects([member]),
        governed: governed([member.target]),
      });
    }
    replacements.set(claim.id, claims);
  }
  if (!replacements.size) return body;
  const claims = body.claims.flatMap((c) => replacements.get(c.id) ?? c).sort(byId);
  const rows = body.rows.map((r) => ({
    ...r,
    claims: r.claims.flatMap((key) => replacements.get(key)?.map((c) => c.id) ?? key).sort(),
  }));
  const used = new Set(claims.map((c) => c.subjects));
  const referenced = new Set(claims.flatMap((c) => [c.governed, c.impact]));
  return seal({
    ...Struct.omit(body, ["id"]),
    rows,
    claims,
    paths: [...paths.values()].filter((set) => referenced.has(set.id)),
    sets: [...sets.values()].filter((s) => used.has(s.id)).sort(byId),
  });
});
function byId(a: { id: string }, b: { id: string }) {
  return compare(a.id, b.id);
}

export type ExampleEvidence = { contract: string; path: string } & (
  | { claim: Digest }
  | { reasons: readonly string[] }
);

type Search = {
  view: View;
  path: string;
  owner: PackageNode | null;
  architecturalRole: RoleMatch;
  matches: ReturnType<typeof rankContracts>;
  visibility: ReadonlyMap<string, ExampleVisibility>;
};

function capability(policy: Policy, path: string) {
  const declared = policy.contracts
    .flatMap((c) => c.entries?.capabilities ?? [])
    .filter((dir) => path.startsWith(dir + "/"))
    .sort((a, b) => b.length - a.length);
  return declared[0] ?? moduleAt(policy.topology, path)?.name;
}

function candidates({ view, path, matches }: Search) {
  const dir = posix.dirname(path);
  const scope = capability(view.policy, path);
  const choices = [];
  for (const rank of matches) {
    const { contract } = rank;
    if (!contract.example) continue;
    const target = posix.join(contract.root, contract.example);
    const relative = posix.relative(dir, posix.dirname(target));
    const same = !!scope && scope === capability(view.policy, target);
    choices.push({ target, rank, same, distance: relative ? relative.split("/").length : 0 });
  }
  return choices;
}

type Choice = ReturnType<typeof candidates>[number] & { role: RoleMatch; matched: boolean };

function preferred(choices: Choice[]): Pick<Guide, "example" | "exampleRole" | "exampleMatch"> {
  const selected = choices.sort(
    (a, b) =>
      Number(b.matched) - Number(a.matched) ||
      Number(b.same) - Number(a.same) ||
      Number(!b.distance) - Number(!a.distance) ||
      a.distance - b.distance ||
      specificity(a.rank, b.rank) ||
      compare(a.target, b.target),
  )[0];
  if (!selected) return { example: null, exampleRole: null, exampleMatch: null };
  return {
    example: selected.target,
    exampleRole: selected.role,
    exampleMatch: selected.matched ? "role" : "structural",
  };
}

function affinity({ wanted, role }: { wanted: RoleMatch["role"]; role: RoleMatch["role"] }) {
  if (!wanted || !role) return "structural";
  return wanted === role ? "match" : "conflict";
}

export const example = Effect.fnUntraced(function* (search: Search) {
  const { view, owner, visibility } = search;
  const wanted = search.architecturalRole.role;
  const choices: Choice[] = [];
  const exampleWithheld = [];
  for (const choice of candidates(search)) {
    const { target, rank } = choice;
    const contract = rank.contract.id;
    const result = visibility.get(contract);
    if (!result) continue;
    if (result.state === "withheld") {
      exampleWithheld.push({ contract, path: target, reasons: result.reasons });
      continue;
    }
    const candidate = yield* view.graph.owner(target);
    if (candidate.gaps.length || candidate.value?.manifest !== owner?.manifest) {
      exampleWithheld.push({
        contract,
        path: target,
        reasons: ["Example belongs to a different package"],
      });
      continue;
    }
    const role = yield* matchRole({ view, owner, path: target, nomination: rank.contract });
    const fit = affinity({ wanted, role: role.role });
    if (fit === "conflict") {
      const reasons = ["Expected " + wanted + " example, found " + role.role];
      exampleWithheld.push({ contract, path: target, reasons });
      continue;
    }
    if (result.state === "verified") choices.push({ ...choice, role, matched: fit === "match" });
  }
  const neighbors = new Set(choices.filter((c) => !c.distance).map((c) => c.rank.contract.id));
  return { ...preferred(choices), exampleWithheld, neighbors };
});
