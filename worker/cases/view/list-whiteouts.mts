import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { Effect, Result } from 'effect';
import { settle } from '../settle.mts';
import type { IsSkipped, ViewLayers } from './view-types.mts';

/** How many project folders are read at once. */
const WALK_CONCURRENCY = 8;

/** What the upper layer holds at a path: a folder, or any other entry. */
type UpperKind = 'folder' | 'other';

type WalkInput = Readonly<{
  hidden: boolean;
  isSkipped: IsSkipped;
  kinds: ReadonlyMap<string, UpperKind>;
  path: string;
  project: string;
}>;

/** Input of `listWhiteouts`: the layers an overlay is mounted from. */
type ListWhiteoutsInput = Readonly<{ layers: ViewLayers }>;

async function readUpperKinds(upper: string): Promise<ReadonlyMap<string, UpperKind>> {
  const entries = await readdir(upper, { recursive: true, withFileTypes: true });

  const pairs = entries.map((entry): readonly [string, UpperKind] => {
    const absolute = join(entry.parentPath, entry.name);
    const path = relative(upper, absolute).split(sep).join('/');

    if (entry.isDirectory()) {
      return [path, 'folder'];
    }

    return [path, 'other'];
  });

  return new Map(pairs);
}

async function readEntries(directory: string): Promise<readonly Dirent[]> {
  async function readFolder(): Promise<readonly Dirent[]> {
    return await readdir(directory, { withFileTypes: true });
  }

  const found = await settle({ run: readFolder });

  return Result.getOrElse(found, () => []);
}

/**
 * The whiteouts a project folder needs. A hidden entry the upper layer does not hold needs one. A hidden folder the
 * upper layer holds as a folder too is merged by the overlay, so each of its own entries is hidden in turn. A shown
 * folder is walked for hidden entries further down, unless the upper layer replaces it.
 */
async function walkFolder(input: WalkInput): Promise<readonly string[]> {
  async function walkEntry(entry: Dirent): Promise<readonly string[]> {
    const path = [input.path, entry.name].filter((part) => part.length > 0).join('/');
    const kind = input.kinds.get(path);
    const hidden = input.hidden || input.isSkipped({ name: entry.name, path });

    if (hidden && kind === undefined) {
      return [path];
    }

    if (entry.isDirectory() && (kind === 'folder' || kind === undefined)) {
      return await walkFolder({ ...input, hidden, path });
    }

    return [];
  }

  const folder = join(input.project, input.path);
  const entries = await readEntries(folder);

  const walking = Effect.forEach(entries, (entry) => Effect.promise(async () => await walkEntry(entry)), {
    concurrency: WALK_CONCURRENCY,
  });

  const found = await Effect.runPromise(walking);

  return found.flat();
}

/**
 * The project paths an overlay must cover with whiteouts so that it shows exactly what a copy of the layers shows:
 * each topmost entry the view leaves out, unless the upper layer holds its own entry there. It reads every folder the
 * view shows, and writes nothing.
 */
export async function listWhiteouts({ layers }: ListWhiteoutsInput): Promise<readonly string[]> {
  const kinds = await readUpperKinds(layers.upper);
  const found = await walkFolder({ hidden: false, isSkipped: layers.isSkipped, kinds, path: '', project: layers.project });

  return found.toSorted();
}
