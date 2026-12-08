/** The files the `read` tool reads: the project as it is, or a case laid over it. */
import { glob, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Option } from 'effect';
import { listViewPaths, findViewPath, type ViewLayers } from '../../cases/index.mts';
import { ToolError } from './tool-error.mts';

/** Input of `findFile`: a path of the tree, relative to its root or absolute for a keeper's own folder outside it. */
type FindFileInput = { readonly path: string };

/** Input of `readReal`: a path of the tree, as for `findFile`. */
type ReadRealInput = FindFileInput;

/** Input of `listPaths`: a glob relative to the tree's root. */
type ListPathsInput = { readonly pattern: string };

/**
 * A tree a tool reads, with `root` as the project root. `listPaths` lists paths that match a glob, folders included.
 * `findFile` gives the host file to read for a path. `readReal` gives the path a path's links lead to, absolute, in the
 * tree's terms.
 */
export type ToolFiles = {
  readonly findFile: (input: FindFileInput) => Promise<string>;
  readonly listPaths: (input: ListPathsInput) => AsyncIterable<string>;
  readonly readReal: (input: ReadRealInput) => Promise<string>;
  readonly root: string;
};

/** Input of `openToolFiles`: the project root, and the case laid over it when the tool reads one. */
type OpenToolFilesInput = { readonly layers: Option.Option<ViewLayers>; readonly root: string };

/** Input of `openCase`: the case's layers and the project root. */
type ReadCaseFilesInput = { readonly layers: ViewLayers; readonly root: string };

function readProjectFiles(root: string): ToolFiles {
  function listPaths({ pattern }: ListPathsInput): AsyncIterable<string> {
    return glob(pattern, { cwd: root });
  }

  async function findFile({ path }: FindFileInput): Promise<string> {
    const file = resolve(root, path);

    return await Promise.resolve(file);
  }

  async function readReal({ path }: ReadRealInput): Promise<string> {
    const file = resolve(root, path);

    return await realpath(file);
  }

  return { findFile, listPaths, readReal, root };
}

function readCaseFiles({ layers, root }: ReadCaseFilesInput): ToolFiles {
  async function findFile({ path }: FindFileInput): Promise<string> {
    const absolute = resolve(layers.project, path);
    const rel = relative(layers.project, absolute);
    const isInside = !rel.startsWith('..') && !isAbsolute(rel);
    const viewPath = rel.split(sep).join('/');
    const located = isInside && (await findViewPath({ layers, path: viewPath }));

    if (located === false || Option.isNone(located)) {
      const message = `${JSON.stringify(path)} does not exist`;

      throw new ToolError({ message });
    }

    return located.value;
  }

  async function readReal({ path }: ReadRealInput): Promise<string> {
    const file = await findFile({ path });
    const real = await realpath(file);
    const above = relative(layers.upper, real);

    if (above.startsWith('..') || isAbsolute(above)) {
      return real;
    }

    return join(layers.project, above);
  }

  function listPaths({ pattern }: ListPathsInput): AsyncIterable<string> {
    return listViewPaths({ layers, pattern });
  }

  return { findFile, listPaths, readReal, root };
}

/** Open the files a tool reads. A case's files are read through its layers, so the project is never copied. */
export function openToolFiles({ layers, root }: OpenToolFilesInput): ToolFiles {
  if (Option.isNone(layers)) {
    return readProjectFiles(root);
  }

  return readCaseFiles({ layers: layers.value, root });
}
