/** Runs every candidate check of a clause three times on every case. */

import { Effect, Option } from 'effect';
import { buildBlindCase, type Case, type CheckEntry, type CheckRun } from '../protocol/index.mts';
import { EXAM_REPEATS, MISSING_RUN_OUTPUT } from './constants.mts';
import type { CaseRuns, PairedRun, RunClauseChecks } from './types.mts';

/** Input of `runCandidates`. */
type RunCandidatesInput = {
  readonly cases: readonly Case[];
  readonly checks: readonly CheckEntry[];
  readonly clause: string;
  readonly root: string;
  readonly runChecks: RunClauseChecks;
};

type MatchRunsInput = { readonly checks: readonly CheckEntry[]; readonly clause: string; readonly runs: readonly CheckRun[] };

type BuildMissingRunInput = { readonly check: CheckEntry; readonly clause: string };

type RunRoundsInput = Omit<RunCandidatesInput, 'cases'> & { readonly exam: Case };

function buildMissingRun({ check, clause }: BuildMissingRunInput): CheckRun {
  return { clause, exit: null, findings: [], ms: 0, output: MISSING_RUN_OUTPUT, result: 'error', run: check.run };
}

/** Pairs each check with the run in the same position. A run the runner left out counts as an error. */
function matchRuns({ checks, clause, runs }: MatchRunsInput): readonly PairedRun[] {
  return [...checks.entries()].map(([index, check]) => {
    const at = runs.at(index);
    const found = Option.fromNullishOr(at);
    const run = Option.getOrElse(found, () => buildMissingRun({ check, clause }));

    return { check, run };
  });
}

/** Asks for all `EXAM_REPEATS` rounds of all checks on one case at once, on a view that carries only what the case changes. */
async function runRounds({ checks, clause, exam, root, runChecks }: RunRoundsInput): Promise<readonly (readonly PairedRun[])[]> {
  const blind = buildBlindCase({ case: exam });
  const tree = { case: blind, root };

  async function runRound(): Promise<readonly PairedRun[]> {
    const runs = await runChecks({ checks, tree });

    return matchRuns({ checks, clause, runs });
  }

  const repeats = [...Array.from({ length: EXAM_REPEATS }).keys()];
  const rounds = Effect.forEach(repeats, () => Effect.promise(async () => await runRound()), { concurrency: EXAM_REPEATS });

  return await Effect.runPromise(rounds);
}

/**
 * Runs all candidate checks three times on each case, and pairs every run with its check. Every round of every case is
 * asked for at once: the runner runs the checks of one contract one after another, so they queue there in order, and
 * no reading waits on a check of another clause that was asked for later.
 */
export async function runCandidates({ cases, ...rest }: RunCandidatesInput): Promise<readonly CaseRuns[]> {
  async function runCase(exam: Case): Promise<CaseRuns> {
    const rounds = await runRounds({ ...rest, exam });

    return { case: exam, rounds };
  }

  const running = Effect.forEach(cases, (exam) => Effect.promise(async () => await runCase(exam)), { concurrency: cases.length });

  return await Effect.runPromise(running);
}
