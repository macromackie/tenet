import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { Effect, Option, Result } from 'effect';
import { settle } from '../settle.mts';
import { ViewError } from '../view-error.mts';
import { copyCaseFiles } from './copy-case-files.mts';
import type { ViewTracker } from './create-view-tracker.mts';
import { editViewFiles } from './edit-view-files.mts';
import { readViewRule } from './read-view-rule.mts';
import type { BuildViewInput, IsSkipped, StatePlace, ViewLayers } from './view-types.mts';

/** Input of `buildLayers`: the view asked for, and the tracker that owns the run's folder. */
type BuildLayersInput = BuildViewInput & Readonly<{ tracker: ViewTracker }>;

type WriteEditsInput = Readonly<{ input: BuildViewInput; isSkipped: IsSkipped; root: string; scope: string; state: StatePlace; upper: string }>;

/** Input of `writeEdit`: one edited file, the project root and the upper layer. */
type WriteEditInput = Readonly<{ file: string; isAdded: boolean; root: string; text: string; upper: string }>;

/** How many edited files are written at once. */
const WRITE_CONCURRENCY = 4;

/** An edited file is written anew in the upper layer, with the mode of the project's file. An added file has no mode to keep. */
async function writeEdit({ file, isAdded, root, text, upper }: WriteEditInput): Promise<void> {
  const rel = relative(root, file);
  const target = join(upper, rel);
  const folder = dirname(target);

  await mkdir(folder, { recursive: true });

  if (!isAdded) {
    await copyFile(file, target);
  }

  await writeFile(target, text);
}

async function writeEdits({ input, isSkipped, root, scope, upper }: WriteEditsInput): Promise<void> {
  const edited = await editViewFiles({ edits: input.edits, isSkipped, root, scope });

  const writing = Effect.forEach(edited, (file) => Effect.promise(async () => await writeEdit({ ...file, root, upper })), {
    concurrency: WRITE_CONCURRENCY,
    discard: true,
  });

  await Effect.runPromise(writing);
}

/** A case is edits or a tree, never both. */
function assertOneCaseKind(input: BuildViewInput): void {
  if (input.edits.length > 0 && Option.isSome(input.tree)) {
    throw new ViewError({ message: 'a case has edits or a tree, never both' });
  }
}

async function fillLayers(fill: WriteEditsInput): Promise<void> {
  await mkdir(fill.upper);
  await copyCaseFiles(fill);
  await writeEdits(fill);
}

/**
 * Lay a case over the project: the project as it is below, and in a new folder above only the case's own files. It
 * costs what the case's files cost, whatever the size of the project, and the project itself is only read. A failed
 * edit throws `EditError`, and a scope, tree or case that cannot be laid out throws `ViewError`, after the folder is
 * removed.
 */
export async function buildLayers({ tracker, ...input }: BuildLayersInput): Promise<ViewLayers> {
  assertOneCaseKind(input);

  const { isSkipped, root, scope, state } = await readViewRule({ input });
  const { directory, dispose } = await tracker.makeDirectory();
  const upper = join(directory, 'upper');

  async function fill(): Promise<void> {
    await fillLayers({ input, isSkipped, root, scope, state, upper });
  }

  const filled = await settle({ run: fill });

  if (Result.isFailure(filled)) {
    await dispose();

    throw filled.failure;
  }

  return { directory, dispose, isSkipped, project: root, upper };
}
