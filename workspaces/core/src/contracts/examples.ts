import { Effect } from "effect";
import { compare } from "./validate.ts";
import { specificity, type rankContracts } from "./ranking.ts";
import { moduleAt, sorted } from "./guide.ts";
import { hazardousOperation } from "./hazards.ts";
import type { View } from "./project.ts";
import { governed } from "./scope.ts";
import { posix } from "node:path";
import type { ExportOrigin, FileFacts, FileOperations, PackageNode } from "../graph/index.ts";
import type { Contract, Policy } from "./policy.ts";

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
type Search = {
  view: View;
  path: string;
  owner: PackageNode | null;
  matches: ReturnType<typeof rankContracts>["matches"];
  verifiedExamples: readonly string[];
};

function capability(policy: Policy, path: string) {
  const declared = policy.contracts
    .flatMap((c) => c.entries?.capabilities ?? [])
    .filter((dir) => path.startsWith(dir + "/"))
    .sort((a, b) => b.length - a.length);
  return declared[0] ?? moduleAt(policy.topology, path)?.name;
}

function candidates({ view, path, matches, verifiedExamples }: Search) {
  const dir = posix.dirname(path);
  const scope = capability(view.policy, path);
  const verified = new Set(verifiedExamples);
  const choices = [];
  for (const rank of matches) {
    const { contract } = rank;
    if (!contract.example) continue;
    const target = posix.join(contract.root, contract.example);
    if (!verified.has(target) || hazardStatus(view.policy, target).hazards.length) continue;
    const relative = posix.relative(dir, posix.dirname(target));
    const same = !!scope && scope === capability(view.policy, target);
    choices.push({ target, rank, same, distance: relative ? relative.split("/").length : 0 });
  }
  return choices.sort(
    (a, b) =>
      Number(!b.distance) - Number(!a.distance) ||
      Number(b.same) - Number(a.same) ||
      a.distance - b.distance ||
      specificity(a.rank, b.rank) ||
      compare(a.target, b.target),
  );
}

export const example = Effect.fnUntraced(function* (search: Search) {
  const { view, owner } = search;
  for (const { target, rank } of candidates(search)) {
    const candidate = yield* view.graph.owner(target);
    if (candidate.gaps.length || candidate.value?.manifest !== owner?.manifest) continue;
    if (yield* suitable(view, rank.contract, target)) return target;
  }
  return null;
});
const suitable = Effect.fnUntraced(function* (view: View, contract: Contract, path: string) {
  const facts = yield* view.graph.facts(path);
  const operations = yield* view.graph.operations(path);
  if (facts.gaps.length || operations.gaps.length || !operations.value) return false;
  const file = operations.value;
  const hazards = view.policy.config?.hazard ?? [];
  return (
    evaluateExampleShape(contract, facts.value, file) &&
    !file.operations.some((operation) => hazardousOperation({ hazards, operation, file }))
  );
});
