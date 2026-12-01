/** The six step ports of an `improve` round, on the job's keepers, examiner, lead and gate. */
import { Result } from 'effect';
import type {
  FindCandidatesInput,
  FixReport,
  FoundCandidate,
  GradeClausesInput,
  ImproveSteps,
  JudgeCandidateInput,
  JudgeStepOutcome,
  PatchBugsInput,
  UpdateClausesInput,
  WriteContractInput,
} from '../../../lead/index.mts';
import type { Contract } from '../../../protocol/index.mts';
import { repairTargets } from '../repair-targets.mts';
import { findLoopCandidates } from './find-loop-candidates.mts';
import { judgeLoopCandidate } from './judge-loop-candidate.mts';
import type { LoopContext } from './loop-context.mts';
import { openTodaySuite } from './open-today-suite.mts';
import { writeLoopChecks } from './write-loop-checks.mts';
import { writeLoopContract } from './write-loop-contract.mts';

/** Input of `buildImproveSteps`. The fixed suite's reader is opened here. */
type BuildImproveStepsInput = { readonly context: Omit<LoopContext, 'readSuite'> };

/** Input of `judgeOne`: the input of the judge step, `judgeCandidate`. */
type JudgeOneInput = JudgeCandidateInput;

/**
 * Builds the steps. The sharpen step has the keeper write faster checks for its weak clauses and the gate examine
 * them in the same pass, and the examine step returns the clauses whose newest exam passed. The find step adds the lead's shadow
 * rewrites to the clauses violated today. The fix step runs the lead's fix loop on the confirmed bugs with every
 * contract's keeper and the fixed suite, which emits a `patch` event per kept fix.
 */
export function buildImproveSteps(input: BuildImproveStepsInput): ImproveSteps {
  const { ports, state } = input.context;
  const readSuite = openTodaySuite({ root: ports.root, runIsolated: ports.runIsolated, settings: ports.settings });
  const context = { ...input.context, readSuite };

  async function findCandidates({ clauses, contract }: FindCandidatesInput): Promise<Result.Result<readonly FoundCandidate[], string>> {
    return await findLoopCandidates({ clauses, context, contract });
  }

  async function gradeClauses({ contract }: GradeClausesInput): Promise<Result.Result<readonly string[], string>> {
    const ids = state.listPassed({ contract });
    const passed = Result.succeed(ids);

    return await Promise.resolve(passed);
  }

  async function judgeOne({ candidate }: JudgeOneInput): Promise<Result.Result<JudgeStepOutcome, string>> {
    return await judgeLoopCandidate({ candidate, context });
  }

  async function updateClauses({ contract }: UpdateClausesInput): Promise<Result.Result<Contract, string>> {
    return await writeLoopChecks({ context, contract });
  }

  async function patchBugs({ targets }: PatchBugsInput): Promise<Result.Result<FixReport, string>> {
    const contracts = state.listContracts();
    const report = await repairTargets({ contracts, models: state.models, ports, targets });

    return Result.succeed(report);
  }

  async function writeContract({ piece }: WriteContractInput): Promise<Result.Result<Contract, string>> {
    return await writeLoopContract({ context, piece });
  }

  return { findCandidates, gradeClauses, judgeCandidate: judgeOne, patchBugs, updateClauses, writeContract };
}
