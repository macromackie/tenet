/** Discovering private contract candidates under `<state>/private/`. */
import { Buffer } from 'node:buffer';
import type { Dirent, Stats } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import { type ContractProblem, createProblem } from '../vocabulary/index.mts';
import { findContractScope } from './find-scope.mts';
import { buildPrivatePath, formatRelativePath } from './state/index.mts';
import type { ContractCandidate, Project } from './types.mts';

/** Input of `findPrivateCandidates`. */
type FindPrivateCandidatesInput = Readonly<{ project: Project }>;

type ConvertEntryInput = Readonly<{ base: string; entry: Dirent; root: string }>;
type PathInput = Readonly<{ path: string }>;
type CollectCandidatesInput = Readonly<{ base: string; entries: readonly Dirent[]; root: string }>;

function convertEntryToCandidate({ base, entry, root }: ConvertEntryInput): Option.Option<ContractCandidate> {
  const disk = join(entry.parentPath, entry.name);
  const rel = relative(base, disk).split(sep).join('/');
  const scope = findContractScope({ path: rel });

  if (Option.isNone(scope)) {
    return Option.none();
  }

  const folder = dirname(disk);
  const directory = formatRelativePath({ path: folder, root });

  return Option.some({ directory, disk, scope: scope.value });
}

async function isExistingDirectory({ path }: PathInput): Promise<boolean> {
  async function inspect(): Promise<Stats> {
    return await lstat(path);
  }

  const settled = await settle({ run: inspect });

  return Result.isSuccess(settled) && settled.success.isDirectory();
}

function collectSortedCandidates({ base, entries, root }: CollectCandidatesInput): readonly ContractCandidate[] {
  const candidates = entries.flatMap((entry) => {
    const converted = convertEntryToCandidate({ base, entry, root });

    return Option.toArray(converted);
  });

  // oxlint-disable-next-line max-params -- Array sorting hands the comparator two values.
  return candidates.toSorted((left, right) => {
    const leftBytes = Buffer.from(left.directory);
    const rightBytes = Buffer.from(right.directory);

    return Buffer.compare(leftBytes, rightBytes);
  });
}

/** Finds all private `CONTRACT.md` candidates under `<state>/private/`, sorted by directory path. */
export async function findPrivateCandidates({
  project,
}: FindPrivateCandidatesInput): Promise<Result.Result<readonly ContractCandidate[], ContractProblem>> {
  const base = buildPrivatePath({ state: project.state });

  if (!(await isExistingDirectory({ path: base }))) {
    return Result.succeed([]);
  }

  async function readEntries(): Promise<readonly Dirent[]> {
    return await readdir(base, { recursive: true, withFileTypes: true });
  }

  const listed = await settle({ run: readEntries });

  if (Result.isFailure(listed)) {
    const problem = createProblem({ message: `cannot list private contracts: ${listed.failure.message}`, path: '.' });

    return Result.fail(problem);
  }

  const sorted = collectSortedCandidates({ base, entries: listed.success, root: project.root });

  return Result.succeed(sorted);
}
