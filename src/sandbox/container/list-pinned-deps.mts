/** Detecting top-level read-only dependency directories that a warm container can mount directly instead of cloning. */
import { lstat } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { Effect, Option } from 'effect';
import { settle } from '../../cases/index.mts';
import type { IsolatedInput } from '../../protocol/index.mts';

/** Top-level dependency directories that checks never edit and that are expensive to clone and unlink on every run. */
const PINNED_DEP_NAMES = ['node_modules', '.venv', 'venv'] as const satisfies readonly string[];

/** Input of `listPinnedDeps`. */
type ListPinnedDepsInput = Readonly<{
  input: IsolatedInput;
  projectRoot: string;
}>;

/** Result of inspecting a project root for pinnable top-level dependency folders. */
export type PinnedDeps = Readonly<{
  dirs: readonly string[];
  hasNodeCache: boolean;
}>;

/** Empty `PinnedDeps` constant for projects or views with no pinned top-level dependency folders. */
export const NO_PINNED_DEPS = { dirs: [], hasNodeCache: false } as const satisfies PinnedDeps;

type CheckRealDirInput = Readonly<{ path: string }>;

async function isRealDirectory({ path }: CheckRealDirInput): Promise<boolean> {
  async function isDirectoryPath(): Promise<boolean> {
    const info = await lstat(path);

    return info.isDirectory() && !info.isSymbolicLink();
  }

  const settled = await settle({ run: isDirectoryPath });

  return settled._tag === 'Success' && settled.success;
}

type ReadScopedPathInput = Readonly<{ filePath: string; scope: string }>;
type TouchesDirInput = Readonly<{ dir: string; input: IsolatedInput }>;

function readScopedPath({ filePath, scope }: ReadScopedPathInput): string {
  const normalized = filePath.replaceAll('\\', '/').replace(/^\.\//v, '');

  if (scope.length === 0) {
    return normalized;
  }

  return posix.join(scope, normalized);
}

function isDirTouched({ dir, input }: TouchesDirInput): boolean {
  const scope = input.scope ?? '';
  const edits = input.edits ?? [];

  for (const edit of edits) {
    const target = readScopedPath({ filePath: edit.path, scope });

    if (target === dir || target.startsWith(`${dir}/`)) {
      return true;
    }
  }

  return false;
}

type CheckCandidateInput = Readonly<{ dir: string; input: IsolatedInput; projectRoot: string }>;

async function checkCandidate({ dir, input, projectRoot }: CheckCandidateInput): Promise<Option.Option<string>> {
  if (isDirTouched({ dir, input })) {
    return Option.none();
  }

  const fullPath = join(projectRoot, dir);
  const exists = await isRealDirectory({ path: fullPath });

  if (exists) {
    return Option.some(dir);
  }

  return Option.none();
}

/**
 * Lists top-level dependency directories under `projectRoot` that exist as real directories and are untouched by
 * `input.edits`, so warm containers can bind-mount them read-only instead of cloning and deleting them on every run.
 */
export async function listPinnedDeps({ input, projectRoot }: ListPinnedDepsInput): Promise<PinnedDeps> {
  if (input.tree !== undefined) {
    return NO_PINNED_DEPS;
  }

  const checking = Effect.forEach(
    PINNED_DEP_NAMES,
    (dir) => Effect.promise(async () => await checkCandidate({ dir, input, projectRoot })),
    { concurrency: PINNED_DEP_NAMES.length },
  );

  const found = await Effect.runPromise(checking);
  const dirs = found.flatMap((entry) => Option.toArray(entry));

  if (!dirs.includes('node_modules')) {
    return { dirs, hasNodeCache: false };
  }

  const cachePath = join(projectRoot, 'node_modules', '.cache');
  const hasNodeCache = await isRealDirectory({ path: cachePath });

  return { dirs, hasNodeCache };
}
