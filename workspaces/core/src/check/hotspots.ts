import type { Span } from "../graph/index.ts";

export const hotspotThresholds = {
  version: 1,
  dense: { branches: 10, depth: 3 },
  workflow: { steps: 6, depth: 2 },
  hidden: { callbacks: 8, responsibilities: 2 },
} as const;

type Operation = {
  owner: string;
  generatorBody: boolean;
  location: Span;
  direct: { lines: number; parent: number | null };
  inclusiveBranches: number;
  conditionalSteps: number;
  maxDecisionDepth: number;
  nestedCallables: number;
  sharedMutableBindings: number;
  lifecycle: readonly { kind: string }[];
  privateHelpers: readonly Span[];
  transitions: readonly string[];
};

type Reason =
  | "dense-decisions"
  | "conditional-workflow"
  | "hidden-lifecycle"
  | "distributed-operation";

function localReasons(operation: Operation) {
  const { dense, workflow, hidden } = hotspotThresholds;
  const { inclusiveBranches, maxDecisionDepth, conditionalSteps } = operation;
  const reasons: Reason[] = [];
  if (inclusiveBranches >= dense.branches && maxDecisionDepth >= dense.depth)
    reasons.push("dense-decisions");
  if (conditionalSteps >= workflow.steps && maxDecisionDepth >= workflow.depth)
    reasons.push("conditional-workflow");
  if (
    operation.nestedCallables >= hidden.callbacks &&
    operation.sharedMutableBindings > 0 &&
    new Set(operation.lifecycle.map((site) => site.kind)).size >= hidden.responsibilities
  )
    reasons.push("hidden-lifecycle");
  return reasons;
}

function key({ path, line, column }: Span) {
  return JSON.stringify([path, line, column]);
}

function ownerKey(operation: Operation) {
  return JSON.stringify([
    operation.location.path,
    operation.owner,
    operation.direct.parent === null,
  ]);
}

function distributed(operation: Operation, previous: Operation | undefined, helpers: Operation[]) {
  if (!previous || !helpers.length) return false;
  const grew =
    operation.inclusiveBranches > previous.inclusiveBranches ||
    operation.direct.lines > previous.direct.lines ||
    operation.conditionalSteps > previous.conditionalSteps;
  if (!grew) return false;
  const decisions = new Set(operation.transitions);
  for (const helper of helpers) {
    if (helper.transitions.some((name) => decisions.has(name))) return true;
    for (const name of helper.transitions) decisions.add(name);
  }
  return false;
}

function compare(a: Operation, b: Operation) {
  const left = a.location.path;
  const right = b.location.path;
  const pathOrder = left === right ? 0 : left < right ? -1 : 1;
  return (
    b.maxDecisionDepth - a.maxDecisionDepth ||
    b.conditionalSteps - a.conditionalSteps ||
    b.nestedCallables - a.nestedCallables ||
    b.inclusiveBranches - a.inclusiveBranches ||
    pathOrder ||
    a.location.line - b.location.line ||
    a.location.column - b.location.column
  );
}

export function hotspots<T extends Operation>(
  operations: readonly T[],
  base: readonly Operation[] = [],
) {
  const locations = new Map(operations.map((op) => [key(op.location), op]));
  const before = Map.groupBy(base, ownerKey);
  const after = Map.groupBy(operations, ownerKey);
  const candidates = [];
  for (const operation of operations) {
    if (operation.generatorBody) continue;
    const reasons = localReasons(operation);
    const helpers = operation.privateHelpers.flatMap((at) => locations.get(key(at)) ?? []);
    const owner = ownerKey(operation);
    const matches = before.get(owner);
    if (
      matches?.length === 1 &&
      after.get(owner)?.length === 1 &&
      distributed(operation, matches[0], helpers)
    )
      reasons.push("distributed-operation");
    if (reasons.length) candidates.push({ operation, reasons, helpers });
  }
  return candidates.sort(
    (a, b) => b.reasons.length - a.reasons.length || compare(a.operation, b.operation),
  );
}
