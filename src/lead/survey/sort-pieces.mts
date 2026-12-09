/** The survey: sorts the project's code into pieces and orders them from the leaves of the import graph upward. */

import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { MAX_FILE_BYTES } from './constants.mts';
import { emitPieces } from './emit-pieces.mts';
import { orderPieces } from './order-pieces.mts';
import { buildPathIndex } from './paths/index.mts';
import { resolveImports } from './resolve-imports.mts';
import { runSurveyJobs } from './run-survey-jobs.mts';
import { selectCandidates } from './select-candidates.mts';
import type { Batch, FolderCount, Sorted, SortPiecesInput } from './types.mts';

type SizedFile = { readonly bytes: number; readonly path: string };
type ReadSizesInput = { readonly files: readonly string[]; readonly root: string };
type ReadFolderInput = { readonly path: string };
type SortByPathInput<Item extends { readonly path: string }> = { readonly items: readonly Item[] };
type PlanBatchesInput = { readonly files: readonly SizedFile[] };
type Chunk = { readonly bytes: number; readonly paths: readonly string[] };
type SplitFolderInput = { readonly files: readonly SizedFile[]; readonly folder: string };
type ReadDepthKeyInput = { readonly folder: string };
type CanAddInput = { readonly chunk: Chunk; readonly shown: number };
type CountFoldersInput = { readonly files: readonly string[] };
type FolderPair = { readonly folder: string; readonly sub: string };
type ReadPairsInput = { readonly path: string };
type CountSubsInput = { readonly pairs: readonly FolderPair[] };

const MAX_BATCH_FILES = 40;
const MAX_BATCH_BYTES = 65_536;
const DEPTH_DIGITS = 6;

/** The folder of a project path, or `''` for a file at the project root. */
function readFolder({ path }: ReadFolderInput): string {
  const slash = path.lastIndexOf('/');
  const end = Math.max(slash, 0);

  return path.slice(0, end);
}

/** Returns the items sorted by path in code unit order, which is the same on every machine. */
function sortByPath<Item extends { readonly path: string }>({ items }: SortByPathInput<Item>): readonly Item[] {
  // oxlint-disable-next-line max-params -- Array sorting hands its comparator two items, and code unit order needs no locale.
  return items.toSorted((left, right) => Number(left.path > right.path) - Number(left.path < right.path));
}

/** Returns each file with its size in bytes, in the same order. */
async function readSizes({ files, root }: ReadSizesInput): Promise<readonly SizedFile[]> {
  const sized: SizedFile[] = [];

  for (const path of files) {
    const absolute = join(root, path);
    // oxlint-disable-next-line no-await-in-loop -- Sizes are read one at a time, so a large project never holds thousands of open file handles.
    const stats = await stat(absolute);

    sized.push({ bytes: stats.size, path });
  }

  return sized;
}

function canAdd({ chunk, shown }: CanAddInput): boolean {
  return chunk.paths.length < MAX_BATCH_FILES && chunk.bytes + shown <= MAX_BATCH_BYTES;
}

/** Cuts one folder's files into chunks that each fit the bounds. One file always fits, since it is shown cut. */
function splitFolder({ files, folder }: SplitFolderInput): readonly Batch[] {
  const chunks: Chunk[] = [];

  for (const file of files) {
    const shown = Math.min(file.bytes, MAX_FILE_BYTES);
    const last = chunks.at(-1);

    if (last !== undefined && canAdd({ chunk: last, shown })) {
      chunks.splice(-1, 1, { bytes: last.bytes + shown, paths: [...last.paths, file.path] });
    } else {
      chunks.push({ bytes: shown, paths: [file.path] });
    }
  }

  const isWhole = chunks.length === 1;

  return [...chunks.entries()].map(([part, chunk]) => ({ files: chunk.paths, folder, isWhole, part }));
}

/** A key that sorts folders by depth, then by path. The root has depth 0. */
function readDepthKey({ folder }: ReadDepthKeyInput): string {
  const depth = folder.split('/').filter((name) => name !== '').length;
  const digits = String(depth).padStart(DEPTH_DIGITS, '0');

  return `${digits}\u0000${folder}`;
}

/** Plans the survey jobs. Shallow folders come first, so a folder that becomes one piece skips its subfolders. */
function planBatches({ files }: PlanBatchesInput): readonly Batch[] {
  const sorted = sortByPath({ items: files });
  const byFolder = Map.groupBy(sorted, (file) => readFolder({ path: file.path }));
  const keys = [...byFolder.keys()].map((folder): readonly [string, string] => [readDepthKey({ folder }), folder]);
  const keyedFolders = new Map(keys);
  const ordered = [...keyedFolders.keys()].toSorted();

  return ordered.flatMap((key) => {
    const folder = keyedFolders.get(key) ?? '';
    const inFolder = byFolder.get(folder) ?? [];

    return splitFolder({ files: inFolder, folder });
  });
}

/** One pair for each folder above the file: the folder, and its subfolder on the way to the file. */
function readPairs({ path }: ReadPairsInput): readonly FolderPair[] {
  const parts = path.split('/').slice(0, -1);
  const depths = [...parts.keys()];

  return depths.map((depth) => {
    const folder = parts.slice(0, depth).join('/');
    const sub = parts.slice(0, depth + 1).join('/');

    return { folder, sub };
  });
}

function countSubs({ pairs }: CountSubsInput): readonly FolderCount[] {
  const pairsBySub = Map.groupBy(pairs, (pair) => pair.sub);
  const subs = [...pairsBySub.keys()].toSorted();

  return subs.map((sub) => {
    const files = pairsBySub.get(sub)?.length ?? 0;

    return { files, folder: sub };
  });
}

/** Maps every folder that holds surveyed files, at any depth, to its immediate subfolders in path order. */
function countFolders({ files }: CountFoldersInput): ReadonlyMap<string, readonly FolderCount[]> {
  const pairs = files.flatMap((path) => readPairs({ path }));
  const pairsByFolder = Map.groupBy(pairs, (pair) => pair.folder);
  const above = pairs.map((pair) => pair.folder);
  const own = files.map((path) => readFolder({ path }));
  const folders = new Set([...above, ...own]);
  const sorted = [...folders].toSorted();

  const entries = sorted.map((folder): readonly [string, readonly FolderCount[]] => {
    const inFolder = pairsByFolder.get(folder) ?? [];

    return [folder, countSubs({ pairs: inFolder })];
  });

  return new Map(entries);
}

/**
 * Surveys the files the person named, folder by folder, in bounded agent jobs. Code an existing contract governs keeps
 * that contract and is not surveyed. Emits one `piece` event per piece, exempt pieces first.
 */
export async function sortPieces({ contracts, emit, exempt, files, includeMixed = false, model, paths, root, runAgent, tools }: SortPiecesInput): Promise<Sorted> {
  const { exempted, surveyed } = selectCandidates({ contracts, exempt, files, paths });

  emitPieces({ emit, pieces: exempted });

  const sized = await readSizes({ files: surveyed, root });
  const index = buildPathIndex({ files });
  const batches = planBatches({ files: sized });
  const folders = countFolders({ files: surveyed });
  const run = await runSurveyJobs({ batches, folders, index, ports: { emit, model, runAgent, tools }, root });
  const pieces = resolveImports({ contracts, index, surveyed: run.surveyed });
  const order = orderPieces({ includeMixed, pieces });

  return { costUsd: run.costUsd, failure: run.failure, order, pieces: [...exempted, ...pieces] };
}
