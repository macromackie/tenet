/** The six step ports of an `improve` round, on the job's keepers, examiner, lead and gate. */
import { Option, Result } from 'effect';
import { createLimiter } from '../../../agent/index.mts';
import {
  composeContract,
  type FindCandidatesInput,
  type FixReport,
  type FoundCandidate,
  type GradeClausesInput,
  type ImproveSteps,
  judgeCandidate,
  type JudgeCandidateInput,
  type JudgeStepOutcome,
  type KindPiece,
  type LoopPiece,
  type PatchBugsInput,
  settleVerdict,
  type UpdateClausesInput,
  type WriteContractInput,
} from '../../../lead/index.mts';
import type { Contract, DraftClause, RunIsolated, Settings, SuiteReport } from '../../../protocol/index.mts';
import { runSuite } from '../../../runner/index.mts';
import { repairTargets } from '../repair-targets.mts';
import { findLoopCandidates } from './find-loop-candidates.mts';
import type { LoopContext } from './loop-context.mts';
import { updateLoopContract } from './update-loop-contract.mts';
import { writeLoopChecks } from './write-loop-checks.mts';

/** Input of `openTodaySuite`. */
type OpenTodaySuiteInput = { readonly root: string; readonly runIsolated: RunIsolated; readonly settings: Settings };

/**
 * Returns a reader of the fixed suite's result on today's code. The suite runs in the sandbox on the first read and
 * never again, because the job never changes project source. Without a suite the reader gives none.
 */
function openTodaySuite({ root, runIsolated, settings }: OpenTodaySuiteInput): () => Promise<Option.Option<SuiteReport>> {
  const suite = Option.fromUndefinedOr(settings.fixed?.suite);
  const suiteRuns = new Map<string, Promise<Option.Option<SuiteReport>>>();

  async function runTodaySuite(): Promise<Option.Option<SuiteReport>> {
    if (Option.isNone(suite)) {
      return Option.none();
    }

    const ended = await runSuite({ root, runIsolated, suite: suite.value });

    return Option.some({ hasPassed: ended.hasPassed, output: ended.output });
  }

  return async function readSuite(): Promise<Option.Option<SuiteReport>> {
    const known = suiteRuns.get(root) ?? runTodaySuite();

    suiteRuns.set(root, known);

    return await known;
  };
}

/** Input of `composeSurveyed`. */
type ComposeSurveyedInput = { readonly context: LoopContext; readonly surveyed: KindPiece };

/** Drafts the contract of a surveyed piece with the run's contracts in view, and appoints its keeper. */
async function composeSurveyed({ context, surveyed }: ComposeSurveyedInput): Promise<Result.Result<Contract, string>> {
  const { files, home, lead, state } = context;
  const required = Option.none<DraftClause>();
  const piece = { files: surveyed.files, imports: surveyed.imports, kind: Option.some(surveyed.kind), path: surveyed.path };
  const contracts = state.listContracts();
  const outcome = await composeContract({ ...lead, contracts, drafted: [], files, home, piece, required });

  if ('failed' in outcome) {
    return Result.fail(outcome.failed.message);
  }

  state.saveContract(outcome.composed.contract);

  return Result.succeed(outcome.composed.contract);
}

/** Input of `writeLoopContract`. */
type WriteLoopContractInput = { readonly context: LoopContext; readonly piece: LoopPiece };

/** Keeps and maintains an existing contract, or drafts one for a surveyed piece with no contract. */
async function writeLoopContract({ context, piece }: WriteLoopContractInput): Promise<Result.Result<Contract, string>> {
  if (Option.isSome(piece.contract)) {
    const kept = context.state.readContract(piece.contract.value);
    const maintained = await updateLoopContract({ context, contract: kept });

    return Result.succeed(maintained);
  }

  const surveyed = context.order.find((one) => one.path === piece.path);

  if (surveyed === undefined) {
    const message = `the survey sorted no piece at ${JSON.stringify(piece.path)}`;

    return Result.fail(message);
  }

  return await composeSurveyed({ context, surveyed });
}

/** Input of `judgeLoopCandidate`. */
type JudgeLoopCandidateInput = { readonly candidate: FoundCandidate; readonly context: LoopContext };

/** Asks the examiner as the second reader about the candidate and settles its verdict. */
async function judgeLoopCandidate({ candidate, context }: JudgeLoopCandidateInput): Promise<Result.Result<JudgeStepOutcome, string>> {
  const { lead, ports, state } = context;
  const suite = await context.readSuite();
  const judgment = await judgeCandidate({ candidate, judge: state.models.examiner.judge, suite });
  const settled = await settleVerdict({ candidate, emit: ports.emit, judgment, model: lead.model, read: ports.lead.read, runAgent: lead.runAgent });

  return Result.succeed({ shouldFix: settled.shouldFix });
}

/** Input of `buildImproveSteps`. The fixed suite's reader is opened here. */
type BuildImproveStepsInput = { readonly context: Omit<LoopContext, 'readSuite'>; readonly pieceCount: number };

type BuildPatchBugsInput = { readonly context: LoopContext };

/** Serializes working-tree patch application across parallel piece rounds. */
function buildPatchBugs({ context }: BuildPatchBugsInput): ImproveSteps['patchBugs'] {
  const fixLane = createLimiter({ maxJobs: 1 });

  return async function patchBugs({ targets }: PatchBugsInput): Promise<Result.Result<FixReport, string>> {
    async function runPatch(): Promise<Result.Result<FixReport, string>> {
      const contracts = context.state.listContracts();
      const report = await repairTargets({ contracts, models: context.state.models, ports: context.ports, targets });

      return Result.succeed(report);
    }

    return await fixLane.run({ runTask: runPatch });
  };
}

/**
 * Builds the six step ports of an `improve` round: draft/maintain, sharpen/examine, grade, find, judge, and fix.
 */
export function buildImproveSteps(input: BuildImproveStepsInput): ImproveSteps {
  const { ports, state } = input.context;
  const context = { ...input.context, readSuite: openTodaySuite({ root: ports.root, runIsolated: ports.runIsolated, settings: ports.settings }) };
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
    return await writeLoopContract({ context, piece });
  }

  return { findCandidates, gradeClauses, judgeCandidate: judgeOne, patchBugs: buildPatchBugs({ context }), updateClauses, writeContract };
}
