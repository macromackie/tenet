import type { Stats } from 'node:fs';
import { stat } from 'node:fs/promises';
import { posix, resolve } from 'node:path';
import { Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import type { Tool } from '../../protocol/index.mts';
import { ReadRefused } from './read-refused.mts';

/** Input of `guardRead`. `path` is the piece's file, relative to the project root `root`. */
type GuardReadInput = { readonly path: string; readonly read: Tool; readonly root: string };

type ToolCall = { readonly arguments: unknown };

type ReadStatsInput = { readonly file: string };

/** Normalizes a project path for comparison, so `./SRC//a.ts` and `src/a.ts` name one file on any file system. */
function normalizePath(path: string): string {
  const slashed = path.replaceAll('\\', '/');
  const normalized = posix.normalize(slashed);

  return normalized.replace(/^\.\//v, '').toLowerCase();
}

/** Whether a read call is a search by pattern. */
function isSearch(toolArguments: unknown): boolean {
  return typeof toolArguments === 'object' && toolArguments !== null && 'pattern' in toolArguments;
}

/** The path a read call names, when it names one. */
function readCallPath(toolArguments: unknown): Option.Option<string> {
  if (typeof toolArguments !== 'object' || toolArguments === null) {
    return Option.none();
  }

  if (!('path' in toolArguments) || typeof toolArguments.path !== 'string') {
    return Option.none();
  }

  return Option.some(toolArguments.path);
}

/** The file's status after following links, none when it cannot be read. */
async function readStats({ file }: ReadStatsInput): Promise<Option.Option<Stats>> {
  async function runStat(): Promise<Stats> {
    return await stat(file);
  }

  const found = await settle({ run: runStat });

  return Result.getSuccess(found);
}

type IsSameFileInput = { readonly named: string; readonly own: string };

/** Whether two files are one: equal once normalized, or one device and inode, which a link or another spelling shares. */
async function isSameFile({ named, own }: IsSameFileInput): Promise<boolean> {
  const first = await readStats({ file: named });
  const second = await readStats({ file: own });

  if (Option.isNone(first) || Option.isNone(second)) {
    return false;
  }

  return first.value.dev === second.value.dev && first.value.ino === second.value.ino;
}

/**
 * Wraps the read tool for a shadow writer. A read of the piece's own file is refused, under any spelling, through a
 * symbolic or hard link, or with another letter case. A search is refused too, because a match could show lines of
 * the body. Every other call goes to the read tool unchanged.
 */
export function guardRead({ path, read, root }: GuardReadInput): Tool {
  const own = resolve(root, path);
  const ownName = normalizePath(path);
  const ownRefusal = `${JSON.stringify(path)} is the piece being rewritten, and a shadow is written without its body`;

  async function execute(call: ToolCall): Promise<unknown> {
    if (isSearch(call.arguments)) {
      throw new ReadRefused({ message: 'search is off while a shadow is written, because a match could show the body of the piece' });
    }

    const named = readCallPath(call.arguments);
    const isOwnName = Option.exists(named, (given) => normalizePath(given) === ownName);
    const target = Option.map(named, (given) => resolve(root, given));
    const isOwnFile = Option.isSome(target) && (await isSameFile({ named: target.value, own }));

    if (isOwnName || isOwnFile) {
      throw new ReadRefused({ message: ownRefusal });
    }

    return await read.execute(call);
  }

  return { ...read, execute };
}
