import type { IsSkipped } from './view-types.mts';

/** Input of `isShown`: the skip rule of a view, and a path relative to the project root, written with `/`. */
type IsShownInput = Readonly<{ isSkipped: IsSkipped; path: string }>;

/** Says whether a view shows a project path: neither it nor any folder on the way to it is left out. */
export function isShown({ isSkipped, path }: IsShownInput): boolean {
  const prefixes: string[] = [];

  for (const name of path.split('/')) {
    const prefix = [...prefixes.slice(-1), name].join('/');

    if (isSkipped({ name, path: prefix })) {
      return false;
    }

    prefixes.push(prefix);
  }

  return true;
}
