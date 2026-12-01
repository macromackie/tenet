/** How a view reaches a command: a plain copy, or an overlay of the project and the case. */
import type { ViewLayers } from '../../cases/index.mts';

/** The kind of view a machine allows: an overlay where the kernel or Docker can mount one, and a copy otherwise. */
export type ViewKind = 'copy' | 'overlay';

/**
 * A view as a command's sandbox mounts it at the project's path. A copy is a host folder. An overlay is mounted when
 * the command starts, from the project as its lower layer and the case's upper layer, and is gone when it ends.
 */
export type ViewMount =
  | Readonly<{ kind: 'copy'; root: string }>
  | Readonly<{ kind: 'overlay'; lower: string; merged: string; upper: string; work: string }>;

/** A run's view: its layers, how the sandbox mounts it, and `dispose`, which removes the run's folder. */
export type View = Readonly<{ dispose: () => Promise<void>; layers: ViewLayers; mount: ViewMount }>;
