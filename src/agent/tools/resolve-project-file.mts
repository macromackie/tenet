/** Decides whether a tool may read a file of the project, after following links. */
import { realpath, stat } from 'node:fs/promises';
import { relative } from 'node:path';
import { Option } from 'effect';
import { readIfPresent } from '../read-if-present.mts';
import type { ToolFiles } from './open-tool-files.mts';
import { type ProjectPath, resolveProjectPath, type ResolveProjectPathInput } from './resolve-project-path.mts';

/** Input of `resolveProjectFile`: a path's rules, and the files of the tree it is read from, rooted at `root`. */
type ResolveProjectFileInput = Omit<ResolveProjectPathInput, 'root'> & { readonly files: ToolFiles };

/** Follows links from an allowed path and refuses a target that is refused itself or is not a regular file. */
type ResolveTargetInput = ResolveProjectFileInput & { readonly realOwn: Option.Option<string>; readonly realRoot: string };

/** The real path of the keeper's own folder, or none when there is none or it does not exist. */
async function readRealOwn(own: Option.Option<string>): Promise<Option.Option<string>> {
  if (Option.isNone(own)) {
    return own;
  }

  const reading = realpath(own.value);

  return await readIfPresent({ reading });
}

async function resolveTarget({ files, hidden, path, realOwn, realRoot }: ResolveTargetInput): Promise<ProjectPath> {
  const target = await files.readReal({ path });
  const between = relative(realRoot, target);
  const followed = resolveProjectPath({ hidden, own: realOwn, path: between, root: realRoot });

  if ('refused' in followed) {
    return { refused: `${path} is a link: ${followed.refused}` };
  }

  const located = await files.findFile({ path: between });
  const info = await stat(located);

  if (!info.isFile()) {
    return { refused: `${path} is not a file` };
  }

  return { path };
}

/**
 * Resolves `path` like `resolveProjectPath`, then follows links and checks the target the same way, so a link cannot
 * lead out of the project or into a refused folder. A path that is not a regular file is refused.
 */
export async function resolveProjectFile({ files, hidden, own, path }: ResolveProjectFileInput): Promise<ProjectPath> {
  const named = resolveProjectPath({ hidden, own, path, root: files.root });

  if ('refused' in named) {
    return named;
  }

  const realRoot = await realpath(files.root);
  const realOwn = await readRealOwn(own);

  return await resolveTarget({ files, hidden, own, path: named.path, realOwn, realRoot });
}
