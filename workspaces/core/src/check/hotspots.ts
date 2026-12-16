import type { Candidate } from "./campaigns.ts";
import type { Span, OperationProfile, TypeScriptFacts } from "../graph/index.ts";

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

type Dispatch = TypeScriptFacts["failureDispatches"][number];
function privateCallers(operations: readonly OperationProfile[]) {
  const callers = new Map<string, OperationProfile[]>();
  for (const op of operations) {
    if (op.generatorBody || op.direct.parent !== null) continue;
    for (const helper of op.privateHelpers)
      callers.getOrInsertComputed(key(helper), () => []).push(op);
  }
  return callers;
}

// Stop at a shared classifier rather than assigning its decisions to any one caller.
function classifier(op: OperationProfile, callers: ReturnType<typeof privateCallers>) {
  const seen = new Set<OperationProfile>();
  let current = op;
  while (!seen.has(current)) {
    seen.add(current);
    const parents = callers.get(key(current.location));
    if (!parents || parents.length !== 1 || !parents[0]) return current;
    current = parents[0];
  }
  return op;
}

function decisionOwner(
  site: Dispatch,
  operations: readonly OperationProfile[],
  callers: ReturnType<typeof privateCallers>,
) {
  const local = operations
    .filter(
      ({ direct: fn, generatorBody }) =>
        !generatorBody &&
        fn.parent === null &&
        fn.line <= site.line &&
        site.line <= fn.endLine &&
        (fn.line < site.line || fn.column <= site.column),
    )
    .sort((a, b) => b.direct.line - a.direct.line || b.direct.column - a.direct.column)[0];
  if (!local) return site.path + "#" + site.identity;
  const owner = classifier(local, callers);
  const duplicate = operations.some(
    (op) => op !== owner && op.direct.parent === null && op.owner === owner.owner,
  );
  return duplicate
    ? operationName(owner) + "@" + owner.location.line + ":" + owner.location.column
    : operationName(owner);
}

export function failureOwners(
  operations: readonly OperationProfile[],
  sites: readonly Dispatch[],
): Candidate[] {
  const files = Map.groupBy(operations, (op) => op.location.path);
  const callers = privateCallers(operations);
  const groups = Map.groupBy(sites, (site) =>
    decisionOwner(site, files.get(site.path) ?? [], callers),
  );
  const candidates: Candidate[] = [];
  for (const [subject, dispatches] of groups) {
    const evidence = dispatches.flatMap((d) => [d, ...d.provenance]);
    const unique = new Map(evidence.map((site) => [key(site), site]));
    const locations = [...unique.values()].map(at);
    const consumers = new Set(locations.map((l) => l.path));
    const count = new Set(dispatches.map(key)).size;
    candidates.push({
      kind: "failure-ownership",
      owner: subject,
      cause: "failure-ownership",
      subject,
      locations,
      signals: [
        { metric: "failure decisions", value: count, denominator: null },
        { metric: "distinct flow sites", value: locations.length, denominator: null },
      ],
      invariant: "Keep failure handling stable across message changes.",
      recommendation: "Dispatch on a typed failure or stable identifier.",
      completion: "Changing failure prose cannot change the selected behavior.",
      counterevidence: ["A message can be part of an external protocol."],
      families: ["failure provenance", "dispatch"],
      consequence: true,
      exposure: consumers.size - 1,
      persistence: 0,
      severity: count,
    });
  }
  return candidates;
}

export function operationName(op: OperationProfile) {
  return op.location.path + "#" + op.owner;
}
export function at({ path, line, column }: Span) {
  return { path, line, column, endLine: line, endColumn: column };
}
export function start(path: string) {
  return at({ path, line: 1, column: 1 });
}
export function signal(metric: string, value: number) {
  return { metric, value, denominator: null };
}

export function complex(current: OperationProfile[], previous: OperationProfile[]) {
  const candidates: Candidate[] = [];
  for (const { operation: op, reasons, helpers } of hotspots(current, previous)) {
    const lifecycle = op.lifecycle.length > 0;
    const kind = lifecycle ? "lifecycle" : "failure-ownership";
    const subject = operationName(op);
    candidates.push({
      owner: subject,
      cause: kind,
      exposure: 0,
      persistence: 0,
      kind,
      subject,
      locations: [at(op.location), ...helpers.map((h) => at(h.location))],
      signals: [
        signal("branches", op.inclusiveBranches),
        signal("decision depth", op.maxDecisionDepth),
        signal("conditional steps", op.conditionalSteps),
        signal("shared mutable bindings", op.sharedMutableBindings),
      ],
      invariant: lifecycle
        ? "Keep cleanup reliable on every exit."
        : "Preserve the result of each decision.",
      recommendation: lifecycle
        ? "Keep acquisition and cleanup in the same operation."
        : "Separate independent decisions and give each transition one owner.",
      completion: lifecycle
        ? "Success, failure and interruption release the same resources."
        : "Changing a decision requires editing only its owner.",
      counterevidence: ["A single explicit state machine may need many branches."],
      families: reasons,
      consequence: false,
      severity: op.maxDecisionDepth + op.conditionalSteps,
    });
  }
  return candidates;
}
