import { Effect } from "effect";
import type { View, PolicyChange, Subject } from "../contracts/index.ts";
import { standards } from "./catalog.ts";
import { coverage } from "./coverage.ts";
import { Inspection, type Check } from "./inspection.ts";
import { topology } from "./universal/topology.ts";
import { components, fileCeiling, functionCeiling } from "./universal/rules.ts";
import { hazards } from "./universal/hazards.ts";
import { authority } from "./universal/authority.ts";
import { orphans } from "./universal/orphans.ts";
import { examples } from "./universal/examples.ts";
import { explicitExports, strictConfig } from "./typescript/rules.ts";
import { packageBoundaries } from "./python/rules.ts";
import { unsafeContainment } from "./rust/rules.ts";
import { invalid, toolsError } from "./errors.ts";
const checks = new Map<string, Check>([
  ["universal@1#module-dag", topology],
  ["universal@1#acyclic-components", components],
  ["universal@1#file-ceiling", fileCeiling],
  ["universal@1#function-ceiling", functionCeiling],
  ["universal@1#hazard-containment", hazards],
  ["universal@1#canonical-examples", examples],
  ["universal@1#no-orphan-helpers", orphans],
  ["universal@1#policy-authority", authority],
  ["typescript@1#explicit-exports", explicitExports],
  ["typescript@1#strict-tsconfig", strictConfig],
  ["python@1#package-boundaries", packageBoundaries],
  ["rust@1#unsafe-containment", unsafeContainment],
]);

export const embedded = Effect.fn("tenet.tools.embedded")(function* (
  view: View,
  name: string,
  subjects: readonly Subject[],
  changes: readonly PolicyChange[],
  problem: string | null,
) {
  const inspect = checks.get(name);
  const rule = standards.flatMap((s) => s.rules).find((r) => r.clause === name);
  if (!inspect || !rule) return yield* invalid("No embedded check " + name);
  const observations = [];
  for (const item of subjects) {
    const check = new Inspection(view, item, rule, changes);
    yield* inspect(check).pipe(Effect.catch((e) => Effect.sync(() => check.gaps.add(e.message))));
    observations.push(check.result());
  }
  const result = coverage(
    subjects.map((m) => m.id),
    observations,
  );
  const gaps = problem ? [...new Set([...result.gaps, problem])] : result.gaps;
  return { ...result, gaps, exit: null, stdout: null, stderr: null };
}, Effect.mapError(toolsError));
