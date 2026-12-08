import { Option } from 'effect';
import type { CheckRun, Clause, Contract, Decision, Failure } from '../../protocol/index.mts';
import { trimOutput } from './trim-output.mts';
import type { FoundCandidate } from './types.mts';

/**
 * Input of `collectCandidates`: the decisions and listed check runs of today's code for one contract, as the keeper
 * and the runner produced them.
 */
type CollectCandidatesInput = {
  readonly contract: Contract;
  readonly decisions: readonly Decision[];
  readonly runs: readonly CheckRun[];
};

type ReadFoundInput = CollectCandidatesInput & { readonly clause: Clause };
type Found = Pick<FoundCandidate, 'failures' | 'findings' | 'source'>;

/** A failing check: its argv, and its output tail after a line with its exit code. */
function readCheckFailure(failing: CheckRun): Failure {
  const tail = trimOutput({ text: failing.output });
  const exit = JSON.stringify(failing.exit);

  return { by: 'check', output: `exit ${exit}\n${tail}`, run: failing.run };
}

/** A failing check makes the clause a candidate from `check`, and a reading that says `violated` one from `reading`. */
function readFound({ clause, decisions, runs }: ReadFoundInput): Option.Option<Found> {
  const failing = runs.find((run) => run.clause === clause.id && run.result === 'violated');
  const decision = decisions.find((found) => found.clause === clause.id);
  const explained = decision?.findings ?? [];

  if (failing !== undefined) {
    const failure = readCheckFailure(failing);

    return Option.some({ failures: [failure], findings: [...failing.findings, ...explained], source: 'check' });
  }

  if (decision?.state === 'violated') {
    return Option.some({ failures: [{ by: 'reading', why: decision.why }], findings: explained, source: 'reading' });
  }

  return Option.none();
}

/** The candidate of one clause, when it is violated today. */
function readClauseCandidate(input: ReadFoundInput): Option.Option<FoundCandidate> {
  const found = readFound(input);
  const { clause, contract } = input;

  return Option.map(found, (fields) => ({ ...fields, clause, contract, input: Option.none() }));
}

/**
 * Returns every clause of the contract that is violated on today's code, in document order. An observed clause that
 * fails is a candidate too, and nothing is emitted: the second reader decides what it is.
 */
export function collectCandidates(input: CollectCandidatesInput): readonly FoundCandidate[] {
  const found = input.contract.clauses.map((clause) => readClauseCandidate({ ...input, clause }));

  return found.flatMap((candidate) => Option.toArray(candidate));
}
