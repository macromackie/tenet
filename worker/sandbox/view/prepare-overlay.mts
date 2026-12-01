import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { listWhiteouts, matchUpperFolders, type ViewLayers } from '../../cases/index.mts';
import type { ViewMount } from '../overlay/index.mts';
import { makeWhiteouts } from './make-whiteouts.mts';

/** Input of `prepareOverlay`: the layers of the run. */
type PrepareOverlayInput = Readonly<{ layers: ViewLayers }>;

/**
 * Make the layers ready to mount as an overlay: whiteouts in the upper layer for every entry the view leaves out,
 * folders that look as they do in the project, and the overlay's empty work and mount folders. Nothing of the project
 * is copied.
 */
export async function prepareOverlay({ layers }: PrepareOverlayInput): Promise<ViewMount> {
  const paths = await listWhiteouts({ layers });
  const work = join(layers.directory, 'work');
  const merged = join(layers.directory, 'merged');

  await makeWhiteouts({ directory: layers.directory, paths, upper: layers.upper });
  await matchUpperFolders({ project: layers.project, upper: layers.upper });
  await mkdir(work);
  await mkdir(merged);

  return { kind: 'overlay', lower: layers.project, merged, upper: layers.upper, work };
}
