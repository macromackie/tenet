/** A fake keeper reading for gate tests that answers from a script of answers. */

import type { Read } from '../../../gate/index.mts';
import type { DecideInput, Decision, State, Tree } from '../../../protocol/index.mts';
import { readCaseName } from './read-case-name.mts';

/** The answers of the reading on each case, in the order it is asked. A case with no answer left is `unverified`. */
export type ReadingScript = ReadonlyMap<string, readonly State[]>;

/** Input of `buildFakeRead`. */
export type BuildFakeReadInput = { readonly answers: ReadingScript };

/** The fake reading and every tree it has received so far. */
export type FakeRead = { readonly read: Read; readonly trees: readonly Tree[] };

/** Input of `read`: the input of the `Read` port. */
type ReadInput = DecideInput;

/** Builds a `Read` that gives the next scripted answer for the tree's case, and records each tree. */
export function buildFakeRead({ answers }: BuildFakeReadInput): FakeRead {
  const trees: Tree[] = [];

  async function read({ clauses, tree }: ReadInput): Promise<readonly Decision[]> {
    const caseName = readCaseName({ tree });
    const asked = trees.filter((seen) => readCaseName({ tree: seen }) === caseName).length;
    const state = answers.get(caseName)?.at(asked) ?? 'unverified';
    const decisions = clauses.map((clause) => ({ clause, findings: [], state, why: 'scripted' }));

    trees.push(tree);

    return await Promise.resolve(decisions);
  }

  return { read, trees };
}
