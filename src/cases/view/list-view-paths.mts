import { glob } from 'node:fs/promises';
import { isShown } from './is-shown.mts';
import type { ViewLayers } from './view-types.mts';

/** Input of `listViewPaths`: the layers, and a glob relative to the project root. */
type ListViewPathsInput = Readonly<{ layers: ViewLayers; pattern: string }>;

/**
 * The paths of the view that match a glob, relative to the project root: first those of the upper layer, then those of
 * the project that the view shows and the upper layer does not hold. Folders match as well as files.
 */
export async function* listViewPaths({ layers, pattern }: ListViewPathsInput): AsyncGenerator<string> {
  const seenPaths = new Set<string>();

  for await (const path of glob(pattern, { cwd: layers.upper })) {
    seenPaths.add(path);

    yield path;
  }

  for await (const path of glob(pattern, { cwd: layers.project })) {
    if (!seenPaths.has(path) && isShown({ isSkipped: layers.isSkipped, path })) {
      yield path;
    }
  }
}
