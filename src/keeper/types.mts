/** Types of the keepers: what the factory takes and the ports it needs. */
import type { Limiter } from '../agent/index.mts';
import type { ViewLayers } from '../cases/index.mts';
import type { Contract, Emit, IsolatedInput, RunAgent, RunIsolated, Tree } from '../protocol/index.mts';

/** Input of `OpenTree`. */
export type OpenTreeInput = { readonly contract: Contract; readonly tree: Tree };

/** A case laid over the project: the layers `read` sees, and the edits or tree `run` asks the sandbox to lay over it. */
export type OpenedCase = { readonly layers: ViewLayers; readonly run: Pick<IsolatedInput, 'edits' | 'tree'> };

/** The tree a keeper reads: the project at `root`, with a case laid over it when there is one. `close` removes the case's files. */
export type OpenedTree = { readonly case?: OpenedCase; readonly close: () => Promise<void>; readonly root: string };

/** Opens a tree, with its case laid over the project, for a keeper to read and run commands on. */
export type OpenTree = (input: OpenTreeInput) => Promise<OpenedTree>;

/** Input of `createKeepers`. */
export type CreateKeepersInput = {
  /** Every contract of the request. Each gets one keeper. */
  readonly contracts: readonly Contract[];
  readonly emit: Emit;
  /** Bounds the top-level jobs. An answer that a keeper asked for takes no slot. */
  readonly limiter: Limiter;
  /** The keeper model id. */
  readonly model: string;
  readonly openTree: OpenTree;
  /** The project root on the host. */
  readonly root: string;
  readonly runAgent: RunAgent;
  readonly runIsolated: RunIsolated;
  /** The state directory, which `read` refuses. */
  readonly stateDirectory: string;
};

