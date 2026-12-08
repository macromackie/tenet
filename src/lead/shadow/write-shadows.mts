import type { Stats } from 'node:fs';
import { stat } from 'node:fs/promises';
import { posix, resolve } from 'node:path';
import { Data, Option, Result, Schema } from 'effect';
import { settle } from '../../cases/index.mts';
import type { Contract, RunAgent, Tool } from '../../protocol/index.mts';
import { buildSubmitTool, decodeSubmission } from '../find/index.mts';
import { checkShadowPiece } from './check-shadow-piece.mts';
import { MAX_GENERATOR_INPUTS } from './constants.mts';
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

type BuildShadowMessageInput = {
  readonly contract: Contract;
  readonly count: number;
  readonly index: number;
  readonly piece: ShadowPiece;
  readonly signature: string;
};

type GuardReadInput = { readonly path: string; readonly read: Tool; readonly root: string };
type ToolCall = { readonly arguments: unknown };
type ReadStatsInput = { readonly file: string };
type IsSameFileInput = { readonly named: string; readonly own: string };
type ShadowJob = { readonly costUsd: number; readonly version: Result.Result<Shadows['versions'][number], string> };

const SHADOW_COUNT = 3;
const SHADOW_SUBMIT_TOOL = 'submit_shadow';
const ShadowSubmission = Schema.Struct({ code: Schema.String, inputs: Schema.String });

const SHADOW_INSTRUCTIONS = [
  'You are the lead of Tenet. You write a clean version of one piece of code from its contract, its doc comments and',
  'its exported signature. You never see the original body, and the read tool refuses the piece\'s own file.',
  'Clean versions are compared with the original on many inputs. Where the clean versions agree with each other and',
  'disagree with the original, the original may have a bug. So write what the contract and the docs say, not what you',
  'guess the original does.',
  '',
  'Submit with `submit_shadow`:',
  '- `code`: one complete ES module in the language of the piece. It exports the entry function with the same name and',
  '  signature. It imports nothing except `node:` built-in modules: inline any type or helper it needs. It does no',
  '  input or output, and uses no clock and no randomness.',
  '- `inputs`: one JavaScript ES module whose default export is a function `(seed) => inputs`. It returns an array, and',
  '  each item is the array of arguments for one call of the entry function. Use only the seed for variety, for',
  '  example with a small linear congruential generator, so the same seed gives the same inputs. Values must be plain',
  `  JSON. Return at most ${String(MAX_GENERATOR_INPUTS)} inputs, and include the edge cases the contract names.`,
  '',
  'Use the read tool for the contract\'s other files, the types the piece imports, and its tests.',
].join('\n');

/** A read the shadow writer may not make. `message` says why, and the runtime returns it to the model. */
class ReadRefused extends Data.TaggedError('ReadRefused')<{ readonly message: string }> {}

/** Normalizes a project path for comparison, so `./SRC//a.ts` and `src/a.ts` name one file on any file system. */
function normalizePath(path: string): string {
  const slashed = path.replaceAll('\\', '/');
  const normalized = posix.normalize(slashed);

  return normalized.replace(/^\.\//v, '').toLowerCase();
}

/** Whether a read call is a search by pattern. */
function isSearch(toolArguments: unknown): boolean {
  return typeof toolArguments === 'object' && toolArguments !== null && 'pattern' in toolArguments;
}

/** The path a read call names, when it names one. */
function readCallPath(toolArguments: unknown): Option.Option<string> {
  if (typeof toolArguments !== 'object' || toolArguments === null) {
    return Option.none();
  }

  if (!('path' in toolArguments) || typeof toolArguments.path !== 'string') {
    return Option.none();
  }

  return Option.some(toolArguments.path);
}

/** The file's status after following links, none when it cannot be read. */
async function readStats({ file }: ReadStatsInput): Promise<Option.Option<Stats>> {
  async function runStat(): Promise<Stats> {
    return await stat(file);
  }

  const found = await settle({ run: runStat });

  return Result.getSuccess(found);
}

/** Whether two files are one: equal once normalized, or one device and inode, which a link or another spelling shares. */
async function isSameFile({ named, own }: IsSameFileInput): Promise<boolean> {
  const first = await readStats({ file: named });
  const second = await readStats({ file: own });

  if (Option.isNone(first) || Option.isNone(second)) {
    return false;
  }

  return first.value.dev === second.value.dev && first.value.ino === second.value.ino;
}

/**
 * Wraps the read tool for a shadow writer. A read of the piece's own file is refused, under any spelling, through a
 * symbolic or hard link, or with another letter case. A search is refused too, because a match could show lines of
 * the body. Every other call goes to the read tool unchanged.
 */
function guardRead({ path, read, root }: GuardReadInput): Tool {
  const own = resolve(root, path);
  const ownName = normalizePath(path);
  const ownRefusal = `${JSON.stringify(path)} is the piece being rewritten, and a shadow is written without its body`;

  async function execute(call: ToolCall): Promise<unknown> {
    if (isSearch(call.arguments)) {
      throw new ReadRefused({ message: 'search is off while a shadow is written, because a match could show the body of the piece' });
    }

    const named = readCallPath(call.arguments);
    const isOwnName = Option.exists(named, (given) => normalizePath(given) === ownName);
    const target = Option.map(named, (given) => resolve(root, given));
    const isOwnFile = Option.isSome(target) && (await isSameFile({ named: target.value, own }));

    if (isOwnName || isOwnFile) {
      throw new ReadRefused({ message: ownRefusal });
    }

    return await read.execute(call);
  }

  return { ...read, execute };
}

/** Builds the message of one shadow job from the contract text and the signature view. The original body is never in it. */
function buildShadowMessage({ contract, count, index, piece, signature }: BuildShadowMessageInput): string {
  return [
    `Write clean version ${String(index)} of ${String(count)} of the ${piece.kind} \`${piece.entry}\` in \`${piece.path}\`.`,
    'Write it your own way, from the contract and the docs below.',
    '',
    `## Contract \`${contract.name}\``,
    '',
    contract.document,
    '',
    '## Declarations and doc comments of the piece, without bodies',
    '',
    '```',
    signature,
    '```',
  ].join('\n');
}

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
