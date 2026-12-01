import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { link, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Effect } from 'effect';
import { SandboxUnavailable } from '../sandbox-error.mts';

/** How many whiteouts are linked at once. */
const LINK_CONCURRENCY = 8;

/** Input of `makeWhiteouts`: the run's folder, the upper layer, and the project paths to cover. */
type MakeWhiteoutsInput = Readonly<{ directory: string; paths: readonly string[]; upper: string }>;

/** Input of `linkWhiteout`: the whiteout made first, and the path in the upper layer to cover. */
type LinkWhiteoutInput = Readonly<{ target: string; template: string }>;

/** Make one whiteout with `mknod`, or throw `SandboxUnavailable` when the machine does not let this user make one. */
async function makeTemplate(template: string): Promise<void> {
  const child = execFile('mknod', [template, 'c', '0', '0']);
  const values: readonly unknown[] = await once(child, 'exit');
  const [code] = values;

  if (code !== 0) {
    const message = `mknod could not make an overlay whiteout at ${JSON.stringify(template)}`;

    throw new SandboxUnavailable({ message });
  }
}

async function linkWhiteout({ target, template }: LinkWhiteoutInput): Promise<void> {
  const folder = dirname(target);

  await mkdir(folder, { recursive: true });
  await link(template, target);
}

/**
 * Cover each path in the upper layer with an overlay whiteout: a character device numbered 0, 0, which Linux lets any
 * user make. One is made with `mknod` and the others are hard links to it, which the overlay treats alike, so a run
 * starts one process however many paths it hides.
 */
export async function makeWhiteouts({ directory, paths, upper }: MakeWhiteoutsInput): Promise<void> {
  if (paths.length === 0) {
    return;
  }

  const template = join(directory, 'whiteout');

  await makeTemplate(template);

  const targets = paths.map((path) => join(upper, path));

  const linking = Effect.forEach(targets, (target) => Effect.promise(async () => await linkWhiteout({ target, template })), {
    concurrency: LINK_CONCURRENCY,
    discard: true,
  });

  await Effect.runPromise(linking);
}
