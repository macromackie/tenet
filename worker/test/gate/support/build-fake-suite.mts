/** A fake fixed suite for gate tests. */

import type { RunSuite, RunSuiteInput, SuiteRun } from '../../../gate/index.mts';
import type { Tree } from '../../../protocol/index.mts';
import { readCaseName } from './read-case-name.mts';

/** Input of `buildFakeSuite`. The suite fails on the cases named in `failing`. */
export type BuildFakeSuiteInput = { readonly failing: readonly string[] };

/** The fake suite and every tree it has received so far. */
export type FakeSuite = { readonly runSuite: RunSuite; readonly trees: readonly Tree[] };

/** Builds a `RunSuite` that fails on the named cases and passes on every other tree. */
export function buildFakeSuite({ failing }: BuildFakeSuiteInput): FakeSuite {
  const trees: Tree[] = [];

  async function runSuite({ tree }: RunSuiteInput): Promise<SuiteRun> {
    trees.push(tree);

    const name = readCaseName({ tree });
    const hasPassed = !failing.includes(name);

    return await Promise.resolve({ hasPassed, output: `suite on ${name}` });
  }

  return { runSuite, trees };
}
