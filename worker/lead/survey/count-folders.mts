/** Counts, for every folder of the surveyed files, how many of them each of its subfolders holds. */

import type { FolderCount } from './build-survey-message.mts';
import { readFolder } from './paths/index.mts';

/** Input of `countFolders`. */
type CountFoldersInput = { readonly files: readonly string[] };

type FolderPair = { readonly folder: string; readonly sub: string };

type ReadPairsInput = { readonly path: string };

type CountSubsInput = { readonly pairs: readonly FolderPair[] };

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
export function countFolders({ files }: CountFoldersInput): ReadonlyMap<string, readonly FolderCount[]> {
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
