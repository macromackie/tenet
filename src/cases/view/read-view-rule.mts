import { realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Option, Result } from 'effect';
import { settle } from '../settle.mts';
import { ViewError } from '../view-error.mts';
import { readSkipRule } from './read-skip-rule.mts';
import type { BuildViewInput, IsSkipped, StatePlace } from './view-types.mts';

type ReadScopeInput = Readonly<{ path: string; root: string }>;

/** Input of `readViewRule`: the view asked for. */
type ReadViewRuleInput = Readonly<{ input: Omit<BuildViewInput, 'edits'> }>;

/** What a view shows: the real project root, the scope relative to it, the state directory's place and the skip rule. */
type ViewRule = Readonly<{ isSkipped: IsSkipped; root: string; scope: string; state: StatePlace }>;

function convertToPosix(path: string): string {
  return path.split(sep).join('/');
}

function readScope({ path, root }: ReadScopeInput): string {
  const absolute = resolve(root, path);
  const rel = relative(root, absolute);

  if (isAbsolute(path) || rel.startsWith('..') || isAbsolute(rel)) {
    const message = `the scope ${JSON.stringify(path)} leaves the project`;

    throw new ViewError({ message });
  }

  return convertToPosix(rel);
}

/** Resolve symlinks on the longest existing ancestor so macOS `/var` and `/private/var` compare equal. */
async function resolveRealPath(path: string): Promise<string> {
  async function readReal(): Promise<string> {
    return await realpath(path);
  }

  const resolved = await settle({ run: readReal });

  if (Result.isSuccess(resolved)) {
    return resolved.success;
  }

  const parent = dirname(path);

  if (parent === path) {
    return path;
  }

  const realParent = await resolveRealPath(parent);
  const name = basename(path);

  return join(realParent, name);
}

/** Input of `readStatePlace`: a path and the project root, as for `readScope`. */
type ReadStatePlaceInput = ReadScopeInput;

async function readStatePlace({ path, root }: ReadStatePlaceInput): Promise<StatePlace> {
  const joined = resolve(root, path);
  const absolute = await resolveRealPath(joined);
  const between = relative(root, absolute);
  const rel = convertToPosix(between);

  if (rel.length === 0 || rel.startsWith('..') || isAbsolute(rel)) {
    return { inside: Option.none(), outside: Option.some(absolute) };
  }

  return { inside: Option.some(rel), outside: Option.none() };
}

/** Read what a view of the project shows. Throws `ViewError` for a scope that leaves the project. */
export async function readViewRule({ input }: ReadViewRuleInput): Promise<ViewRule> {
  const root = await realpath(input.root);
  const scope = readScope({ path: input.scope, root });
  const state = await readStatePlace({ path: input.stateDirectory, root });
  const replaceScope = Option.isSome(input.tree);
  const isSkipped = readSkipRule({ isScopeReplaced: replaceScope, scope, state });

  return { isSkipped, root, scope, state };
}
