/** The tools of a keeper job, drawn from its five: read, run, write, ask and raise. */
import { Option } from 'effect';
import { createReadTool, createRunTool } from '../../agent/index.mts';
import { readContractPath, readViewContractPath } from '../../cases/index.mts';
import type { Contract, Tool } from '../../protocol/index.mts';
import { createAskTool, createRaiseTool, createWriteTool } from '../tools/index.mts';
import type { OpenedCase } from '../types.mts';
import type { KeeperContext } from './types.mts';

/** Input of `buildTools`. */
type BuildToolsInput = {
  /** False for a keeper answering another keeper, so a question travels one hop. */
  readonly canAsk: boolean;
  readonly context: KeeperContext;
  /** True on a tree with a case applied. `raise` then answers as usual and emits nothing, so the question reaches no one. */
  readonly isCase: boolean;
  /** The case laid over the project, which `read` and `run` then see instead of the project as it is. */
  readonly opened?: OpenedCase;
  /**
   * The clauses a sharpen writes check files for, none listed for a maintain, and none at all for every other job. A
   * check or an answer never writes: a check file written then would make the receipt stale, and an answer changes
   * nothing.
   */
  readonly writer: Option.Option<readonly string[]>;
};

/** Input of `readOwnFolder`. `root` is the project root. */
type ReadOwnFolderInput = { readonly contract: Contract; readonly isCase: boolean; readonly root: string };

/**
 * The keeper's own contract folder as its tools see it: on the host when they see the project, and where the case's
 * view shows it, without the exam's answers, when they see a case.
 */
function readOwnFolder({ contract, isCase, root }: ReadOwnFolderInput): string {
  if (isCase) {
    return readViewContractPath({ contract, path: '', root });
  }

  return readContractPath({ contract, path: '', root });
}

/** Input of `buildTreeTools`: the keeper's context, and the case laid over the project when there is one. */
type BuildTreeToolsInput = { readonly context: KeeperContext; readonly opened?: OpenedCase };

/** The `read` and `run` tools, on the project or on the case laid over it. */
function buildTreeTools({ context, opened }: BuildTreeToolsInput): readonly [Tool, Tool] {
  const { contract, root, runIsolated, stateDirectory } = context;
  const own = readOwnFolder({ contract, isCase: opened !== undefined, root });
  const laid = opened && { case: opened.run, layers: opened.layers };
  const read = createReadTool({ ...laid, own, root, stateDirectory });
  const run = createRunTool({ ...laid, root, runIsolated, scope: contract.scope });

  return [read, run];
}

/** Builds the tools. `write` is left out unless the job may write, and `ask` when the keeper may not ask or has no neighbor. */
export function buildTools({ canAsk, context, isCase, opened, writer }: BuildToolsInput): readonly Tool[] {
  const { claims, contract, emit, neighbors, queryKeeper } = context;
  const [read, run] = buildTreeTools({ context, ...(opened && { opened }) });

  const write = Option.map(writer, (clauses) => {
    const owner = clauses.join(' ');

    return createWriteTool({ claims, contract, emit, owner, root: context.root });
  });

  const ask = createAskTool({ neighbors, queryKeeper });
  const heard = Option.liftPredicate(emit, () => !isCase);
  const raise = createRaiseTool({ contract, emit: heard });
  const asking = Option.liftPredicate(ask, () => canAsk && neighbors.length > 0);

  return [read, run, ...Option.toArray(write), ...Option.toArray(asking), raise];
}
