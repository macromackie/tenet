import { Effect } from "effect";
import {
  isHazardRuleMechanicallySupported,
  hazardousOperation,
  matchesHazard,
  type Hazard,
} from "../../contracts/index.ts";
import type { FileOperations, OperationRef } from "../../graph/index.ts";
import { type Inspection, source, unsafe } from "../inspection.ts";

export const operations = Effect.fn("tenet.tools.operations")(function* (
  check: Inspection,
  path: string,
) {
  const { graph } = check.ctx;
  const query =
    check.rule.clause === "universal@2#hazard-discovery"
      ? graph.primitiveOperations
      : graph.operations;
  const result = yield* query(path);
  const file = check.resolved(result, true);
  if (!file && !result.gaps.length) check.gaps.add("Missing operation facts for " + path);
  return result;
});

export function hazardPredicate(check: Inspection, file: FileOperations) {
  const hazards = check.ctx.policy.config?.hazard ?? [];
  return (operation: OperationRef) => hazardousOperation({ hazards, operation, file });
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
    return;
  }
  const raw = scan.files.get(path);

  const ops =
    raw?.operations.filter((op) => matchesHazard({ rule, operation: op, file: raw })) ?? [];
  if (!source.test(path) || (raw && !scan.incomplete.has(path) && !ops.length))
    check.fail(
      path,
      "Stale allowance for " + rule + " in " + path,
      "The exception outlived its operation.",
    );
  checkEntry(check, hazard, scan, ops);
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
}

export function copies(
  check: Inspection,
  files: Iterable<FileOperations>,
  declarations: readonly Hazard[],
) {
  for (const file of files) {
    if (unsafe.test(file.path)) continue;
    for (const op of file.operations) {
      const original = declarations.find((h) =>
        matchesHazard({ rule: h.rule, operation: op, file }),
      );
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
