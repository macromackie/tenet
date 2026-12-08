/** Finds the project files a path names: a file, a folder, or a file named without its extension. */

import type { PathIndex } from './path-index.mts';

/** Input of `resolvePath`. */
type ResolvePathInput = { readonly index: PathIndex; readonly path: string };

const LEADING_DOT_SLASH = /^(?:\.\/)+/v;
const TRAILING_SLASH = /\/+$/v;

/** Returns the files the path names, or none when it names nothing in the project. */
export function resolvePath({ index, path }: ResolvePathInput): readonly string[] {
  const normal = path.replace(LEADING_DOT_SLASH, '').replace(TRAILING_SLASH, '');

  if (index.files.has(normal)) {
    return [normal];
  }

  return index.folders.get(normal) ?? index.stems.get(normal) ?? [];
}
