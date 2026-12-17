import { Effect } from "effect";
import type * as C from "../contracts/index.ts";
import { checks } from "./builtins.ts";
import { discoveries } from "./example-scope.ts";
import type { Inspection, Check } from "./inspection.ts";
import { invalid, toolsError } from "./errors.ts";
import { regressions, type Comparison } from "./regressions.ts";

function replay(check: Inspection, proof: Inspection) {
  const status = proof.disposition();
  for (const gap of proof.gaps) {
    if (status === "deterministic-limitation") check.limitation(gap);
    else if (status === "invalid") check.reject(gap);
    else check.gaps.add(gap);
  }
  for (const [diagnostic, keys] of proof.identities) check.identities.set(diagnostic, keys);
  for (const failure of proof.failures) check.failures.push(failure);
  return Effect.void;
}

export const embedded = Effect.fn("tenet.tools.embedded")(function* ({
  view,
  rule,
  subjects,
  changes,
  problem,
  prior,
}: {
  view: C.View;
  rule: C.Rule;
  subjects: readonly C.Subject[];
  changes: readonly C.PolicyChange[];
  problem: string | null;
  prior: Comparison | null;
}) {
  const builtin = checks.get(rule.clause);
  if (!builtin) return yield* invalid("No embedded check " + rule.clause);
  const { inspect: run, paired } = builtin;
  const task = discoveries.get(view.graph)?.get(view.policy);
  const evidence = task ? yield* task : undefined;
  const proof = evidence ? yield* evidence.observe(rule.clause) : undefined;
  const batch = ["file", "symbol", "package"].includes(rule.domain);
  const inspected = new Map<string, Inspection>();
  const inspect: Check = (check) => {
    if (check.ctx !== view) return run(check);
    if (proof) return replay(check, proof);
    if (evidence && batch && !problem) inspected.set(check.item.id, check);
    return run(check);
  };
  const result = yield* regressions({ view, subjects, rule, inspect, changes }, prior, paired);
  if (result.gaps.length && inspected.size) evidence?.local.set(rule.clause, inspected);
  return finish(result, problem);
}, Effect.mapError(toolsError));
function finish(
  result: import("./receipt.ts").Evidence,
  problem: string | null,
): import("./receipt.ts").Outcome {
  const gaps = problem ? [...new Set([...result.gaps, problem])] : result.gaps;
  const disposition = problem
    ? ("missing-prerequisite" as const)
    : (result.disposition ?? "invalid");
  return { ...result, gaps, disposition, exit: null, stdout: null, stderr: null };
}
