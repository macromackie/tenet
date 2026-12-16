import { Effect } from "effect";
import { fingerprint } from "../../snapshot/index.ts";
import { automation, testImpact } from "../../contracts/index.ts";
import type { RegressionCheck } from "../inspection.ts";

const consequence = "A required verification can be bypassed while the runner reports success.";
export const testIntegrity: RegressionCheck = {
  inspect: Effect.fnUntraced(function* (check) {
    const { tests, active, runs } = yield* automation(check.ctx);

    for (const path of active) {
      const facts = tests.get(path) ?? [];
      for (const test of facts) {
        if (test.control)
          check.fail(
            test.at,
            "Runner control ." + test.control,
            consequence,
            fingerprint([test.name, test.control]),
          );
        for (const { at, reason } of test.violations)
          check.fail(at, reason, consequence, fingerprint([test.name, reason]));
      }
    }
    for (const run of runs) {
      if (run.focus) check.fail(run.at, "Focused test runner", consequence, "focus:" + run.at.path);
      if (run.suppressed)
        check.fail(run.at, "Test exit status ignored", consequence, "status:" + run.at.path);
    }
  }),
  paired: Effect.fnUntraced(function* (check, prior) {
    const delta = yield* testImpact(prior.base, check.ctx, prior.changes);
    // A gap for one runner must not erase proven regressions in other suites.
    for (const gap of delta.gaps) check.gaps.add(gap);
    if (delta.gaps.length) return;
    for (const path of delta.omitted)
      check.fail(path, "Runner no longer selects " + path, consequence, "omitted:" + path);
  }),
};
