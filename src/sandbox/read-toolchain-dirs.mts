import type { Stats } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Result } from 'effect';
import { settle } from '../cases/index.mts';

/** Folders under the home folder that hold toolchains or package caches. They are shown read-only when they exist. */
const TOOLCHAIN_DIRS = [
  '.cache/go-build',
  '.cache/pip',
  '.cache/uv',
  '.cargo',
  '.local/bin',
  '.local/share/mise',
  '.local/share/uv',
  '.npm',
  '.nvm',
  '.pyenv',
  '.rustup',
  'Library/Caches/go-build',
  'go',
] as const;

/** Files inside those folders that may hold credentials. They are hidden even when their folder is shown. */
const TOOLCHAIN_SECRETS = ['.cargo/credentials', '.cargo/credentials.toml'] as const;
const STAT_CONCURRENCY = 16;

/** The toolchain folders that exist, and the credential files inside them that must be hidden. */
type ToolchainDirs = Readonly<{ dirs: readonly string[]; secrets: readonly string[] }>;

/** Input of the toolchain lookup. */
type ReadToolchainDirsInput = Readonly<{ home: string; homes?: readonly string[] }>;

type ReadPresentInput = Readonly<{ isDirectory: boolean; path: string }>;
type KeepPresentInput = Readonly<{ isDirectory: boolean; paths: readonly string[] }>;

async function readPresent({ isDirectory, path }: ReadPresentInput): Promise<readonly string[]> {
  async function readStats(): Promise<Stats> {
    return await stat(path);
  }

  const found = await settle({ run: readStats });

  if (Result.isSuccess(found) && found.success.isDirectory() === isDirectory) {
    return [path];
  }

  return [];
}

async function keepPresent({ isDirectory, paths }: KeepPresentInput): Promise<readonly string[]> {
  const checks = Effect.forEach(paths, (path) => Effect.promise(async () => await readPresent({ isDirectory, path })), {
    concurrency: STAT_CONCURRENCY,
  });

  const present = await Effect.runPromise(checks);

  return present.flat();
}

/** List the toolchain and package cache folders under the home folder(s) that exist, and the credentials inside them. */
export async function readToolchainDirs({ home, homes = [] }: ReadToolchainDirsInput): Promise<ToolchainDirs> {
  const nonEmptyHomes = [home, ...homes].filter((entry) => entry.length > 0);
  const uniqueHomes = [...new Set(nonEmptyHomes)];
  const directoryPaths = uniqueHomes.flatMap((root) => TOOLCHAIN_DIRS.map((directory) => join(root, directory)));
  const secretPaths = uniqueHomes.flatMap((root) => TOOLCHAIN_SECRETS.map((file) => join(root, file)));
  const dirs = await keepPresent({ isDirectory: true, paths: directoryPaths });
  const secrets = await keepPresent({ isDirectory: false, paths: secretPaths });

  return { dirs, secrets };
}
