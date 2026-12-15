import { Effect } from "effect";
import {
  isHazardRuleMechanicallySupported,
  ReshapeAction,
  reshapeClause,
  primitiveRules,
  type Hazard,
} from "../../contracts/index.ts";
import type { FileOperations, OperationRef } from "../../graph/index.ts";
import { type Inspection, source, unsafe } from "../inspection.ts";

const previews = new Set(ReshapeAction.literals.map(reshapeClause));

export const operations = Effect.fn("tenet.packs.operations")(function* (
  check: Inspection,
  path: string,
) {
  const { graph, read } = check.ctx;
  const result = yield* read.get(graph.operations, path);
  const file = check.resolved(result);
  if (!file && !result.gaps.length) check.gaps.add("Missing operation facts for " + path);
  if (!file || unsafe.test(path) || !previews.has(check.item.clause)) return result;
  if (!file.operations.some((op) => op.kind === "dynamic-import")) return result;
  const edges = check.resolved(yield* read.get(graph.imports, path));
  const literal = new Set(
    edges
      .filter((e) => e.kind === "dynamic" || e.kind === "require")
      .map((e) => e.line + ":" + e.column),
  );
  const operations = file.operations.filter(
    (op) => op.kind !== "dynamic-import" || !literal.has(op.line + ":" + op.column),
  );
  return { ...result, value: { ...file, operations } };
});

function target(rule: string) {
  const name = rule.replace(/^\.\//u, "");
  const split = name.indexOf("#");
  if (split < 0) return name;
  const module = name.slice(0, split);
  if (source.test(module)) return name;
  const symbol = name.slice(split + 1);
  const prefix = module.replace(/^node:/u, "").replaceAll("/", ".");
  return symbol === "default" ? prefix : prefix + "." + symbol;
}

function matches(rule: string, op: OperationRef, file: FileOperations) {
  if (primitiveRules.has(rule)) return op.kind === rule;
  if (op.target === rule.replace(/^\.\//u, "")) return true;
  if (op.target !== target(rule)) return false;
  return file.calls.some((call) => call.line === op.line && call.column === op.column);
}

export function hazardPredicate(check: Inspection, file: FileOperations) {
  const declarations = check.ctx.policy.config?.hazard ?? [];
  return (op: OperationRef) =>
    op.kind !== "call" || declarations.some((h) => matches(h.rule, op, file));
}

// Graph operation identities end in :kind:target#ordinal. The owner can contain punctuation.
function owner(op: OperationRef) {
  const key = op.id.slice(0, op.id.lastIndexOf("#"));
  return key.slice(op.path.length + 1, -(op.kind.length + op.target.length + 2));
}

function reachable(raw: FileOperations, ops: OperationRef[]) {
  const callers = new Map<string, OperationRef[]>();
  for (const op of raw.operations) {
    if (op.kind === "call") callers.getOrInsertComputed(op.target, () => []).push(op);
  }
  const paths = new Map<string, string[]>();
  for (const op of ops) paths.set(owner(op), [op.id]);
  for (const [name, chain] of paths) {
    for (const op of callers.get(name) ?? []) {
      if (!paths.has(owner(op))) paths.set(owner(op), [op.id, ...chain]);
    }
  }
  return paths;
}

function invocation(file: FileOperations, raw: FileOperations, ops: OperationRef[]) {
  const paths = reachable(raw, ops);
  const names = new Map<string, string[]>();
  for (const origin of raw.exports) {
    if (origin.typeOnly || origin.sourcePath) continue;
    const chain = paths.get(origin.localName);
    if (chain) names.set(origin.exportedName, chain);
  }
  for (const call of file.calls) {
    if (call.targetPath !== raw.path) continue;
    const chain = names.get(call.symbol);
    if (chain) return { entry: file.path, symbol: call.symbol, chain };
  }
  return null;
}

type Scan = { files: ReadonlyMap<string, FileOperations>; incomplete: ReadonlySet<string> };

export function allowance(check: Inspection, hazard: Hazard, scan: Scan) {
  const { path, rule } = hazard;
  if (!isHazardRuleMechanicallySupported(rule)) {
    check.gaps.add(`Unverified hazard ${hazard.id} in ${path}: no mechanical support for ${rule}`);
    return { ops: [], call: null };
  }
  const raw = scan.files.get(path);

  const ops = raw?.operations.filter((op) => matches(rule, op, raw)) ?? [];
  if (!source.test(path) || (raw && !scan.incomplete.has(path) && !ops.length))
    check.fail(
      path,
      "Stale allowance for " + rule + " in " + path,
      "The exception outlived its operation.",
    );
  const call = checkEntry(check, hazard, scan, ops);
  return { ops, call };
}

function checkEntry(
  check: Inspection,
  { path, rule, entry }: Hazard,
  scan: Scan,
  ops: OperationRef[],
) {
  const raw = scan.files.get(path);
  const wrapper = scan.files.get(entry);
  const call = raw && wrapper && ops.length ? invocation(wrapper, raw, ops) : null;
  const missing = !!wrapper && !!ops.length && !call;
  const complete = ![path, entry].some((file) => scan.incomplete.has(file));
  if (!source.test(entry) || (missing && complete))
    check.fail(
      entry,
      "Stale entry does not invoke " + rule + " in " + path,
      "The declared wrapper no longer guards the operation.",
    );
  return call;
}

export function copies(
  check: Inspection,
  files: Iterable<FileOperations>,
  declarations: readonly Hazard[],
) {
  for (const file of files) {
    if (unsafe.test(file.path)) continue;
    for (const op of file.operations) {
      const original = declarations.find((h) => matches(h.rule, op, file));
      if (original)
        check.fail(
          op,
          "Copied hazard " + op.target + " from " + original.path,
          "The operation bypasses its safe entry.",
          op.id,
        );
    }
  }
}
