import type { FunctionComplexity } from "../../graph/index.ts";

export type Candidate = FunctionComplexity & { path: string };

export function risky(fn: FunctionComplexity) {
  return (
    fn.maxDepth > 4 ||
    (fn.branches > 10 && fn.weightedNesting > 15) ||
    fn.broadCatches > 0 ||
    fn.messageSwitches > 0
  );
}

function compare(a: Candidate, b: Candidate) {
  return (
    b.weightedNesting - a.weightedNesting ||
    b.maxDepth - a.maxDepth ||
    b.branches - a.branches ||
    b.broadCatches - a.broadCatches ||
    b.messageSwitches - a.messageSwitches ||
    b.awaitsInBranches - a.awaitsInBranches ||
    a.path.localeCompare(b.path, "en") ||
    a.line - b.line
  );
}

function firstStep(fn: Candidate) {
  if (fn.messageSwitches)
    return "Extract an error classifier that checks a stable code or tag before matching messages.";
  if (fn.broadCatches)
    return "Extract a guard for the expected error and propagate unexpected failures.";
  if (fn.awaitsInBranches)
    return "Extract the branch decision into a pure predicate and keep awaits in their current order.";
  return "Extract the innermost condition into a named predicate and preserve evaluation order.";
}

function count(value: number, singular: string, plural = singular + "s") {
  return value + " " + (value === 1 ? singular : plural);
}

export function ranked(candidates: Candidate[]) {
  return candidates.sort(compare).map((fn, index) => {
    const { path, name, line, lines, branches, maxDepth, awaits, broadCatches, messageSwitches } =
      fn;
    const location = path + ":" + line;
    const counts = [
      count(lines, "line"),
      count(fn.markupLines, "JSX line"),
      count(branches, "branch", "branches"),
      "depth " + maxDepth,
      count(awaits, "await"),
      count(broadCatches, "broad catch", "broad catches"),
      count(messageSwitches, "message check"),
    ];
    return {
      kind: "example",
      mechanism: "complexity",
      subject: path,
      summary: `Review ${name} at ${location} (complexity rank ${index + 1}). ${firstStep(fn)}`,
      detail: counts.join(", ") + ".",
      evidence: [location, name],
    };
  });
}
