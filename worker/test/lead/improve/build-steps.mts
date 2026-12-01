/** Scripted steps of an improve round, which record every call and fail where a piece's plan says. */

import { Data, Result } from 'effect';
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
import { buildCandidate, buildLeadContract } from '../find/index.mts';

/** Where a piece's round goes wrong: the draft throws, the exam returns a failure, or the second judgment throws. */
export type Plan = 'fail_exam' | 'ok' | 'throw_draft' | 'throw_judge';

/** Input of `buildSteps`. `plans` maps a piece's path to its plan, `ok` by default. `controller` is aborted on each draft. */
export type BuildStepsInput = { readonly controller?: AbortController; readonly plans?: Readonly<Record<string, Plan>> };

/** The steps, and the calls they saw, as `<step> <path>`. */
export type ScriptedSteps = { readonly calls: readonly string[]; readonly steps: ImproveSteps };

type RecordCallInput = { readonly call: string };

type StepsInput = Required<BuildStepsInput> & { readonly recordCall: (input: RecordCallInput) => void };

type ContractSteps = Pick<ImproveSteps, 'gradeClauses' | 'updateClauses' | 'writeContract'>;

type BugSteps = Pick<ImproveSteps, 'findCandidates' | 'judgeCandidate' | 'patchBugs'>;

/** A step that crashed. */
class StepCrash extends Data.TaggedError('StepCrash')<{ readonly message: string }> {}

const CANDIDATE = buildCandidate({ source: { type: 'observed' } });
const UNUSED_CONTROLLER = new AbortController();

/** Input of `buildContractSteps`: the plans and the call recorder. */
type BuildContractStepsInput = StepsInput;

/** The draft, sharpen and examine steps. Each contract is named after its piece's path. */
function buildContractSteps({ controller, plans, recordCall }: BuildContractStepsInput): ContractSteps {
  async function writeContract({ piece }: WriteContractInput): Promise<Result.Result<Contract, string>> {
    recordCall({ call: `draft ${piece.path}` });
    controller.abort();

    if (plans[piece.path] === 'throw_draft') {
      throw new StepCrash({ message: 'the keeper crashed' });
    }

    const contract = buildLeadContract({ clauses: CANDIDATE.contract.clauses, governed: [piece.path], name: piece.path });
    const drafted = Result.succeed(contract);

    return await Promise.resolve(drafted);
  }

  async function updateClauses({ contract }: UpdateClausesInput): Promise<Result.Result<Contract, string>> {
    const sharpened = Result.succeed(contract);

    recordCall({ call: `sharpen ${contract.name}` });

    return await Promise.resolve(sharpened);
  }

  async function gradeClauses({ contract }: GradeClausesInput): Promise<Result.Result<readonly string[], string>> {
    const ids = contract.clauses.map((clause) => clause.id);
    const passed = Result.succeed(ids);
    const refused = Result.fail('the gate refused every check');

    recordCall({ call: `examine ${contract.name}` });

    if (plans[contract.name] === 'fail_exam') {
      return await Promise.resolve(refused);
    }

    return await Promise.resolve(passed);
  }

  return { gradeClauses, updateClauses, writeContract };
}

/** Input of `buildBugSteps`: the fields it reads of `StepsInput`. */
type BuildBugStepsInput = Omit<StepsInput, 'controller'>;

/** The find, judge and fix steps. Each round finds two candidates and the second reader confirms the first. */
function buildBugSteps({ plans, recordCall }: BuildBugStepsInput): BugSteps {
  const judged: string[] = [];

  async function findCandidates({ contract }: FindCandidatesInput): Promise<Result.Result<readonly FoundCandidate[], string>> {
    const candidate = { ...CANDIDATE, contract };
    const found = Result.succeed([candidate, candidate]);

    recordCall({ call: `find ${contract.name}` });

    return await Promise.resolve(found);
  }

  async function judgeCandidate({ candidate }: JudgeCandidateInput): Promise<Result.Result<JudgeStepOutcome, string>> {
    const { name } = candidate.contract;
    const isSecond = judged.includes(name);
    const settled = Result.succeed({ shouldFix: !isSecond });

    recordCall({ call: `judge ${name}` });
    judged.push(name);

    if (isSecond && plans[name] === 'throw_judge') {
      throw new StepCrash({ message: 'the second reader crashed' });
    }

    return await Promise.resolve(settled);
  }

  async function patchBugs({ targets }: PatchBugsInput): Promise<Result.Result<FixReport, string>> {
    const kept = targets.map((target) => ({ acceptedBy: [target.contract.name], covered: [], edits: [], summary: 'floor the refund', target }));
    const names = targets.map((target) => target.contract.name).join(' ');
    const fixed = Result.succeed({ costUsd: 0, dropped: [], kept });

    recordCall({ call: `fix ${names}` });

    return await Promise.resolve(fixed);
  }

  return { findCandidates, judgeCandidate, patchBugs };
}

/** Every step answers as the plan of the contract's piece says. */
export function buildSteps({ controller = UNUSED_CONTROLLER, plans = {} }: BuildStepsInput): ScriptedSteps {
  const calls: string[] = [];

  function recordCall({ call }: RecordCallInput): void {
    calls.push(call);
  }

  const contractSteps = buildContractSteps({ controller, plans, recordCall });
  const bugSteps = buildBugSteps({ plans, recordCall });

  return { calls, steps: { ...bugSteps, ...contractSteps } };
}
