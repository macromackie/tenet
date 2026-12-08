/** Resolving a command path argument relative to `context.start` into a root-relative path. */
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { Option } from 'effect';
import type { ProjectContext } from './types.mts';

/** Input of `resolveRelativePath`. */
type ResolveRelativePathInput = Readonly<{ argument: string; context: ProjectContext }>;

/**
 * Resolves a command argument relative to `context.start` into a `/`-separated path relative to the project root, or
 * `.` for the root itself. Returns `Option.none()` when the path lies outside the project.
 */
export function resolveRelativePath({ argument, context }: ResolveRelativePathInput): Option.Option<string> {
  const joined = resolve(context.start, argument);
  const root = resolve(context.project.root);
  const rel = relative(root, joined);

  if (rel.startsWith('..') || isAbsolute(rel)) {
    return Option.none();
  }

  const normalized = rel.split(sep).join('/');

  if (normalized.length === 0) {
    return Option.some('.');
  }

  return Option.some(normalized);
}
