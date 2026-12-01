import { Option, Result } from 'effect';
import type { Contract, RunAgent, Tool } from '../../protocol/index.mts';
import { buildSubmitTool, decodeSubmission } from '../find/index.mts';
import { buildShadowMessage } from './build-shadow-message.mts';
import { checkShadowPiece } from './check-shadow-piece.mts';
import { SHADOW_COUNT, SHADOW_SUBMIT_TOOL } from './constants.mts';
import { guardRead } from './guard-read.mts';
import { SHADOW_INSTRUCTIONS } from './shadow-prompt.mts';
import { ShadowSubmission } from './shadow-submission.mts';
import type { Shadows, ShadowPiece, ShadowSkipped } from './types.mts';

/**
 * Input of `writeShadows`. `model` is the lead model, and `count` the number of clean versions, three by default.
 * `signature` is the piece's declarations and doc comments with every body hidden, and `root` the project root.
 */
type WriteShadowsInput = {
  readonly contract: Contract;
  readonly count?: number;
  readonly model: string;
  readonly piece: ShadowPiece;
  readonly read: Tool;
  readonly root: string;
  readonly runAgent: RunAgent;
  readonly signature: string;
};

type RunShadowJobInput = {
  readonly contract: Contract;
  readonly count: number;
  readonly index: number;
  readonly model: string;
  readonly piece: ShadowPiece;
  readonly runAgent: RunAgent;
  readonly signature: string;
  readonly tools: readonly Tool[];
};

type ShadowJob = { readonly costUsd: number; readonly version: Result.Result<Shadows['versions'][number], string> };

/** One shadow job, in its own fork of the lead's conversation about the piece. */
async function runShadowJob({ contract, count, index, model, piece, runAgent, signature, tools }: RunShadowJobInput): Promise<ShadowJob> {
  const submit = buildSubmitTool({ description: 'Submit your clean version and its input generator.', name: SHADOW_SUBMIT_TOOL, schema: ShadowSubmission });
  const message = buildShadowMessage({ contract, count, index, piece, signature });
  const job = `shadow-${String(index)}`;
  const outcome = await runAgent({ conversation: `lead/shadow/${piece.path}`, fork: true, instructions: SHADOW_INSTRUCTIONS, job, message, model, role: 'lead', submit, tools });
  const version = decodeSubmission({ outcome, schema: ShadowSubmission });

  return { costUsd: outcome.costUsd, version };
}

/** Sums the jobs' cost, and splits their submissions into clean versions and failures. */
function summarizeShadows(jobs: readonly ShadowJob[]): Shadows {
  let costUsd = 0;

  for (const job of jobs) {
    costUsd += job.costUsd;
  }

  const versions = jobs.flatMap((job) => Result.getSuccess(job.version).pipe(Option.toArray));
  const failures = jobs.flatMap((job) => Result.getFailure(job.version).pipe(Option.toArray));

  return { costUsd, failures, kind: 'written', versions };
}

/**
 * Writes two or three clean versions of an isolated function or machine, each in its own fork, from the contract text
 * and a signature-only view. The original body never reaches the model, and the read tool refuses the piece's file.
 */
export async function writeShadows({ count = SHADOW_COUNT, read, root, ...rest }: WriteShadowsInput): Promise<ShadowSkipped | Shadows> {
  const checked = checkShadowPiece({ piece: rest.piece });

  if (Result.isFailure(checked)) {
    return checked.failure;
  }

  const tools = [guardRead({ path: rest.piece.path, read, root })];
  const jobs: ShadowJob[] = [];

  for (let index = 1; index <= count; index += 1) {
    // oxlint-disable-next-line no-await-in-loop -- Jobs run one after another, so a spent budget stops the rest cleanly.
    const job = await runShadowJob({ ...rest, count, index, tools });

    jobs.push(job);
  }

  return summarizeShadows(jobs);
}
