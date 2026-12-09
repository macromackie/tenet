/** The six step ports of an `improve` round, on the job's keepers, examiner, lead and gate. */
import { Option, Result } from 'effect';
import type {
  FindCandidatesInput,
  FoundCandidate,
  GradeClausesInput,
  ImproveSteps,
  JudgeCandidateInput,
  JudgeStepOutcome,
  UpdateClausesInput,
  WriteContractInput,
} from '../../../lead/index.mts';
import type { Contract, RunIsolated, Settings, SuiteReport } from '../../../protocol/index.mts';
import { runSuite } from '../../../runner/index.mts';
import { buildPatchBugs } from './build-patch-bugs.mts';
import { findLoopCandidates } from './find-loop-candidates.mts';
import { judgeLoopCandidate } from './judge-loop-candidate.mts';
import type { LoopContext } from './loop-context.mts';
import { writeLoopChecks } from './write-loop-checks.mts';
import { writeLoopContract } from './write-loop-contract.mts';

/** Input of `openTodaySuite`. */
type OpenTodaySuiteInput = { readonly root: string; readonly runIsolated: RunIsolated; readonly settings: Settings };

type TodaySuite = {
  readonly clearSuite: () => void;
  readonly readSuite: () => Promise<Option.Option<SuiteReport>>;
};

/**
 * Returns a cached reader of the fixed suite's result on today's code, plus `invalidate` to refresh after a patch
 * lands on disk. Without a suite the reader gives none.
 */
function openTodaySuite({ root, runIsolated, settings }: OpenTodaySuiteInput): TodaySuite {
  const suite = Option.fromUndefinedOr(settings.fixed?.suite);
  const suiteRuns = new Map<string, Promise<Option.Option<SuiteReport>>>();

  async function runTodaySuite(): Promise<Option.Option<SuiteReport>> {
    if (Option.isNone(suite)) {
      return Option.none();
    }

    const ended = await runSuite({ root, runIsolated, suite: suite.value });

    return Option.some({ hasPassed: ended.hasPassed, output: ended.output });
  }

  async function readSuite(): Promise<Option.Option<SuiteReport>> {
    const known = suiteRuns.get(root) ?? runTodaySuite();

    suiteRuns.set(root, known);

    return await known;
  }

  function clearSuite(): void {
    suiteRuns.delete(root);
  }

  return { clearSuite, readSuite };
}

/** Input of `buildImproveSteps`. The fixed suite's reader is opened here. */
type BuildImproveStepsInput = { readonly context: Omit<LoopContext, 'readSuite'>; readonly pieceCount: number };

/**
 * Builds the six step ports of an `improve` round: draft/maintain, sharpen/examine, grade, find, judge, and fix.
 */
export function buildImproveSteps(input: BuildImproveStepsInput): ImproveSteps {
  const { ports, state } = input.context;
  const todaySuite = openTodaySuite({ root: ports.root, runIsolated: ports.runIsolated, settings: ports.settings });
  const context = { ...input.context, readSuite: todaySuite.readSuite };
  const progress = { finished: 0 };

  async function findCandidates({ clauses, contract }: FindCandidatesInput): Promise<Result.Result<readonly FoundCandidate[], string>> {
    return await findLoopCandidates({ clauses, context, contract });
  }

  async function gradeClauses({ contract }: GradeClausesInput): Promise<Result.Result<readonly string[], string>> {
    const ids = state.listPassed({ contract });
    const passed = Result.succeed(ids);

    return await Promise.resolve(passed);
  }

  async function judgeOne({ candidate }: JudgeCandidateInput): Promise<Result.Result<JudgeStepOutcome, string>> {
    return await judgeLoopCandidate({ candidate, context });
  }

  async function updateClauses({ contract }: UpdateClausesInput): Promise<Result.Result<Contract, string>> {
    const hasMorePieces = progress.finished + 1 < input.pieceCount;
    const result = await writeLoopChecks({ context, contract, hasMorePieces });

    progress.finished += 1;

    return result;
  }

  async function writeContract({ piece }: WriteContractInput): Promise<Result.Result<Contract, string>> {
    const result = await writeLoopContract({ context, piece });

    if (Result.isFailure(result)) {
      progress.finished += 1;
    }

    return result;
  }

  return {
    findCandidates,
    gradeClauses,
    judgeCandidate: judgeOne,
    patchBugs: buildPatchBugs({ clearSuite: todaySuite.clearSuite, context }),
    updateClauses,
    writeContract,
  };
}
