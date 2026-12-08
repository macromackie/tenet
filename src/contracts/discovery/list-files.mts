/** Walking project files while honoring `.gitignore`, `.git/info/exclude`, and skipping `.git`, `.tenet`, state, and nested repos. */
import { Buffer } from 'node:buffer';
import type { Dirent, Stats } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Effect, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import { type ContractProblem, createProblem } from '../vocabulary/index.mts';
import { STATE_DIRECTORY } from './constants.mts';
import { type IgnoreRule, isIgnoredByRules, readIgnoreFile } from './ignore/index.mts';

/** Input of `listProjectFiles`. */
type ListProjectFilesInput = Readonly<{ root: string; statePath: string }>;
type HasNestedGitInput = Readonly<{ disk: string }>;
type JoinRelInput = Readonly<{ base: string; name: string }>;
type SortPathsInput = Readonly<{ files: readonly string[] }>;
type SubdirEntry = Readonly<{ disk: string; relativeBase: string }>;
type EntryWalkOutcome = Readonly<{ files: readonly string[]; subdirs: readonly SubdirEntry[] }>;
type SkipEntryInput = Readonly<{ depth: number; disk: string; isDirectory: boolean; name: string; statePath: string }>;
type WalkDirectoryInput = Readonly<{ depth: number; disk: string; relativeBase: string; rules: readonly IgnoreRule[]; statePath: string }>;
type ClassifyEntryInput = Readonly<{ depth: number; entry: Dirent; parentDisk: string; relativeBase: string; rules: readonly IgnoreRule[]; statePath: string }>;
type ClassifyKeptInput = Readonly<{ disk: string; isDirectory: boolean; relPath: string; rules: readonly IgnoreRule[] }>;
type ClassifyDirectoryInput = Readonly<{ depth: number; disk: string; entries: readonly Dirent[]; relativeBase: string; rules: readonly IgnoreRule[]; statePath: string }>;
type WalkChildFn = (input: WalkDirectoryInput) => Promise<Result.Result<readonly string[], ContractProblem>>;
type WalkChildrenInput = Readonly<{ depth: number; directFiles: readonly string[]; rules: readonly IgnoreRule[]; statePath: string; subdirs: readonly SubdirEntry[]; walkChild: WalkChildFn }>;

const WALK_CONCURRENCY = 8;

async function hasNestedGit({ disk }: HasNestedGitInput): Promise<boolean> {
  const marker = join(disk, '.git');

  async function inspect(): Promise<Stats> {
    return await lstat(marker);
  }

  const settled = await settle({ run: inspect });

  return Result.isSuccess(settled);
}

function joinRelative({ base, name }: JoinRelInput): string {
  if (base.length === 0) {
    return name;
  }

  return `${base}/${name}`;
}

async function isSkippedEntry({ depth, disk, isDirectory, name, statePath }: SkipEntryInput): Promise<boolean> {
  const resolvedDisk = resolve(disk);

  if (name === '.git' || resolvedDisk === statePath) {
    return true;
  }

  if (!isDirectory) {
    return false;
  }

  if (depth === 1 && name === STATE_DIRECTORY) {
    return true;
  }

  return await hasNestedGit({ disk });
}

function classifyKeptEntry({ disk, isDirectory, relPath, rules }: ClassifyKeptInput): EntryWalkOutcome {
  if (isIgnoredByRules({ isDirectory, path: relPath, rules })) {
    return { files: [], subdirs: [] };
  }

  if (isDirectory) {
    return { files: [], subdirs: [{ disk, relativeBase: relPath }] };
  }

  return { files: [relPath], subdirs: [] };
}

async function classifyEntry({
  depth,
  entry,
  parentDisk,
  relativeBase,
  rules,
  statePath,
}: ClassifyEntryInput): Promise<EntryWalkOutcome> {
  const disk = join(parentDisk, entry.name);
  const isDirectory = entry.isDirectory();
  const isSkipped = await isSkippedEntry({ depth, disk, isDirectory, name: entry.name, statePath });

  if (isSkipped) {
    return { files: [], subdirs: [] };
  }

  const relPath = joinRelative({ base: relativeBase, name: entry.name });

  return classifyKeptEntry({ disk, isDirectory, relPath, rules });
}

async function readDirectoryEntries({ disk }: HasNestedGitInput): Promise<Result.Result<readonly Dirent[], ContractProblem>> {
  async function readEntries(): Promise<readonly Dirent[]> {
    return await readdir(disk, { withFileTypes: true });
  }

  const listed = await settle({ run: readEntries });

  if (Result.isFailure(listed)) {
    const problem = createProblem({ message: `cannot list the project: ${listed.failure.message}`, path: '.' });

    return Result.fail(problem);
  }

  return Result.succeed(listed.success);
}

async function classifyDirectoryEntries({
  depth,
  disk,
  entries,
  relativeBase,
  rules,
  statePath,
}: ClassifyDirectoryInput): Promise<EntryWalkOutcome> {
  const classifiedWork = Effect.forEach(
    entries,
    (entry: Dirent) =>
      Effect.promise(async () =>
        await classifyEntry({ depth, entry, parentDisk: disk, relativeBase, rules, statePath }),
      ),
    { concurrency: WALK_CONCURRENCY },
  );

  const classified = await Effect.runPromise(classifiedWork);
  const files = classified.flatMap((outcome) => outcome.files);
  const subdirs = classified.flatMap((outcome) => outcome.subdirs);

  return { files, subdirs };
}

async function mergeChildWalks({
  depth,
  directFiles,
  rules,
  statePath,
  subdirs,
  walkChild,
}: WalkChildrenInput): Promise<Result.Result<readonly string[], ContractProblem>> {
  const childWork = Effect.forEach(
    subdirs,
    (subdir) =>
      Effect.promise(async () =>
        await walkChild({
          depth,
          disk: subdir.disk,
          relativeBase: subdir.relativeBase,
          rules,
          statePath,
        }),
      ),
    { concurrency: WALK_CONCURRENCY },
  );

  const childResults = await Effect.runPromise(childWork);
  const files: string[] = [...directFiles];

  for (const child of childResults) {
    if (Result.isFailure(child)) {
      return Result.fail(child.failure);
    }

    files.push(...child.success);
  }

  return Result.succeed(files);
}

async function walkDirectory({
  depth,
  disk,
  relativeBase,
  rules,
  statePath,
}: WalkDirectoryInput): Promise<Result.Result<readonly string[], ContractProblem>> {
  const ignoreDisk = join(disk, '.gitignore');
  const localRules = await readIgnoreFile({ base: relativeBase, disk: ignoreDisk });
  const activeRules = [...rules, ...localRules];
  const entriesResult = await readDirectoryEntries({ disk });

  if (Result.isFailure(entriesResult)) {
    return Result.fail(entriesResult.failure);
  }

  const nextDepth = depth + 1;

  const outcome = await classifyDirectoryEntries({
    depth: nextDepth,
    disk,
    entries: entriesResult.success,
    relativeBase,
    rules: activeRules,
    statePath,
  });

  return await mergeChildWalks({
    depth: nextDepth,
    directFiles: outcome.files,
    rules: activeRules,
    statePath,
    subdirs: outcome.subdirs,
    walkChild: walkDirectory,
  });
}

function sortPaths({ files }: SortPathsInput): readonly string[] {
  const encoded = files.map((file) => Buffer.from(file));
  // oxlint-disable-next-line max-params -- Array sorting hands the comparator two values.
  const sorted = encoded.toSorted((left, right) => Buffer.compare(left, right));

  return sorted.map((bytes) => bytes.toString('utf-8'));
}

/**
 * Lists every project file under `root` relative to it with `/` separators, sorted in UTF-8 byte order.
 * Honors `.gitignore` and `.git/info/exclude`, skips `.git`, top-level `.tenet`, `statePath`, and nested git repos,
 * and never follows symbolic links.
 */
export async function listProjectFiles({
  root,
  statePath,
}: ListProjectFilesInput): Promise<Result.Result<readonly string[], ContractProblem>> {
  const resolvedRoot = resolve(root);
  const resolvedState = resolve(statePath);
  const excludeDisk = join(resolvedRoot, '.git', 'info', 'exclude');
  const excludeRules = await readIgnoreFile({ base: '', disk: excludeDisk });

  const walked = await walkDirectory({
    depth: 0,
    disk: resolvedRoot,
    relativeBase: '',
    rules: excludeRules,
    statePath: resolvedState,
  });

  if (Result.isFailure(walked)) {
    return Result.fail(walked.failure);
  }

  const sorted = sortPaths({ files: walked.success });

  return Result.succeed(sorted);
}
