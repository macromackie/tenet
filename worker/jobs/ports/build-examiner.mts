/** The examiner port of a job, on the real case writer and second reader of `examiner/`. */
import { Result } from 'effect';
import { createReadTool, type Limiter } from '../../agent/index.mts';
import { settle } from '../../cases/index.mts';
import { ExaminerRefused, judgeCandidate, writeCases } from '../../examiner/index.mts';
import type { AgentFailure, CasesFile, Request, RunAgent, SecondReading } from '../../protocol/index.mts';
import { buildInspectCase } from './build-inspect-case.mts';
import type { Examiner, JudgeInput, ReadSecondInput, WriteClauseCasesInput } from './types.mts';

/** Input of `buildExaminer`. `limiter` is the one limit that bounds the keepers' jobs too. */
type BuildExaminerInput = { readonly limiter: Limiter; readonly request: Request; readonly runAgent: RunAgent };

/** Input of `convertRefusal`. */
type ConvertRefusalInput = { readonly error: Error };

/** A refusal of the examiner is a failed job of the clause. Any other throw is a bug and is thrown again. */
function convertRefusal({ error }: ConvertRefusalInput): AgentFailure {
  if (error instanceof ExaminerRefused) {
    return { kind: 'no_submission', message: error.message };
  }

  throw error;
}

/**
 * Builds the examiner. Both jobs read the project with the real `read` tool. The case writer's copy refuses the
 * keeper's checks and receipt. `judge` reads a candidate the lead found. A violation the keeper reported by reading is
 * judged as a reading failure with its findings. Each job takes a slot of `limiter`; neither waits on a keeper, so
 * holding the slot cannot deadlock.
 */
export function buildExaminer({ limiter, request, runAgent }: BuildExaminerInput): Examiner {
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
