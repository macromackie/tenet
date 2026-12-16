import * as C from "../contracts/index.ts";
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
import { topology } from "./universal/topology.ts";
import { components, fileCeiling, functionCeiling } from "./universal/rules.ts";
import { hazards } from "./universal/hazards.ts";
import { authority } from "./universal/authority.ts";
import { orphans } from "./universal/orphans.ts";
import { examples } from "./universal/examples.ts";
import { explicitExports, strictConfig } from "./typescript/rules.ts";
import { packageBoundaries } from "./python/rules.ts";
import { unsafeContainment } from "./rust/rules.ts";
import { testIntegrity } from "./universal/test-integrity.ts";
import { automationReachability } from "./universal/automation-reachability.ts";
import { automationChecks } from "./universal/automation-checks.ts";
import { verificationParity } from "./universal/verification-parity.ts";
import { stableFailureDispatch } from "./universal/stable-failure-dispatch.ts";
import type { RegressionCheck } from "./inspection.ts";

type Builtin = RegressionCheck & { regression?: boolean; example?: boolean };

export const checks: ReadonlyMap<string, Builtin> = new Map<string, Builtin>([
  ["universal@1#module-dag", { inspect: topology }],
  ["universal@1#acyclic-components", { inspect: components }],
  ["universal@1#file-ceiling", { inspect: fileCeiling }],
  ["universal@1#function-ceiling", { inspect: functionCeiling }],
  ["universal@1#hazard-containment", { inspect: hazards }],
  [C.exampleRule, { inspect: examples }],
  ["universal@1#no-orphan-helpers", { inspect: orphans }],
  ["universal@1#policy-authority", { inspect: authority }],
  ["typescript@1#explicit-exports", { inspect: explicitExports }],
  ["typescript@1#strict-tsconfig", { inspect: strictConfig }],
  ["typescript@2#named-arguments", { inspect: namedArguments, regression: true }],
  ["typescript@2#named-options", { inspect: namedOptions, regression: true }],
  ["typescript@2#function-form", { inspect: functionForm, regression: true }],
  ["typescript@2#filename-grammar", { inspect: filenameGrammar, regression: true }],
  ["typescript@2#assertion-containment", { inspect: assertionContainment, regression: true }],
  ["typescript@2#typed-failures", { inspect: typedFailures, regression: true }],
  ["universal@2#folder-dag", { inspect: folderDag, regression: true }],
  ["universal@2#public-entries", { inspect: publicEntries, regression: true }],
  ["universal@2#zero-junk", { inspect: zeroJunk, regression: true }],
  ["universal@2#hazard-discovery", { inspect: hazardDiscovery, regression: true }],
  ["universal@2#verifiable-enforcement", { inspect: verifiableEnforcement, regression: true }],
  [
    "universal@2#canonical-example-coverage",
    { inspect: canonicalExampleCoverage, regression: true },
  ],
  ["python@1#package-boundaries", { inspect: packageBoundaries }],
  ["rust@1#unsafe-containment", { inspect: unsafeContainment }],
  ["universal@3#test-integrity", { ...testIntegrity, regression: true, example: false }],
  [
    "universal@3#automation-reachability",
    { ...automationReachability, regression: true, example: false },
  ],
  ["universal@3#automation-checks", { ...automationChecks, regression: true, example: false }],
  ["universal@3#verification-parity", { ...verificationParity, regression: true, example: false }],
  [
    "universal@3#stable-failure-dispatch",
    { ...stableFailureDispatch, regression: true, example: false },
  ],
]);
