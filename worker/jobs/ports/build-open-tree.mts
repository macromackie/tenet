/** The keepers' `openTree`: the project, or the project with a case laid over it. */
import { Option } from 'effect';
import { buildLayers, createViewTracker, readContractPath } from '../../cases/index.mts';
import type { OpenedTree, OpenTree, OpenTreeInput } from '../../keeper/index.mts';

/** Input of `buildOpenTree`. `stateDirectory` is left out of every view. */
type BuildOpenTreeInput = { readonly stateDirectory: string };

/** Closes nothing, for the project itself. */
async function closeNothing(): Promise<void> {
  await Promise.resolve();
}

/**
 * Builds the `OpenTree` of a job. A tree with no case is the project as it is. A case is laid over the project: its
 * edits, or its tree under the contract's `assets/` as the whole scope, as the runner applies it. Only the case's own
 * files are written, and `read` and `run` see the project through them.
 */
export function buildOpenTree({ stateDirectory }: BuildOpenTreeInput): OpenTree {
  const tracker = createViewTracker();

  return async function openTree({ contract, tree }: OpenTreeInput): Promise<OpenedTree> {
    const exam = tree.case;

    if (exam === undefined) {
      return { close: closeNothing, root: tree.root };
    }

    const named = Option.fromUndefinedOr(exam.tree);
    const folder = Option.map(named, (name) => readContractPath({ contract, path: `assets/${name}`, root: tree.root }));
    const edits = exam.edits ?? [];
    const layers = await buildLayers({ edits, root: tree.root, scope: contract.scope, stateDirectory, tracker, tree: folder });
    const treeRun = Option.map(folder, (path) => ({ tree: path }));
    const run = Option.getOrElse(treeRun, () => ({ edits }));

    return { case: { layers, run }, close: layers.dispose, root: tree.root };
  };
}
