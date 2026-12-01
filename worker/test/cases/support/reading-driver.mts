/** Looks at a view as a keeper's `read` tool does: through the case's layers, with no command and no copy. */
import { lstat, readFile, readlink, stat } from 'node:fs/promises';
import { Option, Result } from 'effect';
import { buildLayers, createViewTracker, listViewPaths, findViewPath, settle, ViewError, type ViewLayers } from '../../../cases/index.mts';
import type { ViewDriver, ViewOptions, ViewPathInput } from './view-driver.mts';

const MS_PER_SECOND = 1_000;

/** Every path, dot folders and dot files included, which a plain recursive star leaves out. */
const EVERY_PATH = '{**/*,**/.*,**/.*/**}';

type ApplyLayersInput<Value> = Readonly<{ apply: (layers: ViewLayers) => Promise<Value>; options: ViewOptions }>;

/** Input of a look at one path of the layers. */
type FindFileInput = Readonly<{ layers: ViewLayers; path: string }>;

async function applyLayers<Value>({ apply, options }: ApplyLayersInput<Value>): Promise<Value> {
  const { edits = [], root, scope, stateDirectory = '.tenet', tree } = options;
  const tracker = createViewTracker();
  const folder = Option.fromUndefinedOr(tree);
  const layers = await buildLayers({ edits, root, scope, stateDirectory, tracker, tree: folder });

  try {
    return await apply(layers);
  } finally {
    await layers.dispose();
  }
}

async function findFile({ layers, path }: FindFileInput): Promise<string> {
  const located = await findViewPath({ layers, path });

  return Option.getOrThrow(located);
}

async function listLayerFiles(layers: ViewLayers): Promise<readonly string[]> {
  const found: string[] = [];

  for await (const path of listViewPaths({ layers, pattern: EVERY_PATH })) {
    const file = await findFile({ layers, path });
    const info = await lstat(file);

    if (!info.isDirectory()) {
      found.push(path);
    }
  }

  return found.toSorted();
}

async function readLayerMtime(input: FindFileInput): Promise<number> {
  const file = await findFile(input);
  const info = await stat(file);

  return info.mtimeMs / MS_PER_SECOND;
}

async function readLayerLink(input: FindFileInput): Promise<string> {
  const file = await findFile(input);

  return await readlink(file);
}

async function readLayerText(input: FindFileInput): Promise<string> {
  const file = await findFile(input);

  return await readFile(file, 'utf-8');
}

async function listFiles(options: ViewOptions): Promise<readonly string[]> {
  return await applyLayers({ apply: listLayerFiles, options });
}

async function applyNothing(): Promise<void> {
  await Promise.resolve();
}

async function readFailure(options: ViewOptions): Promise<string> {
  async function build(): Promise<void> {
    await applyLayers({ apply: applyNothing, options });
  }

  const built = await settle({ run: build });

  if (Result.isFailure(built)) {
    return built.failure.message;
  }

  return 'the view was built';
}

async function readLink(input: ViewPathInput): Promise<string> {
  async function apply(layers: ViewLayers): Promise<string> {
    return await readLayerLink({ layers, path: input.path });
  }

  return await applyLayers({ apply, options: input });
}

async function readMtime(input: ViewPathInput): Promise<number> {
  async function apply(layers: ViewLayers): Promise<number> {
    return await readLayerMtime({ layers, path: input.path });
  }

  return await applyLayers({ apply, options: input });
}

async function readText(input: ViewPathInput): Promise<string> {
  async function apply(layers: ViewLayers): Promise<string> {
    return await readLayerText({ layers, path: input.path });
  }

  return await applyLayers({ apply, options: input });
}

async function writeAndRead(): Promise<string> {
  const error = new ViewError({ message: 'a reading runs no command' });

  return await Promise.reject(error);
}

async function isAvailable(): Promise<boolean> {
  return await Promise.resolve(true);
}

/** A driver that reads the layers of a case directly, as the `read` tool of a keeper's reading does. */
export function createReadingDriver(): ViewDriver {
  return { canRunCommands: false, isAvailable, listFiles, name: 'reading', readFailure, readLink, readMtime, readText, writeAndRead };
}
