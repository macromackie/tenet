import { Effect } from "effect";
import type { View, PolicyChange, Subject, Rule } from "../contracts/index.ts";
import { regressions, type Comparison } from "./regressions.ts";
import { namedArguments, namedOptions } from "./typescript/arguments.ts";
import { functionForm } from "./typescript/function-form.ts";
import { filenameGrammar } from "./typescript/filename.ts";
import { assertionContainment } from "./typescript/assertions.ts";
import { typedFailures } from "./typescript/failures.ts";
import { folderDag, publicEntries } from "./universal/folders.ts";
import { zeroJunk } from "./universal/zero-junk.ts";
import { hazardDiscovery } from "./universal/hazard-discovery.ts";
import { verifiableEnforcement } from "./universal/enforcement.ts";
import { canonicalExampleCoverage } from "./universal/example-coverage.ts";
import { type Check } from "./inspection.ts";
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
  ["typescript@2#named-arguments", namedArguments],
  ["typescript@2#named-options", namedOptions],
  ["typescript@2#function-form", functionForm],
  ["typescript@2#filename-grammar", filenameGrammar],
  ["typescript@2#assertion-containment", assertionContainment],
  ["typescript@2#typed-failures", typedFailures],
  ["universal@2#folder-dag", folderDag],
  ["universal@2#public-entries", publicEntries],
  ["universal@2#zero-junk", zeroJunk],
  ["universal@2#hazard-discovery", hazardDiscovery],
  ["universal@2#verifiable-enforcement", verifiableEnforcement],
  ["universal@2#canonical-example-coverage", canonicalExampleCoverage],
  ["python@1#package-boundaries", packageBoundaries],
  ["rust@1#unsafe-containment", unsafeContainment],
]);

export const embedded = Effect.fn("tenet.tools.embedded")(function* ({
  view,
  rule,
  subjects,
  changes,
  problem,
  prior,
}: {
  view: View;
  rule: Rule;
  subjects: readonly Subject[];
  changes: readonly PolicyChange[];
  problem: string | null;
  prior: Comparison | null;
}) {
  const inspect = checks.get(rule.clause);
  if (!inspect) return yield* invalid("No embedded check " + rule.clause);
  const result = yield* regressions({ view, subjects, rule, inspect, changes }, prior);
  const gaps = problem ? [...new Set([...result.gaps, problem])] : result.gaps;
  return { ...result, gaps, exit: null, stdout: null, stderr: null };
}, Effect.mapError(toolsError));
