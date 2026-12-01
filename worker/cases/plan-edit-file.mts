import { realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { Option, Result } from 'effect';
import { readEntry } from './read-entry.mts';
import { settle } from './settle.mts';

/** Input of `planEditFile`: the scope folder, and an edit's path relative to it. */
type PlanEditFileInput = Readonly<{ directory: string; path: string }>;

/**
 * The file an edit names. `file` is its real absolute path: links are followed as far as the path exists, and the
 * missing names are appended. `isPresent` says the file exists. `isBlocked` says a file or a broken link stands where
 * the path needs a folder or nothing, so no file can be added there.
 */
export type PlannedFile = Readonly<{ file: string; isBlocked: boolean; isPresent: boolean }>;

type IsInsideInput = Readonly<{ child: string; parent: string }>;
type FindExistingInput = Readonly<{ missing: readonly string[]; path: string }>;

/** The deepest part of a path that resolves: its real path, the names below it, and whether a broken link ends it. */
type Existing = Readonly<{ isBroken: boolean; missing: readonly string[]; real: string }>;

function isInside({ child, parent }: IsInsideInput): boolean {
  const rel = relative(parent, child);

  return rel.length > 0 && !rel.startsWith('..') && !isAbsolute(rel);
}

/** Walks up from `path` to the first part that resolves. An entry that is there but does not resolve is a broken link. */
async function findExisting({ missing, path }: FindExistingInput): Promise<Existing> {
  async function readReal(): Promise<string> {
    return await realpath(path);
  }

  const found = await settle({ run: readReal });

  if (Result.isSuccess(found)) {
    return { isBroken: false, missing, real: found.success };
  }

  const entry = await readEntry({ path, shouldFollow: false });

  if (Option.isSome(entry)) {
    return { isBroken: true, missing, real: path };
  }

  const name = basename(path);
  const parent = dirname(path);

  return await findExisting({ missing: [name, ...missing], path: parent });
}

/** Whether a file can never be added below the existing part: it is a broken link, or a file where a folder is needed. */
async function isBlockedBy(existing: Existing): Promise<boolean> {
  if (existing.isBroken) {
    return true;
  }

  const entry = await readEntry({ path: existing.real, shouldFollow: true });

  return existing.missing.length > 0 && Option.exists(entry, (info) => !info.isDirectory());
}

/**
 * Finds where an edit's path lies on the host, or says why it lies outside the scope: it is absolute, climbs out, or
 * leads out through a link.
 */
export async function planEditFile({ directory, path }: PlanEditFileInput): Promise<Result.Result<PlannedFile, string>> {
  const base = await realpath(directory);
  const target = resolve(base, path);

  if (isAbsolute(path) || !isInside({ child: target, parent: base })) {
    return Result.fail('the path leaves the scope');
  }

  const existing = await findExisting({ missing: [], path: target });
  const file = join(existing.real, ...existing.missing);

  if (!isInside({ child: file, parent: base })) {
    return Result.fail('the path leaves the scope through a link');
  }

  const isBlocked = await isBlockedBy(existing);

  return Result.succeed({ file, isBlocked, isPresent: existing.missing.length === 0 && !existing.isBroken });
}
