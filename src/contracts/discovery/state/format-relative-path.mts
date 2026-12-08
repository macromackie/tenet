/** Formatting an on-disk path relative to a project root with `/` separators. */
import { isAbsolute, relative, resolve, sep } from 'node:path';

/** Input of `formatRelativePath`. */
type FormatRelativePathInput = Readonly<{ path: string; root: string }>;

/**
 * Formats `path` relative to `root` with `/` separators when `path` lies inside `root`;
 * otherwise returns the resolved path with `/` separators.
 */
export function formatRelativePath({ path, root }: FormatRelativePathInput): string {
  const resolvedRoot = resolve(root);
  const resolvedPath = resolve(path);
  const rel = relative(resolvedRoot, resolvedPath);

  if (!rel.startsWith('..') && !isAbsolute(rel) && rel.length > 0) {
    return rel.split(sep).join('/');
  }

  return resolvedPath.split(sep).join('/');
}
