/** The read tool of the case writer, which refuses the keeper's checks and receipt. */

import { posix } from 'node:path';
import { Option } from 'effect';
import type { Contract, Tool } from '../protocol/index.mts';
import { ToolRefused } from './tool-refused.mts';

/** Input of `guardRead`. */
type GuardReadInput = { readonly contract: Contract; readonly read: Tool };

type ListNamedPathsInput = { readonly arguments: unknown };

type IsHiddenInput = { readonly hidden: readonly string[]; readonly path: string };

type ListHiddenInput = { readonly contract: Contract };

/** Every string the call names at its top level, alone or in a list, since any of them may be a path. */
function listNamedPaths({ arguments: toolArguments }: ListNamedPathsInput): readonly string[] {
  if (typeof toolArguments !== 'object' || toolArguments === null) {
    return [];
  }

  const values: readonly unknown[] = Object.values(toolArguments);

  return values.flatMap((value): readonly unknown[] => {
    if (Array.isArray(value)) {
      return value;
    }

    return [value];
  }).filter((value) => typeof value === 'string');
}

/** The folder and file that would show the examiner the keeper's checks, as normalized lower-case paths. */
function listHidden({ contract }: ListHiddenInput): readonly string[] {
  const assets = posix.join(contract.dir, 'assets');

  return [posix.join(assets, 'checks'), posix.join(assets, 'receipt.json')].map((path) => path.toLowerCase());
}

/**
 * A path is hidden when, once normalized, its segments contain a hidden path's segments in a row. So an absolute
 * path or one with a prefix is matched too, and case is ignored, since some file systems ignore it.
 */
function isHidden({ hidden, path }: IsHiddenInput): boolean {
  const slashed = path.replaceAll('\\', '/');
  const segments = posix.normalize(slashed).toLowerCase().split('/');
  const starts = [...segments.keys()];

  return hidden.some((target) => {
    const width = target.split('/').length;

    return starts.some((start) => segments.slice(start, start + width).join('/') === target);
  });
}

/** Input of `hasPathArgument`. */
type HasPathArgumentInput = ListNamedPathsInput;

/** Tells whether the call reads one named file, whose lines are file content rather than paths. */
function hasPathArgument({ arguments: toolArguments }: HasPathArgumentInput): boolean {
  return typeof toolArguments === 'object' && toolArguments !== null && 'path' in toolArguments;
}

/** Input of `dropHiddenLines`. */
type DropHiddenLinesInput = { readonly hidden: readonly string[]; readonly text: string };

/**
 * Drops each line of a listing or a search whose file is hidden. A listing line is a path, and a search line is
 * `path:line: text`, so the path is what comes before the first colon.
 */
function dropHiddenLines({ hidden, text }: DropHiddenLinesInput): string {
  const lines = text.split('\n');

  const kept = lines.filter((line) => {
    const [path = ''] = line.split(':');

    return !isHidden({ hidden, path });
  });

  const joined = kept.join('\n');

  if (joined.length === 0) {
    return 'no file matches';
  }

  return joined;
}

/**
 * Wraps the project's read tool so that any path under the contract's `assets/checks/`, and its receipt, is refused
 * with a tool error. A listing (`glob`) or a search (`pattern`) goes to the wrapped tool, and the lines of hidden
 * files are dropped from its answer.
 */
export function guardRead({ contract, read }: GuardReadInput): Tool {
  const hidden = listHidden({ contract });

  async function execute(input: ListNamedPathsInput): Promise<unknown> {
    const paths = listNamedPaths(input);
    const found = paths.find((path) => isHidden({ hidden, path }));
    const refused = Option.fromUndefinedOr(found);

    if (Option.isSome(refused)) {
      const message = `${JSON.stringify(refused.value)} holds the keeper's checks, which the examiner may not see; write the cases from the clause and the governed code`;

      throw new ToolRefused({ message });
    }

    const answer = await read.execute(input);

    if (typeof answer !== 'string' || hasPathArgument(input)) {
      return answer;
    }

    return dropHiddenLines({ hidden, text: answer });
  }

  return { ...read, execute };
}
