/** Sorts the cases of an exam into those the gate counts and those it rejects, and finds a stale case. */

import { Option } from 'effect';
import { buildBlindCase, type Case } from '../protocol/index.mts';
import { SUITE_FAILED_WHY, UNCHANGED_CASE_WHY } from './constants.mts';
import type { CaseStatus, InspectCase, RejectedCase, RunSuite, Screened } from './types.mts';

/** Input of `classifyCases`. */
type ReadVerdictsInput = {
  readonly cases: readonly Case[];
  readonly inspectCase: InspectCase;
  readonly root: string;
  readonly runSuite?: RunSuite;
};

type IsUnchangedCaseInput = {
  readonly case: Case;
  readonly root: string;
  readonly runSuite: Option.Option<RunSuite>;
  readonly status: CaseStatus;
};

type Verdict = { readonly case: Case; readonly rejection: Option.Option<string>; readonly status: CaseStatus };

/** The kinds of case whose edits must change a file. */
const CHANGING_KINDS: ReadonlySet<Case['kind']> = new Set(['bug', 'rewrite']);

/**
 * A bug or rewrite case that changes nothing examines nothing. A bug case with `edits: []` is the code as it is, a
 * violation present today, which is allowed.
 */
function isUnchangedCase({ case: exam, status }: IsUnchangedCaseInput): boolean {
  const edits = exam.edits ?? [];
  const isPresentBug = exam.kind === 'bug' && edits.length === 0;
  const isChanging = CHANGING_KINDS.has(exam.kind);

  return status === 'unchanged' && isChanging && !isPresentBug;
}

async function readRejection(input: IsUnchangedCaseInput): Promise<Option.Option<string>> {
  if (isUnchangedCase(input)) {
    return Option.some(UNCHANGED_CASE_WHY);
  }

  const { case: exam, root, runSuite, status } = input;

  if (exam.kind !== 'rewrite' || status === 'stale' || Option.isNone(runSuite)) {
    return Option.none();
  }

  const blind = buildBlindCase({ case: exam });
  const suite = await runSuite.value({ tree: { case: blind, root } });

  if (suite.hasPassed) {
    return Option.none();
  }

  return Option.some(`${SUITE_FAILED_WHY}: ${suite.output}`);
}

async function readVerdicts({ cases, inspectCase, root, runSuite: suite }: ReadVerdictsInput): Promise<readonly Verdict[]> {
  const runSuite = Option.fromUndefinedOr(suite);
  const verdicts: Verdict[] = [];

  for (const exam of cases) {
    // oxlint-disable-next-line no-await-in-loop -- Cases are inspected one at a time, so the sandbox runs one project copy at a time.
    const status = await inspectCase({ case: exam });
    // oxlint-disable-next-line no-await-in-loop -- Cases are inspected one at a time, so the sandbox runs one project copy at a time.
    const rejection = await readRejection({ case: exam, root, runSuite, status });

    verdicts.push({ case: exam, rejection, status });
  }

  return verdicts;
}

/**
 * Inspects every case. A stale case is reported, and voids the exam. A `bug` or `rewrite` case whose edits change
 * nothing and a `rewrite` case that fails the fixed suite are rejected and not counted.
 */
export async function classifyCases(input: ReadVerdictsInput): Promise<Screened> {
  const verdicts = await readVerdicts(input);
  const staleVerdict = verdicts.find((verdict) => verdict.status === 'stale');
  const staleFound = Option.fromNullishOr(staleVerdict);
  const stale = Option.map(staleFound, (verdict) => verdict.case);
  const counted = verdicts.filter((verdict) => verdict.status !== 'stale');
  const accepted = counted.filter((verdict) => Option.isNone(verdict.rejection)).map((verdict) => verdict.case);

  const rejected = verdicts.flatMap((verdict): readonly RejectedCase[] => {
    const named = Option.map(verdict.rejection, (why) => ({ name: verdict.case.name, why }));

    return Option.toArray(named);
  });

  return { accepted, rejected, stale };
}
