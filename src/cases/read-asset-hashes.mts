import type { Dirent, Stats } from 'node:fs';
import { lstat, readdir, readlink } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { type Cause, Effect, Result } from 'effect';
import { hashBytes } from './hash-bytes.mts';
import { hashFile } from './hash-file.mts';
import { settle } from './settle.mts';

const HASH_CONCURRENCY = 16;

/** Input of the asset hashes: the `assets/` folder and folders under it, written with `/`. */
type ReadAssetHashesInput = Readonly<{ assets: string; folders: readonly string[] }>;

type HashEntryInput = Readonly<{ assets: string; entry: Dirent }>;
type ListFolderInput = Readonly<{ assets: string; folder: string }>;
type IsGoneInput = Readonly<{ error: Cause.UnknownError }>;

/** A regular file hashes by its bytes and a link by the text it points to. Nothing else is hashed. */
async function hashEntry({ assets, entry }: HashEntryInput): Promise<readonly (readonly [string, string])[]> {
  const full = join(entry.parentPath, entry.name);
  const path = relative(assets, full).split(sep).join('/');

  if (entry.isSymbolicLink()) {
    const target = await readlink(full);
    const bytes = Buffer.from(target);

    return [[path, hashBytes({ bytes })]];
  }

  if (entry.isFile()) {
    return [[path, await hashFile({ path: full })]];
  }

  return [];
}

/** Whether a file system failure says that the entry no longer exists. */
function isGone({ error }: IsGoneInput): boolean {
  const { cause } = error;

  return cause instanceof Error && 'code' in cause && cause.code === 'ENOENT';
}

/**
 * Hashes a listed entry. The exams of one contract's clauses run at the same time, and one may remove its check file
 * between another's listing and hashing of `assets/checks/`. A removed entry is no longer under the folder, so it
 * hashes as nothing. Any other failure fails.
 */
async function hashListed(input: HashEntryInput): Promise<readonly (readonly [string, string])[]> {
  const hashing = Effect.tryPromise(async () => await hashEntry(input));
  const kept = Effect.catchIf(hashing, (error) => isGone({ error }), () => Effect.succeed([]));

  return await Effect.runPromise(kept);
}

/** The entries under a folder that is a real folder, not a link; nothing for anything else. */
async function listFolder({ assets, folder }: ListFolderInput): Promise<readonly Dirent[]> {
  const directory = join(assets, folder);

  async function readStats(): Promise<Stats> {
    return await lstat(directory);
  }

  const found = await settle({ run: readStats });
  const isRealFolder = Result.isSuccess(found) && found.success.isDirectory();

  if (!isRealFolder) {
    return [];
  }

  return await readdir(directory, { recursive: true, withFileTypes: true });
}

/**
 * Hash every file under some folders of `assets/`, without following links, keyed by its path under `assets/`. The
 * gate writes this as a check's `files`, and the cases hash covers the trees it names this way.
 */
export async function readAssetHashes({ assets, folders }: ReadAssetHashesInput): Promise<ReadonlyMap<string, string>> {
  const listing = Effect.forEach(folders, (folder) => Effect.promise(async () => await listFolder({ assets, folder })), { concurrency: 1 });
  const entries = await Effect.runPromise(listing);
  const flat = entries.flat();

  const hashing = Effect.forEach(flat, (entry) => Effect.promise(async () => await hashListed({ assets, entry })), {
    concurrency: HASH_CONCURRENCY,
  });

  const pairs = await Effect.runPromise(hashing);
  const hashed = pairs.flat();

  return new Map(hashed);
}
