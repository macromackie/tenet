import { join } from 'node:path';
import { Option } from 'effect';
import { readEntry } from '../read-entry.mts';
import { isShown } from './is-shown.mts';
import type { ViewLayers } from './view-types.mts';

/** Input of `findViewPath`: the layers, and a path relative to the project root, written with `/`. */
type FindViewPathInput = Readonly<{ layers: ViewLayers; path: string }>;

async function isPresent(path: string): Promise<boolean> {
  const found = await readEntry({ path, shouldFollow: false });

  return Option.isSome(found);
}

/**
 * Where a path of the view lies on the host: in the upper layer when the case wrote it, in the project when the view
 * shows the project's entry, and nowhere otherwise. Links are not followed.
 */
export async function findViewPath({ layers, path }: FindViewPathInput): Promise<Option.Option<string>> {
  const above = join(layers.upper, path);

  if (await isPresent(above)) {
    return Option.some(above);
  }

  const below = join(layers.project, path);
  const isBelow = isShown({ isSkipped: layers.isSkipped, path }) && (await isPresent(below));

  return Option.liftPredicate(below, () => isBelow);
}
