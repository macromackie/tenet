/** The part of the second reader's prompt that shows the evidence of one candidate bug. */

import { Option } from 'effect';
import type { Candidate, Failure, SuiteReport } from '../protocol/index.mts';

/** Input of `buildEvidenceLines`. */
type BuildEvidenceLinesInput = { readonly candidate: Candidate };

type DescribeFailureInput = { readonly failure: Failure };

type DescribeSuiteInput = { readonly suite: Option.Option<SuiteReport> };

function describeFailure({ failure }: DescribeFailureInput): readonly string[] {
  if (failure.by === 'check') {
    const command = JSON.stringify(failure.run);

    return [`A listed check failed. It ran ${command} and printed:`, failure.output];
  }

  return ['The keeper read the code and said the clause is violated, because:', failure.why];
}

function describeSuite({ suite }: DescribeSuiteInput): readonly string[] {
  if (Option.isNone(suite)) {
    return ['No fixed suite is configured for this project.'];
  }

  if (suite.value.hasPassed) {
    return ['The fixed suite passed. It printed:', suite.value.output];
  }

  return ['The fixed suite failed. It printed:', suite.value.output];
}

/** Lists the findings, each failure that reported the violation, and what the fixed suite said, if one is configured. */
export function buildEvidenceLines({ candidate }: BuildEvidenceLinesInput): readonly string[] {
  const findings = candidate.findings.map((finding) => `- ${JSON.stringify(finding)}`);
  const failures = candidate.failures.flatMap((failure) => [...describeFailure({ failure }), '']);
  const configured = Option.fromUndefinedOr(candidate.suite);
  const suite = describeSuite({ suite: configured });

  return ['Findings (paths from the project root, lines from 1):', ...findings, '', ...failures, ...suite];
}
