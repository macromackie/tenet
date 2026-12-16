import { governed } from "./scope.ts";
import { posix } from "node:path";
import type { ExportOrigin, FileFacts, FileOperations } from "../graph/index.ts";
import type { Contract } from "./policy.ts";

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
import { Effect } from "effect";
import type { Policy } from "./policy.ts";
import type { View } from "./project.ts";
import { primitiveRules } from "./hazards.ts";
import { sorted } from "./guide.ts";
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
function safeOperations(policy: Policy, file: FileOperations) {
  const rules = new Set<string>();
  const imported = new Set<string>();
  for (const { rule } of policy.config?.hazard ?? []) {
    if (primitiveRules.has(rule)) continue;
    const name = rule.replace(/^\.\//u, "");
    rules.add(name);
    const [module, symbol] = name.split("#");
    if (!module || !symbol || /\.(?:[cm]?[jt]s|[jt]sx|py|rs)$/u.test(module)) continue;
    const prefix = module.replace(/^node:/u, "").replaceAll("/", ".");
    imported.add(symbol === "default" ? prefix : prefix + "." + symbol);
  }
  return file.operations.every((op) => {
    if (op.kind !== "call" || rules.has(op.target)) return false;
    if (!imported.has(op.target)) return true;
    return !file.calls.some((call) => call.line === op.line && call.column === op.column);
  });
}
export const example = Effect.fnUntraced(function* (
  view: View,
  contracts: readonly Contract[],
  owner: string | null,
  verified: readonly string[],
) {
  for (const contract of contracts) {
    if (!contract.example) continue;
    const path = posix.join(contract.root, contract.example);
    if (!verified.includes(path) || hazardStatus(view.policy, path).hazards.length) continue;
    const candidate = yield* view.graph.owner(path);
    if (candidate.gaps.length || (candidate.value?.manifest ?? null) !== owner) continue;
    if (yield* suitable(view, contract, path)) return path;
  }
  return null;
});
const suitable = Effect.fnUntraced(function* (view: View, contract: Contract, path: string) {
  const facts = yield* view.graph.facts(path);
  const operations = yield* view.graph.operations(path);
  if (facts.gaps.length || operations.gaps.length || !operations.value) return false;
  if (
    evaluateExampleShape(contract, facts.value, operations.value) &&
    safeOperations(view.policy, operations.value)
  )
    return true;
  return false;
});
