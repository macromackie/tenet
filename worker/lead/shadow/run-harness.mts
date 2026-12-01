import { rm } from 'node:fs/promises';
import { posix } from 'node:path';
import { Effect } from 'effect';
import type { Isolated, RunIsolated } from '../../protocol/index.mts';
import { HARNESS_ARGV, HARNESS_OUTPUT_BYTES, HARNESS_WALL_MS, SHADOW_DIRECTORY } from './constants.mts';
import type { ShadowPiece } from './types.mts';

/** Input of `runHarness`. `directory` is the scratch folder, which is removed when the run ends. */
type RunHarnessInput = { readonly directory: string; readonly piece: ShadowPiece; readonly root: string; readonly runIsolated: RunIsolated };

/**
 * Runs the harness in the sandbox. The scratch folder becomes a folder beside the piece in the view, so the harness
 * imports the original from its place in the project and the project itself is never written.
 */
export async function runHarness({ directory, piece, root, runIsolated }: RunHarnessInput): Promise<Isolated> {
  const parent = posix.dirname(piece.path);
  const scope = posix.join(parent, SHADOW_DIRECTORY);
  const limits = { outputBytes: HARNESS_OUTPUT_BYTES, wallMs: HARNESS_WALL_MS };
  const run = Effect.promise(async () => await runIsolated({ argv: HARNESS_ARGV, cwd: scope, limits, root, scope, tree: directory }));
  const cleanup = Effect.promise(async () => await rm(directory, { force: true, recursive: true }));
  const cleaned = Effect.ensuring(run, cleanup);

  return await Effect.runPromise(cleaned);
}
