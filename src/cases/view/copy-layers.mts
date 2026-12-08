import { join } from 'node:path';
import { copyTree } from '../copy-tree.mts';
import type { ViewLayers } from './view-types.mts';

/** Input of `copyLayers`: the layers to lay out as one folder, plus optional top-level directories to leave out. */
type CopyLayersInput = Readonly<{
  layers: ViewLayers;
  skippedDirectories?: ReadonlySet<string>;
}>;

function isNothingSkipped(): boolean {
  return false;
}

/**
 * Lay the layers out as one plain copy in the run's folder, for a machine that allows no overlay, and return its path.
 * The project is copied without the entries the view leaves out, with reflinks where the file system has them and
 * never with hard links, so no file of the copy is a file of the project. The case's own files are copied over it.
 */
export async function copyLayers({ layers, skippedDirectories }: CopyLayersInput): Promise<string> {
  const root = join(layers.directory, 'copy');

  function isSkipped(entry: { readonly name: string; readonly path: string }): boolean {
    if (skippedDirectories?.has(entry.path) === true) {
      return true;
    }

    return layers.isSkipped(entry);
  }

  await copyTree({ isSkipped, source: layers.project, target: root });
  await copyTree({ isSkipped: isNothingSkipped, source: layers.upper, target: root });

  return root;
}
