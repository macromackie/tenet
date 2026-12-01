import { Option, Result } from 'effect';
import { buildLayers, copyLayers, settle, type ViewLayers, type ViewTracker } from '../../cases/index.mts';
import type { IsolatedInput } from '../../protocol/index.mts';
import type { View, ViewKind, ViewMount } from '../overlay/index.mts';
import { prepareOverlay } from './prepare-overlay.mts';

/** Characters an overlay's mount options cannot carry in a path. */
const UNMOUNTABLE = /[,:\\"\n]/v;

/** Input of `openView`: the run's input, the kind of view, the run's state directory and the tracker of its folders. */
type OpenViewInput = Readonly<{ input: IsolatedInput; kind: ViewKind; stateDirectory: string; tracker: ViewTracker }>;

type MountLayersInput = Readonly<{ kind: ViewKind; layers: ViewLayers }>;

/** An overlay where the machine allows one and its paths fit in mount options, and a copy otherwise. */
async function mountLayers({ kind, layers }: MountLayersInput): Promise<ViewMount> {
  const paths = [layers.project, layers.directory];

  if (kind === 'overlay' && !paths.some((path) => UNMOUNTABLE.test(path))) {
    return await prepareOverlay({ layers });
  }

  const root = await copyLayers({ layers });

  return { kind: 'copy', root };
}

/**
 * Build the view of one run: the case laid over the project, then an overlay or a copy of it. A failure removes the
 * run's folder before it is thrown.
 */
export async function openView({ input, kind, stateDirectory, tracker }: OpenViewInput): Promise<View> {
  const tree = Option.fromUndefinedOr(input.tree);
  const edits = input.edits ?? [];
  const layers = await buildLayers({ edits, root: input.root, scope: input.scope ?? '', stateDirectory, tracker, tree });

  async function mount(): Promise<ViewMount> {
    return await mountLayers({ kind, layers });
  }

  const mounted = await settle({ run: mount });

  if (Result.isFailure(mounted)) {
    await layers.dispose();

    throw mounted.failure;
  }

  return { dispose: layers.dispose, layers, mount: mounted.success };
}
