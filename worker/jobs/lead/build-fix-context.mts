/** What the lead's fix loop runs on: every contract's keeper, the lead's tools, and the fixed suite. */
import { Option } from 'effect';
import type { FixContext, ReadKeeperInput, RunFixedSuiteInput, SuiteRun } from '../../lead/index.mts';
import type { Contract, Keeper } from '../../protocol/index.mts';
import { runSuite } from '../../runner/index.mts';
import type { Models, Ports } from '../ports/index.mts';
import { KeeperMissing } from './keeper-missing.mts';

/** Input of `buildFixContext`. `contracts` are every contract of the run, the fixed ones among them. */
type BuildFixContextInput = { readonly contracts: readonly Contract[]; readonly models: Models; readonly ports: Ports };

/** Input of `runPatchedSuite`: the input of the fix loop's `RunFixedSuite` port. */
type RunPatchedSuiteInput = RunFixedSuiteInput;

/**
 * Builds the fix loop's context. Each contract's keeper judges a patch that touches its files. The fixed suite runs
 * in the sandbox from the project root with a patch's edits applied, and is none when no suite is configured.
 */
export function buildFixContext({ contracts, models, ports }: BuildFixContextInput): FixContext {
  const { root, runIsolated, settings } = ports;
  const suite = Option.fromUndefinedOr(settings.fixed?.suite);

  function readKeeper({ contract }: ReadKeeperInput): Keeper {
    const keeper = models.keepers.get(contract);

    if (keeper === undefined) {
      const message = `no keeper was assigned for the contract ${JSON.stringify(contract)}`;

      throw new KeeperMissing({ contract, message });
    }

    return keeper;
  }

  const runFixedSuite = Option.map(suite, (command) => async function runPatchedSuite({ edits }: RunPatchedSuiteInput): Promise<SuiteRun> {
      const ended = await runSuite({ edits, root, runIsolated, suite: command });

      return { hasPassed: ended.hasPassed, output: ended.output };
    });

  return { contracts, model: settings.models.lead, read: ports.lead.read, readKeeper, root, run: ports.lead.run, runAgent: models.runAgent, runSuite: runFixedSuite };
}
