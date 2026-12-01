/** The lead's fix loop. */
import { type FixReport, type FixTarget, fixTargets } from '../../lead/index.mts';
import type { Contract } from '../../protocol/index.mts';
import type { Models, Ports } from '../ports/index.mts';
import { buildFixContext } from './build-fix-context.mts';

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
    return await fixTargets({ context, emit: ports.emit, targets });
  }

  const fixed = await ports.capture({ run: runFixes });

  for (const event of fixed.events) {
    ports.emit(event);
  }

  return fixed.value;
}
