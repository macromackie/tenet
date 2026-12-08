/** Runs candidate checks on every case with fail-fast repeats and skips bug cases when every check false-alarms. */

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
type RunSingleRoundInput = Omit<RunCandidatesInput, 'cases'> & { readonly exam: Case };
type RunCaseRoundsInput = RunSingleRoundInput;
type ReadSurvivorsInput = { readonly checks: readonly CheckEntry[]; readonly holdsRuns: readonly CaseRuns[] };
type OrderRunsInput = { readonly caseRuns: readonly CaseRuns[]; readonly cases: readonly Case[] };

const REMAINING_ROUNDS = EXAM_REPEATS - 1;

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

/** Runs one round of the given checks on one case, on a blind view. */
async function runSingleRound({ checks, clause, exam, root, runChecks }: RunSingleRoundInput): Promise<readonly PairedRun[]> {
  const blind = buildBlindCase({ case: exam });
  const runs = await runChecks({ checks, tree: { case: blind, root } });

  return matchRuns({ checks, clause, runs });
}

/** Runs `REMAINING_ROUNDS` additional rounds of the surviving checks in parallel on one case. */
async function runExtraRounds(input: RunSingleRoundInput): Promise<readonly (readonly PairedRun[])[]> {
  const repeats = [...Array.from({ length: REMAINING_ROUNDS }).keys()];
  const running = Effect.forEach(repeats, () => Effect.promise(async () => await runSingleRound(input)), { concurrency: REMAINING_ROUNDS });

  return await Effect.runPromise(running);
}

/**
 * Runs round 1 on a `holds` case, then repeats rounds 2..N only for checks that held in round 1.
 * Any check that already failed round 1 is a false alarm and skips the extra rounds.
 */
async function runHoldsCase(input: RunCaseRoundsInput): Promise<CaseRuns> {
  const first = await runSingleRound(input);
  const passing = first.filter((paired) => paired.run.result === 'holds').map((paired) => paired.check);

  if (passing.length === 0) {
    return { case: input.exam, rounds: [first] };
  }

  const extra = await runExtraRounds({ ...input, checks: passing });

  return { case: input.exam, rounds: [first, ...extra] };
}

/**
 * Runs round 1 on a `violated` (bug) case, then repeats rounds 2..N only if at least one surviving check caught it.
 * If no check caught the bug in round 1, the clause already fails this case and skips the extra rounds.
 */
async function runBugCase(input: RunCaseRoundsInput): Promise<CaseRuns> {
  if (input.checks.length === 0) {
    return { case: input.exam, rounds: [] };
  }

  const first = await runSingleRound(input);
  const caught = first.some((paired) => paired.run.result === 'violated');

  if (!caught) {
    return { case: input.exam, rounds: [first] };
  }

  const extra = await runExtraRounds(input);

  return { case: input.exam, rounds: [first, ...extra] };
}

type HasHeldCaseInput = { readonly check: CheckEntry; readonly rounds: CaseRuns['rounds'] };

function hasHeldCase({ check, rounds }: HasHeldCaseInput): boolean {
  const own = rounds.flatMap((round) => round.filter((paired) => paired.check === check));

  return own.length === EXAM_REPEATS && own.every((paired) => paired.run.result === 'holds');
}

/** Checks that returned `holds` on every round of every `holds` case. */
function readSurvivors({ checks, holdsRuns }: ReadSurvivorsInput): readonly CheckEntry[] {
  return checks.filter((check) => holdsRuns.every(({ rounds }) => hasHeldCase({ check, rounds })));
}

type RunCaseGroupInput = {
  readonly cases: readonly Case[];
  readonly runCase: (exam: Case) => Promise<CaseRuns>;
};

/** Runs every case in one group in parallel, preserving group order. */
async function runCaseGroup({ cases, runCase }: RunCaseGroupInput): Promise<readonly CaseRuns[]> {
  if (cases.length === 0) {
    return [];
  }

  const running = Effect.forEach(cases, (exam) => Effect.promise(async () => await runCase(exam)), { concurrency: cases.length });

  return await Effect.runPromise(running);
}

/** Restores `CaseRuns` to the caller's exact case order. */
function orderRuns({ caseRuns, cases }: OrderRunsInput): readonly CaseRuns[] {
  const pairs = caseRuns.map((entry) => [entry.case, entry] as const);
  const indexedRuns = new Map<Case, CaseRuns>(pairs);

  return cases.map((exam) => indexedRuns.get(exam) ?? { case: exam, rounds: [] });
}

/**
 * Runs candidate checks on `holds` cases first, failing fast on round 1 false alarms, then runs `violated` (bug) cases
 * only for surviving checks, failing fast when round 1 misses the bug. Passing checks still run all `EXAM_REPEATS`
 * rounds on every case.
 */
export async function runCandidates({ cases, checks, ...rest }: RunCandidatesInput): Promise<readonly CaseRuns[]> {
  if (checks.length === 0) {
    return cases.map((exam) => ({ case: exam, rounds: [] }));
  }

  async function runOneHolds(exam: Case): Promise<CaseRuns> {
    return await runHoldsCase({ ...rest, checks, exam });
  }

  const holdsCases = cases.filter((exam) => exam.expected === 'holds');
  const bugCases = cases.filter((exam) => exam.expected !== 'holds');
  const holdsRuns = await runCaseGroup({ cases: holdsCases, runCase: runOneHolds });
  const survivors = readSurvivors({ checks, holdsRuns });

  async function runOneBug(exam: Case): Promise<CaseRuns> {
    return await runBugCase({ ...rest, checks: survivors, exam });
  }

  const bugRuns = await runCaseGroup({ cases: bugCases, runCase: runOneBug });

  return orderRuns({ caseRuns: [...holdsRuns, ...bugRuns], cases });
}
