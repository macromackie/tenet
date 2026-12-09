/** The lead's fix loop. */
import { Data, Option } from 'effect';
import { type FixContext, type FixReport, type FixTarget, fixTargets, type ReadKeeperInput, type RunFixedSuiteInput, type SuiteRun } from '../../lead/index.mts';
import type { Contract, Keeper } from '../../protocol/index.mts';
import { runSuite } from '../../runner/index.mts';
import type { Models, Ports } from '../ports/index.mts';
import { runTraced, type TraceAttributes } from '../trace/index.mts';

/** Maximum characters kept for one compact `drop_reasons` span attribute. */
const MAX_DROP_REASONS_CHARS = 500;

/** Length of the trailing ellipsis when truncating `drop_reasons`. */
const ELLIPSIS_CHARS = 3;

/** Formats dropped fixes into a compact single-line summary for the `fix` trace span. */
function formatDropReasons(dropped: FixReport['dropped']): string {
  const joined = dropped
    .map(({ reason, target }) => `${target.contract.name}/${target.clause.id}: ${reason}`)
    .join('; ');

  if (joined.length <= MAX_DROP_REASONS_CHARS) {
    return joined;
  }

  return `${joined.slice(0, MAX_DROP_REASONS_CHARS - ELLIPSIS_CHARS)}...`;
}

/** Builds post-execution trace attributes for the `fix` span. */
function buildFixSpanAttributes(report: FixReport): TraceAttributes {
  return {
    dropped: report.dropped.length,
    kept: report.kept.length,
    ...(report.dropped.length > 0 && { drop_reasons: formatDropReasons(report.dropped) }),
  };
}

/** No keeper was assigned for the named contract. Every contract of the run has one, so this is a bug. */
class KeeperMissing extends Data.TaggedError('KeeperMissing')<{ readonly contract: string; readonly message: string }> {}

/** Input of `buildFixContext`. `contracts` are every contract of the run, the fixed ones among them. */
type BuildFixContextInput = { readonly contracts: readonly Contract[]; readonly models: Models; readonly ports: Ports };

/**
 * Builds the fix loop's context. Each contract's keeper judges a patch that touches its files. The fixed suite runs
 * in the sandbox from the project root with a patch's edits applied, and is none when no suite is configured.
 */
function buildFixContext({ contracts, models, ports }: BuildFixContextInput): FixContext {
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

  const runFixedSuite = Option.map(suite, (command) => async function runPatchedSuite({ edits }: RunFixedSuiteInput): Promise<SuiteRun> {
      const ended = await runSuite({ edits, root, runIsolated, suite: command });

      return { hasPassed: ended.hasPassed, output: ended.output };
    });

  return { contracts, model: settings.models.lead, read: ports.lead.read, readKeeper, root, run: ports.lead.run, runAgent: models.runAgent, runChecks: ports.runChecks, runSuite: runFixedSuite };
}

/** Input of `repairTargets`. `contracts` are every contract of the run, and `models` has a keeper for each. */
type RepairTargetsInput = {
  readonly contracts: readonly Contract[];
  readonly models: Models;
  readonly ports: Ports;
  readonly targets: readonly FixTarget[];
};

/**
 * Fixes the targets in turn, which emits a `patch` event per kept fix. The keepers' own events while they judged the
 * patches follow. A keeper judging a patch has no `write` tool, so no check changes and nothing is examined again.
 */
export async function repairTargets({ contracts, models, ports, targets }: RepairTargetsInput): Promise<FixReport> {
  const context = buildFixContext({ contracts, models, ports });

  async function runFixes(): Promise<FixReport> {
    async function runFix(): Promise<FixReport> {
      return await fixTargets({ context, emit: ports.emit, targets });
    }

    return await runTraced({
      attributes: { targets: targets.length },
      name: 'fix',
      readAttributes: buildFixSpanAttributes,
      run: runFix,
    });
  }

  const fixed = await ports.capture({ run: runFixes });

  for (const event of fixed.events) {
    ports.emit(event);
  }

  return fixed.value;
}
