/** The shadow writer's read guard, on the real read tool over a disposable project, as the lead's model sees it. */

import { strict as assert } from 'node:assert';
import { link, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Effect, Result } from 'effect';
import { createReadTool } from '../../../agent/index.mts';
import { readShadowPiece, writeShadows } from '../../../lead/index.mts';
import { makeProject } from '../../sandbox/index.mts';
import { buildFakeAgent, buildSubmitted } from '../find/index.mts';
import { SHADOW_CONTRACT, SHADOW_PIECE } from './shadow-scene.mts';

/** The body of the piece. No answer the shadow writer gets may hold it. */
const BODY = 'return Math.ceil(value) + 0.5;';

const PIECE_TEXT = ['/** Rounds a refund down to whole cents. */', 'export function floorCents(value: number): number {', `  ${BODY}`, '}', ''].join('\n');

/** The piece and a file it may read. */
const FILES = { 'src/floor.mts': PIECE_TEXT, 'src/types.mts': 'export type Cents = number;\n' } as const satisfies Readonly<Record<string, string>>;

/** A search for a word of the body, a read of another file, and a listing of every file. */
const SEARCH = { glob: 'src/**', pattern: 'ceil' } as const;
const OTHER = { path: 'src/types.mts' } as const;
const LISTING = { glob: '**/*' } as const;

/** Every read that names the piece's file inside the project, under another spelling or through a link, and the search. */
const REFUSED = [
  { path: 'src/floor.mts' },
  { path: './src//floor.mts' },
  { path: 'src/../src/floor.mts' },
  { path: 'SRC/Floor.MTS' },
  { path: 'src/link.mts' },
  { path: 'src/hard.mts' },
  SEARCH,
] as const;

/** The reads run one at a time. */
const READ_CONCURRENCY = 1;

const SUBMITTED = buildSubmitted({ submitted: { code: 'export const floorCents = (value) => Math.floor(value);', inputs: 'export default () => [[1.5]];' } });

type Tool = ReturnType<typeof createReadTool>;

type OpenGuardInput = { readonly context: TestContext };

type Guarded = { readonly message: string; readonly read: Tool; readonly refused: readonly unknown[] };

type LinkPieceInput = { readonly root: string };

/** Adds a symbolic and a hard link to the piece, and returns the piece's absolute path. */
async function linkPiece({ root }: LinkPieceInput): Promise<string> {
  const piece = join(root, SHADOW_PIECE.path);
  const symbolic = join(root, 'src/link.mts');
  const hard = join(root, 'src/hard.mts');

  await symlink(piece, symbolic);
  await link(piece, hard);

  return piece;
}

/** The project with links to the piece, the reads to refuse, and the read tool and message its shadow writer got. */
async function openGuard({ context }: OpenGuardInput): Promise<Guarded> {
  const root = await makeProject({ context, files: FILES });
  const piece = await linkPiece({ root });
  const readable = await readShadowPiece({ contract: { ...SHADOW_CONTRACT, kind: 'function' }, root });
  const { signature } = Result.getOrThrow(readable);
  const { inputs, runAgent } = buildFakeAgent({ outcomes: [SUBMITTED] });
  const stateDirectory = join(root, '.tenet');
  const read = createReadTool({ root, stateDirectory });

  await writeShadows({ contract: SHADOW_CONTRACT, count: 1, model: 'lead/model', piece: SHADOW_PIECE, read, root, runAgent, signature });

  const [input] = inputs;

  return { message: input?.message ?? '', read: input?.tools[0] ?? read, refused: [{ path: piece }, ...REFUSED] };
}

type CheckRefusedInput = { readonly read: Tool; readonly toolArguments: unknown };

/** Asserts that the guarded read tool refuses the read, with a message that does not hold the body. */
async function checkRefused({ toolArguments, read }: CheckRefusedInput): Promise<void> {
  await assert.rejects(async () => await read.execute({ arguments: toolArguments }), (error: Error) => !error.message.includes(BODY));
}

/**
 * Clause: a-shadow-rewrite-is-written-without-the-original-body (the guard makes reading the body impossible: every
 * spelling and link of the piece's file and every search is refused, and no answer or message holds the body).
 */
async function checkBodyUnreadable(context: TestContext): Promise<void> {
  const { message, read, refused } = await openGuard({ context });
  const refusing = Effect.forEach(refused, (toolArguments) => Effect.promise(async () => await checkRefused({ read, toolArguments })), { concurrency: READ_CONCURRENCY });

  await Effect.runPromise(refusing);

  const other = await read.execute({ arguments: OTHER });
  const listing = await read.execute({ arguments: LISTING });
  const shown = JSON.stringify([other, listing, message]);
  const isLeaked = shown.includes(BODY);

  assert.match(shown, /Cents/v);
  assert.match(message, /export function floorCents\(value: number\): number \{ … \}/v);
  assert.equal(isLeaked, false);
}

void describe('lead shadow read guard', () => {
  void it('refuses the piece under every name and never shows its body', async (context) => await checkBodyUnreadable(context));
});
