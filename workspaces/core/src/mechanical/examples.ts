import { posix } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Effect } from "effect";
import type { SandboxService } from "../sandbox/index.ts";
import type * as C from "../contracts/index.ts";
import { examplePrerequisites } from "../contracts/index.ts";
import type * as E from "../evidence/index.ts";
import { unverified } from "./assess.ts";
import type { Subject } from "./targets.ts";

export function isExample(item: C.Obligation) {
  return item.binding.kind === "embedded" && item.clause === "universal@1#canonical-examples";
}

function isolated(structural: E.ObligationAssessment, path: string) {
  if (structural.outcome !== "holds") return false;
  const { support } = structural.proof.trace.value;
  return (
    !!support &&
    typeof support === "object" &&
    "noRuntimeImports" in support &&
    support.noRuntimeImports === path
  );
}

function unrelated(
  candidate: C.Obligation,
  result: E.ObligationAssessment,
  path: string,
  structural: E.ObligationAssessment,
) {
  // Without an outgoing runtime edge this example cannot join a cycle, even if another file has gaps.
  if (candidate.scope === "discovery" && candidate.clause === "universal@1#acyclic-components")
    return result.outcome === "unverified" && isolated(structural, path);
  if (candidate.scope !== "repository" || result.outcome !== "violated") return false;
  const { failures, gap } = result.proof.trace.value;
  return (
    !gap &&
    failures.length > 0 &&
    failures.every(
      (d) =>
        d.path !== "." && path !== d.path && !path.startsWith(d.path.replace(/\/$/u, "") + "/"),
    )
  );
}

export const prerequisites = Effect.fnUntraced(function* (
  { item, policy }: Subject,
  project: C.Project,
  structural: E.ObligationAssessment,
  completed: ReadonlyMap<string, E.ObligationAssessment>,
  supplement: (
    candidate: C.Obligation,
  ) => Effect.Effect<E.ObligationAssessment | undefined, never, SandboxService>,
) {
  const contract = policy.contracts.find((c) => c.id === item.subject);
  if (!contract?.example) return [];
  const path = posix.join(contract.root, contract.example);
  const required = yield* examplePrerequisites(project, contract, item.cell);
  const checks = [];
  for (const candidate of required) {
    let result = completed.get(candidate.id) ?? (yield* supplement(candidate));
    if (!result)
      result = unverified(
        candidate.id,
        "Missing prerequisite for " + path + " — " + candidate.subject,
      );
    if ("proof" in result && !isDeepStrictEqual(result.proof.obligation, candidate))
      result = unverified(candidate.id, "Mismatched prerequisite for " + path);
    if (unrelated(candidate, result, path, structural)) continue;
    checks.push({ name: candidate.clause, result });
  }
  if (!checks.length)
    checks.push({
      name: path,
      result: unverified(item.id, "No mechanical prerequisites for " + path),
    });
  return checks;
});
