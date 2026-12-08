/** Finding the project root from a starting directory. */
import type { Stats } from 'node:fs';
import { lstat, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Effect, Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import { CONFIG_FILE } from './constants.mts';

/** Input of `findProjectRoot`. */
type FindProjectRootInput = Readonly<{ start: string }>;

type ListAncestorsInput = Readonly<{ start: string }>;
type FolderInput = Readonly<{ folder: string }>;

function listAncestors({ start }: ListAncestorsInput): readonly string[] {
  const resolved = resolve(start);
  const ancestors: string[] = [resolved];
  let current = resolved;
  let parent = dirname(current);

  while (parent !== current) {
    ancestors.push(parent);

    current = parent;
    parent = dirname(current);
  }

  return ancestors;
}

async function hasConfigFile({ folder }: FolderInput): Promise<boolean> {
  const candidate = join(folder, CONFIG_FILE);

  async function inspect(): Promise<Stats> {
    return await stat(candidate);
  }

  const settled = await settle({ run: inspect });

  return Result.isSuccess(settled) && settled.success.isFile();
}

async function hasGitEntry({ folder }: FolderInput): Promise<boolean> {
  const candidate = join(folder, '.git');

  async function inspect(): Promise<Stats> {
    return await lstat(candidate);
  }

  const settled = await settle({ run: inspect });

  return Result.isSuccess(settled);
}

type CheckAncestorsInput = Readonly<{
  ancestors: readonly string[];
  kind: 'config' | 'git';
}>;

type MatchFolderInput = Readonly<{ folder: string; kind: 'config' | 'git' }>;

async function isMatchingFolder({ folder, kind }: MatchFolderInput): Promise<boolean> {
  if (kind === 'config') {
    return await hasConfigFile({ folder });
  }

  return await hasGitEntry({ folder });
}

async function findFirstAncestor({ ancestors, kind }: CheckAncestorsInput): Promise<Option.Option<string>> {
  const work = Effect.forEach(ancestors, (folder) => Effect.promise(async () => await isMatchingFolder({ folder, kind })), {
    concurrency: 1,
  });

  const matches = await Effect.runPromise(work);
  const index = matches.indexOf(true);
  const found = ancestors[index];

  if (found === undefined) {
    return Option.none();
  }

  return Option.some(found);
}

/**
 * Finds the project root for a command started in `start`: the nearest ancestor holding `tenet.toml`, else the
 * nearest ancestor holding a `.git` entry, else `start`.
 */
export async function findProjectRoot({ start }: FindProjectRootInput): Promise<string> {
  const ancestors = listAncestors({ start });
  const configRoot = await findFirstAncestor({ ancestors, kind: 'config' });

  if (Option.isSome(configRoot)) {
    return configRoot.value;
  }

  const gitRoot = await findFirstAncestor({ ancestors, kind: 'git' });

  if (Option.isSome(gitRoot)) {
    return gitRoot.value;
  }

  return resolve(start);
}
