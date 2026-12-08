/** Hashing every file and symlink under named subfolders of a contract's `assets/` folder. */
import { Buffer } from 'node:buffer';
import type { Dirent, Stats } from 'node:fs';
import { lstat, readdir, readlink } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { Effect, Result } from 'effect';
import { hashBytes, hashFile, settle } from '../../cases/index.mts';
import { buildIoProblem, type ContractProblem, isNotFoundError } from '../vocabulary/index.mts';
import { ASSETS_DIRECTORY } from './constants.mts';
import { buildAssetFile } from './json/index.mts';
import type { AssetFile } from './types.mts';

/** Input of `computeAssetHashes`. */
type ComputeAssetHashesInput = Readonly<{
  directory: string;
  folders: readonly string[];
  root: string;
}>;

type HashFolderInput = Readonly<{ assetsRoot: string; directory: string; folder: string; root: string }>;
type HashEntryInput = Readonly<{ assetsRoot: string; entry: Dirent }>;
type HashEntriesInput = Readonly<{ assetsRoot: string; entries: readonly Dirent[]; file: AssetFile }>;
type InspectFolderInput = Readonly<{ file: AssetFile }>;
type EntryPair = readonly [string, string];

const HASH_CONCURRENCY = 16;

type HashSymlinkInput = Readonly<{ full: string; shownPath: string }>;

async function hashSymlink({ full, shownPath }: HashSymlinkInput): Promise<readonly EntryPair[]> {
  const target = await readlink(full);
  const bytes = Buffer.from(target);
  const digest = hashBytes({ bytes });

  return [[shownPath, digest]];
}

async function hashOneEntry({ assetsRoot, entry }: HashEntryInput): Promise<readonly EntryPair[]> {
  const full = join(entry.parentPath, entry.name);
  const shownPath = relative(assetsRoot, full).split(sep).join('/');

  if (entry.isSymbolicLink()) {
    return await hashSymlink({ full, shownPath });
  }

  if (entry.isFile()) {
    const digest = await hashFile({ path: full });

    return [[shownPath, digest]];
  }

  return [];
}

async function isRealFolder({ file }: InspectFolderInput): Promise<Result.Result<boolean, ContractProblem>> {
  async function inspect(): Promise<Stats> {
    return await lstat(file.disk);
  }

  const statResult = await settle({ run: inspect });

  if (Result.isFailure(statResult)) {
    if (isNotFoundError({ error: statResult.failure })) {
      return Result.succeed(false);
    }

    const problem = buildIoProblem({ error: statResult.failure, path: file.shown });

    return Result.fail(problem);
  }

  const isDirectory = statResult.success.isDirectory();

  return Result.succeed(isDirectory);
}

async function readRecursiveEntries({ file }: InspectFolderInput): Promise<Result.Result<readonly Dirent[], ContractProblem>> {
  async function readEntries(): Promise<readonly Dirent[]> {
    return await readdir(file.disk, { recursive: true, withFileTypes: true });
  }

  const listed = await settle({ run: readEntries });

  if (Result.isFailure(listed)) {
    const problem = buildIoProblem({ error: listed.failure, path: file.shown });

    return Result.fail(problem);
  }

  return Result.succeed(listed.success);
}

async function listFolderEntries({ file }: InspectFolderInput): Promise<Result.Result<readonly Dirent[], ContractProblem>> {
  const realFolder = await isRealFolder({ file });

  if (Result.isFailure(realFolder)) {
    return Result.fail(realFolder.failure);
  }

  if (!realFolder.success) {
    return Result.succeed([]);
  }

  return await readRecursiveEntries({ file });
}

async function hashListedEntries({
  assetsRoot,
  entries,
  file,
}: HashEntriesInput): Promise<Result.Result<readonly EntryPair[], ContractProblem>> {
  async function runHashing(): Promise<readonly EntryPair[]> {
    const work = Effect.forEach(
      entries,
      (entry: Dirent) => Effect.promise(async () => await hashOneEntry({ assetsRoot, entry })),
      { concurrency: HASH_CONCURRENCY },
    );

    const groups: readonly (readonly EntryPair[])[] = await Effect.runPromise(work);

    return groups.flat();
  }

  const hashed = await settle({ run: runHashing });

  if (Result.isFailure(hashed)) {
    const problem = buildIoProblem({ error: hashed.failure, path: file.shown });

    return Result.fail(problem);
  }

  return Result.succeed(hashed.success);
}

async function hashFolder({
  assetsRoot,
  directory,
  folder,
  root,
}: HashFolderInput): Promise<Result.Result<readonly EntryPair[], ContractProblem>> {
  const file = buildAssetFile({ directory, relative: folder, root });
  const entries = await listFolderEntries({ file });

  if (Result.isFailure(entries)) {
    return Result.fail(entries.failure);
  }

  return await hashListedEntries({ assetsRoot, entries: entries.success, file });
}

/**
 * Hashes every regular file (by bytes) and symlink (by target text) under `folders` of `<directory>/assets/`.
 * Missing folders or symlinked folders contribute nothing. Keys are paths under `assets/` with `/` separators.
 */
export async function computeAssetHashes({
  directory,
  folders,
  root,
}: ComputeAssetHashesInput): Promise<Result.Result<ReadonlyMap<string, string>, ContractProblem>> {
  const assetsRoot = join(root, directory, ASSETS_DIRECTORY);

  const work = Effect.forEach(
    folders,
    (folder) => Effect.promise(async () => await hashFolder({ assetsRoot, directory, folder, root })),
    { concurrency: 1 },
  );

  const results = await Effect.runPromise(work);
  const hashes = new Map<string, string>();

  for (const result of results) {
    if (Result.isFailure(result)) {
      return Result.fail(result.failure);
    }

    for (const [path, hash] of result.success) {
      hashes.set(path, hash);
    }
  }

  return Result.succeed(hashes);
}
