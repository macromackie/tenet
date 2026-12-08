/** Building a run's view: the case laid over the project, then an overlay or a copy of it. */
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { link, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Effect, Option } from 'effect';
import { buildLayers, copyLayers, listWhiteouts, matchUpperFolders, type ViewLayers, type ViewTracker } from '../../cases/index.mts';
import type { IsolatedInput } from '../../protocol/index.mts';
import type { View, ViewKind, ViewMount } from '../overlay/index.mts';
import { SandboxUnavailable } from '../sandbox-error.mts';

/** Characters an overlay's mount options cannot carry in a path. */
const UNMOUNTABLE = /[,:\\"\n]/v;

/** How many whiteouts are linked at once. */
const LINK_CONCURRENCY = 8;

type LinkWhiteoutInput = Readonly<{ target: string; template: string }>;
type MakeWhiteoutsInput = Readonly<{ directory: string; paths: readonly string[]; upper: string }>;
type PrepareOverlayInput = Readonly<{ layers: ViewLayers }>;
type MountLayersInput = Readonly<{ kind: ViewKind; layers: ViewLayers; skippedDirectories?: ReadonlySet<string> }>;

type OpenViewInput = Readonly<{
  input: IsolatedInput;
  kind: ViewKind;
  skippedDirectories?: ReadonlySet<string>;
  stateDirectory: string;
  tracker: ViewTracker;
}>;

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

async function makeWhiteouts({ directory, paths, upper }: MakeWhiteoutsInput): Promise<void> {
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

async function prepareOverlay({ layers }: PrepareOverlayInput): Promise<ViewMount> {
  const paths = await listWhiteouts({ layers });
  const work = join(layers.directory, 'work');
  const merged = join(layers.directory, 'merged');

  await makeWhiteouts({ directory: layers.directory, paths, upper: layers.upper });
  await matchUpperFolders({ project: layers.project, upper: layers.upper });
  await mkdir(work);
  await mkdir(merged);

  return { kind: 'overlay', lower: layers.project, merged, upper: layers.upper, work };
}

async function mountLayers({ kind, layers, skippedDirectories }: MountLayersInput): Promise<ViewMount> {
  const paths = [layers.project, layers.directory];

  if (kind === 'overlay' && !paths.some((path) => UNMOUNTABLE.test(path))) {
    return await prepareOverlay({ layers });
  }

  const root = await copyLayers({ layers, ...(skippedDirectories !== undefined && { skippedDirectories }) });

  return { kind: 'copy', root };
}

/**
 * Build the view of one run: the case laid over the project, then an overlay or a copy of it. A failure removes the
 * run's folder before it is thrown.
 */
export async function openView({ input, kind, skippedDirectories, stateDirectory, tracker }: OpenViewInput): Promise<View> {
  const tree = Option.fromUndefinedOr(input.tree);
  const edits = input.edits ?? [];
  const layers = await buildLayers({ edits, root: input.root, scope: input.scope ?? '', stateDirectory, tracker, tree });
  const mounting = Effect.promise(async () => await mountLayers({ kind, layers, ...(skippedDirectories !== undefined && { skippedDirectories }) }));
  const guarded = Effect.onError(mounting, () => Effect.promise(async () => await layers.dispose()));
  const mount = await Effect.runPromise(guarded);

  return { dispose: layers.dispose, layers, mount };
}
