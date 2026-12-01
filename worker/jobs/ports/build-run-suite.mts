/** The gate's fixed suite port, built on the runner. */
import { Option } from 'effect';
import type { Limiter } from '../../agent/index.mts';
import type { RunSuite, RunSuiteInput, SuiteRun } from '../../gate/index.mts';
import type { Contract, RunIsolated, Settings } from '../../protocol/index.mts';
import { runSuite } from '../../runner/index.mts';

/** Input of `buildRunSuite`. `lane` is the contract's lane, which its checks share. */
type BuildRunSuiteInput = { readonly contract: Contract; readonly lane: Limiter; readonly root: string; readonly runIsolated: RunIsolated; readonly settings: Settings };

/** Input of `runFixedSuite`: the input of the gate's `RunSuite` port. */
type RunFixedSuiteInput = RunSuiteInput;

/**
 * Builds the fixed suite port when the settings name a suite. The suite runs from the project root, with an edit
 * case's edits applied to the view. A tree case replaces the scope with a few files, where the project's own suite
 * has nothing to test, so it passes. A run waits for the contract's lane.
 */
export function buildRunSuite({ contract, lane, root, runIsolated, settings }: BuildRunSuiteInput): Option.Option<RunSuite> {
  const suite = Option.fromUndefinedOr(settings.fixed?.suite);

  return Option.map(suite, (command) => async function runFixedSuite({ tree }: RunFixedSuiteInput): Promise<SuiteRun> {
      if (tree.case?.tree !== undefined) {
        return { hasPassed: true, output: '' };
      }

      const edits = tree.case?.edits ?? [];

      async function runInTurn(): Promise<SuiteRun> {
        return await runSuite({ edits, root, runIsolated, scope: contract.scope, suite: command });
      }

      const ended = await lane.run({ runTask: runInTurn });

      return { hasPassed: ended.hasPassed, output: ended.output };
    });
}
