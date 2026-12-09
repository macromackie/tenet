/** The keepers and the examiner of a job, on its agent runtime. */
import { Option, Result } from 'effect';
import { createLimiter, createReadTool, type Limiter } from '../../agent/index.mts';
import { buildLayers, createViewTracker, readContractPath, settle } from '../../cases/index.mts';
import { ExaminerRefused, judgeCandidate, writeCases } from '../../examiner/index.mts';
import { createKeeperRegistry, type OpenedTree, type OpenTree, type OpenTreeInput } from '../../keeper/index.mts';
import type { AgentFailure, CasesFile, Emit, Request, RunAgent, RunIsolated, SecondReading } from '../../protocol/index.mts';
import { buildInspectCase } from './build-inspect-case.mts';
import type { AppointInput, Examiner, JudgeInput, Models, ReadSecondInput, Spend, WriteClauseCasesInput } from './types.mts';

/** At most this many keeper and examiner jobs run at once, across every contract of the job. */
const MAX_KEEPER_JOBS = 32;

/** Closes nothing, for the project itself. */
async function closeNothing(): Promise<void> {
  await Promise.resolve();
}

type BuildOpenTreeInput = { readonly stateDirectory: string };

/** Builds the `OpenTree` of a job: the project itself, or the project with a case overlaid on its scope. */
function buildOpenTree({ stateDirectory }: BuildOpenTreeInput): OpenTree {
  const tracker = createViewTracker();

  return async function openTree({ contract, tree }: OpenTreeInput): Promise<OpenedTree> {
    const exam = tree.case;

    if (exam === undefined) {
      return { close: closeNothing, root: tree.root };
    }

    const named = Option.fromUndefinedOr(exam.tree);
    const folder = Option.map(named, (name) => readContractPath({ contract, path: `assets/${name}`, root: tree.root }));
    const edits = exam.edits ?? [];
    const layers = await buildLayers({ edits, root: tree.root, scope: contract.scope, stateDirectory, tracker, tree: folder });
    const treeRun = Option.map(folder, (path) => ({ tree: path }));
    const run = Option.getOrElse(treeRun, () => ({ edits }));

    return { case: { layers, run }, close: layers.dispose, root: tree.root };
  };
}

type ConvertRefusalInput = { readonly error: Error };

/** A refusal of the examiner is a failed job of the clause. Any other throw is a bug and is thrown again. */
function convertRefusal({ error }: ConvertRefusalInput): AgentFailure {
  if (error instanceof ExaminerRefused) {
    return { kind: 'no_submission', message: error.message };
  }

  throw error;
}

/** Input of `buildExaminer`. `limiter` is the one limit that bounds the keepers' jobs too. */
type BuildExaminerInput = { readonly limiter: Limiter; readonly request: Request; readonly runAgent: RunAgent };

/** Builds the examiner: case writer and second reader, sharing the job's limiter with the keepers. */
function buildExaminer({ limiter, request, runAgent }: BuildExaminerInput): Examiner {
  const { root, settings } = request;
  const stateDirectory = request.state_dir;
  const read = createReadTool({ root, stateDirectory });

  async function writeClauseCases({ clause, contract }: WriteClauseCasesInput): Promise<AgentFailure | CasesFile> {
    const inspectCase = buildInspectCase({ contract, root, stateDirectory });

    async function runWrite(): Promise<AgentFailure | CasesFile> {
      return await writeCases({ clause, contract, inspectCase, read, runAgent, settings });
    }

    async function settleWrite(): Promise<Result.Result<AgentFailure | CasesFile, Error>> {
      return await settle({ run: runWrite });
    }

    const written = await limiter.run({ runTask: settleWrite });

    return Result.getOrElse(written, (error) => convertRefusal({ error }));
  }

  async function judge({ candidate }: JudgeInput): Promise<AgentFailure | SecondReading> {
    async function runJudge(): Promise<AgentFailure | SecondReading> {
      return await judgeCandidate({ candidate, read, runAgent, settings });
    }

    async function settleJudge(): Promise<Result.Result<AgentFailure | SecondReading, Error>> {
      return await settle({ run: runJudge });
    }

    const judged = await limiter.run({ runTask: settleJudge });

    return Result.getOrElse(judged, (error) => convertRefusal({ error }));
  }

  async function readSecond({ clause, contract, decision }: ReadSecondInput): Promise<AgentFailure | SecondReading> {
    const candidate = { clause, contract, failures: [{ by: 'reading', why: decision.why } as const], findings: decision.findings };

    return await judge({ candidate });
  }

  return { judge, readSecond, writeCases: writeClauseCases };
}

/**
 * Input of `buildModels`. `readSpend` reads what the agent runtime has spent so far. `emit` is the keepers' routed emit,
 * and `runIsolated` the job's sandbox.
 */
type BuildModelsInput = {
  readonly emit: Emit;
  readonly readSpend: () => Spend;
  readonly request: Request;
  readonly runAgent: RunAgent;
  readonly runIsolated: RunIsolated;
};

/**
 * Builds one keeper per contract, with the real sandbox and case views, and the examiner. The keepers' top-level jobs
 * and the examiner's jobs are bounded by one limiter.
 */
export function buildModels({ emit, readSpend, request, runAgent, runIsolated }: BuildModelsInput): Models {
  const { root, settings, state_dir: stateDirectory } = request;
  const limiter = createLimiter({ maxJobs: MAX_KEEPER_JOBS });
  const openTree = buildOpenTree({ stateDirectory });
  const examiner = buildExaminer({ limiter, request, runAgent });

  const registry = createKeeperRegistry({ emit, limiter, model: settings.models.keeper, openTree, root, runAgent, runIsolated, stateDirectory });

  function isSpent(): boolean {
    return readSpend().costUsd >= settings.budget_usd;
  }

  function readSpentUsd(): number {
    return readSpend().costUsd;
  }

  function readLeftUsd(): number {
    return settings.budget_usd - readSpentUsd();
  }

  function assignKeepers(input: AppointInput): Models {
    const keepers = registry.sync({ contracts: input.contracts });

    return { assignKeepers, budget: { isSpent, readLeftUsd, readSpentUsd }, examiner, keepers, runAgent };
  }

  return assignKeepers({ contracts: request.contracts });
}
